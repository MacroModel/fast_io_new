#pragma once

namespace fast_io::async
{

namespace details
{

template <typename Obs>
inline void activate_random_scheduler() noexcept
{
	if constexpr (requires { async_scheduler_define(::fast_io::io_type<::std::remove_cvref_t<Obs>>)(); })
	{
		async_scheduler_define(::fast_io::io_type<::std::remove_cvref_t<Obs>>)();
	}
}

template <typename Fn>
struct immediate_random_awaiter
{
	Fn fn;

	static constexpr bool is_batchable_random_awaiter{true};

	constexpr void prepare_batch_scheduler() const noexcept
	{
	}

	constexpr bool start_in_batch() noexcept
	{
		return false;
	}

	constexpr bool await_ready() const noexcept
	{
		return true;
	}

	constexpr void await_suspend(::std::coroutine_handle<>) const noexcept
	{
	}

	constexpr decltype(auto) await_resume() FAST_IO_ASYNC_THROWS
	{
		return fn();
	}
};

template <typename Obs, bool IsWrite>
struct native_random_io_awaiter
{
	using ptr_type = ::std::conditional_t<IsWrite, ::std::byte const *, ::std::byte *>;
	using inner_type = ::std::conditional_t<
		IsWrite,
		decltype(async_pwrite_some_define(::std::declval<Obs &>(), static_cast<::std::byte const *>(nullptr),
										  ::std::size_t{}, ::fast_io::intfpos_t{})),
		decltype(async_pread_some_define(::std::declval<Obs &>(), static_cast<::std::byte *>(nullptr),
										 ::std::size_t{}, ::fast_io::intfpos_t{}))>;

	static constexpr bool is_batchable_random_awaiter{true};

	Obs obs;
	ptr_type ptr;
	::std::size_t count;
	::fast_io::intfpos_t offset;
	inner_type inner;

	constexpr native_random_io_awaiter(Obs o, ptr_type p, ::std::size_t n, ::fast_io::intfpos_t off) noexcept
		: obs(o),
		  ptr(p),
		  count(n),
		  offset(off),
		  inner([&]() noexcept {
			  if constexpr (IsWrite)
			  {
				  return async_pwrite_some_define(o, p, n, off);
			  }
			  else
			  {
				  return async_pread_some_define(o, p, n, off);
			  }
		  }())
	{
	}

	void prepare_batch_scheduler() const noexcept
	{
		activate_random_scheduler<Obs>();
	}

	bool start_in_batch() noexcept
	{
		if (count == 0u)
		{
			return false;
		}
		return inner.await_suspend(::std::noop_coroutine());
	}

	constexpr bool await_ready() const noexcept
	{
		return count == 0u;
	}

	template <typename Promise>
	bool await_suspend(::std::coroutine_handle<Promise> handle) noexcept
	{
		activate_random_scheduler<Obs>();
		return inner.await_suspend(handle);
	}

	void await_resume() FAST_IO_ASYNC_THROWS
	{
		if (count == 0u)
		{
			return;
		}
		auto const done{inner.await_resume()};
		if (done.error.raise != nullptr) [[unlikely]]
		{
			done.error.raise(done.error.code);
		}
		if constexpr (!IsWrite)
		{
			if (done.transferred == 0u) [[unlikely]]
			{
#if defined(__HERBCEPTIONS__)
				throw throws ::std::errc::io_error;
#else
				::fast_io::throw_parse_code(::fast_io::parse_code::end_of_file);
#endif
			}
		}
		if (done.transferred < count) [[unlikely]]
		{
			auto const rem{count - done.transferred};
			auto const next_off{static_cast<::std::size_t>(::fast_io::fposoffadd_nonegative(offset, done.transferred))};
			if constexpr (IsWrite)
			{
				::fast_io::operations::random_write_at(obs, next_off, ptr + done.transferred, rem);
			}
			else
			{
				::fast_io::operations::random_read_at(obs, next_off, ptr + done.transferred, rem);
			}
		}
	}
};

template <typename T>
concept batchable_random_awaiter = requires(T &op) {
	requires T::is_batchable_random_awaiter;
	{ op.prepare_batch_scheduler() } noexcept;
	{ op.start_in_batch() } noexcept -> ::std::same_as<bool>;
	op.await_resume();
};

} // namespace details

/**
 * @brief Zero-allocation asynchronous random-access read (`0` heap allocations on both `random_input_view` and OS rings).
 */
template <typename Src>
	requires(::fast_io::random_input_view<Src> || ::fast_io::positioned_byte_input_device<Src>)
inline constexpr auto random_read_at(Src &&src, ::std::size_t offset, void *dst, ::std::size_t count) noexcept
{
	if constexpr (::fast_io::random_input_view<Src>)
	{
		auto const sub{::fast_io::operations::random_subview(src, offset, count)};
		auto fn = [sub, dst, count]() noexcept {
			if (count != 0u)
			{
				::fast_io::details::non_overlapped_copy_n(sub.ptr, count, static_cast<::std::byte *>(dst));
			}
		};
		return details::immediate_random_awaiter<decltype(fn)>{fn};
	}
	else
	{
		auto inref{::fast_io::operations::input_stream_ref(src)};
		using obs_t = ::std::remove_cvref_t<decltype(inref)>;
		if constexpr (native_positioned_input<obs_t>)
		{
			return details::native_random_io_awaiter<obs_t, false>{
				inref, static_cast<::std::byte *>(dst), count, static_cast<::fast_io::intfpos_t>(offset)};
		}
		else
		{
			auto fn = [inref, offset, dst, count]() FAST_IO_ASYNC_THROWS {
				::fast_io::operations::random_read_at(inref, offset, dst, count);
			};
			return details::immediate_random_awaiter<decltype(fn)>{fn};
		}
	}
}

/**
 * @brief Zero-allocation asynchronous random-access write (`0` heap allocations on both `random_output_arena` and OS rings).
 */
template <typename Dst>
	requires(::fast_io::random_output_arena<Dst> || ::fast_io::positioned_byte_output_device<Dst>)
inline constexpr auto random_write_at(Dst &&dst, ::std::size_t offset, void const *src, ::std::size_t count) noexcept
{
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		auto const sub{::fast_io::operations::random_subarena(dst, offset, count)};
		auto fn = [sub, src, count]() noexcept {
			if (count != 0u)
			{
				::fast_io::details::non_overlapped_copy_n(static_cast<::std::byte const *>(src), count, sub.ptr);
			}
		};
		return details::immediate_random_awaiter<decltype(fn)>{fn};
	}
	else
	{
		auto outref{::fast_io::operations::output_stream_ref(dst)};
		using obs_t = ::std::remove_cvref_t<decltype(outref)>;
		if constexpr (native_positioned_output<obs_t>)
		{
			return details::native_random_io_awaiter<obs_t, true>{
				outref, static_cast<::std::byte const *>(src), count, static_cast<::fast_io::intfpos_t>(offset)};
		}
		else
		{
			auto fn = [outref, offset, src, count]() FAST_IO_ASYNC_THROWS {
				::fast_io::operations::random_write_at(outref, offset, src, count);
			};
			return details::immediate_random_awaiter<decltype(fn)>{fn};
		}
	}
}

/**
 * @brief Asynchronous random-access scatter write (`IORING_OP_WRITEV` or Theorem-11 coalesced `IoRing` `pwrite`).
 */
template <typename Dst>
	requires(::fast_io::random_output_arena<Dst> || ::fast_io::positioned_byte_output_device<Dst>)
inline task<void> random_scatter_write_at(
	Dst &&dst, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters, ::std::size_t n) FAST_IO_ASYNC_THROWS
{
	if (n == 0u)
	{
		co_return;
	}
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		::fast_io::operations::random_scatter_write_at(dst, offset, scatters, n);
		co_return;
	}
	else
	{
		auto outref{::fast_io::operations::output_stream_ref(dst)};
		using obs_t = ::std::remove_cvref_t<decltype(outref)>;
		if constexpr (native_positioned_output<obs_t>)
		{
			details::activate_random_scheduler<obs_t>();
			::std::size_t total{};
			if (::fast_io::details::scatter_try_sum_under_limit(scatters, n, 4096u, total))
			{
				if (total == 0u)
				{
					co_return;
				}
				alignas(64)::std::byte stack_buf[4096u];
				::fast_io::details::scatter_copy_nonempty_to_bytes(scatters, n, stack_buf);
				co_await ::fast_io::async::random_write_at(outref, offset, stack_buf, total);
				co_return;
			}
			if constexpr (native_scatter_positioned_output<obs_t>)
			{
				::fast_io::intfpos_t pos{static_cast<::fast_io::intfpos_t>(offset)};
				while (n != 0u)
				{
					unsigned const batch_n{n > 1024u ? 1024u : static_cast<unsigned>(n)};
					auto const done{co_await async_scatter_pwrite_some_define(outref, scatters, batch_n, pos)};
					if (done.error.raise != nullptr) [[unlikely]]
					{
						done.error.raise(done.error.code);
					}
					auto const st{::fast_io::scatter_size_to_status(done.transferred, scatters, batch_n)};
					pos = ::fast_io::fposoffadd_nonegative(pos, done.transferred);
					::std::size_t adv{st.position};
					if (st.position_in_scatter != 0u)
					{
						auto const &part{scatters[adv]};
						auto const *pbase{static_cast<::std::byte const *>(part.base) + st.position_in_scatter};
						::std::size_t const rem_part{part.len - st.position_in_scatter};
						co_await ::fast_io::async::random_write_at(outref, static_cast<::std::size_t>(pos), pbase, rem_part);
						pos = ::fast_io::fposoffadd_nonegative(pos, rem_part);
						++adv;
					}
					scatters += adv;
					n -= adv;
				}
				co_return;
			}
			else
			{
				::std::size_t pos{offset};
				for (::std::size_t i{}; i != n; ++i)
				{
					if (scatters[i].len != 0u)
					{
						co_await ::fast_io::async::random_write_at(outref, pos, scatters[i].base, scatters[i].len);
						pos += scatters[i].len;
					}
				}
				co_return;
			}
		}
		else
		{
			::fast_io::operations::random_scatter_write_at(dst, offset, scatters, n);
			co_return;
		}
	}
}

template <::std::integral Char = char, typename Dst, typename... Args>
	requires(::fast_io::random_output_arena<Dst> || ::fast_io::positioned_byte_output_device<Dst>)
inline task<::std::size_t> random_print_at(Dst &&dst, ::std::size_t byte_offset, Args &&...args) FAST_IO_ASYNC_THROWS
{
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		co_return ::fast_io::operations::random_print_at<Char>(dst, byte_offset, ::std::forward<Args>(args)...);
	}
	else
	{
		alignas(64) Char stack_chars[4096u / sizeof(Char) == 0u ? 1u : 4096u / sizeof(Char)];
		::fast_io::basic_obuffer_view<Char> view{stack_chars, stack_chars + (sizeof(stack_chars) / sizeof(Char))};
		::fast_io::operations::print_freestanding<false>(view, ::std::forward<Args>(args)...);
		::std::size_t const written_bytes{view.size() * sizeof(Char)};
		co_await ::fast_io::async::random_write_at(dst, byte_offset, view.data(), written_bytes);
		co_return byte_offset + written_bytes;
	}
}

/**
 * @brief Schedules a batch of asynchronous operations concurrently on the active ring/issuer and consumes all results.
 * @details When every operand satisfies `details::batchable_random_awaiter`, stages all requests directly onto the
 * thread-local `submission_completion_ring` on the caller stack (`0` heap allocations, `0` coroutine frame resumes).
 */
template <typename... Jobs>
inline void wait_all(Jobs &&...jobs) FAST_IO_ASYNC_THROWS
{
	if constexpr (sizeof...(Jobs) == 0u)
	{
		return;
	}
	else if constexpr ((details::batchable_random_awaiter<::std::remove_cvref_t<Jobs>> && ...))
	{
		auto run_batch = [](auto &...ops) FAST_IO_ASYNC_THROWS {
			details::scheduler loop{};
			loop.root_count = sizeof...(Jobs);
			details::scheduler_scope scope{loop};
			(ops.prepare_batch_scheduler(), ...);
			::std::size_t pending{};
			((ops.start_in_batch() ? (++pending, 0) : 0), ...);
			while (pending != 0u)
			{
				if (loop.step != nullptr) [[likely]]
				{
					loop.step(loop.context, loop.ready);
				}
				while (!loop.ready.empty())
				{
					(void)loop.ready.pop();
					--pending;
				}
			}
			(ops.await_resume(), ...);
		};
		run_batch(jobs...);
	}
	else
	{
		auto run_lvalues = [](auto &...ljobs) FAST_IO_ASYNC_THROWS {
			details::run(ljobs...);
			(void(ljobs.get()), ...);
		};
		run_lvalues(jobs...);
	}
}

} // namespace fast_io::async
