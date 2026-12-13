#pragma once

namespace fast_io::async::details
{

struct darwin_tls_copy_buffer
{
	// Keep staging buffer L1D-resident (64 KiB <= Apple M4 128 KiB L1D & <= Darwin XNU 128 KiB MAXBSIZE UBC cluster)
	// so kernel `uiomove` `copyout` (`read`) warms L1D directly for `copyin` (`write`) without L1D eviction.
	static inline constexpr ::std::size_t cached_capacity{64u * 1024u};
	::std::byte *ptr{};
	bool in_use{};

	~darwin_tls_copy_buffer() noexcept
	{
		if (ptr != nullptr)
		{
			::fast_io::native_global_allocator::deallocate_n(ptr, cached_capacity);
		}
	}
};

/**
 * @brief Relays a pair of regular Darwin files through one ordinary POSIX copy request in a batch.
 * @details Retaining the file positions and an L1D-resident thread-local reusable 64 KiB staging buffer avoids
 * per-chunk coroutine/fcntl overhead, L1D thrashing, XNU `> MAXBSIZE` UBC cluster splits, and VM page faults.
 * Both borrowed descriptors remain live until publication of the committed count or native failure.
 */
class darwin_transfer_work : public work_request
{
	int input;
	int output;
	::std::size_t capacity{
		::fast_io::details::transmit_buffer_size_cache<1u> <= darwin_tls_copy_buffer::cached_capacity
			? ::fast_io::details::transmit_buffer_size_cache<1u>
			: darwin_tls_copy_buffer::cached_capacity};
	io_context *issuer{};
	transfer_completion result{};

	bool prepare() noexcept
	{
		struct ::stat source, sink;
		if (::fstat(input, &source) != 0 || !S_ISREG(source.st_mode) ||
			::fstat(output, &sink) != 0 || !S_ISREG(sink.st_mode) ||
			(source.st_dev == sink.st_dev && source.st_ino == sink.st_ino))
		{
			return false;
		}
		auto const input_flags{::fcntl(input, F_GETFL)};
		auto const output_flags{::fcntl(output, F_GETFL)};
		// Nonblocking descriptions keep their existing readiness and retry protocol.
		if (input_flags < 0 || output_flags < 0 || ((input_flags | output_flags) & O_NONBLOCK) != 0)
		{
			return false;
		}
		return true;
	}

	/** @brief Reads blocks, completes each short write and records only the bytes accepted by the output. */
	void copy() noexcept
	{
#if !defined(__SINGLE_THREAD__)
		static thread_local darwin_tls_copy_buffer tls_cache{};
#else
		static darwin_tls_copy_buffer tls_cache{};
#endif
		::std::byte *buf_ptr{};
		bool leased_tls{};
		::fast_io::details::local_operator_new_array_ptr<::std::byte> fallback_buffer;
		if (!tls_cache.in_use && capacity <= darwin_tls_copy_buffer::cached_capacity) [[likely]]
		{
			if (tls_cache.ptr == nullptr)
			{
				tls_cache.ptr = static_cast<::std::byte *>(
					::fast_io::native_global_allocator::allocate(darwin_tls_copy_buffer::cached_capacity));
			}
			tls_cache.in_use = true;
			leased_tls = true;
			buf_ptr = tls_cache.ptr;
		}
		else
		{
			fallback_buffer.ptr = ::fast_io::details::allocate_iobuf_space<::std::byte>(capacity);
			buf_ptr = fallback_buffer.ptr;
		}
		struct tls_lease_guard
		{
			bool *flag;
			~tls_lease_guard() noexcept
			{
				if (flag != nullptr)
				{
					*flag = false;
				}
			}
		} lease{leased_tls ? __builtin_addressof(tls_cache.in_use) : nullptr};

		::fast_io::uintfpos_transmit_reference_wrapper count{::fast_io::freestanding::addressof(result.progress.transmitted)};
		for (;;)
		{
			posix_request read{input, buf_ptr, capacity, false};
			read.perform();
			if (read.result <= 0)
			{
				if (read.result == 0)
				{
					result.complete = true;
				}
				else
				{
					result.error = {raise_posix_error, static_cast<unsigned>(-read.result)};
				}
				return;
			}
			auto remaining{static_cast<::std::size_t>(read.result)};
			for (auto *first{buf_ptr}; remaining != 0;)
			{
				posix_request write{output, first, remaining, true};
				write.perform();
				if (write.result <= 0)
				{
					result.error = {raise_posix_error, write.result == 0 ? static_cast<unsigned>(EIO)
																		 : static_cast<unsigned>(-write.result)};
					return;
				}
				auto const written{static_cast<::std::size_t>(write.result)};
				transmit_integer_add_define(count, written);
				first += written;
				remaining -= written;
			}
		}
	}

public:
	/** @brief Records two borrowed handles and defers all filesystem work until the first await. */
	darwin_transfer_work(int source, int sink) noexcept : input(source), output(sink)
	{
		execute = [](work_request &item) noexcept { static_cast<darwin_transfer_work &>(item).copy(); };
	}

	/** @brief Runs sole outermost transfers inline on the issuer and offers concurrent transfers to its worker pool. */
	bool await_ready() noexcept
	{
		issuer = platform_context();
		if (issuer == nullptr || current_loop == nullptr || !prepare())
		{
			return true;
		}
		if (current_loop->standalone_root && current_loop->ready.empty())
		{
			copy();
			return true;
		}
		return current_loop->root_count < 2u;
	}

	/** @brief Publishes the whole transfer as one worker item. A refused submission preserves the cursors. */
	bool await_suspend(::std::coroutine_handle<> handle) noexcept
	{
		continuation = handle;
		return issuer->submit(static_cast<work_request &>(*this));
	}

	/** @brief Gives the caller the committed prefix after the corresponding completion. */
	transfer_completion await_resume() const noexcept
	{
		return result;
	}
};

} // namespace fast_io::async::details

namespace fast_io
{

/** @brief Offers one buffered file request for two raw byte observers on Darwin. */
template <::std::integral InputChar, ::std::integral OutputChar>
	requires(sizeof(InputChar) == 1u && sizeof(OutputChar) == 1u)
inline auto async_transmit_until_eof_request_define(basic_posix_io_observer<InputChar> source,
													basic_posix_io_observer<OutputChar> sink) noexcept
{
	return ::fast_io::async::details::darwin_transfer_work{source.fd, sink.fd};
}

} // namespace fast_io
