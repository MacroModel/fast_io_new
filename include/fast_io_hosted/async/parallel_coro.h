#pragma once

/*
 * ============================================================================
 * COROUTINE TASK DISPATCH & ASYNC MULTI-THREADED TRANSCODER / STREAM / RANDOM CPOs
 * ============================================================================
 *
 * Replaces naive per-operation OS thread creation in async CPU+I/O pipelines
 * with lock-free Chase-Lev coroutine/task scheduling (`coroutine_task_scheduler`)
 * coupled with issuer-safe `io_uring` / `IoRing` / `kqueue` scatter completion!
 */

namespace fast_io::async
{

namespace details
{

inline void resume_coroutine_task_leaf(void *raw_addr, ::std::size_t) noexcept
{
	::std::coroutine_handle<>::from_address(raw_addr).resume();
}

template <::fast_io::coroutine_task_scheduler S>
struct schedule_on_awaiter
{
	S *sched{};
	::std::size_t target_node{static_cast<::std::size_t>(-1)};

	constexpr bool await_ready() const noexcept
	{
		return sched == nullptr || scheduler_concurrency_define(*sched) <= 1u;
	}

	void await_suspend(::std::coroutine_handle<> handle) noexcept
	{
		if (target_node == static_cast<::std::size_t>(-1))
		{
			schedule_task_define(*sched, resume_coroutine_task_leaf, handle.address());
		}
		else
		{
			schedule_task_on_node_define(*sched, target_node, resume_coroutine_task_leaf, handle.address());
		}
	}

	constexpr void await_resume() const noexcept
	{
	}
};

/**
 * @brief Issuer-safe awaiter that dispatches a multi-threaded Chase-Lev computation onto `sched`
 *        without blocking concurrent `io_uring` / `IoRing` / `kqueue` sibling coroutines and
 *        always resumes on the owning `SINGLE_ISSUER` thread!
 */
template <typename ComputeFn>
struct issuer_safe_parallel_awaiter : work_request
{
	ComputeFn compute;
	bool executed_inline{};

	explicit issuer_safe_parallel_awaiter(ComputeFn &&fn) noexcept
		: compute(::std::move(fn))
	{
		this->execute = [](work_request &req) noexcept {
			static_cast<issuer_safe_parallel_awaiter &>(req).compute();
		};
	}

	constexpr bool await_ready() const noexcept
	{
		return false;
	}

	bool await_suspend(::std::coroutine_handle<> handle) noexcept
	{
		enable_platform();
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
		executed_inline = true;
		return false;
	}

	constexpr void await_resume() const noexcept
	{
	}
};

} // namespace details

/**
 * @brief CPO: Transfers execution of the current C++20 coroutine onto a `coroutine_task_scheduler` Chase-Lev deque (`0` threads spawned, `0` heap allocs).
 */
template <::fast_io::coroutine_task_scheduler S>
[[nodiscard]] inline constexpr details::schedule_on_awaiter<S> schedule_on(S &sched) noexcept
{
	return {__builtin_addressof(sched), static_cast<::std::size_t>(-1)};
}

/**
 * @brief CPO: Transfers execution of the current C++20 coroutine onto a worker bound to `numa_node`.
 */
template <::fast_io::coroutine_task_scheduler S>
[[nodiscard]] inline constexpr details::schedule_on_awaiter<S> schedule_on_node(S &sched, ::std::size_t numa_node) noexcept
{
	return {__builtin_addressof(sched), numa_node};
}

/**
 * @brief Executes a multi-threaded work-stealing job asynchronously while keeping the `SINGLE_ISSUER` I/O ring responsive.
 */
template <typename ComputeFn>
[[nodiscard]] inline details::issuer_safe_parallel_awaiter<::std::remove_cvref_t<ComputeFn>>
parallel_compute(ComputeFn &&fn) noexcept
{
	return details::issuer_safe_parallel_awaiter<::std::remove_cvref_t<ComputeFn>>{::std::forward<ComputeFn>(fn)};
}

/** @brief Concept: Custom transcoder object providing its own multi-threaded/coroutine `async_parallel_transcode_define` CPO. */
template <typename Transcoder, typename S, typename Dst, typename SrcChar>
concept custom_async_parallel_transcoder =
	::fast_io::coroutine_task_scheduler<S> &&
	requires(Transcoder &&tr, S &sched, Dst &&dst, SrcChar const *first, SrcChar const *last) {
		async_parallel_transcode_define(::std::forward<Transcoder>(tr), sched, ::std::forward<Dst>(dst), first, last);
	};

#ifndef FAST_IO_DISABLE_CODECVT
/**
 * @brief Asynchronous Multi-Threaded Random-Access Transcoder CPO (`async::parallel_transcode_at`):
 *        1. Splits `[src_first, src_last)` at UTF code-point boundaries into task shards on `sched` (Chase-Lev work-stealing, 0 new OS threads).
 *        2. Computes exact prefix offsets `O_s = sum_{j < s} L_j` in NUMA-local slabs.
 *        3. Asynchronously submits the resulting scatter vector into `io_uring` / `IoRing` (`IORING_OP_WRITEV` / `random_scatter_write_at`)!
 */
template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	::fast_io::coroutine_task_scheduler S,
	typename Dst,
	::std::integral SrcChar>
	requires(::fast_io::random_output_arena<Dst> || ::fast_io::positioned_byte_output_device<Dst>)
inline task<::std::size_t> parallel_transcode_at(
	S &sched, Dst &&dst, ::std::size_t dst_byte_offset, SrcChar const *src_first, SrcChar const *src_last) FAST_IO_ASYNC_THROWS
{
	::std::size_t const src_len{static_cast<::std::size_t>(src_last - src_first)};
	if (src_len == 0u)
	{
		if constexpr (::fast_io::random_commit_arena<Dst>)
		{
			::fast_io::operations::random_commit(dst, dst_byte_offset);
		}
		co_return dst_byte_offset;
	}
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		::std::size_t end_off{};
		co_await parallel_compute([&]() noexcept {
			end_off = ::fast_io::operations::parallel_random_transcode<SrcScheme, DstScheme, DstChar>(
				sched, dst, dst_byte_offset, src_first, src_last);
		});
		co_return end_off;
	}
	else
	{
		static constexpr ::std::size_t max_shards{64u};
		::std::size_t const P{scheduler_concurrency_define(sched)};
		::std::size_t const shards{(P * 2u) < max_shards ? (P * 2u == 0u ? 1u : P * 2u) : max_shards};
		::fast_io::cache_aligned_numa_buffer slabs[max_shards];
		::std::size_t byte_lengths[max_shards]{};
		::fast_io::io_scatter_t scatters[max_shards]{};
		::std::size_t n_sc{};
		::std::size_t total_bytes{};

		co_await parallel_compute([&]() noexcept {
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
			::fast_io::operations::parallel_for(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u},
				[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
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
						slabs[s].resize_uninitialized(max_chars * sizeof(DstChar), 0u);
						auto *out_b{reinterpret_cast<DstChar *>(slabs[s].data())};
						auto *out_e{::fast_io::details::codecvt::general_code_cvt_full<SrcScheme, DstScheme>(
							src_first + b, src_first + e, out_b)};
						byte_lengths[s] = static_cast<::std::size_t>(out_e - out_b) * sizeof(DstChar);
					}
				},
				::fast_io::parallel_schedule_kind::work_stealing);

			for (::std::size_t s{}; s != shards; ++s)
			{
				if (byte_lengths[s] != 0u)
				{
					scatters[n_sc++] = {slabs[s].data(), byte_lengths[s]};
					total_bytes += byte_lengths[s];
				}
			}
		});

		if (n_sc != 0u)
		{
			co_await ::fast_io::async::random_scatter_write_at(dst, dst_byte_offset, scatters, n_sc);
		}
		co_return dst_byte_offset + total_bytes;
	}
}

/**
 * @brief Asynchronous Multi-Threaded Stream Transcoder CPO (`async::parallel_stream_transcode`):
 *        Combines Chase-Lev task-stealing CPU transcoding with asynchronous ring/readiness scatter stream output!
 */
template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	::fast_io::coroutine_task_scheduler S,
	typename OutStm,
	::std::integral SrcChar>
	requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<OutStm>)
inline task<void> parallel_stream_transcode(
	S &sched, OutStm &&out_stm, SrcChar const *src_first, SrcChar const *src_last) FAST_IO_ASYNC_THROWS
{
	::std::size_t const src_len{static_cast<::std::size_t>(src_last - src_first)};
	if (src_len == 0u)
	{
		co_return;
	}
	auto outref{::fast_io::operations::output_stream_ref(out_stm)};
	using obs_t = ::std::remove_cvref_t<decltype(outref)>;
	static constexpr ::std::size_t max_win_shards{64u};
	::std::size_t const P{scheduler_concurrency_define(sched)};
	::std::size_t const win_shards{(P * 2u) < max_win_shards ? (P * 2u == 0u ? 1u : P * 2u) : max_win_shards};
	::std::size_t const chars_per_shard{(262144u / sizeof(SrcChar)) == 0u ? 1024u : (262144u / sizeof(SrcChar))};

	::fast_io::cache_aligned_numa_buffer slabs[max_win_shards];
	::std::size_t byte_lengths[max_win_shards]{};
	::fast_io::io_scatter_t scatters[max_win_shards]{};
	::std::size_t cuts[max_win_shards + 1u]{};

	::std::size_t cursor{0u};
	while (cursor < src_len)
	{
		::std::size_t active_shards{};
		::std::size_t n_sc{};
		co_await parallel_compute([&]() noexcept {
			cuts[0] = cursor;
			while (active_shards < win_shards && cuts[active_shards] < src_len)
			{
				::std::size_t const prev{cuts[active_shards]};
				::std::size_t const rem{src_len - prev};
				::std::size_t next_pos{rem <= chars_per_shard
										   ? src_len
										   : ::fast_io::details::parallel_io_impl::align_to_codepoint_boundary<SrcScheme>(
												 src_first, src_len, prev + chars_per_shard)};
				if (next_pos <= prev)
				{
					next_pos = src_len;
				}
				cuts[active_shards + 1u] = next_pos;
				++active_shards;
			}
			cursor = cuts[active_shards];
			::fast_io::operations::parallel_for(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, active_shards, 1u},
				[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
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
						slabs[s].resize_uninitialized(max_chars * sizeof(DstChar), 0u);
						auto *out_b{reinterpret_cast<DstChar *>(slabs[s].data())};
						auto *out_e{::fast_io::details::codecvt::general_code_cvt_full<SrcScheme, DstScheme>(
							src_first + b, src_first + e, out_b)};
						byte_lengths[s] = static_cast<::std::size_t>(out_e - out_b) * sizeof(DstChar);
					}
				},
				::fast_io::parallel_schedule_kind::work_stealing);
			for (::std::size_t s{}; s != active_shards; ++s)
			{
				if (byte_lengths[s] != 0u)
				{
					scatters[n_sc++] = {slabs[s].data(), byte_lengths[s]};
				}
			}
		});

		if (n_sc != 0u)
		{
			if constexpr (native_output<obs_t>)
			{
				details::activate_random_scheduler<obs_t>();
				for (::std::size_t i{}; i != n_sc; ++i)
				{
					auto const *pbase{static_cast<::std::byte const *>(scatters[i].base)};
					::std::size_t rem_b{scatters[i].len};
					while (rem_b != 0u)
					{
						auto const wd{co_await async_write_some_define(outref, pbase, rem_b)};
						if (wd.error.raise != nullptr) [[unlikely]]
						{
							wd.error.raise(wd.error.code);
						}
						pbase += wd.transferred;
						rem_b -= wd.transferred;
					}
				}
			}
			else
			{
				::fast_io::operations::decay::scatter_write_all_bytes_decay(outref, scatters, n_sc);
			}
		}
	}
}
#endif

/** @brief Custom-transcoder overload dispatching via ADL CPO `async_parallel_transcode_define`. */
template <typename Transcoder, ::fast_io::coroutine_task_scheduler S, typename Dst, ::std::integral SrcChar>
	requires custom_async_parallel_transcoder<Transcoder, S, Dst, SrcChar>
inline decltype(auto) parallel_custom_transcode(
	Transcoder &&tr, S &sched, Dst &&dst, SrcChar const *src_first, SrcChar const *src_last)
{
	return async_parallel_transcode_define(
		::std::forward<Transcoder>(tr), sched, ::std::forward<Dst>(dst), src_first, src_last);
}

} // namespace fast_io::async
