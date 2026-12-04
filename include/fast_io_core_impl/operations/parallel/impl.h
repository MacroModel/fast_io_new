#pragma once

/*
 * ============================================================================
 * MULTI-THREADED STREAM I/O, RANDOM I/O, & PARALLEL TRANSCODER CPO NETWORK
 * ============================================================================
 *
 * Unifies:
 *   1. Random-Access Parallel I/O (`parallel_random_fill`, `parallel_random_copy`,
 *      `parallel_random_scatter_gather`, `parallel_random_print_records`,
 *      `parallel_random_scan_lines`, `parallel_random_transcode`).
 *   2. Sequential Stream Parallel I/O (`parallel_stream_print_records`,
 *      `parallel_stream_transcode`) via Theorem 17 Bounded-Window Ordered Slab
 *      Commit + Theorem 11 `writev` Scatter Coalescing.
 *   3. Hardware Cache / PMD / NUMA-Aware Partitioning (2 MiB THP shard alignment,
 *      L3-exceeding `VMOVNTDQ` Non-Temporal Store bypass, per-worker NUMA slabs).
 */

namespace fast_io
{

/** @brief Copy descriptor for multi-section parallel linker / archive emission (`mold` `copy_chunks` model). */
struct random_copy_spec
{
	::std::byte const *src{};
	::std::size_t dst_offset{};
	::std::size_t len{};
};

namespace details::parallel_io_impl
{

/** @brief Advances `pos` in `[first, last)` to the next UTF-8/UTF-16 code-point boundary (at most 3 steps). */
template <::fast_io::encoding_scheme Scheme, ::std::integral Char>
[[nodiscard]] inline constexpr ::std::size_t align_to_codepoint_boundary(
	Char const *base, ::std::size_t total, ::std::size_t pos) noexcept
{
	if (pos == 0u || pos >= total)
	{
		return pos < total ? pos : total;
	}
	if constexpr (sizeof(Char) == 1u &&
				  (Scheme == ::fast_io::encoding_scheme::utf ||
				   Scheme == ::fast_io::encoding_scheme::utf_ebcdic ||
				   Scheme == ::fast_io::encoding_scheme::execution_charset))
	{
		// UTF-8 continuation bytes match `10xxxxxx` (`(b & 0xC0) == 0x80`).
		for (unsigned step{}; step != 4u && pos < total; ++step)
		{
			unsigned char const b{static_cast<unsigned char>(base[pos])};
			if ((b & 0xC0u) != 0x80u)
			{
				break;
			}
			++pos;
		}
		return pos;
	}
	else if constexpr (sizeof(Char) == 2u)
	{
		// UTF-16 low surrogate in `0xDC00..0xDFFF` (LE or native).
		::std::uint_least16_t u{static_cast<::std::uint_least16_t>(base[pos])};
		if constexpr (Scheme == ::fast_io::encoding_scheme::utf_be && ::std::endian::native == ::std::endian::little)
		{
			u = static_cast<::std::uint_least16_t>((u >> 8u) | (u << 8u));
		}
		else if constexpr (Scheme == ::fast_io::encoding_scheme::utf_le && ::std::endian::native == ::std::endian::big)
		{
			u = static_cast<::std::uint_least16_t>((u >> 8u) | (u << 8u));
		}
		if (u >= 0xDC00u && u <= 0xDFFFu && pos < total)
		{
			++pos;
		}
		return pos;
	}
	else
	{
		return pos;
	}
}

/** @brief Worst-case destination character expansion factor per source unit across UTF schemes. */
template <::std::integral SrcChar, ::std::integral DstChar>
[[nodiscard]] inline constexpr ::std::size_t max_transcode_dst_chars(::std::size_t src_chars) noexcept
{
	if constexpr (sizeof(SrcChar) == 1u && sizeof(DstChar) == 1u)
	{
		return src_chars * 4u + 16u;
	}
	else if constexpr (sizeof(SrcChar) == 1u && sizeof(DstChar) >= 2u)
	{
		return src_chars + 16u;
	}
	else if constexpr (sizeof(SrcChar) == 2u && sizeof(DstChar) == 1u)
	{
		return src_chars * 3u + 16u;
	}
	else if constexpr (sizeof(SrcChar) >= 4u && sizeof(DstChar) == 1u)
	{
		return src_chars * 4u + 16u;
	}
	else if constexpr (sizeof(SrcChar) >= 4u && sizeof(DstChar) == 2u)
	{
		return src_chars * 2u + 16u;
	}
	else
	{
		return src_chars * 2u + 16u;
	}
}

} // namespace details::parallel_io_impl

namespace operations
{

/**
 * @brief Exclusive prefix sum `offsets_out[i] = sum_{j < i} counts[j]`; returns total sum `sum_{j=0}^{n-1} counts[j]`.
 */
template <parallel_range_scheduler S>
inline constexpr ::std::size_t parallel_prefix_sum(
	S &sched, ::std::size_t const *counts, ::std::size_t *offsets_out, ::std::size_t n) noexcept
{
	if (n == 0u)
	{
		return 0u;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		::std::size_t acc{};
		for (::std::size_t i{}; i != n; ++i)
		{
			offsets_out[i] = acc;
			acc += counts[i];
		}
		return acc;
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || n < 4096u)
	{
		::std::size_t acc{};
		for (::std::size_t i{}; i != n; ++i)
		{
			offsets_out[i] = acc;
			acc += counts[i];
		}
		return acc;
	}
	constexpr ::std::size_t max_tiles{128u};
	::std::size_t const tiles{P < max_tiles ? P : max_tiles};
	::std::size_t const per{(n + tiles - 1u) / tiles};
	::std::size_t tile_sums[max_tiles]{};
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				if (b >= n)
				{
					tile_sums[t] = 0u;
					continue;
				}
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				::std::size_t s{};
				for (::std::size_t i{b}; i != e; ++i)
				{
					s += counts[i];
				}
				tile_sums[t] = s;
			}
		},
		parallel_schedule_kind::static_balanced);
	::std::size_t tile_bases[max_tiles]{};
	::std::size_t total{};
	for (::std::size_t t{}; t != tiles; ++t)
	{
		tile_bases[t] = total;
		total += tile_sums[t];
	}
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				if (b >= n)
				{
					continue;
				}
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				::std::size_t cur{tile_bases[t]};
				for (::std::size_t i{b}; i != e; ++i)
				{
					offsets_out[i] = cur;
					cur += counts[i];
				}
			}
		},
		parallel_schedule_kind::static_balanced);
	return total;
}

/**
 * @brief PMD/THP-aligned multi-threaded random-access byte fill (`2 MiB` shard alignment avoids PTE lock contention).
 */
template <parallel_range_scheduler S, random_writable_sink Dst>
inline void parallel_random_fill(
	S &sched, Dst &&dst, ::std::size_t offset, ::std::byte byte_val, ::std::size_t count)
{
	if (count == 0u)
	{
		return;
	}
	if (count < 262144u || scheduler_concurrency_define(sched) <= 1u)
	{
		random_fill_at(::std::forward<Dst>(dst), offset, byte_val, count);
		return;
	}
	if constexpr (random_output_arena<Dst>)
	{
		auto const sub{random_subarena(dst, offset, count)};
		auto const pol{::fast_io::random_arena_policy<Dst>()};
		bool const use_nt{!pol.shared_file_mapping && count >= pol.non_temporal_store_threshold};
		::std::byte *const base{sub.ptr};
		::std::size_t const grain{count >= (16u * 1024u * 1024u) ? (2u * 1024u * 1024u) : (256u * 1024u)};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, count, grain},
			[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				if (use_nt)
				{
					::fast_io::details::non_temporal_fill_bytes_leaf(base + b, byte_val, e - b);
				}
				else
				{
					::fast_io::freestanding::my_memset(base + b, static_cast<unsigned char>(byte_val), e - b);
				}
			},
			parallel_schedule_kind::work_stealing);
	}
	else
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, count, 262144u},
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				random_fill_at(outref, offset + b, byte_val, e - b);
			},
			parallel_schedule_kind::work_stealing);
	}
}

template <random_writable_sink Dst>
inline void parallel_random_fill(Dst &&dst, ::std::size_t offset, ::std::byte byte_val, ::std::size_t count)
{
	parallel_random_fill(::fast_io::global_parallel_scheduler(), ::std::forward<Dst>(dst), offset, byte_val, count);
}

/**
 * @brief Cache/L3/PMD-aware multi-threaded random-access copy between any `random_readable_source` and `random_writable_sink`.
 * @details Automatically engages AVX2 Non-Temporal `VMOVNTDQ` stores when writing > `L3 / 2` into anonymous/private memory!
 */
template <parallel_range_scheduler S, random_writable_sink Dst, random_readable_source Src>
inline void parallel_random_copy(
	S &sched, Dst &&dst, ::std::size_t dst_offset, Src &&src, ::std::size_t src_offset, ::std::size_t byte_count)
{
	if (byte_count == 0u)
	{
		return;
	}
	if (byte_count < 262144u || scheduler_concurrency_define(sched) <= 1u)
	{
		random_transmit_at(::std::forward<Dst>(dst), dst_offset, ::std::forward<Src>(src), src_offset, byte_count);
		return;
	}
	::std::size_t const grain{byte_count >= (16u * 1024u * 1024u) ? (2u * 1024u * 1024u) : (256u * 1024u)};
	if constexpr (random_output_arena<Dst> && random_input_view<Src>)
	{
		auto const dsub{random_subarena(dst, dst_offset, byte_count)};
		auto const ssub{random_subview(src, src_offset, byte_count)};
		auto const pol{::fast_io::random_arena_policy<Dst>()};
		bool const use_nt{!pol.shared_file_mapping && byte_count >= pol.non_temporal_store_threshold};
		::std::byte *const dptr{dsub.ptr};
		::std::byte const *const sptr{ssub.ptr};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, byte_count, grain},
			[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				if (use_nt)
				{
					::fast_io::details::non_temporal_copy_bytes_leaf(dptr + b, sptr + b, e - b);
				}
				else
				{
					::fast_io::details::non_overlapped_copy_n(sptr + b, e - b, dptr + b);
				}
			},
			parallel_schedule_kind::work_stealing);
	}
	else if constexpr (random_output_arena<Dst>)
	{
		auto const dsub{random_subarena(dst, dst_offset, byte_count)};
		decltype(auto) inref{::fast_io::operations::input_stream_ref(src)};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, byte_count, grain},
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				random_read_at(inref, src_offset + b, dsub.ptr + b, e - b);
			},
			parallel_schedule_kind::work_stealing);
	}
	else if constexpr (random_input_view<Src>)
	{
		auto const ssub{random_subview(src, src_offset, byte_count)};
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, byte_count, grain},
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				random_write_at(outref, dst_offset + b, ssub.ptr + b, e - b);
			},
			parallel_schedule_kind::work_stealing);
	}
	else
	{
		decltype(auto) inref{::fast_io::operations::input_stream_ref(src)};
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, byte_count, 262144u},
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				random_transmit_at(outref, dst_offset + b, inref, src_offset + b, e - b);
			},
			parallel_schedule_kind::work_stealing);
	}
}

template <random_writable_sink Dst, random_readable_source Src>
inline void parallel_random_copy(
	Dst &&dst, ::std::size_t dst_offset, Src &&src, ::std::size_t src_offset, ::std::size_t byte_count)
{
	parallel_random_copy(
		::fast_io::global_parallel_scheduler(),
		::std::forward<Dst>(dst), dst_offset, ::std::forward<Src>(src), src_offset, byte_count);
}

/**
 * @brief Multi-section work-stealing random scatter-gather engine (directly accelerates linker `copy_chunks`).
 */
template <parallel_range_scheduler S, random_writable_sink Dst>
inline void parallel_random_scatter_gather(
	S &sched, Dst &&dst, random_copy_spec const *specs, ::std::size_t spec_count)
{
	if (spec_count == 0u)
	{
		return;
	}
	if constexpr (random_output_arena<Dst>)
	{
		::std::byte *const dst_base{::fast_io::random_output_data(dst)};
		::std::size_t const dst_total{::fast_io::random_output_size(dst)};
		auto const pol{::fast_io::random_arena_policy<Dst>()};
		bool const allow_nt{!pol.shared_file_mapping};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, spec_count, 1u},
			[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				for (::std::size_t i{b}; i != e; ++i)
				{
					auto const &sp{specs[i]};
					if (sp.len == 0u)
					{
						continue;
					}
					::fast_io::details::random_bounds_verify(dst_total, sp.dst_offset, sp.len);
					if (allow_nt && sp.len >= (1u * 1024u * 1024u))
					{
						::fast_io::details::non_temporal_copy_bytes_leaf(dst_base + sp.dst_offset, sp.src, sp.len);
					}
					else
					{
						::fast_io::details::non_overlapped_copy_n(sp.src, sp.len, dst_base + sp.dst_offset);
					}
				}
			},
			parallel_schedule_kind::work_stealing);
	}
	else
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, spec_count, 1u},
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				for (::std::size_t i{b}; i != e; ++i)
				{
					if (specs[i].len != 0u)
					{
						random_write_at(outref, specs[i].dst_offset, specs[i].src, specs[i].len);
					}
				}
			},
			parallel_schedule_kind::work_stealing);
	}
}

/**
 * @brief Theorem 16 Two-Pass Variable-Length Parallel Formatter into any `random_writable_sink`.
 * @details Formats `[0, item_count)` across NUMA-local cache-aligned slabs, computes exact prefix offsets
 *          `O_t = sum_{j < t} L_j`, commits final size if `random_commit_arena`, and scatters in parallel!
 * @return Ending byte offset `dst_offset + total_written_bytes`.
 */
template <::std::integral Char = char, parallel_range_scheduler S, random_writable_sink Dst, typename FormatItemFn>
inline ::std::size_t parallel_random_print_records(
	S &sched, Dst &&dst, ::std::size_t dst_offset, ::std::size_t item_count,
	::std::size_t max_bytes_per_item, FormatItemFn &&format_item)
{
	if (item_count == 0u)
	{
		if constexpr (random_commit_arena<Dst>)
		{
			random_commit(dst, dst_offset);
		}
		return dst_offset;
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	static constexpr ::std::size_t max_tiles{128u};
	// VTune Hybrid P/E-Core Optimization: 4x over-decomposition (`4 * P` <= 128) prevents P-Cores spinning in `_mm_pause`
	// while slower E-Cores finish indivisible 1/P tiles!
	::std::size_t const target_tiles{(P * 4u) < max_tiles ? (P * 4u == 0u ? 1u : P * 4u) : max_tiles};
	::std::size_t const tiles{item_count < target_tiles ? item_count : target_tiles};
	::std::size_t const items_per{(item_count + tiles - 1u) / tiles};

	auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
	::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
	cache_aligned_numa_buffer overflow_slabs[max_tiles];
	::std::byte *slab_ptrs[max_tiles]{};
	::std::size_t lengths[max_tiles]{};
	::std::size_t offsets[max_tiles]{};
	::std::size_t const nodes{
		[&]() noexcept -> ::std::size_t {
			if constexpr (cache_topology_provider<S>)
			{
				auto const n{cache_numa_topology_define(sched).numa_nodes};
				return n != 0u ? n : 1u;
			}
			else
			{
				return 1u;
			}
		}()};

	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t wid) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const ib{t * items_per};
				if (ib >= item_count)
				{
					lengths[t] = 0u;
					continue;
				}
				::std::size_t const ie{(item_count - ib < items_per) ? item_count : (ib + items_per)};
				::std::size_t const cap_bytes{(ie - ib) * max_bytes_per_item + 64u};
				::std::byte *const raw_slab{slab_pool.acquire_slot_buffer(
					slab_lease.owned, t, cap_bytes, wid % nodes, overflow_slabs[t])};
				slab_ptrs[t] = raw_slab;
				auto *first_ch{reinterpret_cast<Char *>(raw_slab)};
				::fast_io::basic_obuffer_view<Char> view{first_ch, first_ch + (cap_bytes / sizeof(Char))};
				for (::std::size_t idx{ib}; idx != ie; ++idx)
				{
					format_item(view, idx);
				}
				lengths[t] = view.size() * sizeof(Char);
			}
		},
		parallel_schedule_kind::work_stealing);

	::std::size_t const total_bytes{parallel_prefix_sum(sched, lengths, offsets, tiles)};
	if constexpr (random_commit_arena<Dst>)
	{
		random_commit(dst, dst_offset + total_bytes);
	}

	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				if (lengths[t] != 0u)
				{
					random_write_at(dst, dst_offset + offsets[t], slab_ptrs[t], lengths[t]);
				}
			}
		},
		parallel_schedule_kind::work_stealing);

	return dst_offset + total_bytes;
}

/**
 * @brief Theorem 17 Bounded-Window Ordered Slab Pipeline for Sequential `output_stream`s!
 * @details Formats records in parallel across L2 NUMA slabs, then commits each window in strict index order
 *          using a single Theorem-11 `scatter_write_all_bytes_decay` (`writev` / coalesced `NtWriteFile` / `obuf`).
 */
template <::std::integral Char = char, parallel_range_scheduler S, typename OutStm, typename FormatItemFn>
	requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<OutStm>)
inline void parallel_stream_print_records(
	S &sched, OutStm &&out_stm, ::std::size_t item_count,
	::std::size_t max_bytes_per_item, FormatItemFn &&format_item)
{
	if (item_count == 0u)
	{
		return;
	}
	decltype(auto) outref{::fast_io::operations::output_stream_ref(out_stm)};
	::std::size_t const P{scheduler_concurrency_define(sched)};
	static constexpr ::std::size_t max_window_tiles{64u};
	::std::size_t const win_tiles{(P * 2u) < max_window_tiles ? (P * 2u == 0u ? 1u : P * 2u) : max_window_tiles};
	::std::size_t const target_slab_bytes{262144u};
	::std::size_t const items_per_slab{
		max_bytes_per_item >= target_slab_bytes ? 1u : (target_slab_bytes / (max_bytes_per_item == 0u ? 1u : max_bytes_per_item))};
	::std::size_t const step_items{items_per_slab * win_tiles};

	cache_aligned_numa_buffer slabs[max_window_tiles];
	::std::size_t lengths[max_window_tiles]{};
	::fast_io::io_scatter_t scatters[max_window_tiles]{};

	for (::std::size_t win_base{}; win_base < item_count; win_base += step_items)
	{
		::std::size_t const win_rem{item_count - win_base};
		::std::size_t const active_items{win_rem < step_items ? win_rem : step_items};
		::std::size_t const active_tiles{(active_items + items_per_slab - 1u) / items_per_slab};

		parallel_for(
			sched, blocked_range<::std::size_t>{0u, active_tiles, 1u},
			[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
				for (::std::size_t t{tb}; t != te; ++t)
				{
					::std::size_t const ib{win_base + t * items_per_slab};
					::std::size_t const lim{win_base + active_items};
					if (ib >= lim)
					{
						lengths[t] = 0u;
						continue;
					}
					::std::size_t const ie{(lim - ib < items_per_slab) ? lim : (ib + items_per_slab)};
					::std::size_t const cap_bytes{(ie - ib) * max_bytes_per_item + 64u};
					slabs[t].resize_uninitialized(cap_bytes, 0u);
					auto *first_ch{reinterpret_cast<Char *>(slabs[t].data())};
					::fast_io::basic_obuffer_view<Char> view{first_ch, first_ch + (cap_bytes / sizeof(Char))};
					for (::std::size_t idx{ib}; idx != ie; ++idx)
					{
						format_item(view, idx);
					}
					lengths[t] = view.size() * sizeof(Char);
				}
			},
			parallel_schedule_kind::work_stealing);

		::std::size_t n_sc{};
		for (::std::size_t t{}; t != active_tiles; ++t)
		{
			if (lengths[t] != 0u)
			{
				scatters[n_sc++] = {slabs[t].data(), lengths[t]};
			}
		}
		if (n_sc != 0u)
		{
			::fast_io::operations::decay::scatter_write_all_bytes_decay(outref, scatters, n_sc);
		}
	}
}

/**
 * @brief Delimiter-aligned lock-free multi-threaded scanner over any `random_input_view`.
 * @details Splits `src` at exact delimiter (`\n`) boundaries so every worker scans complete records independently!
 */
template <parallel_range_scheduler S, random_input_view Src, typename ShardScanFn>
inline void parallel_random_scan_lines(
	S &sched, Src const &src, ShardScanFn &&scan_shard, ::std::byte delim = static_cast<::std::byte>('\n'))
{
	::std::size_t const total{::fast_io::random_input_size(src)};
	if (total == 0u)
	{
		return;
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || total < 65536u)
	{
		scan_shard(random_subview(src, 0u, total), 0u);
		return;
	}
	static constexpr ::std::size_t max_shards{128u};
	::std::size_t const target_shards{(P * 4u) < max_shards ? (P * 4u) : max_shards};
	::std::size_t const shards{(total / 16384u) < target_shards ? ((total / 16384u) == 0u ? 1u : (total / 16384u)) : target_shards};
	::std::byte const *const base{::fast_io::random_input_data(src)};
	::std::size_t cuts[max_shards + 1u]{};
	cuts[0] = 0u;
	cuts[shards] = total;
	::std::size_t const step{total / shards};
	for (::std::size_t s{1u}; s < shards; ++s)
	{
		::std::size_t pos{s * step};
		if (pos < cuts[s - 1u])
		{
			pos = cuts[s - 1u];
		}
		if (pos < total)
		{
			void const *found{__builtin_memchr(base + pos, static_cast<int>(static_cast<unsigned char>(delim)), total - pos)};
			pos = (found != nullptr) ? (static_cast<::std::size_t>(static_cast<::std::byte const *>(found) - base) + 1u) : total;
		}
		cuts[s] = pos;
	}
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, shards, 1u},
		[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
			for (::std::size_t s{sb}; s != se; ++s)
			{
				if (cuts[s] < cuts[s + 1u])
				{
					scan_shard(random_subview_unchecked(src, cuts[s], cuts[s + 1u] - cuts[s]), s);
				}
			}
		},
		parallel_schedule_kind::work_stealing);
}

#ifndef FAST_IO_DISABLE_CODECVT
/**
 * @brief UTF code-point-boundary-safe multi-threaded random transcoder (Theorem 16 Two-Pass Prefix-Sum).
 * @return Ending byte offset `dst_byte_offset + produced_bytes`.
 */
template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	parallel_range_scheduler S,
	random_writable_sink Dst,
	::std::integral SrcChar>
inline ::std::size_t parallel_random_transcode(
	S &sched, Dst &&dst, ::std::size_t dst_byte_offset, SrcChar const *src_first, SrcChar const *src_last)
{
	::std::size_t const src_len{static_cast<::std::size_t>(src_last - src_first)};
	if (src_len == 0u)
	{
		if constexpr (random_commit_arena<Dst>)
		{
			random_commit(dst, dst_byte_offset);
		}
		return dst_byte_offset;
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || src_len * sizeof(SrcChar) < 131072u)
	{
		::std::size_t const end_off{
			random_transcode_at<SrcScheme, DstScheme, DstChar>(dst, dst_byte_offset, src_first, src_last)};
		if constexpr (random_commit_arena<Dst>)
		{
			random_commit(dst, end_off);
		}
		return end_off;
	}

	static constexpr ::std::size_t max_shards{128u};
	::std::size_t const shards{(P * 4u) < max_shards ? (P * 4u) : max_shards};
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

	auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
	::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
	cache_aligned_numa_buffer overflow_slabs[max_shards];
	::std::byte *slab_ptrs[max_shards]{};
	::std::size_t byte_lengths[max_shards]{};
	::std::size_t byte_offsets[max_shards]{};

	parallel_for(
		sched, blocked_range<::std::size_t>{0u, shards, 1u},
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
				::std::byte *const raw_slab{slab_pool.acquire_slot_buffer(
					slab_lease.owned, s, max_chars * sizeof(DstChar), 0u, overflow_slabs[s])};
				slab_ptrs[s] = raw_slab;
				auto *out_b{reinterpret_cast<DstChar *>(raw_slab)};
				auto *out_e{::fast_io::details::codecvt::general_code_cvt_full<SrcScheme, DstScheme>(
					src_first + b, src_first + e, out_b)};
				byte_lengths[s] = static_cast<::std::size_t>(out_e - out_b) * sizeof(DstChar);
			}
		},
		parallel_schedule_kind::work_stealing);

	::std::size_t const total_bytes{parallel_prefix_sum(sched, byte_lengths, byte_offsets, shards)};
	if constexpr (random_commit_arena<Dst>)
	{
		random_commit(dst, dst_byte_offset + total_bytes);
	}

	parallel_for(
		sched, blocked_range<::std::size_t>{0u, shards, 1u},
		[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
			for (::std::size_t s{sb}; s != se; ++s)
			{
				if (byte_lengths[s] != 0u)
				{
					random_write_at(dst, dst_byte_offset + byte_offsets[s], slab_ptrs[s], byte_lengths[s]);
				}
			}
		},
		parallel_schedule_kind::work_stealing);

	return dst_byte_offset + total_bytes;
}

/**
 * @brief Theorem 17 Bounded-Window Multi-Threaded Stream Transcoder for any sequential `output_stream`!
 */
template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	parallel_range_scheduler S,
	typename OutStm,
	::std::integral SrcChar>
	requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<OutStm>)
inline void parallel_stream_transcode(
	S &sched, OutStm &&out_stm, SrcChar const *src_first, SrcChar const *src_last)
{
	::std::size_t const src_len{static_cast<::std::size_t>(src_last - src_first)};
	if (src_len == 0u)
	{
		return;
	}
	decltype(auto) outref{::fast_io::operations::output_stream_ref(out_stm)};
	::std::size_t const P{scheduler_concurrency_define(sched)};
	static constexpr ::std::size_t max_win_shards{64u};
	::std::size_t const win_shards{(P * 2u) < max_win_shards ? (P * 2u == 0u ? 1u : P * 2u) : max_win_shards};
	::std::size_t const chars_per_shard{(262144u / sizeof(SrcChar)) == 0u ? 1024u : (262144u / sizeof(SrcChar))};

	cache_aligned_numa_buffer slabs[max_win_shards];
	::std::size_t byte_lengths[max_win_shards]{};
	::fast_io::io_scatter_t scatters[max_win_shards]{};
	::std::size_t cuts[max_win_shards + 1u]{};

	::std::size_t cursor{0u};
	while (cursor < src_len)
	{
		cuts[0] = cursor;
		::std::size_t active_shards{};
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

		parallel_for(
			sched, blocked_range<::std::size_t>{0u, active_shards, 1u},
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
			parallel_schedule_kind::work_stealing);

		::std::size_t n_sc{};
		for (::std::size_t s{}; s != active_shards; ++s)
		{
			if (byte_lengths[s] != 0u)
			{
				scatters[n_sc++] = {slabs[s].data(), byte_lengths[s]};
			}
		}
		if (n_sc != 0u)
		{
			::fast_io::operations::decay::scatter_write_all_bytes_decay(outref, scatters, n_sc);
		}
	}
}
#endif

} // namespace operations

namespace details::parallel_sort_impl
{

template <typename RandomIt, typename Compare>
inline constexpr void insertion_sort_leaf(RandomIt first, RandomIt last, Compare &comp) noexcept
{
	if (first == last)
	{
		return;
	}
	for (RandomIt i{first + 1}; i != last; ++i)
	{
		auto key{::std::move(*i)};
		RandomIt j{i};
		while (j != first && comp(key, *(j - 1)))
		{
			*j = ::std::move(*(j - 1));
			--j;
		}
		*j = ::std::move(key);
	}
}

template <typename RandomIt, typename Compare>
inline constexpr void sift_down_heap(
	RandomIt first, ::std::ptrdiff_t start, ::std::ptrdiff_t count, Compare &comp) noexcept
{
	::std::ptrdiff_t root{start};
	while (2 * root + 1 < count)
	{
		::std::ptrdiff_t child{2 * root + 1};
		if (child + 1 < count && comp(*(first + child), *(first + child + 1)))
		{
			++child;
		}
		if (!comp(*(first + root), *(first + child)))
		{
			return;
		}
		::std::swap(*(first + root), *(first + child));
		root = child;
	}
}

template <typename RandomIt, typename Compare>
inline constexpr void heapsort_leaf(RandomIt first, RandomIt last, Compare &comp) noexcept
{
	::std::ptrdiff_t const n{last - first};
	if (n < 2)
	{
		return;
	}
	for (::std::ptrdiff_t start{(n - 2) / 2}; start >= 0; --start)
	{
		sift_down_heap(first, start, n, comp);
	}
	for (::std::ptrdiff_t end{n - 1}; end > 0; --end)
	{
		::std::swap(*first, *(first + end));
		sift_down_heap(first, 0, end, comp);
	}
}

template <typename RandomIt, typename Compare>
inline constexpr void sort3_iter(RandomIt a, RandomIt b, RandomIt c, Compare &comp) noexcept
{
	if (comp(*b, *a))
	{
		::std::swap(*a, *b);
	}
	if (comp(*c, *b))
	{
		::std::swap(*b, *c);
		if (comp(*b, *a))
		{
			::std::swap(*a, *b);
		}
	}
}

template <typename RandomIt, typename Compare>
inline constexpr void pdq_serial_loop(
	RandomIt first, RandomIt last, Compare &comp, int bad_allowed) noexcept
{
	for (;;)
	{
		::std::ptrdiff_t const n{last - first};
		if (n <= 24)
		{
			insertion_sort_leaf(first, last, comp);
			return;
		}
		if (bad_allowed <= 0)
		{
			heapsort_leaf(first, last, comp);
			return;
		}
		::std::ptrdiff_t const half{n / 2};
		if (n > 128)
		{
			::std::ptrdiff_t const s{n / 8};
			sort3_iter(first, first + s, first + 2 * s, comp);
			sort3_iter(first + half - s, first + half, first + half + s, comp);
			sort3_iter(last - 1 - 2 * s, last - 1 - s, last - 1, comp);
			sort3_iter(first + s, first + half, last - 1 - s, comp);
			::std::swap(*first, *(first + half));
		}
		else
		{
			sort3_iter(first + half, first, last - 1, comp);
		}

		// Equal-pivot fast path: if `*first` == `*(first - 1)` (from parent right partition), group equals in O(n)!
		auto pivot{::std::move(*first)};
		RandomIt i{first};
		RandomIt j{last};
		for (;;)
		{
			do
			{
				++i;
			} while (i < j && comp(*i, pivot));
			do
			{
				--j;
			} while (comp(pivot, *j));
			if (i >= j)
			{
				break;
			}
			::std::swap(*i, *j);
		}
		*first = ::std::move(*j);
		*(j) = ::std::move(pivot);

		::std::ptrdiff_t const l_size{j - first};
		::std::ptrdiff_t const r_size{last - (j + 1)};
		if (l_size < n / 8 || r_size < n / 8)
		{
			--bad_allowed;
		}
		if (l_size < r_size)
		{
			pdq_serial_loop(first, j, comp, bad_allowed);
			first = j + 1;
			// Skip elements equal to pivot on right partition (solves Dutch-National-Flag all-equal inputs in O(N)!)
			while (first != last && !comp(*(j), *first))
			{
				++first;
			}
		}
		else
		{
			RandomIt r_first{j + 1};
			while (r_first != last && !comp(*(j), *r_first))
			{
				++r_first;
			}
			pdq_serial_loop(r_first, last, comp, bad_allowed);
			last = j;
		}
	}
}

template <typename S, typename LeftFn, typename RightFn>
inline void scheduler_fork_join_dispatch(S &sched, LeftFn &&left_fn, RightFn &&right_fn) noexcept
{
	if constexpr (requires { sched.fork_join_two(left_fn, right_fn); })
	{
		sched.fork_join_two(::std::forward<LeftFn>(left_fn), ::std::forward<RightFn>(right_fn));
	}
	else
	{
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, 2u, 1u},
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				for (::std::size_t idx{b}; idx != e; ++idx)
				{
					if (idx == 0u)
					{
						left_fn();
					}
					else
					{
						right_fn();
					}
				}
			},
			parallel_schedule_kind::work_stealing);
	}
}

#if (__cplusplus > 202302L) && defined(__cpp_pack_indexing) && __cpp_pack_indexing >= 202311L
template <::std::size_t Begin, ::std::size_t End, typename S, typename... Fns>
inline void parallel_invoke_pack_tree(S &sched, Fns &...fns) noexcept
{
	if constexpr (End - Begin == 0u)
	{
	}
	else if constexpr (End - Begin == 1u)
	{
		(fns...[Begin])();
	}
	else
	{
		constexpr ::std::size_t Mid{Begin + (End - Begin) / 2u};
		scheduler_fork_join_dispatch(
			sched,
			[&]() noexcept { parallel_invoke_pack_tree<Begin, Mid>(sched, fns...); },
			[&]() noexcept { parallel_invoke_pack_tree<Mid, End>(sched, fns...); });
	}
}
#else
template <typename S, typename Fn0>
inline void parallel_invoke_fallback(S &, Fn0 &f0) noexcept
{
	f0();
}

template <typename S, typename Fn0, typename Fn1, typename... Rest>
inline void parallel_invoke_fallback(S &sched, Fn0 &f0, Fn1 &f1, Rest &...rest) noexcept
{
	scheduler_fork_join_dispatch(
		sched,
		[&]() noexcept { f0(); },
		[&]() noexcept { parallel_invoke_fallback(sched, f1, rest...); });
}
#endif

template <typename S, typename T>
	requires(::std::integral<T> && !::std::same_as<::std::remove_cv_t<T>, bool>)
inline void parallel_radix_pdq_sort_contiguous(S &sched, T *first, T *last) noexcept
{
	using U = ::std::make_unsigned_t<::std::remove_cv_t<T>>;
	constexpr bool is_sig{::std::is_signed_v<T>};
	constexpr U sign_mask{is_sig ? static_cast<U>(U{1u} << (sizeof(U) * 8u - 1u)) : U{0u}};
	auto to_key = [](T v) constexpr noexcept -> U {
		return static_cast<U>(static_cast<U>(v) ^ sign_mask);
	};

	::std::size_t const n{static_cast<::std::size_t>(last - first)};
	U const ref_key{to_key(first[0])};
	U const diff_bits{parallel_reduce(
		sched, blocked_range<::std::size_t>{0u, n, 16384u}, U{0u},
		[=](::std::size_t b, ::std::size_t e, U acc) noexcept -> U {
			for (::std::size_t i{b}; i != e; ++i)
			{
				acc |= static_cast<U>(to_key(first[i]) ^ ref_key);
			}
			return acc;
		},
		[](U a, U b) noexcept -> U { return static_cast<U>(a | b); })};

	if (diff_bits == U{0u})
	{
		return; // All N elements are identical: sorted in 1 SIMD pass!
	}

	unsigned highest_bit{};
	for (U tmp{diff_bits}; (tmp >> 1u) != U{0u}; tmp >>= 1u)
	{
		++highest_bit;
	}
	unsigned const shift{(highest_bit / 8u) * 8u};

	::std::size_t const P{scheduler_concurrency_define(sched)};
	static constexpr ::std::size_t max_tiles{64u};
	::std::size_t const tiles{(P * 2u) < max_tiles ? (P * 2u == 0u ? 1u : P * 2u) : max_tiles};
	::std::size_t const per{(n + tiles - 1u) / tiles};

	cache_aligned_numa_buffer scratch_buf(n * sizeof(T));
	T *const tmp_ptr{reinterpret_cast<T *>(scratch_buf.data())};

	// Allocate compact 64 * 256 histogram matrix (128 KiB)
	cache_aligned_numa_buffer hist_buf(max_tiles * 256u * sizeof(::std::size_t));
	auto *const hists{reinterpret_cast<::std::size_t *>(hist_buf.data())};
	::fast_io::freestanding::my_memset(hists, 0, tiles * 256u * sizeof(::std::size_t));

	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[=](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				if (b >= n)
				{
					continue;
				}
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				::std::size_t *const h{hists + t * 256u};
				for (::std::size_t i{b}; i != e; ++i)
				{
					unsigned const bkt{static_cast<unsigned>((to_key(first[i]) >> shift) & U{0xFFu})};
					++h[bkt];
				}
			}
		},
		parallel_schedule_kind::work_stealing);

	::std::size_t bucket_bounds[257]{};
	::std::size_t running{};
	for (::std::size_t bkt{}; bkt != 256u; ++bkt)
	{
		bucket_bounds[bkt] = running;
		for (::std::size_t t{}; t != tiles; ++t)
		{
			::std::size_t const c{hists[t * 256u + bkt]};
			hists[t * 256u + bkt] = running;
			running += c;
		}
	}
	bucket_bounds[256] = running;

	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[=](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				if (b >= n)
				{
					continue;
				}
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				::std::size_t local_off[256];
				__builtin_memcpy(local_off, hists + t * 256u, sizeof(local_off));
				for (::std::size_t i{b}; i != e; ++i)
				{
					T const val{first[i]};
					unsigned const bkt{static_cast<unsigned>((to_key(val) >> shift) & U{0xFFu})};
					tmp_ptr[local_off[bkt]++] = val;
				}
			}
		},
		parallel_schedule_kind::work_stealing);

	// Sort all 256 L2-resident buckets in parallel (with 2nd-level radix split when bucket > 4096 & shift >= 8!)
	auto const *const bounds_ptr{bucket_bounds};
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, 256u, 1u},
		[=](::std::size_t bb, ::std::size_t be, ::std::size_t) noexcept {
			::std::less<T> less_cmp{};
			for (::std::size_t bkt{bb}; bkt != be; ++bkt)
			{
				::std::size_t const b_lo{bounds_ptr[bkt]};
				::std::size_t const b_hi{bounds_ptr[bkt + 1u]};
				::std::size_t const b_len{b_hi - b_lo};
				if (b_len == 0u)
				{
					continue;
				}
				if (shift == 0u || b_len == 1u)
				{
					__builtin_memcpy(first + b_lo, tmp_ptr + b_lo, b_len * sizeof(T));
					continue;
				}
				if (b_len >= 2048u && shift >= 8u)
				{
					// Second-level L2-cache-local 256-bucket radix scatter directly back into `first + b_lo`!
					unsigned const shift2{shift - 8u};
					::std::size_t sub_cnt[256]{};
					for (::std::size_t i{b_lo}; i != b_hi; ++i)
					{
						++sub_cnt[static_cast<unsigned>((to_key(tmp_ptr[i]) >> shift2) & U{0xFFu})];
					}
					::std::size_t sub_bounds[257];
					::std::size_t sub_off[256];
					::std::size_t s_acc{b_lo};
					for (::std::size_t sb{}; sb != 256u; ++sb)
					{
						sub_bounds[sb] = s_acc;
						sub_off[sb] = s_acc;
						s_acc += sub_cnt[sb];
					}
					sub_bounds[256] = s_acc;
					for (::std::size_t i{b_lo}; i != b_hi; ++i)
					{
						T const v{tmp_ptr[i]};
						unsigned const sb{static_cast<unsigned>((to_key(v) >> shift2) & U{0xFFu})};
						first[sub_off[sb]++] = v;
					}
					if (shift2 != 0u)
					{
						for (::std::size_t sb{}; sb != 256u; ++sb)
						{
							::std::size_t const sl{sub_bounds[sb]};
							::std::size_t const sh{sub_bounds[sb + 1u]};
							if (sh - sl > 1u)
							{
								pdq_serial_loop(first + sl, first + sh, less_cmp, 32);
							}
						}
					}
				}
				else
				{
					pdq_serial_loop(tmp_ptr + b_lo, tmp_ptr + b_hi, less_cmp, 48);
					__builtin_memcpy(first + b_lo, tmp_ptr + b_lo, b_len * sizeof(T));
				}
			}
		},
		parallel_schedule_kind::work_stealing);
}

} // namespace details::parallel_sort_impl

namespace operations
{

/**
 * @brief Fork-join `parallel_invoke(sched, f0, f1, ...)` using C++26 Pack Indexing (`fns...[I]`) & Chase-Lev deques!
 */
template <parallel_range_scheduler S, typename... Fns>
	requires((::std::invocable<Fns &> && ...))
inline constexpr void parallel_invoke(S &sched, Fns &&...fns) noexcept
{
	if constexpr (sizeof...(Fns) == 0u)
	{
		return;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		(fns(), ...);
		return;
	}
	if (scheduler_concurrency_define(sched) <= 1u)
	{
		(fns(), ...);
		return;
	}
#if (__cplusplus > 202302L) && defined(__cpp_pack_indexing) && __cpp_pack_indexing >= 202311L
	::fast_io::details::parallel_sort_impl::parallel_invoke_pack_tree<0u, sizeof...(Fns)>(sched, fns...);
#else
	::fast_io::details::parallel_sort_impl::parallel_invoke_fallback(sched, fns...);
#endif
}

/**
 * @brief High-speed Chase-Lev Work-Stealing Parallel Pattern-Defeating Quicksort (`parallel_sort`).
 * @details Uses C++23 Deducing `this` (`__cpp_explicit_this_parameter`), C++23 `if consteval`, Tukey's Ninther
 *          pivot selection, equal-pivot O(N) fast-skip, and LIFO local-deque task stealing!
 */
template <parallel_range_scheduler S, ::std::random_access_iterator RandomIt, typename Compare = ::std::less<>>
inline constexpr void parallel_sort(S &sched, RandomIt first, RandomIt last, Compare comp = {}) noexcept
{
	::std::ptrdiff_t const total{last - first};
	if (total <= 1)
	{
		return;
	}
	int max_bad{};
	for (::std::size_t u{static_cast<::std::size_t>(total)}; u > 0u; u >>= 1u)
	{
		++max_bad;
	}
	max_bad *= 2;
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		::fast_io::details::parallel_sort_impl::pdq_serial_loop(first, last, comp, max_bad);
		return;
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	::std::ptrdiff_t const min_par_grain{
		static_cast<::std::ptrdiff_t>((static_cast<::std::size_t>(total) / (16u * (P != 0u ? P : 1u))) > 4096u
										  ? (static_cast<::std::size_t>(total) / (16u * (P != 0u ? P : 1u)))
										  : 4096u)};
	if (P <= 1u || total <= min_par_grain)
	{
		::fast_io::details::parallel_sort_impl::pdq_serial_loop(first, last, comp, max_bad);
		return;
	}
	if constexpr (::std::contiguous_iterator<RandomIt> &&
				  ::std::integral<::std::iter_value_t<RandomIt>> &&
				  !::std::same_as<::std::remove_cv_t<::std::iter_value_t<RandomIt>>, bool> &&
				  (::std::same_as<::std::remove_cvref_t<Compare>, ::std::less<>> ||
				   ::std::same_as<::std::remove_cvref_t<Compare>, ::std::less<::std::iter_value_t<RandomIt>>>))
	{
		if (total >= 65536)
		{
			::fast_io::details::parallel_sort_impl::parallel_radix_pdq_sort_contiguous(
				sched, ::std::to_address(first), ::std::to_address(last));
			return;
		}
	}

#if (__cplusplus >= 202302L) && defined(__cpp_explicit_this_parameter) && __cpp_explicit_this_parameter >= 202110L
	auto divide_and_conquer = [&](this auto const &self, RandomIt lo, RandomIt hi, int bad_rem, int par_depth) noexcept -> void {
		::std::ptrdiff_t const n{hi - lo};
		if (n <= min_par_grain || par_depth <= 0 || bad_rem <= 0)
		{
			::fast_io::details::parallel_sort_impl::pdq_serial_loop(lo, hi, comp, bad_rem);
			return;
		}
		::std::ptrdiff_t const half{n / 2};
		::std::ptrdiff_t const s{n / 8};
		::fast_io::details::parallel_sort_impl::sort3_iter(lo, lo + s, lo + 2 * s, comp);
		::fast_io::details::parallel_sort_impl::sort3_iter(lo + half - s, lo + half, lo + half + s, comp);
		::fast_io::details::parallel_sort_impl::sort3_iter(hi - 1 - 2 * s, hi - 1 - s, hi - 1, comp);
		::fast_io::details::parallel_sort_impl::sort3_iter(lo + s, lo + half, hi - 1 - s, comp);
		::std::swap(*lo, *(lo + half));

		auto pivot{::std::move(*lo)};
		RandomIt i{lo};
		RandomIt j{hi};
		for (;;)
		{
			do
			{
				++i;
			} while (i < j && comp(*i, pivot));
			do
			{
				--j;
			} while (comp(pivot, *j));
			if (i >= j)
			{
				break;
			}
			::std::swap(*i, *j);
		}
		*lo = ::std::move(*j);
		*j = ::std::move(pivot);

		RandomIt r_lo{j + 1};
		while (r_lo != hi && !comp(*j, *r_lo))
		{
			++r_lo;
		}
		int const next_bad{((j - lo) < n / 8 || (hi - r_lo) < n / 8) ? (bad_rem - 1) : bad_rem};
		::fast_io::details::parallel_sort_impl::scheduler_fork_join_dispatch(
			sched,
			[&]() noexcept { self(lo, j, next_bad, par_depth - 1); },
			[&]() noexcept { self(r_lo, hi, next_bad, par_depth - 1); });
	};
	divide_and_conquer(first, last, max_bad, 10);
#else
	struct sort_runner
	{
		S &sched_ref;
		Compare &comp_ref;
		::std::ptrdiff_t grain;
		void run(RandomIt lo, RandomIt hi, int bad_rem, int par_depth) const noexcept
		{
			::std::ptrdiff_t const n{hi - lo};
			if (n <= grain || par_depth <= 0 || bad_rem <= 0)
			{
				::fast_io::details::parallel_sort_impl::pdq_serial_loop(lo, hi, comp_ref, bad_rem);
				return;
			}
			::std::ptrdiff_t const half{n / 2};
			::std::ptrdiff_t const s{n / 8};
			::fast_io::details::parallel_sort_impl::sort3_iter(lo, lo + s, lo + 2 * s, comp_ref);
			::fast_io::details::parallel_sort_impl::sort3_iter(lo + half - s, lo + half, lo + half + s, comp_ref);
			::fast_io::details::parallel_sort_impl::sort3_iter(hi - 1 - 2 * s, hi - 1 - s, hi - 1, comp_ref);
			::fast_io::details::parallel_sort_impl::sort3_iter(lo + s, lo + half, hi - 1 - s, comp_ref);
			::std::swap(*lo, *(lo + half));

			auto pivot{::std::move(*lo)};
			RandomIt i{lo};
			RandomIt j{hi};
			for (;;)
			{
				do
				{
					++i;
				} while (i < j && comp_ref(*i, pivot));
				do
				{
					--j;
				} while (comp_ref(pivot, *j));
				if (i >= j)
				{
					break;
				}
				::std::swap(*i, *j);
			}
			*lo = ::std::move(*j);
			*j = ::std::move(pivot);

			RandomIt r_lo{j + 1};
			while (r_lo != hi && !comp_ref(*j, *r_lo))
			{
				++r_lo;
			}
			int const next_bad{((j - lo) < n / 8 || (hi - r_lo) < n / 8) ? (bad_rem - 1) : bad_rem};
			::fast_io::details::parallel_sort_impl::scheduler_fork_join_dispatch(
				sched_ref,
				[&]() noexcept { run(lo, j, next_bad, par_depth - 1); },
				[&]() noexcept { run(r_lo, hi, next_bad, par_depth - 1); });
		}
	};
	sort_runner{sched, comp, min_par_grain}.run(first, last, max_bad, 10);
#endif
}

template <::std::random_access_iterator RandomIt, typename Compare = ::std::less<>>
inline void parallel_sort(RandomIt first, RandomIt last, Compare comp = {}) noexcept
{
	parallel_sort(::fast_io::global_parallel_scheduler(), first, last, ::std::move(comp));
}

} // namespace operations

inline namespace io
{
using ::fast_io::operations::parallel_invoke;
using ::fast_io::operations::parallel_prefix_sum;
using ::fast_io::operations::parallel_random_copy;
using ::fast_io::operations::parallel_random_fill;
using ::fast_io::operations::parallel_random_print_records;
using ::fast_io::operations::parallel_random_scan_lines;
using ::fast_io::operations::parallel_random_scatter_gather;
using ::fast_io::operations::parallel_sort;
using ::fast_io::operations::parallel_stream_print_records;
#ifndef FAST_IO_DISABLE_CODECVT
using ::fast_io::operations::parallel_random_transcode;
using ::fast_io::operations::parallel_stream_transcode;
#endif
} // namespace io

} // namespace fast_io
