#pragma once

namespace fast_io::async::details
{

/**
 * @brief Batched BSD/Darwin `kqueue` engine using an inline changelist + `EV_ONESHOT`.
 * @details Stages filter registrations in `pending_changes` (`0` syscalls on `push`),
 *          monitors `wake_fd` directly via `EVFILT_READ` (eliminating `::poll`), and
 *          uses `EV_ONESHOT` so completed knotes auto-retire in the kernel (`0` `EV_DELETE`
 *          syscalls), collapsing 3-4 syscalls/op into 1 `kevent` syscall per batch.
 */
class kqueue_wait
{
	static inline constexpr unsigned batch_capacity{256u};
	static inline constexpr unsigned bucket_count{256u};
	int fd{-1};
	int registered_wake_fd{-1};
	bool probed{};
	bool user_wake_armed{};
	unsigned nchanges{};
	unsigned interest_count{};
	posix_request *buckets[bucket_count]{};
	struct ::kevent pending_changes[batch_capacity]{};

	/** @brief Chooses the native kevent filter type, which differs between BSD implementations. */
	static constexpr auto filter(bool writing) noexcept
	{
		return writing ? EVFILT_WRITE : EVFILT_READ;
	}

	static constexpr unsigned bucket_index(int stream, bool writing) noexcept
	{
		return ((static_cast<unsigned>(stream) << 1u) | static_cast<unsigned>(writing)) & (bucket_count - 1u);
	}

	/** @brief Flushes the inline changelist when full before appending more knotes. */
	bool flush_changes() noexcept
	{
		if (nchanges == 0u)
		{
			return true;
		}
		int status;
		do
		{
			status = ::kevent(fd, pending_changes, static_cast<int>(nchanges), nullptr, 0, nullptr);
		} while (status == -1 && errno == EINTR);
		nchanges = 0u;
		return status == 0;
	}

	/** @brief Appends one unique filter registration in O(1) without scanning pending_changes. */
	bool append_oneshot(int stream, bool writing) noexcept
	{
		if (nchanges == batch_capacity && !flush_changes())
		{
			return false;
		}
		EV_SET(&pending_changes[nchanges++], static_cast<::std::uintptr_t>(stream), filter(writing),
			   EV_ADD | EV_ENABLE | EV_ONESHOT, 0, 0, 0);
		return true;
	}

public:
	kqueue_wait() noexcept = default;
	kqueue_wait(kqueue_wait const &) = delete;
	kqueue_wait &operator=(kqueue_wait const &) = delete;

	/** @brief Releases the private event queue when its issuer exits. */
	~kqueue_wait()
	{
		if (fd >= 0)
		{
			::close(fd);
		}
	}

	int descriptor() const noexcept
	{
		return fd;
	}

	/** @brief Probes the OS once so that an unavailable queue consistently selects the POSIX fallback. */
	bool available() noexcept
	{
		if (!probed)
		{
			probed = true;
			fd = ::kqueue();
			if (fd >= 0 && ::fcntl(fd, F_SETFD, FD_CLOEXEC) == -1)
			{
				::close(fd);
				fd = -1;
			}
		}
		return fd >= 0;
	}

	/** @brief Registers an edge-cleared `EVFILT_USER` knote once so workers can wake `kevent` without a pipe. */
	bool ensure_user_wake() noexcept
	{
#if defined(EVFILT_USER) && defined(NOTE_TRIGGER)
		if (!available())
		{
			return false;
		}
		if (!user_wake_armed)
		{
			struct ::kevent ev{};
			EV_SET(&ev, 0u, EVFILT_USER, EV_ADD | EV_ENABLE | EV_CLEAR, 0, 0, 0);
			int status;
			do
			{
				status = ::kevent(fd, &ev, 1, nullptr, 0, nullptr);
			} while (status == -1 && errno == EINTR);
			if (status != 0)
			{
				return false;
			}
			user_wake_armed = true;
		}
		return true;
#else
		return false;
#endif
	}

	/** @brief Stages a oneshot filter in O(1) after its first nonblocking operation returned would-block. */
	bool push(posix_request &request) noexcept
	{
		unsigned const b{bucket_index(request.fd, request.write)};
		bool already_armed{};
		for (auto const *cur{buckets[b]}; cur != nullptr; cur = cur->interest_next)
		{
			if (cur->fd == request.fd && cur->write == request.write)
			{
				already_armed = true;
				break;
			}
		}
		if (!already_armed && !append_oneshot(request.fd, request.write))
		{
			request.result = -errno;
			return false;
		}
		request.interest_next = buckets[b];
		buckets[b] = ::fast_io::freestanding::addressof(request);
		++interest_count;
		return true;
	}

	/** @brief Reports whether stream readiness can wake this issuer. */
	bool busy() const noexcept
	{
		return interest_count != 0u;
	}

	/** @brief Submits staged filter changes and collects completions in a single `kevent` syscall. */
	void wait(request_queue &ready, int wake_fd, bool block = true) noexcept
	{
		if (wake_fd >= 0 && wake_fd != registered_wake_fd)
		{
			if (nchanges == batch_capacity)
			{
				flush_changes();
			}
			EV_SET(&pending_changes[nchanges++], static_cast<::std::uintptr_t>(wake_fd),
				   EVFILT_READ, EV_ADD | EV_ENABLE, 0, 0, 0);
			registered_wake_fd = wake_fd;
		}
		struct ::kevent events[batch_capacity];
		int count;
		unsigned const submit_count{nchanges};
		nchanges = 0u;
		do
		{
			::timespec const zero{};
			count = ::kevent(fd, submit_count != 0u ? pending_changes : nullptr,
							 static_cast<int>(submit_count), events,
							 static_cast<int>(batch_capacity), block ? nullptr : &zero);
		} while (count < 0 && errno == EINTR);
		if (count < 0) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		for (int i{}; i != count; ++i)
		{
#if defined(EVFILT_USER)
			if (events[i].filter == EVFILT_USER)
			{
				continue;
			}
#endif
			auto const stream{static_cast<int>(events[i].ident)};
			bool const writing{events[i].filter == EVFILT_WRITE};
			if (stream == registered_wake_fd && !writing)
			{
				continue;
			}
			unsigned const b{bucket_index(stream, writing)};
			if ((events[i].flags & EV_ERROR) != 0) [[unlikely]]
			{
				int const err_code{static_cast<int>(events[i].data)};
				auto **link{&buckets[b]};
				while (auto *request = *link)
				{
					if (request->fd == stream && request->write == writing)
					{
						request->result = -err_code;
						*link = request->interest_next;
						--interest_count;
						ready.push(*request);
						continue;
					}
					link = &request->interest_next;
				}
				continue;
			}
			bool still_waiting{};
			auto **link{&buckets[b]};
			while (auto *request = *link)
			{
				if (request->fd == stream && request->write == writing)
				{
					request->perform();
					if (request->result != -EAGAIN && request->result != -EWOULDBLOCK)
					{
						*link = request->interest_next;
						--interest_count;
						ready.push(*request);
						continue;
					}
					still_waiting = true;
				}
				link = &request->interest_next;
			}
			if (still_waiting)
			{
				// `EV_ONESHOT` consumed the knote on trigger; re-arm only if EAGAIN recurred or a sibling remains.
				append_oneshot(stream, writing);
			}
		}
	}

	/** @brief Flushes pending changes with an optional wait for the ring concept protocol. */
	void enter_ring(bool block) noexcept
	{
		if (block || nchanges != 0u)
		{
			flush_changes();
		}
	}
};

inline bool ring_available_define(kqueue_wait &kq) noexcept
{
	return kq.available();
}

inline bool ring_busy_define(kqueue_wait const &kq) noexcept
{
	return kq.busy();
}

inline bool ring_stage_define(kqueue_wait &kq, posix_request &req) noexcept
{
	return kq.available() && kq.push(req);
}

inline void ring_enter_define(kqueue_wait &kq, bool wait) noexcept
{
	kq.enter_ring(wait);
}

static_assert(::fast_io::async::submission_completion_ring<kqueue_wait, posix_request>);

} // namespace fast_io::async::details
