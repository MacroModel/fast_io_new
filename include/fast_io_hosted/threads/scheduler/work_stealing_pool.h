#pragma once

#if defined(FAST_IO_HAS_HOSTED_PARALLEL_SCHEDULER)
#if defined(__linux__) && defined(__NR_futex)
#include <linux/futex.h>
#endif
#if (defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86)) && __has_include(<immintrin.h>)
#include <immintrin.h>
#endif
#endif

namespace fast_io
{

#if defined(FAST_IO_HAS_HOSTED_PARALLEL_SCHEDULER)

namespace details::scheduler_impl
{

inline void cpu_relax_pause() noexcept
{
#if defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86)
	_mm_pause();
#elif defined(__aarch64__) || defined(_M_ARM64)
	__asm__ __volatile__("yield" ::: "memory");
#else
	::std::atomic_signal_fence(::std::memory_order_seq_cst);
#endif
}

struct task_slot
{
	parallel_task_leaf_fn fn{};
	void *ctx{};
};

/**
 * @brief C11/C++20 memory-model verified Chase-Lev lock-free work-stealing deque (Lê et al., PPoPP 2013).
 */
template <::std::size_t CapacityPow2 = 1024u>
class alignas(128) chase_lev_deque
{
	static_assert((CapacityPow2 & (CapacityPow2 - 1u)) == 0u);
	alignas(128)::std::atomic<::std::ptrdiff_t> top{0};
	alignas(128)::std::atomic<::std::ptrdiff_t> bottom{0};
	task_slot buffer[CapacityPow2]{};

public:
	inline constexpr chase_lev_deque() noexcept = default;

	[[nodiscard]] inline bool push(task_slot item) noexcept
	{
		::std::ptrdiff_t const b{bottom.load(::std::memory_order_relaxed)};
		::std::ptrdiff_t const t{top.load(::std::memory_order_acquire)};
		if (b - t >= static_cast<::std::ptrdiff_t>(CapacityPow2)) [[unlikely]]
		{
			return false;
		}
		buffer[static_cast<::std::size_t>(b) & (CapacityPow2 - 1u)] = item;
		::std::atomic_thread_fence(::std::memory_order_release);
		bottom.store(b + 1, ::std::memory_order_relaxed);
		return true;
	}

	[[nodiscard]] inline bool pop(task_slot &out) noexcept
	{
		::std::ptrdiff_t const b{bottom.load(::std::memory_order_relaxed) - 1};
		bottom.store(b, ::std::memory_order_relaxed);
		::std::atomic_thread_fence(::std::memory_order_seq_cst);
		::std::ptrdiff_t t{top.load(::std::memory_order_relaxed)};
		if (t <= b)
		{
			out = buffer[static_cast<::std::size_t>(b) & (CapacityPow2 - 1u)];
			if (t == b)
			{
				if (!top.compare_exchange_strong(t, t + 1, ::std::memory_order_seq_cst, ::std::memory_order_relaxed))
				{
					bottom.store(b + 1, ::std::memory_order_relaxed);
					return false;
				}
				bottom.store(b + 1, ::std::memory_order_relaxed);
			}
			return true;
		}
		bottom.store(b + 1, ::std::memory_order_relaxed);
		return false;
	}

	[[nodiscard]] inline bool steal(task_slot &out) noexcept
	{
		::std::ptrdiff_t t{top.load(::std::memory_order_acquire)};
		::std::atomic_thread_fence(::std::memory_order_seq_cst);
		::std::ptrdiff_t const b{bottom.load(::std::memory_order_acquire)};
		if (t < b)
		{
			out = buffer[static_cast<::std::size_t>(t) & (CapacityPow2 - 1u)];
			return top.compare_exchange_strong(t, t + 1, ::std::memory_order_seq_cst, ::std::memory_order_relaxed);
		}
		return false;
	}

	[[nodiscard]] inline bool empty_approx() const noexcept
	{
		return bottom.load(::std::memory_order_relaxed) <= top.load(::std::memory_order_relaxed);
	}
};

struct alignas(128) worker_shard_cursor
{
	::std::atomic<::std::size_t> next_idx{};
	::std::size_t end_idx{};
};

struct range_batch_descriptor
{
	parallel_range_leaf_fn fn{};
	void *ctx{};
	::std::size_t first{};
	::std::size_t last{};
	::std::size_t grain{};
	::std::size_t num_participants{};
	parallel_schedule_kind kind{};
	alignas(128)::std::atomic<::std::size_t> guided_cursor{};
	alignas(128)::std::atomic<::std::size_t> completed_span{};
	alignas(128)::std::atomic<::std::size_t> in_flight{};
	alignas(128)::std::atomic<bool> closed{true};
	worker_shard_cursor *shards{};
};

inline void execute_range_participant(range_batch_descriptor &job, ::std::size_t slot) noexcept
{
	::std::size_t const P{job.num_participants};
	::std::size_t const g{job.grain};
	::std::size_t local_done{};
	if (job.kind == parallel_schedule_kind::guided)
	{
		for (;;)
		{
			::std::size_t cur{job.guided_cursor.load(::std::memory_order_relaxed)};
			if (cur >= job.last)
			{
				break;
			}
			::std::size_t const rem{job.last - cur};
			::std::size_t span{rem / (2u * P)};
			if (span < g)
			{
				span = g;
			}
			if (span > rem)
			{
				span = rem;
			}
			if (job.guided_cursor.compare_exchange_weak(
					cur, cur + span, ::std::memory_order_relaxed, ::std::memory_order_relaxed))
			{
				job.fn(job.ctx, cur, cur + span, slot);
				local_done += span;
			}
		}
		if (local_done != 0u)
		{
			job.completed_span.fetch_add(local_done, ::std::memory_order_release);
		}
	}
	else
	{
		// Unified Opportunistic Shard + Steal Execution (covers `work_stealing`, `static_balanced`, `numa_affinity`):
		// Accumulate `local_done` per shard before a single atomic release `fetch_add` to eliminate cache-line bouncing!
		::std::size_t const total{job.last - job.first};
		::std::size_t steal_step{g};
		if (g < 256u)
		{
			::std::size_t const target{total / (8u * P)};
			::std::size_t const capped{target > 4096u ? 4096u : target};
			if (capped > g)
			{
				steal_step = (capped / g) * g;
			}
		}

		if (slot < P)
		{
			auto &own{job.shards[slot]};
			for (;;)
			{
				::std::size_t const b{own.next_idx.fetch_add(steal_step, ::std::memory_order_relaxed)};
				if (b >= own.end_idx)
				{
					break;
				}
				::std::size_t const e{(own.end_idx - b < steal_step) ? own.end_idx : (b + steal_step)};
				job.fn(job.ctx, b, e, slot);
				local_done += (e - b);
			}
			if (local_done != 0u)
			{
				job.completed_span.fetch_add(local_done, ::std::memory_order_release);
				local_done = 0u;
			}
		}
		// Opportunistically steal remaining blocks from peers (eliminating hyperthread preemption stalls!).
		if (job.completed_span.load(::std::memory_order_relaxed) < total)
		{
			for (::std::size_t step{1u}; step <= P; ++step)
			{
				if (job.completed_span.load(::std::memory_order_relaxed) >= total)
				{
					break;
				}
				auto &victim{job.shards[(slot + step) % P]};
				for (;;)
				{
					::std::size_t const b{victim.next_idx.load(::std::memory_order_relaxed)};
					if (b >= victim.end_idx)
					{
						break;
					}
					::std::size_t const b2{victim.next_idx.fetch_add(steal_step, ::std::memory_order_relaxed)};
					if (b2 >= victim.end_idx)
					{
						break;
					}
					::std::size_t const e{(victim.end_idx - b2 < steal_step) ? victim.end_idx : (b2 + steal_step)};
					job.fn(job.ctx, b2, e, slot);
					job.completed_span.fetch_add(e - b2, ::std::memory_order_release);
				}
			}
		}
	}
}

} // namespace details::scheduler_impl

/**
 * @brief `fast_io` native lock-free Chase-Lev work-stealing & coroutine task pool.
 * @details Satisfies `parallel_range_scheduler`, `coroutine_task_scheduler`, and `cache_topology_provider`.
 *          Lazily starts background OS threads on the first parallel / task dispatch.
 */
class native_work_stealing_pool
{
public:
	static constexpr ::std::size_t max_workers{128u};

private:
	struct worker_context
	{
		native_work_stealing_pool *pool{};
		::std::size_t slot{};
#if defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
		void *thread_handle{};
#else
		::pthread_t thread_id{};
#endif
	};

	static inline thread_local native_work_stealing_pool const *tls_owner{};
	static inline thread_local ::std::size_t tls_worker_slot{};

	cache_numa_topology_info topo{};
	::std::size_t total_slots{1u}; // slot 0 = caller, slots [1..total_slots-1] = background workers
	::std::atomic<bool> started{false};
	::std::atomic<bool> stopping{false};
	::std::atomic<bool> start_lock{false};

	// Epoch-synchronized broadcast channel for stack-allocated zero-malloc `parallel_for` jobs + spin-aware futex wake.
	alignas(128)::std::atomic<::std::uint_least32_t> wake_epoch{0u};
	alignas(128)::std::atomic<::std::uint_least32_t> parked_workers{0u};
	alignas(128)::std::atomic<::std::uint_least32_t> range_job_epoch{0u};
	details::scheduler_impl::range_batch_descriptor pool_range_job{};
	details::scheduler_impl::worker_shard_cursor pool_shards[max_workers]{};
	alignas(128)::std::atomic<::std::size_t> pending_tasks{0u};
	::std::atomic<::std::size_t> rr_push_cursor{0u};

#if defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
	void *wake_event{};
#elif !(defined(__linux__) && defined(__NR_futex))
	::pthread_mutex_t wake_mtx = PTHREAD_MUTEX_INITIALIZER;
	::pthread_cond_t wake_cv = PTHREAD_COND_INITIALIZER;
#endif

	details::scheduler_impl::chase_lev_deque<4096u> *deques{};
	worker_context *workers{};

	void notify_all_workers() noexcept
	{
		wake_epoch.fetch_add(1u, ::std::memory_order_seq_cst);
		if (parked_workers.load(::std::memory_order_seq_cst) == 0u) [[likely]]
		{
			return;
		}
#if defined(__linux__) && defined(__NR_futex)
		static_cast<void>(::fast_io::system_call<__NR_futex, long>(
			reinterpret_cast<int *>(__builtin_addressof(wake_epoch)),
			FUTEX_WAKE_PRIVATE, 0x7fffffff, nullptr, nullptr, 0));
#elif defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
		if (wake_event != nullptr)
		{
			::fast_io::win32::SetEvent(wake_event);
		}
#else
		::pthread_mutex_lock(__builtin_addressof(wake_mtx));
		::pthread_cond_broadcast(__builtin_addressof(wake_cv));
		::pthread_mutex_unlock(__builtin_addressof(wake_mtx));
#endif
	}

	void notify_one_worker() noexcept
	{
		wake_epoch.fetch_add(1u, ::std::memory_order_seq_cst);
		if (parked_workers.load(::std::memory_order_seq_cst) == 0u) [[likely]]
		{
			return;
		}
#if defined(__linux__) && defined(__NR_futex)
		static_cast<void>(::fast_io::system_call<__NR_futex, long>(
			reinterpret_cast<int *>(__builtin_addressof(wake_epoch)),
			FUTEX_WAKE_PRIVATE, 1, nullptr, nullptr, 0));
#elif defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
		if (wake_event != nullptr)
		{
			::fast_io::win32::SetEvent(wake_event);
		}
#else
		::pthread_mutex_lock(__builtin_addressof(wake_mtx));
		::pthread_cond_signal(__builtin_addressof(wake_cv));
		::pthread_mutex_unlock(__builtin_addressof(wake_mtx));
#endif
	}

	void park_worker(::std::uint_least32_t expected_epoch, ::std::uint_least32_t last_range_id) noexcept
	{
		parked_workers.fetch_add(1u, ::std::memory_order_seq_cst);
		if (stopping.load(::std::memory_order_acquire) ||
			pending_tasks.load(::std::memory_order_acquire) != 0u ||
			wake_epoch.load(::std::memory_order_seq_cst) != expected_epoch ||
			(!pool_range_job.closed.load(::std::memory_order_acquire) &&
			 range_job_epoch.load(::std::memory_order_acquire) != last_range_id))
		{
			parked_workers.fetch_sub(1u, ::std::memory_order_relaxed);
			return;
		}
#if defined(__linux__) && defined(__NR_futex)
		static_cast<void>(::fast_io::system_call<__NR_futex, long>(
			reinterpret_cast<int *>(__builtin_addressof(wake_epoch)),
			FUTEX_WAIT_PRIVATE, static_cast<int>(expected_epoch), nullptr, nullptr, 0));
#elif defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
		if (wake_event != nullptr)
		{
			::fast_io::win32::WaitForSingleObject(wake_event, 2u);
		}
#else
		::pthread_mutex_lock(__builtin_addressof(wake_mtx));
		if (!stopping.load(::std::memory_order_relaxed) &&
			wake_epoch.load(::std::memory_order_acquire) == expected_epoch)
		{
			::pthread_cond_wait(__builtin_addressof(wake_cv), __builtin_addressof(wake_mtx));
		}
		::pthread_mutex_unlock(__builtin_addressof(wake_mtx));
#endif
		parked_workers.fetch_sub(1u, ::std::memory_order_relaxed);
	}

	bool try_run_one_task(::std::size_t my_slot) noexcept
	{
		if (pending_tasks.load(::std::memory_order_relaxed) == 0u)
		{
			return false;
		}
		details::scheduler_impl::task_slot item{};
		if (deques[my_slot].pop(item))
		{
			pending_tasks.fetch_sub(1u, ::std::memory_order_release);
			item.fn(item.ctx, my_slot);
			return true;
		}
		for (::std::size_t s{1u}; s < total_slots; ++s)
		{
			if (deques[(my_slot + s) % total_slots].steal(item))
			{
				pending_tasks.fetch_sub(1u, ::std::memory_order_release);
				item.fn(item.ctx, my_slot);
				return true;
			}
		}
		return false;
	}

	void worker_loop(::std::size_t slot) noexcept
	{
		tls_owner = this;
		tls_worker_slot = slot;
		::std::uint_least32_t last_range_id{0u};
		for (;;)
		{
			bool did_work{false};
			::std::uint_least32_t const cur_id{range_job_epoch.load(::std::memory_order_acquire)};
			if (cur_id != last_range_id)
			{
				last_range_id = cur_id;
				if (!pool_range_job.closed.load(::std::memory_order_acquire) &&
					slot < pool_range_job.num_participants)
				{
					pool_range_job.in_flight.fetch_add(1u, ::std::memory_order_seq_cst);
					if (!pool_range_job.closed.load(::std::memory_order_seq_cst) &&
						range_job_epoch.load(::std::memory_order_acquire) == cur_id &&
						slot < pool_range_job.num_participants)
					{
						details::scheduler_impl::execute_range_participant(pool_range_job, slot);
						did_work = true;
					}
					pool_range_job.in_flight.fetch_sub(1u, ::std::memory_order_release);
				}
			}
			if (try_run_one_task(slot))
			{
				did_work = true;
			}
			if (did_work)
			{
				continue;
			}
			if (stopping.load(::std::memory_order_acquire))
			{
				return;
			}
			// Adaptive spin (~60-80 us on modern x86/ARM) before futex park so back-to-back parallel loops
			// (`parallel_for` -> `prefix_sum` -> `parallel_for` / recursive `parallel_sort`) incur ZERO syscalls!
			bool woke_spin{false};
			for (unsigned spin{}; spin != 8192u; ++spin)
			{
				details::scheduler_impl::cpu_relax_pause();
				if (stopping.load(::std::memory_order_relaxed) ||
					pending_tasks.load(::std::memory_order_relaxed) != 0u ||
					(!pool_range_job.closed.load(::std::memory_order_acquire) &&
					 range_job_epoch.load(::std::memory_order_acquire) != last_range_id))
				{
					woke_spin = true;
					break;
				}
			}
			if (woke_spin)
			{
				continue;
			}
			::std::uint_least32_t const ep{wake_epoch.load(::std::memory_order_seq_cst)};
			if (stopping.load(::std::memory_order_acquire))
			{
				return;
			}
			park_worker(ep, last_range_id);
		}
	}

#if defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
	static ::std::uint_least32_t FAST_IO_WINSTDCALL win32_worker_entry(void *raw) noexcept
	{
		auto *w{static_cast<worker_context *>(raw)};
		w->pool->worker_loop(w->slot);
		return 0u;
	}
#else
	static void *posix_worker_entry(void *raw) noexcept
	{
		auto *w{static_cast<worker_context *>(raw)};
		w->pool->worker_loop(w->slot);
		return nullptr;
	}
#endif

	void ensure_started() noexcept
	{
		if (started.load(::std::memory_order_acquire)) [[likely]]
		{
			return;
		}
		while (start_lock.exchange(true, ::std::memory_order_acquire))
		{
			details::scheduler_impl::cpu_relax_pause();
		}
		if (started.load(::std::memory_order_relaxed))
		{
			start_lock.store(false, ::std::memory_order_release);
			return;
		}
		if (total_slots <= 1u)
		{
			started.store(true, ::std::memory_order_release);
			start_lock.store(false, ::std::memory_order_release);
			return;
		}
#if defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
		wake_event = ::fast_io::win32::CreateEventW(nullptr, 0, 0, nullptr);
#endif
		void *dq_mem{details::scheduler_os::aligned_numa_alloc(
			0u, sizeof(details::scheduler_impl::chase_lev_deque<4096u>) * total_slots, 128u)};
		void *wk_mem{details::scheduler_os::aligned_numa_alloc(
			0u, sizeof(worker_context) * total_slots, 128u)};
		if (dq_mem == nullptr || wk_mem == nullptr) [[unlikely]]
		{
			total_slots = 1u;
			started.store(true, ::std::memory_order_release);
			start_lock.store(false, ::std::memory_order_release);
			return;
		}
		deques = static_cast<details::scheduler_impl::chase_lev_deque<4096u> *>(dq_mem);
		workers = static_cast<worker_context *>(wk_mem);
		for (::std::size_t i{}; i != total_slots; ++i)
		{
			::new (static_cast<void *>(deques + i)) details::scheduler_impl::chase_lev_deque<4096u>();
			workers[i] = {this, i, {}};
		}
		::std::size_t launched{1u};
		for (::std::size_t i{1u}; i < total_slots; ++i)
		{
#if defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
			::std::uint_least32_t tid{};
			void *th{::fast_io::win32::CreateThread(nullptr, 0u, win32_worker_entry, __builtin_addressof(workers[i]), 0u, __builtin_addressof(tid))};
			if (th == nullptr)
			{
				break;
			}
			workers[i].thread_handle = th;
			++launched;
#else
			if (::pthread_create(__builtin_addressof(workers[i].thread_id), nullptr, posix_worker_entry, __builtin_addressof(workers[i])) != 0)
			{
				break;
			}
			++launched;
#endif
		}
		total_slots = launched;
		started.store(true, ::std::memory_order_release);
		start_lock.store(false, ::std::memory_order_release);
	}

	::std::atomic<bool> range_dispatch_mutex{false};

public:
	inline explicit native_work_stealing_pool(::std::size_t requested_threads = 0u) noexcept
		: topo(details::scheduler_os::cached_hardware_topology())
	{
		::std::size_t const hw{topo.logical_cpus != 0u ? topo.logical_cpus : 1u};
		::std::size_t const n{requested_threads != 0u ? requested_threads : hw};
		total_slots = n > max_workers ? max_workers : (n == 0u ? 1u : n);
	}

	inline native_work_stealing_pool(native_work_stealing_pool const &)
		FAST_IO_DELETED_REASON("native_work_stealing_pool manages OS worker threads and Chase-Lev deques");
	inline native_work_stealing_pool &operator=(native_work_stealing_pool const &)
		FAST_IO_DELETED_REASON("native_work_stealing_pool manages OS worker threads and Chase-Lev deques");

	inline ~native_work_stealing_pool()
	{
		if (started.load(::std::memory_order_acquire) && workers != nullptr)
		{
			stopping.store(true, ::std::memory_order_release);
			notify_all_workers();
			for (::std::size_t i{1u}; i < total_slots; ++i)
			{
#if defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
				if (workers[i].thread_handle != nullptr)
				{
					::fast_io::win32::WaitForSingleObject(workers[i].thread_handle, 0xFFFFFFFFu);
					::fast_io::win32::CloseHandle(workers[i].thread_handle);
				}
#else
				(void)::pthread_join(workers[i].thread_id, nullptr);
#endif
			}
			details::scheduler_os::aligned_numa_free(
				deques, sizeof(details::scheduler_impl::chase_lev_deque<4096u>) * total_slots, 128u);
			details::scheduler_os::aligned_numa_free(
				workers, sizeof(worker_context) * total_slots, 128u);
		}
#if defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
		if (wake_event != nullptr)
		{
			::fast_io::win32::CloseHandle(wake_event);
		}
#elif !(defined(__linux__) && defined(__NR_futex))
		::pthread_cond_destroy(__builtin_addressof(wake_cv));
		::pthread_mutex_destroy(__builtin_addressof(wake_mtx));
#endif
	}

	[[nodiscard]] inline cache_numa_topology_info const &topology() const noexcept
	{
		return topo;
	}

	[[nodiscard]] inline ::std::size_t concurrency() const noexcept
	{
		return total_slots;
	}

	[[nodiscard]] inline ::std::size_t current_worker_slot() const noexcept
	{
		return tls_owner == this ? tls_worker_slot : 0u;
	}

	inline void execute_range(
		::std::size_t first, ::std::size_t last, ::std::size_t grain,
		parallel_schedule_kind kind, parallel_range_leaf_fn fn, void *ctx) noexcept
	{
		if (first >= last)
		{
			return;
		}
		if (grain == 0u)
		{
			grain = 1u;
		}
		::std::size_t const span{last - first};
		// Nested parallelism or tiny grain runs inline with zero synchronization overhead!
		if (total_slots <= 1u || span <= grain || tls_owner == this)
		{
			fn(ctx, first, last, current_worker_slot());
			return;
		}
		ensure_started();
		if (total_slots <= 1u)
		{
			fn(ctx, first, last, 0u);
			return;
		}
		// If another caller thread is concurrently broadcasting a range on this pool, serialize range broadcast
		// or execute collaboratively without corrupting `current_range_job`.
		if (range_dispatch_mutex.exchange(true, ::std::memory_order_acquire))
		{
			fn(ctx, first, last, 0u);
			return;
		}

		::std::size_t const max_needed{(span + grain - 1u) / grain};
		// Cap participant count on small L1-scale jobs (`max_needed <= 32`) to 4 P-Cores to eliminate cache-line ping-pong!
		::std::size_t const smart_cap{
			max_needed <= 32u ? (max_needed < 4u ? max_needed : 4u)
							  : (max_needed < 128u ? (max_needed / 4u < 8u ? 8u : max_needed / 4u) : max_needed)};
		::std::size_t const P{smart_cap < total_slots ? smart_cap : total_slots};
		if (kind != parallel_schedule_kind::guided)
		{
			::std::size_t const grains_per{(max_needed + P - 1u) / P};
			::std::size_t const chunk_per{grains_per * grain};
			for (::std::size_t i{}; i != P; ++i)
			{
				::std::size_t const off{i * chunk_per};
				if (off < span)
				{
					::std::size_t const b{first + off};
					::std::size_t const rem{span - off};
					pool_shards[i].next_idx.store(b, ::std::memory_order_relaxed);
					pool_shards[i].end_idx = b + (rem < chunk_per ? rem : chunk_per);
				}
				else
				{
					pool_shards[i].next_idx.store(last, ::std::memory_order_relaxed);
					pool_shards[i].end_idx = last;
				}
			}
		}

		pool_range_job.fn = fn;
		pool_range_job.ctx = ctx;
		pool_range_job.first = first;
		pool_range_job.last = last;
		pool_range_job.grain = grain;
		pool_range_job.num_participants = P;
		pool_range_job.kind = kind;
		pool_range_job.guided_cursor.store(first, ::std::memory_order_relaxed);
		pool_range_job.completed_span.store(0u, ::std::memory_order_relaxed);
		pool_range_job.in_flight.store(0u, ::std::memory_order_relaxed);
		pool_range_job.shards = pool_shards;
		pool_range_job.closed.store(false, ::std::memory_order_release);

		range_job_epoch.fetch_add(1u, ::std::memory_order_seq_cst);
		notify_all_workers();

		details::scheduler_impl::execute_range_participant(pool_range_job, 0u);

		while (pool_range_job.completed_span.load(::std::memory_order_acquire) < span)
		{
			details::scheduler_impl::cpu_relax_pause();
		}
		pool_range_job.closed.store(true, ::std::memory_order_seq_cst);
		while (pool_range_job.in_flight.load(::std::memory_order_acquire) != 0u)
		{
			details::scheduler_impl::cpu_relax_pause();
		}
		range_dispatch_mutex.store(false, ::std::memory_order_release);
	}

	inline void enqueue_task_on_slot(::std::size_t target_slot, parallel_task_leaf_fn fn, void *ctx) noexcept
	{
		ensure_started();
		if (total_slots <= 1u || deques == nullptr)
		{
			fn(ctx, 0u);
			return;
		}
		::std::size_t const slot{(tls_owner == this) ? tls_worker_slot : (target_slot % total_slots)};
		if (deques[slot].push({fn, ctx}))
		{
			pending_tasks.fetch_add(1u, ::std::memory_order_release);
			notify_one_worker();
		}
		else
		{
			fn(ctx, current_worker_slot());
		}
	}

	inline void enqueue_task(parallel_task_leaf_fn fn, void *ctx) noexcept
	{
		::std::size_t const slot{
			(tls_owner == this)
				? tls_worker_slot
				: (1u + (rr_push_cursor.fetch_add(1u, ::std::memory_order_relaxed) %
						 (total_slots > 1u ? (total_slots - 1u) : 1u)))};
		enqueue_task_on_slot(slot, fn, ctx);
	}

	inline void help_one_pending_task() noexcept
	{
		(void)try_run_one_task(current_worker_slot());
	}

	/**
	 * @brief Fork-join helper for recursive divide-and-conquer (`parallel_sort` / `parallel_invoke`).
	 * @details Pushes `right_fn` onto the calling worker's Chase-Lev deque in O(1) wait-free instructions,
	 *          executes `left_fn` inline, and pops/steals until `right_fn` completes!
	 */
	template <typename LeftFn, typename RightFn>
	inline void fork_join_two(LeftFn &&left_fn, RightFn &&right_fn) noexcept
	{
		ensure_started();
		if (total_slots <= 1u || deques == nullptr)
		{
			left_fn();
			right_fn();
			return;
		}
		struct right_task_state
		{
			::std::remove_reference_t<RightFn> *fn_ptr{};
			::std::atomic<bool> done{false};
		};
		right_task_state st{__builtin_addressof(right_fn), false};
		::std::size_t const my_slot{current_worker_slot()};
		parallel_task_leaf_fn const leaf{
			[](void *raw, ::std::size_t) noexcept {
				auto *s{static_cast<right_task_state *>(raw)};
				(*s->fn_ptr)();
				s->done.store(true, ::std::memory_order_release);
			}};
		if (!deques[my_slot].push({leaf, __builtin_addressof(st)}))
		{
			left_fn();
			right_fn();
			return;
		}
		pending_tasks.fetch_add(1u, ::std::memory_order_release);
		notify_one_worker();

		left_fn();

		// Fast path: try popping our own right child directly before anyone stole it (LIFO cache locality!).
		while (!st.done.load(::std::memory_order_acquire))
		{
			if (!try_run_one_task(my_slot))
			{
				details::scheduler_impl::cpu_relax_pause();
			}
		}
	}
};

inline cache_numa_topology_info cache_numa_topology_define(native_work_stealing_pool const &p) noexcept
{
	return p.topology();
}

inline ::std::size_t scheduler_concurrency_define(native_work_stealing_pool const &p) noexcept
{
	return p.concurrency();
}

inline ::std::size_t scheduler_worker_index_define(native_work_stealing_pool const &p) noexcept
{
	return p.current_worker_slot();
}

inline void parallel_for_range_define(
	native_work_stealing_pool &p, ::std::size_t first, ::std::size_t last, ::std::size_t grain,
	parallel_schedule_kind kind, parallel_range_leaf_fn fn, void *ctx) noexcept
{
	p.execute_range(first, last, grain, kind, fn, ctx);
}

inline void schedule_task_define(native_work_stealing_pool &p, parallel_task_leaf_fn fn, void *ctx) noexcept
{
	p.enqueue_task(fn, ctx);
}

inline void schedule_task_on_node_define(
	native_work_stealing_pool &p, ::std::size_t numa_node, parallel_task_leaf_fn fn, void *ctx) noexcept
{
	::std::size_t const nodes{p.topology().numa_nodes != 0u ? p.topology().numa_nodes : 1u};
	::std::size_t const per_node{p.concurrency() / nodes};
	::std::size_t const base_slot{(numa_node % nodes) * (per_node != 0u ? per_node : 1u)};
	p.enqueue_task_on_slot(base_slot == 0u && p.concurrency() > 1u ? 1u : base_slot, fn, ctx);
}

using native_parallel_scheduler = native_work_stealing_pool;

inline native_parallel_scheduler &global_parallel_scheduler() noexcept
{
	static native_parallel_scheduler instance{};
	return instance;
}

#else

using native_work_stealing_pool = inline_serial_scheduler;
using native_parallel_scheduler = inline_serial_scheduler;

inline native_parallel_scheduler &global_parallel_scheduler() noexcept
{
	static native_parallel_scheduler instance{};
	return instance;
}

#endif

} // namespace fast_io
