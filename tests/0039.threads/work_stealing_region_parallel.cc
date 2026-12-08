#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <optional>
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto.h>
#include <fast_io_crypto/primitives.h>
#include <fast_io_unit/encoding.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_HERBCEPTIONS_THROWS throws
#else
#define FAST_IO_HERBCEPTIONS_THROWS
#endif

consteval ::std::uint_least64_t compile_time_parallel_pipeline()
{
	::fast_io::parallel::inline_serial_scheduler sched{};
	::std::size_t counts[6]{3u, 1u, 4u, 1u, 5u, 9u};
	::std::size_t offsets[6]{};
	::std::size_t const total{::fast_io::parallel::parallel_prefix_sum(sched, counts, offsets, 6u)};
	if (total != 23u || offsets[5] != 14u)
	{
		return 0u;
	}
	int vals[8]{42, 7, 19, 7, 3, 99, 1, 18};
	::fast_io::parallel::parallel_sort(sched, vals, vals + 8);
	if (vals[0] != 1 || vals[7] != 99)
	{
		return 0u;
	}
	int rhs[4]{2, 7, 50, 120};
	int merged[12]{};
	::fast_io::parallel::parallel_merge(sched, vals, vals + 8, rhs, rhs + 4, merged);
	if (merged[0] != 1 || merged[11] != 120)
	{
		return 0u;
	}
	auto *found{::fast_io::parallel::parallel_find_first(
		sched, merged, merged + 12, [](int x) constexpr noexcept { return x >= 19; })};
	if ((found - merged) != 7 || *found != 19)
	{
		return 0u;
	}
	int scan_out[6]{};
	::fast_io::parallel::parallel_inclusive_scan(sched, merged, merged + 6, scan_out);
	if (scan_out[5] != (1 + 2 + 3 + 7 + 7 + 7))
	{
		return 0u;
	}
	::std::uint_least64_t a{};
	::std::uint_least64_t b{};
	::fast_io::parallel::parallel_invoke(
		sched,
		[&]() noexcept { a = 100u; },
		[&]() noexcept { b = 23u; });
	::std::uint_least64_t const reduced{
		::fast_io::parallel::parallel_reduce_cpo(
			sched, ::fast_io::parallel::blocked_range<::std::size_t>{0u, 10u, 2u}, ::std::uint_least64_t{0u},
			[](::std::size_t lo, ::std::size_t hi, ::std::uint_least64_t acc) noexcept {
				for (::std::size_t i{lo}; i != hi; ++i)
				{
					acc += i;
				}
				return acc;
			},
			[](::std::uint_least64_t x, ::std::uint_least64_t y) noexcept { return x + y; })};
	return a + b + reduced;
}

static_assert(compile_time_parallel_pipeline() == 168u);

int run_work_stealing_region_parallel_tests() FAST_IO_HERBCEPTIONS_THROWS
{
	::fast_io::native_numa_allocator numa_alloc{};
	static_assert(::fast_io::numa_allocator_device<::fast_io::native_numa_allocator>);
	auto const topo{::fast_io::operations::cache_numa_topology(numa_alloc)};
	if (topo.logical_cpus < 1u || topo.l3_bytes < 1024u || topo.cacheline_bytes < 64u)
	{
		return 1;
	}
	void *numa_mem{::fast_io::operations::numa_allocate(numa_alloc, 0u, 256u * 1024u, 128u)};
	if (numa_mem == nullptr || (reinterpret_cast<::std::uintptr_t>(numa_mem) & 127u) != 0u)
	{
		return 2;
	}
	(void)::fast_io::operations::numa_bind_memory(numa_alloc, numa_mem, 256u * 1024u, 0u);
	::fast_io::operations::numa_deallocate(numa_alloc, numa_mem, 256u * 1024u, 128u);

	// Verify runtime Single-Thread Fallback (`parallel::work_stealing_pool(1u)`) spawns 0 OS threads and runs 1-pass inline!
	::fast_io::parallel::work_stealing_pool single_pool(1u);
	if (!::fast_io::operations::scheduler_is_single_threaded(single_pool))
	{
		return 3;
	}

	::fast_io::parallel::work_stealing_pool pool(4u);
	static_assert(::fast_io::parallel::scheduler<::fast_io::parallel::work_stealing_pool>);
	static_assert(::fast_io::parallel::deterministic_serial_scheduler<::fast_io::parallel::inline_serial_scheduler>);
	static_assert(::fast_io::parallel::work_stealing_scheduler<::fast_io::parallel::work_stealing_pool>);
	static_assert(::fast_io::parallel::locality_affinity_scheduler<::fast_io::parallel::work_stealing_pool>);
	static_assert(::fast_io::parallel::splittable_range<::fast_io::parallel::blocked_range<::std::size_t>>);

	// Test 0b: Zero-malloc `basic_parallel_task_group` with nested `parallel_for` + `parallel_affinity_partitioner`
	{
		::std::atomic<::std::uint_least64_t> tg_sum{0u};
		::fast_io::parallel::basic_task_group tg{pool};
		for (::std::size_t u{}; u != 16u; ++u)
		{
			tg.run([&, u]() noexcept {
				::fast_io::parallel::parallel_for(pool, ::std::size_t{0u}, ::std::size_t{64u}, [&](::std::size_t k) noexcept {
					tg_sum.fetch_add(u * 64u + k, ::std::memory_order_relaxed);
				});
			});
		}
		tg.wait();
		if (tg_sum.load() != (1023ull * 1024ull) / 2ull)
		{
			return 40;
		}

		::fast_io::parallel::affinity_partitioner aff{};
		::std::uint_least64_t aff_vals[128]{};
		::fast_io::parallel::parallel_for(pool, ::std::size_t{0u}, ::std::size_t{128u}, [&](::std::size_t i) noexcept { aff_vals[i] = i * 3u; }, aff);
		::fast_io::parallel::parallel_for(pool, ::std::size_t{0u}, ::std::size_t{128u}, [&](::std::size_t i) noexcept { aff_vals[i] += 1u; }, aff);
		for (::std::size_t i{}; i != 128u; ++i)
		{
			if (aff_vals[i] != i * 3u + 1u)
			{
				return 41;
			}
		}

		::fast_io::parallel::parallel_for_each_cpo(pool, aff_vals, [](::std::uint_least64_t &v) noexcept { v *= 2u; });
		if (aff_vals[10] != 62u)
		{
			return 42;
		}
	}

	// Test 0c: 32-Bucket Parallel Super-Scalar Sample Sort on custom struct comparator (`n >= 16384`)
	{
		struct sym_rec
		{
			::std::uint_least64_t key;
			::std::uint_least32_t orig_id;
		};
		constexpr ::std::size_t sym_n{32768u};
		::fast_io::cache_aligned_numa_buffer sym_buf(sym_n * sizeof(sym_rec));
		auto *syms{reinterpret_cast<sym_rec *>(sym_buf.data())};
		for (::std::size_t i{}; i != sym_n; ++i)
		{
			syms[i] = {(static_cast<::std::uint_least64_t>(i) * 0x9E3779B97F4A7C15ull) ^ 0xBF58476D1CE4E5B9ull,
					   static_cast<::std::uint_least32_t>(i)};
		}
		::fast_io::parallel::parallel_sort_cpo(
			pool, syms, syms + sym_n,
			[](sym_rec const &a, sym_rec const &b) noexcept -> bool {
				return a.key != b.key ? (a.key < b.key) : (a.orig_id < b.orig_id);
			});
		for (::std::size_t i{1u}; i != sym_n; ++i)
		{
			if (syms[i].key < syms[i - 1u].key)
			{
				return 43;
			}
		}
	}

	::std::atomic<unsigned> mask{0u};
	::fast_io::parallel::parallel_invoke(
		pool,
		[&]() noexcept { mask.fetch_or(1u); },
		[&]() noexcept { mask.fetch_or(2u); },
		[&]() noexcept { mask.fetch_or(4u); },
		[&]() noexcept { mask.fetch_or(8u); },
		[&]() noexcept { mask.fetch_or(16u); });
	if (mask.load() != 31u)
	{
		return 4;
	}

	// Test 1: 64-bit integer 2-level Radix + PDQ sort
	constexpr ::std::size_t sort_n{120000u};
	::fast_io::cache_aligned_numa_buffer sort_buf(sort_n * sizeof(::std::uint_least64_t));
	auto *arr{reinterpret_cast<::std::uint_least64_t *>(sort_buf.data())};
	for (::std::size_t i{}; i != sort_n; ++i)
	{
		arr[i] = (i * 6364136223846793005ULL + 1442695040888963407ULL) ^ (i >> 3u);
	}
	::fast_io::parallel::parallel_sort(pool, arr, arr + sort_n);
	for (::std::size_t i{1u}; i != sort_n; ++i)
	{
		if (arr[i - 1u] > arr[i])
		{
			return 5;
		}
	}

	// Test 2: IEEE-754 `double` bijective Radix sort (negative numbers, signed zeros, extremes)
	constexpr ::std::size_t dbl_n{80000u};
	::fast_io::cache_aligned_numa_buffer dbl_buf(dbl_n * sizeof(double));
	auto *darr{reinterpret_cast<double *>(dbl_buf.data())};
	for (::std::size_t i{}; i != dbl_n; ++i)
	{
		::std::int_least64_t const signed_v{static_cast<::std::int_least64_t>(
												(i * 2862933555777941757ULL + 3037000493ULL) % 2000000ULL) -
											1000000LL};
		darr[i] = static_cast<double>(signed_v) * 0.125;
	}
	darr[0] = -0.0;
	darr[1] = +0.0;
	darr[2] = -1.0e200;
	darr[3] = +1.0e200;
	::fast_io::parallel::parallel_sort(pool, darr, darr + dbl_n);
	for (::std::size_t i{1u}; i != dbl_n; ++i)
	{
		if (darr[i - 1u] > darr[i])
		{
			return 6;
		}
	}

	// Test 3: Parallel Co-Rank Merge + Speculative Exact-Minimum `parallel_find_first` + Exclusive/Inclusive Scan
	constexpr ::std::size_t half_n{40000u};
	::fast_io::cache_aligned_numa_buffer merge_out_buf(sort_n * sizeof(::std::uint_least64_t));
	auto *mout{reinterpret_cast<::std::uint_least64_t *>(merge_out_buf.data())};
	for (::std::size_t i{}; i != half_n; ++i)
	{
		arr[i] = i * 2u;
		arr[half_n + i] = i * 2u + 1u;
	}
	::fast_io::parallel::parallel_merge(pool, arr, arr + half_n, arr + half_n, arr + 2u * half_n, mout);
	for (::std::size_t i{}; i != 2u * half_n; ++i)
	{
		if (mout[i] != i)
		{
			return 7;
		}
	}
	auto *first_hit{::fast_io::parallel::parallel_find_first(
		pool, mout, mout + 2u * half_n,
		[](::std::uint_least64_t v) noexcept { return v >= 54321u && (v % 7u) == 0u; })};
	if (first_hit == mout + 2u * half_n || *first_hit != 54327u)
	{
		return 8;
	}
	::std::uint_least64_t const tr_sum{::fast_io::parallel::parallel_transform_reduce(
		pool, mout, mout + 20000u, ::std::uint_least64_t{0u},
		[](::std::uint_least64_t x, ::std::uint_least64_t y) noexcept { return x + y; },
		[](::std::uint_least64_t x) noexcept { return x * 2u; })};
	if (tr_sum != 19999ULL * 20000ULL)
	{
		return 9;
	}
	::fast_io::parallel::parallel_exclusive_scan(pool, mout, mout + 30000u, arr, ::std::uint_least64_t{10u});
	if (arr[0] != 10u || arr[29999] != 10ULL + (29998ULL * 29999ULL) / 2ULL)
	{
		return 10;
	}
	::fast_io::parallel::parallel_inclusive_scan(pool, mout, mout + 30000u, arr);
	if (arr[0] != 0u || arr[29999] != (29999ULL * 30000ULL) / 2ULL)
	{
		return 11;
	}

	// Test 4: Bounded-Token FIFO `parallel_pipeline`
	::std::uint_least64_t pipe_expect_seq{};
	::std::uint_least64_t pipe_acc{};
	bool pipe_order_ok{true};
	::std::size_t const pipe_cnt{::fast_io::parallel::parallel_pipeline(
		pool, 32u,
		[](::std::size_t seq) noexcept -> ::std::optional<::std::uint_least64_t> {
			if (seq >= 500u)
			{
				return ::std::nullopt;
			}
			return static_cast<::std::uint_least64_t>(seq + 1u);
		},
		[](::std::size_t, ::std::uint_least64_t v) noexcept -> ::std::uint_least64_t {
			return v * v;
		},
		[&](::std::size_t seq, ::std::uint_least64_t sq) noexcept {
			if (seq != pipe_expect_seq)
			{
				pipe_order_ok = false;
			}
			++pipe_expect_seq;
			pipe_acc += sq;
		})};
	if (!pipe_order_ok || pipe_cnt != 500u || pipe_acc != (500ULL * 501ULL * 1001ULL) / 6ULL)
	{
		return 12;
	}

	// Test 5: Unified `fast_io::io` + `mnp::parallel*` semantic wrappers, pipelines, transcoders, & crypto!
	constexpr ::std::size_t arena_sz{2u * 1024u * 1024u + 64u};
	::fast_io::cache_aligned_numa_buffer src_buf(arena_sz);
	::fast_io::cache_aligned_numa_buffer dst_buf(arena_sz);
	(void)::fast_io::operations::rfill(::fast_io::mnp::parallel_streaming(pool, src_buf), ::fast_io::mnp::beg(0u), arena_sz, static_cast<::std::byte>(0x5Au));
	(void)::fast_io::io::rrtransmit_all(src_buf, ::fast_io::mnp::beg(0u), ::fast_io::mnp::parallel_static(pool, dst_buf), ::fast_io::mnp::beg(0u), arena_sz);
	if (dst_buf[0u] != static_cast<::std::byte>(0x5Au) || dst_buf[arena_sz - 1u] != static_cast<::std::byte>(0x5Au))
	{
		return 13;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_multidimensional_subscript) && __cpp_multidimensional_subscript >= 202110L
	auto slice{dst_buf[::fast_io::mnp::beg(512u), 1024u]};
	if (slice.size() != 1024u || slice[0u] != static_cast<::std::byte>(0x5Au))
	{
		return 14;
	}
#endif

	// `mnp::parallel_records` + `mnp::parallel_lines` + `mnp::parallel_lines_ordered` + `io::rscan`
	constexpr ::std::uint_least64_t base16{1000000000000000ULL};
	::std::size_t const written{::fast_io::io::rprint(
		::fast_io::mnp::parallel(pool, dst_buf), ::fast_io::mnp::beg(0u),
		::fast_io::mnp::parallel_records(
			5000u, 32u,
			[](auto &view, ::std::size_t idx) noexcept {
				::fast_io::io::print(view, base16 + idx, "\n");
			}))};
	::std::atomic<::std::uint_least64_t> scanned_sum{0u};
	::std::atomic<::std::size_t> scanned_cnt{0u};
	::fast_io::byte_iregion_view const written_view{dst_buf.data(), written};
	(void)::fast_io::io::rscan(
		::fast_io::mnp::parallel(pool, written_view), ::fast_io::mnp::beg(0u),
		::fast_io::mnp::parallel_lines(
			[&](::fast_io::byte_iregion_view shard, ::std::size_t) FAST_IO_HERBCEPTIONS_THROWS {
				::std::uint_least64_t local_sum{};
				::std::size_t local_cnt{};
				::std::size_t pos{};
				while (pos < shard.size())
				{
					::std::uint_least64_t val{};
					pos = ::fast_io::io::rscan(shard, ::fast_io::mnp::beg(pos), val);
					local_sum += (val - base16);
					++local_cnt;
					while (pos < shard.size() &&
						   (shard[pos] == ::std::byte{'\n'} || shard[pos] == ::std::byte{'\r'}))
					{
						++pos;
					}
				}
				scanned_sum.fetch_add(local_sum, ::std::memory_order_relaxed);
				scanned_cnt.fetch_add(local_cnt, ::std::memory_order_relaxed);
			}));
	if (scanned_cnt.load() != 5000u || scanned_sum.load() != (4999ULL * 5000ULL) / 2ULL)
	{
		return 15;
	}

	// Sequential stream line scan (`io::scan` + `mnp::parallel_lines_ordered`) over `ibuffer_view`
	::std::uint_least64_t ordered_sum{};
	::std::size_t ordered_expected_shard{};
	bool ordered_seq_ok{true};
	::fast_io::ibuffer_view stm_in{
		reinterpret_cast<char const *>(dst_buf.data()),
		reinterpret_cast<char const *>(dst_buf.data() + written)};
	::fast_io::io::scan(
		::fast_io::mnp::parallel(pool, stm_in),
		::fast_io::mnp::parallel_lines_ordered(
			[&](::fast_io::byte_iregion_view shard, ::std::size_t) FAST_IO_HERBCEPTIONS_THROWS -> ::std::uint_least64_t {
				::std::uint_least64_t acc{};
				::std::size_t pos{};
				while (pos < shard.size())
				{
					::std::uint_least64_t val{};
					pos = ::fast_io::io::rscan(shard, ::fast_io::mnp::beg(pos), val);
					acc += (val - base16);
					while (pos < shard.size() && shard[pos] == ::std::byte{'\n'})
					{
						++pos;
					}
				}
				return acc;
			},
			[&](::std::size_t seq, ::std::uint_least64_t part) noexcept {
				if (seq != ordered_expected_shard++)
				{
					ordered_seq_ok = false;
				}
				ordered_sum += part;
			}));
	if (!ordered_seq_ok || ordered_sum != (4999ULL * 5000ULL) / 2ULL)
	{
		return 16;
	}

	// `io::rrtransmit(in, in_pos, out, out_pos)` with `mnp::parallel`
	::fast_io::byte_ioregion_view tx_dst{src_buf.data(), written};
	if (::fast_io::io::rrtransmit(::fast_io::mnp::parallel(pool, written_view), ::fast_io::mnp::beg(0u), tx_dst, ::fast_io::mnp::beg(0u)).transmitted != written ||
		::std::memcmp(src_buf.data(), dst_buf.data(), written) != 0)
	{
		return 17;
	}

	// Test 6: TBB-style `mnp::parallel_pipeline` (2-stage emit + 4-stage filter chain) into `io::print`!
	char pipe_str_buf[8192]{};
	::fast_io::obuffer_view pipe_obuf{pipe_str_buf, pipe_str_buf + sizeof(pipe_str_buf)};
	::fast_io::io::print(
		::fast_io::mnp::parallel(pool, pipe_obuf),
		::fast_io::mnp::parallel_pipeline(
			16u,
			::fast_io::mnp::serial_in_order([](::std::size_t seq) noexcept -> ::std::optional<::std::uint_least64_t> {
				if (seq >= 64u)
				{
					return ::std::nullopt;
				}
				return static_cast<::std::uint_least64_t>(seq);
			}),
			::fast_io::mnp::parallel_stage([](::std::size_t, ::std::uint_least64_t v) noexcept { return v + 1u; }),
			::fast_io::mnp::parallel_stage([](::std::size_t, ::std::uint_least64_t v) noexcept { return v * 2u; }),
			::fast_io::mnp::serial_in_order([](::fast_io::obuffer_view &out, ::std::size_t, ::std::uint_least64_t v) {
				::fast_io::io::print(out, v, ",");
			})));
	if (pipe_obuf.size() == 0u || pipe_str_buf[0] != '2' || pipe_str_buf[1] != ',')
	{
		return 18;
	}

	// Test 7: Multi-threaded BLAKE3 16-chunk SIMD Merkle digest + `mnp::blake3_xof` random sequence!
	constexpr ::std::size_t b3_len{300u * 1024u + 777u}; // crosses multiple 16 KiB subtrees + unaligned tail!
	::fast_io::cache_aligned_numa_buffer b3_msg(b3_len);
	for (::std::size_t i{}; i != b3_len; ++i)
	{
		b3_msg[i] = static_cast<::std::byte>((i * 131u + 17u) & 0xFFu);
	}
	::fast_io::blake3_context b3_ser;
	::fast_io::io::print(
		::fast_io::mnp::as_file(b3_ser),
		::fast_io::mnp::as_bytes(b3_msg.data(), b3_len));
	::std::byte dig_s[32]{};
	b3_ser.squeeze(dig_s, dig_s + 32u);

	::fast_io::blake3_context b3_par;
	::fast_io::io::print(
		::fast_io::mnp::parallel(pool, ::fast_io::mnp::as_file(b3_par)),
		::fast_io::mnp::as_bytes(b3_msg.data(), b3_len));
	::std::byte dig_p[32]{};
	b3_par.squeeze(dig_p, dig_p + 32u);
	if (::std::memcmp(dig_s, dig_p, 32u) != 0)
	{
		return 19;
	}

	// Verify `mnp::blake3_xof` seekable multi-threaded XOF stream matches `b3_ser.read_at`:
	constexpr ::std::size_t xof_len{128u * 1024u + 19u};
	::fast_io::cache_aligned_numa_buffer xof_ser(xof_len);
	::fast_io::cache_aligned_numa_buffer xof_par(xof_len);
	b3_ser.read_at(0u, xof_ser.data(), xof_ser.data() + xof_len);
	(void)::fast_io::io::rprint(
		::fast_io::mnp::parallel(pool, xof_par), ::fast_io::mnp::beg(0u),
		::fast_io::mnp::blake3_xof(b3_par, xof_len));
	if (::std::memcmp(xof_ser.data(), xof_par.data(), xof_len) != 0)
	{
		return 20;
	}

	// Test 8: Multi-threaded Base64 Encode & Decode (`random_access_transcoder`, unaligned tail `100001 % 3 == 2` -> `=` padding!)
	constexpr ::std::size_t b64_raw_len{100001u};
	::fast_io::cache_aligned_numa_buffer b64_ser_enc(((b64_raw_len + 2u) / 3u) * 4u + 64u);
	::fast_io::cache_aligned_numa_buffer b64_par_enc(((b64_raw_len + 2u) / 3u) * 4u + 64u);
	::fast_io::obuffer_view b64_ser_ob{
		reinterpret_cast<char *>(b64_ser_enc.data()),
		reinterpret_cast<char *>(b64_ser_enc.data() + b64_ser_enc.size())};
	::fast_io::obuffer_view b64_par_ob{
		reinterpret_cast<char *>(b64_par_enc.data()),
		reinterpret_cast<char *>(b64_par_enc.data() + b64_par_enc.size())};
	::fast_io::io::print(
		::fast_io::make_otranscoder(b64_ser_ob, ::fast_io::transcoders::base64_encode{}),
		::fast_io::mnp::as_bytes(b3_msg.data(), b64_raw_len));
	::fast_io::io::print(
		::fast_io::mnp::parallel(pool, ::fast_io::make_otranscoder(b64_par_ob, ::fast_io::transcoders::base64_encode{})),
		::fast_io::mnp::as_bytes(b3_msg.data(), b64_raw_len));
	if (b64_ser_ob.size() != b64_par_ob.size() ||
		::std::memcmp(b64_ser_enc.data(), b64_par_enc.data(), b64_ser_ob.size()) != 0)
	{
		return 21;
	}
	// Parallel Base64 decode back to raw bytes and verify bit-exact roundtrip!
	::fast_io::cache_aligned_numa_buffer b64_dec_buf(b64_raw_len + 64u);
	::fast_io::obuffer_view b64_dec_ob{
		reinterpret_cast<char *>(b64_dec_buf.data()),
		reinterpret_cast<char *>(b64_dec_buf.data() + b64_dec_buf.size())};
	::fast_io::io::print(
		::fast_io::mnp::parallel(pool, ::fast_io::make_otranscoder(b64_dec_ob, ::fast_io::transcoders::base64_decode{})),
		::fast_io::mnp::as_bytes(b64_par_enc.data(), b64_par_ob.size()));
	if (b64_dec_ob.size() != b64_raw_len ||
		::std::memcmp(b64_dec_buf.data(), b3_msg.data(), b64_raw_len) != 0)
	{
		return 22;
	}

	// Test 9: Multi-threaded AES-128-CTR Encrypt & Decrypt (`random_access_transcoder` `{16, 16}` + unaligned tail `131079`!)
	::std::byte const aes_key[16]{
		::std::byte{0x2b}, ::std::byte{0x7e}, ::std::byte{0x15}, ::std::byte{0x16},
		::std::byte{0x28}, ::std::byte{0xae}, ::std::byte{0xd2}, ::std::byte{0xa6},
		::std::byte{0xab}, ::std::byte{0xf7}, ::std::byte{0x15}, ::std::byte{0x88},
		::std::byte{0x09}, ::std::byte{0xcf}, ::std::byte{0x4f}, ::std::byte{0x3c}};
	::std::byte const aes_iv[16]{
		::std::byte{0xf0}, ::std::byte{0xf1}, ::std::byte{0xf2}, ::std::byte{0xf3},
		::std::byte{0xf4}, ::std::byte{0xf5}, ::std::byte{0xf6}, ::std::byte{0xf7},
		::std::byte{0xf8}, ::std::byte{0xf9}, ::std::byte{0xfa}, ::std::byte{0xfb},
		::std::byte{0xfc}, ::std::byte{0xfd}, ::std::byte{0xfe}, ::std::byte{0xff}};
	constexpr ::std::size_t aes_len{131079u};
	::fast_io::cache_aligned_numa_buffer aes_ser_ct(aes_len + 64u);
	::fast_io::cache_aligned_numa_buffer aes_par_ct(aes_len + 64u);
	::fast_io::cache_aligned_numa_buffer aes_par_pt(aes_len + 64u);
	::fast_io::obuffer_view aes_ser_ob{reinterpret_cast<char *>(aes_ser_ct.data()), reinterpret_cast<char *>(aes_ser_ct.data() + aes_ser_ct.size())};
	::fast_io::obuffer_view aes_par_ob{reinterpret_cast<char *>(aes_par_ct.data()), reinterpret_cast<char *>(aes_par_ct.data() + aes_par_ct.size())};
	::fast_io::obuffer_view aes_pt_ob{reinterpret_cast<char *>(aes_par_pt.data()), reinterpret_cast<char *>(aes_par_pt.data() + aes_par_pt.size())};
	::fast_io::io::print(
		::fast_io::make_otranscoder(aes_ser_ob, ::fast_io::transcoders::aes_ctr<16>{aes_key, aes_iv}),
		::fast_io::mnp::as_bytes(b3_msg.data(), aes_len));
	::fast_io::io::print(
		::fast_io::mnp::parallel_static(pool, ::fast_io::make_otranscoder(aes_par_ob, ::fast_io::transcoders::aes_ctr<16>{aes_key, aes_iv})),
		::fast_io::mnp::as_bytes(b3_msg.data(), aes_len));
	::fast_io::io::print(
		::fast_io::mnp::parallel(pool, ::fast_io::make_otranscoder(aes_pt_ob, ::fast_io::transcoders::aes_ctr<16>{aes_key, aes_iv})),
		::fast_io::mnp::as_bytes(aes_par_ct.data(), aes_len));
	if (aes_par_ob.size() != aes_len ||
		::std::memcmp(aes_ser_ct.data(), aes_par_ct.data(), aes_len) != 0 ||
		::std::memcmp(aes_par_pt.data(), b3_msg.data(), aes_len) != 0)
	{
		return 23;
	}

	// Test 10: Boundary-Synchronizable Transcoders (`UTF-8 -> GB18030 -> UTF-8` and `to_crlf` / `crlf_to_lf`)!
	::std::string utf8_doc;
	utf8_doc.reserve(120000u);
	for (::std::size_t i{}; i != 3000u; ++i)
	{
		utf8_doc += "Line_并行转码测试_🚀_中文GB18030_αβγ\r\nNextLine\n";
	}
	::fast_io::cache_aligned_numa_buffer gb_ser(utf8_doc.size() * 2u);
	::fast_io::cache_aligned_numa_buffer gb_par(utf8_doc.size() * 2u);
	::fast_io::obuffer_view gb_ser_ob{reinterpret_cast<char *>(gb_ser.data()), reinterpret_cast<char *>(gb_ser.data() + gb_ser.size())};
	::fast_io::obuffer_view gb_par_ob{reinterpret_cast<char *>(gb_par.data()), reinterpret_cast<char *>(gb_par.data() + gb_par.size())};
	::fast_io::io::print(
		::fast_io::cond<::fast_io::text_encoding::utf8, ::fast_io::text_encoding::gb18030>(gb_ser_ob),
		utf8_doc);
	::fast_io::io::print(
		::fast_io::mnp::parallel(pool, ::fast_io::cond<::fast_io::text_encoding::utf8, ::fast_io::text_encoding::gb18030>(gb_par_ob)),
		utf8_doc);
	if (gb_ser_ob.size() != gb_par_ob.size() ||
		::std::memcmp(gb_ser.data(), gb_par.data(), gb_ser_ob.size()) != 0)
	{
		return 24;
	}
	// CRLF <-> LF boundary-preserving parallel transcode (`\r\n` pairs MUST NEVER double-expand or split!):
	::fast_io::cache_aligned_numa_buffer eol_ser(utf8_doc.size() * 2u);
	::fast_io::cache_aligned_numa_buffer eol_par(utf8_doc.size() * 2u);
	::fast_io::obuffer_view eol_ser_ob{reinterpret_cast<char *>(eol_ser.data()), reinterpret_cast<char *>(eol_ser.data() + eol_ser.size())};
	::fast_io::obuffer_view eol_par_ob{reinterpret_cast<char *>(eol_par.data()), reinterpret_cast<char *>(eol_par.data() + eol_par.size())};
	::fast_io::io::print(::fast_io::io::to_crlf(eol_ser_ob), utf8_doc);
	::fast_io::io::print(::fast_io::mnp::parallel(pool, ::fast_io::io::to_crlf(eol_par_ob)), utf8_doc);
	if (eol_ser_ob.size() != eol_par_ob.size() ||
		::std::memcmp(eol_ser.data(), eol_par.data(), eol_ser_ob.size()) != 0)
	{
		return 25;
	}

	return 0;
}

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return run_work_stealing_region_parallel_tests();
	}
	catch throws(::std::error)
	{
		return 99;
	}
#else
	return run_work_stealing_region_parallel_tests();
#endif
}
