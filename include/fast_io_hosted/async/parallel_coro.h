#pragma once

/*
 * ============================================================================
 * COROUTINE TASK SCHEDULING (`fast_io::parallel`) & QUADRANT (1, 1) ASYNC × PARALLEL `fast_io::io`
 * ============================================================================
 *
 * Orthogonality of Execution Dimensions:
 *   - `mnp::async(x)` governs caller non-occupation (returns coroutine/awaitable without blocking the
 *     `SINGLE_ISSUER` I/O ring or caller coroutine).
 *   - `mnp::parallel*(x)` governs multi-threaded work-stealing / static / affinity / NUMA partitioning.
 *   - When BOTH `mnp::async` and `mnp::parallel*` intents are present (`has_async_intent && has_parallel_intent`),
 *     `fast_io::io` dispatches here (`Quadrant (1, 1)`), offloading multi-threaded execution via
 *     `parallel_compute(...)` and coupling seamlessly with `io_uring` / `IoRing` / `IOCP` / `kqueue`!
 */

namespace fast_io::async
{

namespace details
{

inline void resume_coroutine_task_leaf(void *raw_addr, ::std::size_t) noexcept
{
	::std::coroutine_handle<>::from_address(raw_addr).resume();
}

template <::fast_io::work_stealing_scheduler S>
struct schedule_on_awaiter
{
	S *sched{};
	::std::size_t target_node{static_cast<::std::size_t>(-1)};

	constexpr bool await_ready() const noexcept
	{
		return sched == nullptr || ::fast_io::operations::scheduler_is_single_threaded(*sched);
	}

	void await_suspend(::std::coroutine_handle<> handle) noexcept
	{
		if (target_node == static_cast<::std::size_t>(-1))
		{
			::fast_io::operations::schedule_task(*sched, resume_coroutine_task_leaf, handle.address());
		}
		else
		{
			::fast_io::operations::schedule_task_on_node(*sched, target_node, resume_coroutine_task_leaf, handle.address());
		}
	}

	constexpr void await_resume() const noexcept
	{
	}
};

template <typename ComputeFn>
struct issuer_safe_parallel_awaiter : work_request
{
	ComputeFn compute;
	bool skip_suspend{};

	explicit issuer_safe_parallel_awaiter(ComputeFn &&fn, bool run_inline_immediately = false) noexcept
		: compute(::std::move(fn)), skip_suspend(run_inline_immediately)
	{
		this->execute = [](work_request &req) noexcept {
			static_cast<issuer_safe_parallel_awaiter &>(req).compute();
		};
	}

	constexpr bool await_ready() const noexcept
	{
		return skip_suspend;
	}

	bool await_suspend(::std::coroutine_handle<> handle) noexcept
	{
#if defined(FAST_IO_ASYNC_POSIX) || defined(FAST_IO_ASYNC_NT) || defined(FAST_IO_ASYNC_WIN9X)
		enable_platform();
#endif
		this->continuation = handle;
		if (current_loop != nullptr &&
			current_loop->standalone_root != handle &&
			current_loop->submit_work != nullptr)
		{
			if (current_loop->submit_work(current_loop->context, *this))
			{
				return true;
			}
		}
		compute();
		return false;
	}

	void await_resume() noexcept
	{
		if (skip_suspend)
		{
			compute();
		}
	}
};

} // namespace details

/**
 * @brief Executes a multi-threaded work-stealing job asynchronously while keeping the `SINGLE_ISSUER` I/O ring responsive.
 */
template <typename ComputeFn>
[[nodiscard]] inline details::issuer_safe_parallel_awaiter<::std::remove_cvref_t<ComputeFn>>
parallel_compute(ComputeFn &&fn, bool force_inline = false) noexcept
{
	return details::issuer_safe_parallel_awaiter<::std::remove_cvref_t<ComputeFn>>{::std::forward<ComputeFn>(fn), force_inline};
}

} // namespace fast_io::async

namespace fast_io::parallel
{

/**
 * @brief Transfers execution of the current C++20 coroutine onto a `work_stealing_scheduler` Chase-Lev deque.
 */
template <::fast_io::work_stealing_scheduler S>
[[nodiscard]] inline constexpr ::fast_io::async::details::schedule_on_awaiter<S> schedule_on(S &sched) noexcept
{
	return {__builtin_addressof(sched), static_cast<::std::size_t>(-1)};
}

[[nodiscard]] inline ::fast_io::async::details::schedule_on_awaiter<::fast_io::native_work_stealing_pool>
schedule_on() noexcept
{
	return schedule_on(::fast_io::global_parallel_scheduler());
}

/**
 * @brief Transfers execution of the current C++20 coroutine onto a worker bound to `numa_node`.
 */
template <::fast_io::work_stealing_scheduler S>
[[nodiscard]] inline constexpr ::fast_io::async::details::schedule_on_awaiter<S>
schedule_on_node(S &sched, ::std::size_t numa_node) noexcept
{
	return {__builtin_addressof(sched), numa_node};
}

/**
 * @brief Bulk-resumes `count` suspended `std::coroutine_handle<>` continuations across `sched`!
 */
template <::fast_io::work_stealing_scheduler S>
inline void schedule_coroutines_batch(S &sched, ::std::coroutine_handle<> const *handles, ::std::size_t count) noexcept
{
	if (count == 0u)
	{
		return;
	}
	static constexpr ::std::size_t stack_batch{512u};
	void *addrs[stack_batch];
	for (::std::size_t base{}; base < count; base += stack_batch)
	{
		::std::size_t const chunk{(count - base < stack_batch) ? (count - base) : stack_batch};
		for (::std::size_t i{}; i != chunk; ++i)
		{
			addrs[i] = handles[base + i].address();
		}
		::fast_io::operations::schedule_coroutine_batch(
			sched, ::fast_io::async::details::resume_coroutine_task_leaf, addrs, chunk);
	}
}

} // namespace fast_io::parallel

namespace fast_io
{

namespace details::parallel_async_io_kernels
{

template <bool Line, ::std::integral DefaultChar = char, ::fast_io::parallel_scheduler S, typename RawOut, typename... RawArgs>
inline auto run_async_parallel_print_impl(
	S &sched, RawOut raw_out, ::fast_io::parallel_io_options opts, RawArgs... raw_args)
	-> ::fast_io::async::task<decltype(::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
		sched, ::std::move(raw_out), opts, ::std::move(raw_args)...))> FAST_IO_ASYNC_THROWS
{
	using ret_t = decltype(::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
		sched, ::std::move(raw_out), opts, ::std::move(raw_args)...));
	bool const inline_fast{::fast_io::operations::scheduler_is_single_threaded(sched)};
	if constexpr (::std::is_void_v<ret_t>)
	{
#if defined(__cpp_exceptions)
		::std::exception_ptr ep{};
#endif
		co_await ::fast_io::async::parallel_compute(
			[&]() noexcept {
#if defined(__cpp_exceptions)
				try
				{
					::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
						sched, ::std::move(raw_out), opts, ::std::move(raw_args)...);
				}
				catch (...)
				{
					ep = ::std::current_exception();
				}
#else
				::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
					sched, ::std::move(raw_out), opts, ::std::move(raw_args)...);
#endif
			},
			inline_fast);
#if defined(__cpp_exceptions)
		if (ep)
		{
			::std::rethrow_exception(ep);
		}
#endif
		co_return;
	}
	else
	{
		ret_t result{};
#if defined(__cpp_exceptions)
		::std::exception_ptr ep{};
#endif
		co_await ::fast_io::async::parallel_compute(
			[&]() noexcept {
#if defined(__cpp_exceptions)
				try
				{
					result = ::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
						sched, ::std::move(raw_out), opts, ::std::move(raw_args)...);
				}
				catch (...)
				{
					ep = ::std::current_exception();
				}
#else
				result = ::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
					sched, ::std::move(raw_out), opts, ::std::move(raw_args)...);
#endif
			},
			inline_fast);
#if defined(__cpp_exceptions)
		if (ep)
		{
			::std::rethrow_exception(ep);
		}
#endif
		co_return result;
	}
}

template <typename T>
[[nodiscard]] inline constexpr decltype(auto) capture_for_coro(T &&v) noexcept
{
	if constexpr (::std::is_lvalue_reference_v<T>)
	{
		return ::std::ref(v);
	}
	else
	{
		return static_cast<T &&>(v);
	}
}

template <typename U>
inline constexpr bool is_std_ref_wrapper_v = false;

template <typename U>
inline constexpr bool is_std_ref_wrapper_v<::std::reference_wrapper<U>> = true;

template <typename T>
[[nodiscard]] inline constexpr decltype(auto) uncapture_from_coro(T &v) noexcept
{
	using clean_t = ::std::remove_cvref_t<T>;
	if constexpr (is_std_ref_wrapper_v<clean_t>)
	{
		return v.get();
	}
	else if constexpr (::fast_io::details::is_positioned_endpoint_v<clean_t>)
	{
		using inner_t = decltype(uncapture_from_coro(v.target));
		constexpr bool has_len{::fast_io::details::parallel_io_kernels::positioned_endpoint_traits<clean_t>::has_explicit_length};
		return ::fast_io::basic_positioned_endpoint<inner_t, has_len>{uncapture_from_coro(v.target), v.offset, v.length};
	}
	else
	{
		return ::std::move(v);
	}
}

template <bool Line, ::std::integral DefaultChar = char, ::fast_io::parallel_scheduler S, typename CapOut, typename... CapArgs>
inline auto launch_coro_print(S sched, ::fast_io::parallel_io_options opts, CapOut cap_out, CapArgs... cap_args)
	-> ::fast_io::async::task<decltype(::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
		sched, uncapture_from_coro(cap_out), opts, uncapture_from_coro(cap_args)...))> FAST_IO_ASYNC_THROWS
{
	using ret_t = decltype(::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
		sched, uncapture_from_coro(cap_out), opts, uncapture_from_coro(cap_args)...));
	bool const inline_fast{::fast_io::operations::scheduler_is_single_threaded(sched)};
	if constexpr (::std::is_void_v<ret_t>)
	{
#if defined(__cpp_exceptions)
		::std::exception_ptr ep{};
#endif
		co_await ::fast_io::async::parallel_compute(
			[&]() noexcept {
#if defined(__cpp_exceptions)
				try
				{
					::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
						sched, uncapture_from_coro(cap_out), opts, uncapture_from_coro(cap_args)...);
				}
				catch (...)
				{
					ep = ::std::current_exception();
				}
#else
				::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
					sched, uncapture_from_coro(cap_out), opts, uncapture_from_coro(cap_args)...);
#endif
			},
			inline_fast);
#if defined(__cpp_exceptions)
		if (ep)
		{
			::std::rethrow_exception(ep);
		}
#endif
		co_return;
	}
	else
	{
		ret_t res{};
#if defined(__cpp_exceptions)
		::std::exception_ptr ep{};
#endif
		co_await ::fast_io::async::parallel_compute(
			[&]() noexcept {
#if defined(__cpp_exceptions)
				try
				{
					res = ::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
						sched, uncapture_from_coro(cap_out), opts, uncapture_from_coro(cap_args)...);
				}
				catch (...)
				{
					ep = ::std::current_exception();
				}
#else
				res = ::fast_io::details::parallel_io_kernels::execute_parallel_print<Line, DefaultChar>(
					sched, uncapture_from_coro(cap_out), opts, uncapture_from_coro(cap_args)...);
#endif
			},
			inline_fast);
#if defined(__cpp_exceptions)
		if (ep)
		{
			::std::rethrow_exception(ep);
		}
#endif
		co_return res;
	}
}

template <::fast_io::parallel_scheduler S, typename CapIn, typename... CapArgs>
inline auto launch_coro_scan(S sched, ::fast_io::parallel_io_options opts, CapIn cap_in, CapArgs... cap_args)
	-> ::fast_io::async::task<decltype(::fast_io::details::parallel_io_kernels::execute_parallel_scan(
		sched, uncapture_from_coro(cap_in), opts, uncapture_from_coro(cap_args)...))> FAST_IO_ASYNC_THROWS
{
	using ret_t = decltype(::fast_io::details::parallel_io_kernels::execute_parallel_scan(
		sched, uncapture_from_coro(cap_in), opts, uncapture_from_coro(cap_args)...));
	bool const inline_fast{::fast_io::operations::scheduler_is_single_threaded(sched)};
	if constexpr (::std::is_void_v<ret_t>)
	{
#if defined(__cpp_exceptions)
		::std::exception_ptr ep{};
#endif
		co_await ::fast_io::async::parallel_compute(
			[&]() noexcept {
#if defined(__cpp_exceptions)
				try
				{
					::fast_io::details::parallel_io_kernels::execute_parallel_scan(
						sched, uncapture_from_coro(cap_in), opts, uncapture_from_coro(cap_args)...);
				}
				catch (...)
				{
					ep = ::std::current_exception();
				}
#else
				::fast_io::details::parallel_io_kernels::execute_parallel_scan(
					sched, uncapture_from_coro(cap_in), opts, uncapture_from_coro(cap_args)...);
#endif
			},
			inline_fast);
#if defined(__cpp_exceptions)
		if (ep)
		{
			::std::rethrow_exception(ep);
		}
#endif
		co_return;
	}
	else
	{
		ret_t res{};
#if defined(__cpp_exceptions)
		::std::exception_ptr ep{};
#endif
		co_await ::fast_io::async::parallel_compute(
			[&]() noexcept {
#if defined(__cpp_exceptions)
				try
				{
					res = ::fast_io::details::parallel_io_kernels::execute_parallel_scan(
						sched, uncapture_from_coro(cap_in), opts, uncapture_from_coro(cap_args)...);
				}
				catch (...)
				{
					ep = ::std::current_exception();
				}
#else
				res = ::fast_io::details::parallel_io_kernels::execute_parallel_scan(
					sched, uncapture_from_coro(cap_in), opts, uncapture_from_coro(cap_args)...);
#endif
			},
			inline_fast);
#if defined(__cpp_exceptions)
		if (ep)
		{
			::std::rethrow_exception(ep);
		}
#endif
		co_return res;
	}
}

template <::fast_io::parallel_scheduler S, typename CapIn, typename CapOut>
inline ::fast_io::async::task<::std::uintmax_t>
launch_coro_transmit(S sched, ::fast_io::parallel_io_options opts, CapIn cap_in, CapOut cap_out) FAST_IO_ASYNC_THROWS
{
	bool const inline_fast{::fast_io::operations::scheduler_is_single_threaded(sched)};
	::std::uintmax_t tx{};
#if defined(__cpp_exceptions)
	::std::exception_ptr ep{};
#endif
	co_await ::fast_io::async::parallel_compute(
		[&]() noexcept {
#if defined(__cpp_exceptions)
			try
			{
				tx = ::fast_io::details::parallel_io_kernels::transmit_parallel(
					sched, uncapture_from_coro(cap_in), uncapture_from_coro(cap_out), opts);
			}
			catch (...)
			{
				ep = ::std::current_exception();
			}
#else
			tx = ::fast_io::details::parallel_io_kernels::transmit_parallel(
				sched, uncapture_from_coro(cap_in), uncapture_from_coro(cap_out), opts);
#endif
		},
		inline_fast);
#if defined(__cpp_exceptions)
	if (ep)
	{
		::std::rethrow_exception(ep);
	}
#endif
	co_return tx;
}

template <::fast_io::parallel_scheduler S, typename CapDst>
inline ::fast_io::async::task<void> launch_coro_fill_at(
	S sched, ::fast_io::parallel_io_options opts, CapDst cap_dst,
	::std::size_t offset, ::std::byte byte_val, ::std::size_t count) FAST_IO_ASYNC_THROWS
{
	bool const inline_fast{::fast_io::operations::scheduler_is_single_threaded(sched)};
	co_await ::fast_io::async::parallel_compute(
		[&]() noexcept {
			::fast_io::details::parallel_io_kernels::random_fill(
				sched, uncapture_from_coro(cap_dst), offset, byte_val, count, opts);
		},
		inline_fast);
}

template <::fast_io::parallel_scheduler S, typename CapDst>
inline ::fast_io::async::task<void> launch_coro_write_at(
	S sched, ::fast_io::parallel_io_options opts, CapDst cap_dst,
	::std::size_t offset, void const *src, ::std::size_t count) FAST_IO_ASYNC_THROWS
{
	bool const inline_fast{::fast_io::operations::scheduler_is_single_threaded(sched)};
	co_await ::fast_io::async::parallel_compute(
		[&]() noexcept {
			::fast_io::details::parallel_io_kernels::random_copy(
				sched, uncapture_from_coro(cap_dst), offset,
				::fast_io::random_const_view{static_cast<::std::byte const *>(src), count, 0u}, 0u, count, opts);
		},
		inline_fast);
}

template <::fast_io::parallel_scheduler S, typename CapSrc>
inline ::fast_io::async::task<::std::size_t> launch_coro_read_at(
	S sched, ::fast_io::parallel_io_options opts, CapSrc cap_src,
	::std::size_t offset, void *dst, ::std::size_t count) FAST_IO_ASYNC_THROWS
{
	bool const inline_fast{::fast_io::operations::scheduler_is_single_threaded(sched)};
	co_await ::fast_io::async::parallel_compute(
		[&]() noexcept {
			::fast_io::details::parallel_io_kernels::random_copy(
				sched, ::fast_io::random_arena_view{static_cast<::std::byte *>(dst), count}, 0u,
				uncapture_from_coro(cap_src), offset, count, opts);
		},
		inline_fast);
	co_return count;
}

template <::fast_io::parallel_scheduler S, typename CapDst, typename CapSrc>
inline ::fast_io::async::task<void> launch_coro_transmit_at(
	S sched, ::fast_io::parallel_io_options opts, CapDst cap_dst, ::std::size_t dst_offset,
	CapSrc cap_src, ::std::size_t src_offset, ::std::size_t byte_count) FAST_IO_ASYNC_THROWS
{
	bool const inline_fast{::fast_io::operations::scheduler_is_single_threaded(sched)};
	co_await ::fast_io::async::parallel_compute(
		[&]() noexcept {
			::fast_io::details::parallel_io_kernels::random_copy(
				sched, uncapture_from_coro(cap_dst), dst_offset,
				uncapture_from_coro(cap_src), src_offset, byte_count, opts);
		},
		inline_fast);
}

#ifndef FAST_IO_DISABLE_CODECVT
template <
	::fast_io::encoding_scheme SrcScheme,
	::fast_io::encoding_scheme DstScheme,
	::std::integral DstChar,
	::std::integral SrcChar,
	::fast_io::parallel_scheduler S,
	typename CapDst>
inline ::fast_io::async::task<::std::size_t> launch_coro_transcode_at(
	S sched, ::fast_io::parallel_io_options opts, CapDst cap_dst,
	::std::size_t dst_byte_offset, SrcChar const *src_first, SrcChar const *src_last) FAST_IO_ASYNC_THROWS
{
	decltype(auto) raw_dst{uncapture_from_coro(cap_dst)};
	using clean_dst = ::std::remove_cvref_t<decltype(raw_dst)>;
	::std::size_t const src_len{static_cast<::std::size_t>(src_last - src_first)};
	if (src_len == 0u)
	{
		if constexpr (::fast_io::random_commit_arena<clean_dst>)
		{
			::fast_io::operations::random_commit(raw_dst, dst_byte_offset);
		}
		co_return dst_byte_offset;
	}
	bool const single_thr{
		::fast_io::operations::scheduler_is_single_threaded(sched) || (src_len * sizeof(SrcChar) < 65536u)};
	if constexpr (::fast_io::random_output_arena<clean_dst>)
	{
		::std::size_t end_off{};
		co_await ::fast_io::async::parallel_compute(
			[&]() noexcept {
				end_off = ::fast_io::details::parallel_io_kernels::random_codecvt<SrcScheme, DstScheme, DstChar>(
					sched, raw_dst, dst_byte_offset, src_first, src_last, opts);
			},
			single_thr);
		co_return end_off;
	}
	else
	{
		static constexpr ::std::size_t max_shards{64u};
		::std::size_t const P{scheduler_concurrency_define(sched)};
		::std::size_t const shards{single_thr ? 1u : ((P * 2u) < max_shards ? (P * 2u == 0u ? 1u : P * 2u) : max_shards)};
		auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
		::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
		::fast_io::cache_aligned_numa_buffer overflow_slabs[max_shards];
		::std::byte *slab_ptrs[max_shards]{};
		::std::size_t byte_lengths[max_shards]{};
		::fast_io::io_scatter_t scatters[max_shards]{};
		::std::size_t n_sc{};
		::std::size_t total_bytes{};
		::std::size_t const nodes{::fast_io::details::parallel_io_kernels::scheduler_numa_nodes(sched)};

		co_await ::fast_io::async::parallel_compute(
			[&]() noexcept {
				::std::size_t cuts[max_shards + 1u]{};
				cuts[0] = 0u;
				cuts[shards] = src_len;
				::std::size_t const step{src_len / shards};
				for (::std::size_t s{1u}; s < shards; ++s)
				{
					::std::size_t cand{s * step};
					if (cand < cuts[s - 1u])
					{
						cand = cuts[s - 1u];
					}
					cuts[s] = ::fast_io::details::parallel_io_impl::align_to_codepoint_boundary<SrcScheme>(src_first, src_len, cand);
				}
				::fast_io::details::parallel_io_kernels::run_parallel_range(
					sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
					[&](::std::size_t sb, ::std::size_t se, ::std::size_t wid) noexcept {
						for (::std::size_t s{sb}; s != se; ++s)
						{
							::std::size_t const b{cuts[s]};
							::std::size_t const e{cuts[s + 1u]};
							if (b >= e)
							{
								byte_lengths[s] = 0u;
								continue;
							}
							::std::size_t const max_chars{
								::fast_io::details::parallel_io_impl::max_transcode_dst_chars<SrcChar, DstChar>(e - b)};
							::std::byte *const raw_slab{slab_pool.acquire_slot_buffer(
								slab_lease.owned, s, max_chars * sizeof(DstChar),
								::fast_io::details::parallel_io_kernels::choose_slab_numa_node(wid, nodes, opts),
								overflow_slabs[s])};
							slab_ptrs[s] = raw_slab;
							auto *out_b{reinterpret_cast<DstChar *>(raw_slab)};
							auto *out_e{::fast_io::details::codecvt::general_code_cvt_full<SrcScheme, DstScheme>(
								src_first + b, src_first + e, out_b)};
							byte_lengths[s] = static_cast<::std::size_t>(out_e - out_b) * sizeof(DstChar);
						}
					});
				for (::std::size_t s{}; s != shards; ++s)
				{
					if (byte_lengths[s] != 0u)
					{
						scatters[n_sc++] = {slab_ptrs[s], byte_lengths[s]};
						total_bytes += byte_lengths[s];
					}
				}
			},
			single_thr);

		if (n_sc != 0u)
		{
			co_await ::fast_io::async::random_scatter_write_at(raw_dst, dst_byte_offset, scatters, n_sc);
		}
		co_return dst_byte_offset + total_bytes;
	}
}
#endif

} // namespace details::parallel_async_io_kernels

/*
 * ============================================================================
 * UNIFIED `fast_io::io` QUADRANT (1, 1): ASYNC × PARALLEL I/O OVERLOADS
 * ============================================================================
 */
inline namespace io
{

template <typename O, typename... Args>
	requires(::fast_io::async::details::has_async_intent<O, Args...> &&
			 ::fast_io::has_parallel_intent<O, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_output_endpoint<O>())
inline auto print(O &&out, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(out, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(out)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<false, char>(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<O>(out))),
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(::std::forward<Args>(args))...);
}

template <typename O, typename... Args>
	requires(::fast_io::async::details::has_async_intent<O, Args...> &&
			 ::fast_io::has_parallel_intent<O, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_output_endpoint<O>())
inline auto println(O &&out, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(out, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(out)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<true, char>(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<O>(out))),
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(::std::forward<Args>(args))...);
}

template <typename I, typename... Args>
	requires(::fast_io::async::details::has_async_intent<I, Args...> && ::fast_io::has_parallel_intent<I, Args...>)
inline auto scan(I &&in, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(in, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_scan(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<I>(in))),
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(::std::forward<Args>(args))...);
}

template <typename I, typename O>
	requires(::fast_io::async::details::has_async_intent<I, O> && ::fast_io::has_parallel_intent<I, O>)
inline ::fast_io::async::task<::std::uintmax_t> transmit(I &&in, O &&out)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in, out)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in, out)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<I>(in))),
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<O>(out))));
}

template <::std::integral Char = char, typename Dst, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Dst, Args...> && ::fast_io::has_parallel_intent<Dst, Args...>)
inline auto print_at(Dst &&dst, ::std::size_t offset, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(dst, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<false, Char>(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::manipulators::at(
			::fast_io::details::parallel_async_io_kernels::capture_for_coro(
				::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))),
			offset),
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(::std::forward<Args>(args))...);
}

template <::std::integral Char = char, typename Dst, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Dst, Args...> && ::fast_io::has_parallel_intent<Dst, Args...>)
inline auto println_at(Dst &&dst, ::std::size_t offset, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(dst, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_print<true, Char>(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::manipulators::at(
			::fast_io::details::parallel_async_io_kernels::capture_for_coro(
				::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))),
			offset),
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(::std::forward<Args>(args))...);
}

template <::std::integral Char = char, typename Src, typename... Args>
	requires(::fast_io::async::details::has_async_intent<Src, Args...> && ::fast_io::has_parallel_intent<Src, Args...>)
inline auto scan_at(Src &&src, ::std::size_t offset, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(src, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(src)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_scan(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::manipulators::at(
			::fast_io::details::parallel_async_io_kernels::capture_for_coro(
				::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Src>(src))),
			offset),
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(::std::forward<Args>(args))...);
}

template <typename Dst>
	requires(::fast_io::async::details::has_async_intent<Dst> && ::fast_io::has_parallel_intent<Dst>)
inline ::fast_io::async::task<void> fill_at(Dst &&dst, ::std::size_t offset, ::std::byte byte_val, ::std::size_t count)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_fill_at(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))),
		offset, byte_val, count);
}

template <typename Dst>
	requires(::fast_io::async::details::has_async_intent<Dst> && ::fast_io::has_parallel_intent<Dst>)
inline ::fast_io::async::task<void> write_at(Dst &&dst, ::std::size_t offset, void const *src, ::std::size_t count)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_write_at(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))),
		offset, src, count);
}

template <typename Src>
	requires(::fast_io::async::details::has_async_intent<Src> && ::fast_io::has_parallel_intent<Src>)
inline ::fast_io::async::task<::std::size_t> read_at(Src &&src, ::std::size_t offset, void *dst, ::std::size_t count)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(src)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(src)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_read_at(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Src>(src))),
		offset, dst, count);
}

template <typename Dst, typename Src>
	requires(::fast_io::async::details::has_async_intent<Dst, Src> && ::fast_io::has_parallel_intent<Dst, Src>)
inline ::fast_io::async::task<void> transmit_at(
	Dst &&dst, ::std::size_t dst_offset, Src &&src, ::std::size_t src_offset, ::std::size_t byte_count)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst, src)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst, src)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_transmit_at(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))),
		dst_offset,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Src>(src))),
		src_offset, byte_count);
}

#ifndef FAST_IO_DISABLE_CODECVT
template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	::std::integral SrcChar,
	typename Dst>
	requires(::fast_io::async::details::has_async_intent<Dst> && ::fast_io::has_parallel_intent<Dst>)
inline ::fast_io::async::task<::std::size_t> transcode_at(
	Dst &&dst, ::std::size_t dst_byte_offset, SrcChar const *src_first, SrcChar const *src_last)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	return ::fast_io::details::parallel_async_io_kernels::launch_coro_transcode_at<SrcScheme, DstScheme, DstChar>(
		::fast_io::make_parallel_executor_ref(sched), opts,
		::fast_io::details::parallel_async_io_kernels::capture_for_coro(
			::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))),
		dst_byte_offset, src_first, src_last);
}
#endif

} // namespace io

} // namespace fast_io
