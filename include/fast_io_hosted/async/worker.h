#pragma once

#if defined(FAST_IO_ASYNC_FILE_PLACEMENT)
#include "file_cpu_placement.h"
#endif

#if defined(__APPLE__) && !defined(FAST_IO_HAS_DARWIN_ULOCK)
extern "C" int __ulock_wait(::std::uint_least32_t, void *, ::std::uint_least64_t, ::std::uint_least32_t) noexcept;
extern "C" int __ulock_wake(::std::uint_least32_t, void *, ::std::uint_least64_t) noexcept;
#define FAST_IO_HAS_DARWIN_ULOCK 1
#endif

namespace fast_io::async::details
{

/**
 * @brief Executes opaque synchronous CPOs while their coroutines are suspended by multiplexing directly
 *        onto `::fast_io::parallel::global_scheduler()` (Theorem 21: `0` per-loop `pthread_create`, `0` `malloc`,
 *        lock-free atomic MPSC Treiber completion queue, batched `min_completions` futex/`__ulock_wait` wakeup,
 *        `EVFILT_USER` pipe-less `kqueue` wakeup, and automatic single-thread fallback).
 */
class workers
{
#if defined(FAST_IO_ASYNC_FILE_PLACEMENT)
	static inline thread_local ::std::size_t local_slot{};
	static inline thread_local file_cpu_placement placement{};
	static inline thread_local decltype(work_request::execute) previous_exec{};
#endif
	static inline constexpr ::std::uint_least32_t wake_none{0u};
	static inline constexpr ::std::uint_least32_t wake_futex{1u};
	static inline constexpr ::std::uint_least32_t wake_kqueue_user{2u};
	static inline constexpr ::std::uint_least32_t wake_pipe{3u};

	// Issuer-only state (single-owner, zero atomic traffic)
	::std::size_t outstanding{};
	::std::uint_least32_t total_reaped{};
	int wake_read{-1}, wake_write{-1};

	// Cross-thread completion & wakeup state isolated on its own 128B cache line (Apple Silicon L2 coherence granule)
	alignas(128)::std::atomic<request_link *> completed_head{nullptr};
	::std::atomic<::std::uint_least32_t> completed_seq{0u};
	::std::atomic<::std::uint_least32_t> wait_mode{wake_none};
	::std::atomic<::std::uint_least32_t> wait_target_seq{0u};
	::std::atomic<int> armed_kq_fd{-1};
	::std::atomic<bool> token_pending{false};
	::std::atomic<::std::size_t> in_flight{0u};

#if !(defined(__linux__) && defined(__NR_futex)) && !defined(FAST_IO_HAS_DARWIN_ULOCK) && \
	!defined(FAST_IO_HAS_FREEBSD_UMTX) && !defined(FAST_IO_HAS_OPENBSD_FUTEX)
	::fast_io::posix_pthread_mutex fallback_mutex;
	::pthread_cond_t fallback_cond = PTHREAD_COND_INITIALIZER;
#endif

	void wait_on_seq(::std::uint_least32_t expected) noexcept
	{
#if defined(__linux__) && defined(__NR_futex)
		static_cast<void>(::fast_io::system_call<__NR_futex, long>(
			reinterpret_cast<int *>(__builtin_addressof(completed_seq)),
			FUTEX_WAIT_PRIVATE, static_cast<int>(expected), nullptr, nullptr, 0));
#elif defined(FAST_IO_HAS_DARWIN_ULOCK)
		static_cast<void>(::__ulock_wait(
			1u | 0x01000000u, __builtin_addressof(completed_seq), static_cast<::std::uint_least64_t>(expected), 0u));
#elif defined(FAST_IO_HAS_FREEBSD_UMTX)
		static_cast<void>(::_umtx_op(
			__builtin_addressof(completed_seq), UMTX_OP_WAIT_UINT_PRIVATE,
			static_cast<unsigned long>(expected), nullptr, nullptr));
#elif defined(FAST_IO_HAS_OPENBSD_FUTEX)
		static_cast<void>(::futex(
			reinterpret_cast<::std::uint_least32_t volatile *>(__builtin_addressof(completed_seq)),
			FUTEX_WAIT, static_cast<int>(expected), nullptr, nullptr));
#else
		::fast_io::io_lock_guard lock{fallback_mutex};
		if (completed_seq.load(::std::memory_order_acquire) == expected)
		{
			::pthread_cond_wait(__builtin_addressof(fallback_cond), __builtin_addressof(fallback_mutex.mutex));
		}
#endif
	}

	void wake_seq_waiter() noexcept
	{
#if defined(__linux__) && defined(__NR_futex)
		static_cast<void>(::fast_io::system_call<__NR_futex, long>(
			reinterpret_cast<int *>(__builtin_addressof(completed_seq)),
			FUTEX_WAKE_PRIVATE, 1, nullptr, nullptr, 0));
#elif defined(FAST_IO_HAS_DARWIN_ULOCK)
		static_cast<void>(::__ulock_wake(1u | 0x01000000u, __builtin_addressof(completed_seq), 0u));
#elif defined(FAST_IO_HAS_FREEBSD_UMTX)
		static_cast<void>(::_umtx_op(
			__builtin_addressof(completed_seq), UMTX_OP_WAKE_PRIVATE, 1ul, nullptr, nullptr));
#elif defined(FAST_IO_HAS_OPENBSD_FUTEX)
		static_cast<void>(::futex(
			reinterpret_cast<::std::uint_least32_t volatile *>(__builtin_addressof(completed_seq)),
			FUTEX_WAKE, 1, nullptr, nullptr));
#else
		{
			::fast_io::io_lock_guard lock{fallback_mutex};
		}
		::pthread_cond_signal(__builtin_addressof(fallback_cond));
#endif
	}

	static void trigger_kqueue_user([[maybe_unused]] int kq_fd) noexcept
	{
#if defined(FAST_IO_ASYNC_KQUEUE) && defined(EVFILT_USER) && defined(NOTE_TRIGGER)
		if (kq_fd >= 0)
		{
			struct ::kevent ev{};
			EV_SET(&ev, 0u, EVFILT_USER, 0, NOTE_TRIGGER, 0, 0);
			int status;
			do
			{
				status = ::kevent(kq_fd, &ev, 1, nullptr, 0, nullptr);
			} while (status == -1 && errno == EINTR);
		}
#endif
	}

	/** @brief Lazily opens a nonblocking kernel notification only if a descriptor poll/select arm is requested. */
	bool open_notification() noexcept
	{
#if defined(FAST_IO_ASYNC_LINUX) && defined(O_CLOEXEC)
#if defined(FAST_IO_ASYNC_EVENTFD) && defined(__NR_eventfd2)
		wake_read = ::fast_io::system_call<__NR_eventfd2, int>(0u, EFD_CLOEXEC | EFD_NONBLOCK);
		if (wake_read >= 0)
		{
			wake_write = wake_read;
#if defined(FAST_IO_ASYNC_SELECT)
			if (wake_read >= FD_SETSIZE)
			{
				close_notification();
				return false;
			}
#endif
			return true;
		}
		if (wake_read != -ENOSYS)
		{
			return false;
		}
#endif
		int ends[2];
		if (::fast_io::details::linux_private_pipe(ends, true) < 0)
		{
			return false;
		}
		wake_read = ends[0];
		wake_write = ends[1];
#else
		int ends[2];
		if (::pipe(ends) == -1)
		{
			return false;
		}
		wake_read = ends[0];
		wake_write = ends[1];
		for (int fd : ends)
		{
			if (::fcntl(fd, F_SETFL, O_NONBLOCK) == -1 || ::fcntl(fd, F_SETFD, FD_CLOEXEC) == -1)
			{
				close_notification();
				return false;
			}
		}
#endif
#if defined(FAST_IO_ASYNC_SELECT)
		if (wake_read >= FD_SETSIZE)
		{
			close_notification();
			return false;
		}
#endif
		return wake_read >= 0;
	}

	/** @brief Closes each owned notification descriptor exactly once. */
	void close_notification() noexcept
	{
		if (wake_read >= 0)
		{
			::fast_io::details::sys_close(wake_read);
			if (wake_write != wake_read)
			{
				::fast_io::details::sys_close(wake_write);
			}
		}
		wake_read = wake_write = -1;
	}

	template <bool signal>
	void transfer_notification() noexcept
	{
		::std::uint_least64_t value{1};
		posix_request request{signal ? wake_write : wake_read, &value, sizeof(value), signal};
		request.perform();
	}

	void drain_ready_list(request_queue &ready) noexcept
	{
		request_link *list{completed_head.exchange(nullptr, ::std::memory_order_acquire)};
		if (list == nullptr)
		{
			return;
		}
		request_link *rev_head{};
		::std::size_t count{};
		while (list != nullptr)
		{
			request_link *const nxt{list->next};
			list->next = rev_head;
			rev_head = list;
			list = nxt;
			++count;
		}
		while (rev_head != nullptr)
		{
			request_link *const nxt{rev_head->next};
			ready.push(*rev_head);
			rev_head = nxt;
		}
		outstanding -= count;
		total_reaped += static_cast<::std::uint_least32_t>(count);
	}

	static void execute_on_shared_pool(void *raw_req, [[maybe_unused]] ::std::size_t worker_slot) noexcept
	{
		auto &request{*static_cast<work_request *>(raw_req)};
		auto *self{reinterpret_cast<workers *>(request.next)};
		request.next = nullptr;
#if defined(FAST_IO_ASYNC_FILE_PLACEMENT)
		local_slot = worker_slot;
		if (request.execute != previous_exec)
		{
			placement.release();
			previous_exec = request.execute;
		}
#endif
		request.execute(request);

		request_link *old_head{self->completed_head.load(::std::memory_order_relaxed)};
		do
		{
			request.next = old_head;
		} while (!self->completed_head.compare_exchange_weak(
			old_head, ::fast_io::freestanding::addressof(request),
			::std::memory_order_release, ::std::memory_order_relaxed));

		::std::uint_least32_t const seq_now{self->completed_seq.fetch_add(1u, ::std::memory_order_seq_cst) + 1u};
		::std::uint_least32_t const mode{self->wait_mode.load(::std::memory_order_seq_cst)};
		if (mode != wake_none)
		{
			if (mode == wake_futex)
			{
				::std::uint_least32_t const target{self->wait_target_seq.load(::std::memory_order_acquire)};
				if (static_cast<::std::int_least32_t>(seq_now - target) >= 0)
				{
					self->wake_seq_waiter();
				}
			}
			else if (mode == wake_kqueue_user)
			{
				if (!self->token_pending.exchange(true, ::std::memory_order_acq_rel))
				{
					trigger_kqueue_user(self->armed_kq_fd.load(::std::memory_order_relaxed));
				}
			}
			else if (mode == wake_pipe)
			{
				if (!self->token_pending.exchange(true, ::std::memory_order_acq_rel))
				{
					self->transfer_notification<true>();
				}
			}
		}
		// Final atomic release on `self`; `~workers()` spins until `in_flight == 0` after reaping all items.
		self->in_flight.fetch_sub(1u, ::std::memory_order_release);
	}

public:
#if defined(FAST_IO_ASYNC_FILE_PLACEMENT)
	static void place_file(::std::size_t width) noexcept
	{
		placement.select(width, local_slot);
	}
#endif

	workers() noexcept = default;
	workers(workers const &) = delete;
	workers &operator=(workers const &) = delete;

	/** @brief Drains any in-flight pool items belonging to this issuer and releases kernel notification. */
	~workers()
	{
		request_queue discard;
		while (outstanding != 0u)
		{
			reap(discard, true);
		}
		while (in_flight.load(::std::memory_order_acquire) != 0u)
		{
			::fast_io::details::scheduler_impl::cpu_relax_pause();
		}
#if !(defined(__linux__) && defined(__NR_futex)) && !defined(FAST_IO_HAS_DARWIN_ULOCK) && \
	!defined(FAST_IO_HAS_FREEBSD_UMTX) && !defined(FAST_IO_HAS_OPENBSD_FUTEX)
		::pthread_cond_destroy(__builtin_addressof(fallback_cond));
#endif
		close_notification();
	}

#if defined(__GNUC__) && !defined(__clang__) && __has_cpp_attribute(__gnu__::__noinline__)
	[[__gnu__::__noinline__]]
#endif
	bool push(work_request &request) noexcept
	{
		++outstanding;
		in_flight.fetch_add(1u, ::std::memory_order_relaxed);
		request.next = reinterpret_cast<request_link *>(this);
		if (::fast_io::operations::schedule_blocking_io_task(
				::fast_io::parallel::global_scheduler(),
				execute_on_shared_pool,
				__builtin_addressof(request))) [[likely]]
		{
			return true;
		}
		request.next = nullptr;
		in_flight.fetch_sub(1u, ::std::memory_order_relaxed);
		--outstanding;
		return false;
	}

	bool busy() const noexcept
	{
		return outstanding != 0u;
	}

	void arm_kqueue_user(int kq_fd) noexcept
	{
		armed_kq_fd.store(kq_fd, ::std::memory_order_relaxed);
		wait_mode.store(wake_kqueue_user, ::std::memory_order_seq_cst);
		if (completed_head.load(::std::memory_order_seq_cst) != nullptr &&
			!token_pending.exchange(true, ::std::memory_order_acq_rel))
		{
			trigger_kqueue_user(kq_fd);
		}
	}

	int arm_descriptor() noexcept
	{
		if (wake_read < 0 && !open_notification()) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		wait_mode.store(wake_pipe, ::std::memory_order_seq_cst);
		if (completed_head.load(::std::memory_order_seq_cst) != nullptr &&
			!token_pending.exchange(true, ::std::memory_order_acq_rel))
		{
			transfer_notification<true>();
		}
		return wake_read;
	}

	void reap(request_queue &ready, bool wait) noexcept
	{
		if (wait_mode.load(::std::memory_order_relaxed) != wake_none)
		{
			wait_mode.store(wake_none, ::std::memory_order_seq_cst);
		}
		if (token_pending.exchange(false, ::std::memory_order_acq_rel) && wake_read >= 0)
		{
			transfer_notification<false>();
		}
		if (!wait)
		{
			drain_ready_list(ready);
			return;
		}
		if (outstanding == 0u)
		{
			return;
		}
		::std::uint_least32_t wanted{1u};
		if (current_loop != nullptr && current_loop->min_completions > 1u)
		{
			::std::size_t const cap{current_loop->min_completions < outstanding ? current_loop->min_completions : outstanding};
			wanted = cap > 0x3FFF'FFFFu ? 0x3FFF'FFFFu : static_cast<::std::uint_least32_t>(cap);
		}
		::std::uint_least32_t const target_seq{total_reaped + wanted};
		if (static_cast<::std::int_least32_t>(completed_seq.load(::std::memory_order_acquire) - target_seq) < 0)
		{
			wait_target_seq.store(target_seq, ::std::memory_order_relaxed);
			wait_mode.store(wake_futex, ::std::memory_order_seq_cst);
			for (;;)
			{
				::std::uint_least32_t const cur{completed_seq.load(::std::memory_order_seq_cst)};
				if (static_cast<::std::int_least32_t>(cur - target_seq) >= 0)
				{
					break;
				}
				wait_on_seq(cur);
			}
			wait_mode.store(wake_none, ::std::memory_order_relaxed);
		}
		drain_ready_list(ready);
	}
};

} // namespace fast_io::async::details
