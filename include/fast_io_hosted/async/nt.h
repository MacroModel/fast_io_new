#pragma once

namespace fast_io::async::details
{

/** @brief Raises an NT completion status through the selected C++ error channel. */
[[noreturn]] inline void raise_nt_status(::std::uint_least32_t status) FAST_IO_ASYNC_THROWS
{
#if defined(__HERBCEPTIONS__)
	throw throws static_cast<::std::nt_errc>(status);
#else
	::fast_io::throw_nt_error(status);
#endif
}

/** @brief Reports whether the current handle has a known implicit, synchronous file position. */
inline bool query_nt_synchronous_mode(void *stream, bool &synchronous) noexcept
{
	using namespace ::fast_io::win32::nt;
	io_status_block info{};
	::std::uint_least32_t mode{};
	auto const result{NtQueryInformationFile(stream, &info, &mode, sizeof(mode), file_information_class::FileModeInformation)};
	synchronous = result == 0 && (mode & 0x30u) != 0;
	return result == 0;
}

/** @brief Classifies the stable completion mode of one live file object. */
enum class nt_open_mode : unsigned char
{
	unqueried,
	opaque,
	synchronous,
	overlapped
};

/** @brief Tests the file object's synchronous category without acting on a query failure. */
inline nt_open_mode classify_nt_open_mode(void *file) noexcept
{
	bool synchronous;
	if (!query_nt_synchronous_mode(file, synchronous))
		return nt_open_mode::opaque;
	return synchronous ? nt_open_mode::synchronous : nt_open_mode::overlapped;
}

/**
 * @brief Holds the event and IO_STATUS_BLOCK of a sequential native NT operation.
 * @details A private event distinguishes this request from other activity on the same handle. The public stream
 * cursor is preserved by passing the same implicit file offset as the synchronous NT stream CPO.
 */
struct nt_request : work_request
{
	void *stream;
	void const *buffer;
	::std::uint_least32_t size;
	bool write;
	::fast_io::win32::nt::io_status_block block{};
	void *event{};
	::std::uint_least32_t status{};
	nt_open_mode mode;

	/** @brief Records a stable range and caps each native submission to an ULONG byte count. */
	constexpr nt_request(void *handle, void const *first, ::std::size_t length, bool output,
						 nt_open_mode known_mode = nt_open_mode::unqueried) noexcept
		: stream(handle), buffer(first), size(static_cast<::std::uint_least32_t>(
											 length > UINT32_MAX ? UINT32_MAX : length)),
		  write(output), mode(known_mode)
	{
		execute = [](work_request &item) noexcept { static_cast<nt_request &>(item).perform_blocking(); };
	}

	nt_request(nt_request const &) = delete;

	/** @brief Closes the private event after the issuer has observed completion. */
	~nt_request()
	{
		if (event != nullptr)
		{
			::fast_io::win32::nt::NtClose(event);
		}
	}

	/**
	 * @brief Issues native I/O with an idle issuer event or creates a private event when needed.
	 * @details A synchronization event is consumed by the request's only waiter. The status block
	 * and buffer stay with the request until that wait succeeds or the I/O completes inline.
	 */
	void issue(void *idle_event = nullptr) noexcept
	{
		using namespace ::fast_io::win32::nt;
		if (mode != nt_open_mode::synchronous)
		{
			event = idle_event;
			if (event == nullptr)
			{
				status = NtCreateEvent(&event, 0x100002u, nullptr, event_type::SynchronizationEvent, 0);
				if (status != 0) [[unlikely]]
				{
					return;
				}
			}
		}
		// A pending submission may leave the status block untouched until the kernel finishes.
		block.Status = 0x103u;
		status = write ? NtWriteFile(stream, event, nullptr, nullptr, &block, buffer, size, nullptr, nullptr)
					   : NtReadFile(stream, event, nullptr, nullptr, &block, const_cast<void *>(buffer), size, nullptr, nullptr);
	}

	/** @brief Completes an operation issued on a synchronous or otherwise opaque handle. */
	void perform_blocking() noexcept
	{
		issue();
		if (status == 0x103u)
		{
			// Native synchronous opens carry SYNCHRONIZE. Opaque handles retain a private event.
			auto const waited{::fast_io::win32::nt::NtWaitForSingleObject(event == nullptr ? stream : event, 0, nullptr)};
			if (waited != 0) [[unlikely]]
			{
				::fast_io::fast_terminate();
			}
			status = block.Status;
		}
	}

	/** @brief Checks the immutable open mode before issuing potentially blocking I/O on the loop. */
	bool asynchronous_handle() noexcept
	{
		if (mode == nt_open_mode::unqueried)
			mode = classify_nt_open_mode(stream);
		return mode == nt_open_mode::overlapped;
	}

	/** @brief Supplies a scheduling hint even before the kernel signals the request event. */
	bool may_have_completed() const noexcept
	{
		// The event wait still arbitrates completion and ownership. Read only the native status word here.
		return *static_cast<::std::uint_least32_t const volatile *>(&block.Status) != 0x103u;
	}
};

/** @brief Uses Winsock's overlapped protocol on a borrowed socket without taking its completion port. */
struct nt_socket_request : work_request
{
	using u32 = ::std::uint_least32_t;
	static constexpr u32 pending{997u}; // WSA_IO_PENDING
	::std::size_t socket;
	::fast_io::win32::wsabuf buffer;
	bool write;
	nt_open_mode mode;
	::fast_io::win32::overlapped operation{};
	void *event{};
	u32 bytes{}, flags{}, error{};

	nt_socket_request(::std::size_t handle, void const *data, ::std::size_t size, bool output,
		nt_open_mode known = nt_open_mode::unqueried) noexcept
		: socket(handle), buffer{static_cast<u32>(size > UINT32_MAX ? UINT32_MAX : size),
			const_cast<char *>(static_cast<char const *>(data))}, write(output), mode(known)
	{
		execute = [](work_request &work) noexcept { static_cast<nt_socket_request &>(work).perform_blocking(); };
	}

	nt_socket_request(nt_socket_request const &) = delete;

	~nt_socket_request()
	{
		if (event != nullptr)
		{
			::fast_io::win32::nt::NtClose(event);
		}
	}

	bool asynchronous_handle() noexcept
	{
		if (mode == nt_open_mode::unqueried)
		{
			mode = classify_nt_open_mode(reinterpret_cast<void *>(socket));
		}
		return mode == nt_open_mode::overlapped;
	}

	void issue_io(::fast_io::win32::overlapped *over) noexcept
	{
		using namespace ::fast_io::win32;
		auto const result{write ? WSASend(socket, &buffer, 1u, &bytes, 0u, over, nullptr)
			: WSARecv(socket, &buffer, 1u, &bytes, &flags, over, nullptr)};
		if (result != 0)
		{
			error = static_cast<u32>(WSAGetLastError());
		}
	}

	bool issue(void *idle) noexcept
	{
		using namespace ::fast_io::win32::nt;
		event = idle;
		if (event == nullptr)
		{
			auto const status{NtCreateEvent(&event, 0x100002u, nullptr, event_type::SynchronizationEvent, 0)};
			if (status != 0u) [[unlikely]]
			{
				error = rtl_nt_status_to_dos_error(status);
				return false;
			}
		}
		// The low bit keeps the operation out of any IOCP already associated with the socket.
		operation.hEvent = reinterpret_cast<void *>(reinterpret_cast<::std::uintptr_t>(event) | 1u);
		issue_io(&operation);
		return error == pending;
	}

	void finish() noexcept
	{
		using namespace ::fast_io::win32;
		error = WSAGetOverlappedResult(socket, &operation, &bytes, 0, &flags) != 0
			? 0u : static_cast<u32>(WSAGetLastError());
	}

	void perform_blocking() noexcept
	{
		if (asynchronous_handle())
		{
			if (issue(nullptr))
			{
				if (::fast_io::win32::nt::NtWaitForSingleObject(event, 0, nullptr) != 0u) [[unlikely]]
				{
					::fast_io::fast_terminate();
				}
				finish();
			}
		}
		else
		{
			issue_io(nullptr);
		}
	}
};

/** @brief Adds native asynchronous file requests to the Windows wait set. */
class nt_wait : public windows_wait
{
	void (*finish_socket)(nt_socket_request &) noexcept{};

public:
	using windows_wait::push;

	/** @brief Reclaims consumed synchronization events before resuming their requests. */
	void wait(request_queue &ready, bool block = true) noexcept
	{
		wait_with(ready, block, [this](work_request &work) noexcept {
			if (work.wait_source == work_request::wait_kind::socket_event)
			{
				auto &request{static_cast<nt_socket_request &>(work)};
				finish_socket(request);
				recycle_event(::std::exchange(request.event, nullptr));
			}
			else if (work.wait_source == work_request::wait_kind::callback_event)
			{
				work.execute(work);
			}
			else
			{
				recycle_event(::std::exchange(static_cast<nt_request &>(work).event, nullptr));
			}
		}, [](work_request const &work) noexcept {
			return work.wait_source == work_request::wait_kind::io_event && static_cast<nt_request const &>(work).may_have_completed();
		});
	}

	/** @brief Watches an operation-owned event whose issuer callback retires its completion. */
	void push_callback_event(work_request &request, void *event) noexcept
	{
		request.wait_handle = event;
		request.wait_source = work_request::wait_kind::callback_event;
		add(request);
	}

	/**
	 * @brief Submits a native request while retaining its sequential file-position contract.
	 * @details A recognized synchronous handle can complete inline during an isolated outermost wait.
	 * A batch or application-supplied pump retains the worker path for blocking requests. An overlapped
	 * handle still owns a private event until the kernel has completed the request.
	 */
	bool push(nt_request &request, [[maybe_unused]] bool isolated) noexcept
	{
		if (request.asynchronous_handle())
		{
			request.issue(take_event());
			if (request.status != 0x103u)
			{
				// Inline completion did not consume the signal through a wait.
				if (request.event != nullptr &&
					::fast_io::win32::nt::NtResetEvent(request.event, nullptr) == 0)
				{
					recycle_event(::std::exchange(request.event, nullptr));
				}
				return false;
			}
			// The awaiter owns this event. The wait set borrows it through completion.
			request.wait_handle = request.event;
			add(request);
			return true;
		}
#if !defined(__SINGLE_THREAD__)
		if (!(isolated && request.mode == nt_open_mode::synchronous) && push(static_cast<work_request &>(request)))
		{
			return true;
		}
#endif
		request.perform_blocking();
		return false;
	}

	bool push(nt_socket_request &request, [[maybe_unused]] bool isolated) noexcept
	{
		if (request.asynchronous_handle())
		{
			if (request.issue(take_event()))
			{
				finish_socket = [](nt_socket_request &socket) noexcept { socket.finish(); };
				request.wait_source = work_request::wait_kind::socket_event;
				request.wait_handle = request.event;
				add(request);
				return true;
			}
			if (request.event != nullptr && ::fast_io::win32::nt::NtResetEvent(request.event, nullptr) == 0u)
			{
				recycle_event(::std::exchange(request.event, nullptr));
			}
			return false;
		}
#if !defined(__SINGLE_THREAD__)
		if (!isolated && push(static_cast<work_request &>(request)))
		{
			return true;
		}
#endif
		request.perform_blocking();
		return false;
	}
};

} // namespace fast_io::async::details
