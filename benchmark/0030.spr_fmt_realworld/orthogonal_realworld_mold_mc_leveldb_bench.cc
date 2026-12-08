/*
 * Full-Dimensional Orthogonal (S/P/R x Sync/Async x 1T/MT x Transcoders) &
 * Real-World Systems Benchmark Suite:
 *   - [O1-O3] Orthogonal Async (io_uring) + Multi-Threading + Transcoder Matrix
 *   - [MOLD]  Linker Parallel Section Copy, Relocation Patching & .map Generation
 *   - [MC]    Minecraft Server (AllayMC-style) Encrypted Packets & Async Anvil (.mca) I/O
 *   - [LDB]   LevelDB / LSM-Tree Non-Transactional WAL, Parallel SSTable Compaction & Point Lookups
 */

#include <algorithm>
#include <array>
#include <charconv>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <format>
#include <fstream>
#include <future>
#include <mutex>
#include <string>
#include <string_view>
#include <unistd.h>
#include <vector>

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
#include <fmt/compile.h>
#include <fmt/format.h>
#include <fmt/os.h>
#endif

#include <fast_io.h>
#include <fast_io_crypto.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include <fast_io_unit/encoding.h>

namespace
{

using clock_type = ::std::chrono::steady_clock;

template <typename Fn>
[[nodiscard]] double measure_median_ns(int repeats, ::std::size_t ops, Fn &&fn)
{
	fn(); // warmup
	::std::vector<double> samples;
	samples.reserve(static_cast<::std::size_t>(repeats));
	for (int r{}; r < repeats; ++r)
	{
		auto const t0{clock_type::now()};
		fn();
		auto const t1{clock_type::now()};
		double const total_ns{::std::chrono::duration<double, ::std::nano>(t1 - t0).count()};
		samples.push_back(total_ns / static_cast<double>(ops));
	}
	::std::sort(samples.begin(), samples.end());
	return samples[samples.size() / 2u];
}

inline void print_header(::std::string_view title)
{
	::fast_io::fmt::print<"\n========================================================================================================\n{}\n========================================================================================================\n">(title);
}

inline void print_row(::std::string_view name, double ns_per_op, ::std::size_t bytes_per_op, double baseline_ns)
{
	double const mops{1000.0 / ns_per_op};
	double const mib_s{(static_cast<double>(bytes_per_op) * 1e9 / ns_per_op) / (1024.0 * 1024.0)};
	double const speedup{baseline_ns / ns_per_op};
	::fast_io::fmt::print<"  {:<52} | {:>8.2f} ns/op | {:>8.2f} Mop/s | {:>9.1f} MiB/s | {:>6.2f}x\n">(
		name, ns_per_op, mops, mib_s, speedup);
}

[[nodiscard]] constexpr ::std::uint_least32_t fast_crc32c_sw(::std::byte const *p, ::std::size_t n) noexcept
{
	::std::uint_least32_t crc{0xFFFFFFFFu};
	for (::std::size_t i{}; i != n; ++i)
	{
		crc ^= ::std::to_integer<::std::uint_least32_t>(p[i]);
		for (int b{}; b < 8; ++b)
		{
			crc = (crc >> 1u) ^ (0x82F63B78u & (0u - (crc & 1u)));
		}
	}
	return ~crc;
}

template <::std::size_t BatchSz, typename MakeOp>
inline void run_batched_wait_all(::std::size_t total, MakeOp &&make_op)
{
	using op_t = decltype(make_op(::std::size_t{0u}));
	::std::vector<op_t> batch;
	batch.reserve(BatchSz);
	for (::std::size_t base{}; base < total; base += BatchSz)
	{
		::std::size_t const cnt{(total - base) < BatchSz ? (total - base) : BatchSz};
		batch.clear();
		for (::std::size_t k{}; k != cnt; ++k)
		{
			batch.push_back(make_op(base + k));
		}
		::fast_io::async::wait_all_range(batch.data(), batch.data() + cnt);
	}
}

struct bench_packet_row
{
	::std::uint_least64_t tick{};
	::std::uint_least32_t entity_id{};
	double x{};
	double z{};
	::std::string_view tag{};
};

// ============================================================================
// 1. Orthogonal Matrix: S/P/R x Sync/Async/MT x Single & Stacked Transcoders
// ============================================================================
void run_section1_orthogonal_matrix(::std::string const &tmp_dir, ::fast_io::parallel::work_stealing_pool &pool, bool profile_only)
{
	constexpr ::std::size_t N_pkt{32768u};
	static constexpr ::std::array<::std::string_view, 4> tags{
		"chunk_delta_overworld", "entity_move_nether", "block_sync_end", "player_inv_ack"};
	::std::vector<bench_packet_row> pkts(N_pkt);
	for (::std::size_t i{}; i != N_pkt; ++i)
	{
		pkts[i] = {
			1000000ULL + i * 3ULL,
			static_cast<::std::uint_least32_t>(0x10000u + (i * 2654435761u)),
			static_cast<double>(static_cast<int>(i % 2048u) - 1024) * 0.25,
			static_cast<double>(static_cast<int>((i * 7u) % 2048u) - 1024) * 0.25,
			tags[i & 3u]};
	}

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

	// [O1] Transcoded Formatting: R + fmt::rprint + Base64 & Stacked (Base64 + AES-CTR) across Sync / Async / MT
	print_header("[O1] Orthogonal Transcoded Region Formatting (R + fmt::rprint + Base64 / AES-CTR, N=32,768)");
	{
		constexpr ::std::size_t slot_stride{128u};
		::std::vector<char> out_arena(N_pkt * slot_stride);
		::std::vector<::std::byte> cipher_arena(N_pkt * slot_stride);
		::std::size_t volatile sink{};

		double const ns_r_b64_sync{measure_median_ns(profile_only ? 3 : 5, N_pkt, [&] {
			::std::size_t sum{};
			for (::std::size_t i{}; i != N_pkt; ++i)
			{
				auto const &p{pkts[i]};
				::fast_io::oregion_view slot{out_arena.data() + i * slot_stride, slot_stride};
				auto b64{::fast_io::make_otranscoder<char>(slot, ::fast_io::transcoders::base64_encode{})};
				sum += ::fast_io::fmt::rprint<"{:016x}|{:#010x}|{:.2f}|{:.2f}|{}\n">(
					b64, ::fast_io::mnp::beg(0u), p.tick, p.entity_id, p.x, p.z, p.tag);
			}
			sink = sum;
		})};

		auto b64_async_coro = [](::std::vector<bench_packet_row> const &pkts_r, ::std::vector<char> &arena_r,
								 ::std::size_t &sum_r, ::std::size_t i) -> ::fast_io::async::task<void> {
			auto const &p{pkts_r[i]};
			::fast_io::oregion_view slot{arena_r.data() + i * slot_stride, slot_stride};
			auto b64{::fast_io::make_otranscoder<char>(slot, ::fast_io::transcoders::base64_encode{})};
			sum_r += co_await ::fast_io::fmt::rprint<"{:016x}|{:#010x}|{:.2f}|{:.2f}|{}\n">(
				::fast_io::mnp::async(b64), ::fast_io::mnp::beg(0u), p.tick, p.entity_id, p.x, p.z, p.tag);
		};
		double const ns_r_b64_async{measure_median_ns(profile_only ? 3 : 5, N_pkt, [&] {
			::std::size_t sum{};
			run_batched_wait_all<64u>(N_pkt, [&](::std::size_t i) {
				return b64_async_coro(pkts, out_arena, sum, i);
			});
			sink = sum;
		})};

		double const ns_r_b64_mt{measure_median_ns(profile_only ? 3 : 5, N_pkt, [&] {
			::fast_io::operations::parallel_for(
				pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, N_pkt, 256u},
				[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
					for (::std::size_t i{rng.begin()}; i != rng.end(); ++i)
					{
						auto const &p{pkts[i]};
						::fast_io::oregion_view slot{out_arena.data() + i * slot_stride, slot_stride};
						auto b64{::fast_io::make_otranscoder<char>(slot, ::fast_io::transcoders::base64_encode{})};
						(void)::fast_io::fmt::rprint<"{:016x}|{:#010x}|{:.2f}|{:.2f}|{}\n">(
							b64, ::fast_io::mnp::beg(0u), p.tick, p.entity_id, p.x, p.z, p.tag);
					}
				});
		})};

		double const ns_r_stacked_mt{measure_median_ns(profile_only ? 3 : 5, N_pkt, [&] {
			::fast_io::operations::parallel_for(
				pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, N_pkt, 256u},
				[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
					for (::std::size_t i{rng.begin()}; i != rng.end(); ++i)
					{
						auto const &p{pkts[i]};
						::fast_io::byte_oregion_view slot{cipher_arena.data() + i * slot_stride, slot_stride};
						auto stacked{::fast_io::make_otranscoder<char>(
							slot,
							::fast_io::transcoders::aes_ctr<16>{aes_key, aes_iv},
							::fast_io::transcoders::base64_encode{})};
						(void)::fast_io::fmt::rprint<"{:016x}|{:#010x}|{:.2f}|{:.2f}|{}\n">(
							stacked, ::fast_io::mnp::beg(0u), p.tick, p.entity_id, p.x, p.z, p.tag);
					}
				});
		})};

		// Baseline: std::format_to_n / {fmt} into scratch + manual Base64 encode
		static constexpr char b64_tbl[]{"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"};
		auto manual_b64 = [](char const *in, ::std::size_t len, char *out) noexcept -> ::std::size_t {
			::std::size_t o{};
			::std::size_t idx{};
			while (idx + 3u <= len)
			{
				unsigned const v{(static_cast<unsigned>(static_cast<unsigned char>(in[idx])) << 16u) |
								 (static_cast<unsigned>(static_cast<unsigned char>(in[idx + 1u])) << 8u) |
								 static_cast<unsigned>(static_cast<unsigned char>(in[idx + 2u]))};
				out[o++] = b64_tbl[(v >> 18u) & 63u];
				out[o++] = b64_tbl[(v >> 12u) & 63u];
				out[o++] = b64_tbl[(v >> 6u) & 63u];
				out[o++] = b64_tbl[v & 63u];
				idx += 3u;
			}
			if (idx < len)
			{
				unsigned v{static_cast<unsigned>(static_cast<unsigned char>(in[idx])) << 16u};
				out[o++] = b64_tbl[(v >> 18u) & 63u];
				if (idx + 1u < len)
				{
					v |= static_cast<unsigned>(static_cast<unsigned char>(in[idx + 1u])) << 8u;
					out[o++] = b64_tbl[(v >> 12u) & 63u];
					out[o++] = b64_tbl[(v >> 6u) & 63u];
					out[o++] = '=';
				}
				else
				{
					out[o++] = b64_tbl[(v >> 12u) & 63u];
					out[o++] = '=';
					out[o++] = '=';
				}
			}
			return o;
		};

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
		double const ns_libfmt_b64_1t{measure_median_ns(profile_only ? 3 : 5, N_pkt, [&] {
			::std::size_t sum{};
			char tmp[128];
			for (::std::size_t i{}; i != N_pkt; ++i)
			{
				auto const &p{pkts[i]};
				auto r{::fmt::format_to_n(tmp, sizeof(tmp), "{:016x}|{:#010x}|{:.2f}|{:.2f}|{}\n",
										  p.tick, p.entity_id, p.x, p.z, p.tag)};
				sum += manual_b64(tmp, r.size, out_arena.data() + i * slot_stride);
			}
			sink = sum;
		})};
#endif
		double const ns_std_b64_1t{measure_median_ns(profile_only ? 3 : 5, N_pkt, [&] {
			::std::size_t sum{};
			char tmp[128];
			for (::std::size_t i{}; i != N_pkt; ++i)
			{
				auto const &p{pkts[i]};
				auto r{::std::format_to_n(tmp, sizeof(tmp), "{:016x}|{:#010x}|{:.2f}|{:.2f}|{}\n",
										  p.tick, p.entity_id, p.x, p.z, p.tag)};
				sum += manual_b64(tmp, static_cast<::std::size_t>(r.size), out_arena.data() + i * slot_stride);
			}
			sink = sum;
		})};

		double const base_ns{
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
			ns_libfmt_b64_1t
#else
			ns_std_b64_1t
#endif
		};
		constexpr ::std::size_t avg_b{80u};
		print_row("fast_io::fmt::rprint + base64 (MT 16T)", ns_r_b64_mt, avg_b, base_ns);
		print_row("fast_io::fmt::rprint + base64+aes_ctr (MT 16T)", ns_r_stacked_mt, avg_b, base_ns);
		print_row("fast_io::fmt::rprint + base64 (1T Sync)", ns_r_b64_sync, avg_b, base_ns);
		print_row("fast_io::fmt::rprint + base64 (1T Async coro)", ns_r_b64_async, avg_b, base_ns);
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
		print_row("{fmt} format_to_n + Base64 (1T baseline)", ns_libfmt_b64_1t, avg_b, base_ns);
#endif
		print_row("C++23 std::format_to_n + Base64 (1T)", ns_std_b64_1t, avg_b, base_ns);
		(void)sink;
	}

	// [O2] Bulk 12 MiB Transcoding (Sync rtranscode vs MT Parallel rtranscode vs Async ptranscode)
	print_header("[O2] Bulk 12 MiB Payload Transcoding (Base64 & AES-CTR: 1T Sync vs 16T MT vs Async)");
	{
		constexpr ::std::size_t raw_bytes{12u * 1024u * 1024u};
		constexpr ::std::size_t b64_bytes{(raw_bytes / 3u) * 4u + 64u};
		::std::vector<char> src_text(raw_bytes, 'A');
		for (::std::size_t i{}; i != raw_bytes; ++i)
		{
			src_text[i] = static_cast<char>('0' + (i % 74u));
		}
		::std::vector<char> dst_b64(b64_bytes);
		::std::vector<::std::byte> dst_aes(raw_bytes);

		::fast_io::iregion_view in_reg{src_text.data(), raw_bytes};
		::fast_io::oregion_view out_b64_reg{dst_b64.data(), dst_b64.size()};
		::fast_io::byte_iregion_view in_byte_reg{reinterpret_cast<::std::byte const *>(src_text.data()), raw_bytes};
		::fast_io::byte_oregion_view out_aes_reg{dst_aes.data(), dst_aes.size()};

		double const ns_b64_mt{measure_median_ns(3, 1u, [&] {
			(void)::fast_io::operations::rtranscode(
				::fast_io::mnp::parallel(pool, in_reg), ::fast_io::mnp::beg(0u), raw_bytes,
				out_b64_reg, ::fast_io::mnp::beg(0u), ::fast_io::transcoders::base64_encode{});
		})};

		double const ns_b64_1t{measure_median_ns(3, 1u, [&] {
			(void)::fast_io::operations::rtranscode(
				in_reg, ::fast_io::mnp::beg(0u), raw_bytes, out_b64_reg, ::fast_io::mnp::beg(0u), ::fast_io::transcoders::base64_encode{});
		})};

		double const ns_aes_mt{measure_median_ns(3, 1u, [&] {
			(void)::fast_io::operations::rtranscode(
				::fast_io::mnp::parallel(pool, in_byte_reg), ::fast_io::mnp::beg(0u), raw_bytes,
				out_aes_reg, ::fast_io::mnp::beg(0u),
				::fast_io::transcoders::aes_ctr<16>{aes_key, aes_iv});
		})};

		double const ns_aes_1t{measure_median_ns(3, 1u, [&] {
			(void)::fast_io::operations::rtranscode(
				in_byte_reg, ::fast_io::mnp::beg(0u), raw_bytes, out_aes_reg, ::fast_io::mnp::beg(0u),
				::fast_io::transcoders::aes_ctr<16>{aes_key, aes_iv});
		})};

		::std::string const tc_in_path{tmp_dir + "/o2_tc_in.bin"};
		::std::string const tc_out_path{tmp_dir + "/o2_tc_out.bin"};
		{
			::fast_io::native_file nf{tc_in_path, ::fast_io::open_mode::out | ::fast_io::open_mode::trunc | ::fast_io::open_mode::creat};
			::fast_io::operations::write_all(nf, src_text.data(), src_text.data() + raw_bytes);
		}
		::fast_io::posix_file pf_in{tc_in_path, ::fast_io::open_mode::in};
		::fast_io::posix_file pf_out{tc_out_path, ::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::trunc | ::fast_io::open_mode::creat};

		double const ns_ptc_async{measure_median_ns(3, 1u, [&] {
			(void)::fast_io::operations::ptranscode(
				::fast_io::mnp::async(pf_in), ::fast_io::mnp::beg(0), raw_bytes,
				::fast_io::mnp::async(pf_out), ::fast_io::mnp::beg(0), ::fast_io::transcoders::base64_encode{})
				.get();
		})};

		double const ns_ptc_mt{measure_median_ns(3, 1u, [&] {
			(void)::fast_io::operations::ptranscode(
				::fast_io::mnp::parallel(pool, pf_in), ::fast_io::mnp::beg(0), raw_bytes,
				pf_out, ::fast_io::mnp::beg(0), ::fast_io::transcoders::base64_encode{});
		})};

		print_row("fast_io rtranscode Base64 (MT 16T SIMD)", ns_b64_mt, raw_bytes, ns_b64_1t);
		print_row("fast_io rtranscode Base64 (1T SIMD baseline)", ns_b64_1t, raw_bytes, ns_b64_1t);
		print_row("fast_io rtranscode AES-128-CTR (MT 16T AES-NI)", ns_aes_mt, raw_bytes, ns_aes_1t);
		print_row("fast_io rtranscode AES-128-CTR (1T AES-NI)", ns_aes_1t, raw_bytes, ns_aes_1t);
		print_row("fast_io file ptranscode Base64 (MT 16T)", ns_ptc_mt, raw_bytes, ns_ptc_async);
		print_row("fast_io file ptranscode Base64 (1T Async io_uring)", ns_ptc_async, raw_bytes, ns_ptc_async);
		::unlink(tc_in_path.c_str());
		::unlink(tc_out_path.c_str());
	}

	// [O3] High-QD Async io_uring Positioned Print & Scan (QD=64 wait_all vs Sync pread/pwrite vs std::async)
	print_header("[O3] Async io_uring Batched Positioned Print & Scan (QD=64, 4,096 slots x 64B)");
	{
		constexpr ::std::size_t N_slots{4096u};
		::std::string const pos_path{tmp_dir + "/o3_uring_slots.bin"};
		::fast_io::posix_file pf{pos_path, ::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::trunc | ::fast_io::open_mode::creat};
		int const raw_fd{pf.native_handle()};

		double const ns_async_pprint{measure_median_ns(profile_only ? 3 : 5, N_slots, [&] {
			run_batched_wait_all<64u>(N_slots, [&](::std::size_t i) {
				auto const &p{pkts[i]};
				return ::fast_io::fmt::pprint<"{:016x} 0x{:08x} {}\n">(
					::fast_io::mnp::async(pf), ::fast_io::mnp::beg(static_cast<::fast_io::intfpos_t>(i * 64u)),
					p.tick, p.entity_id, p.tag);
			});
		})};

		double const ns_sync_pwrite{measure_median_ns(profile_only ? 3 : 5, N_slots, [&] {
			char buf[64];
			for (::std::size_t i{}; i != N_slots; ++i)
			{
				auto const &p{pkts[i]};
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
				auto r{::fmt::format_to_n(buf, sizeof(buf), "{:016x} 0x{:08x} {}\n", p.tick, p.entity_id, p.tag)};
				::std::size_t const len{r.size};
#else
				auto r{::std::format_to_n(buf, sizeof(buf), "{:016x} 0x{:08x} {}\n", p.tick, p.entity_id, p.tag)};
				::std::size_t const len{static_cast<::std::size_t>(r.size)};
#endif
				if (::pwrite(raw_fd, buf, len, static_cast<::off_t>(i * 64u)) < 0) [[unlikely]]
				{
					::fast_io::fast_terminate();
				}
			}
		})};

		::std::uint_least64_t volatile scan_acc{};
		auto o3_pscan_coro = [](::fast_io::posix_file &pf_r, ::std::uint_least64_t &sum_r,
								::std::size_t i) -> ::fast_io::async::task<void> {
			::std::uint_least64_t tick{};
			::std::uint_least32_t eid{};
			(void)(co_await ::fast_io::io::pscan(
				::fast_io::mnp::async(pf_r), ::fast_io::mnp::beg(static_cast<::fast_io::intfpos_t>(i * 64u)),
				::fast_io::mnp::hex_get<false, true>(tick), ::fast_io::mnp::hex0x_get<false, true>(eid)));
			sum_r += tick ^ eid;
		};
		double const ns_async_pscan{measure_median_ns(profile_only ? 3 : 5, N_slots, [&] {
			::std::uint_least64_t local_sum{};
			run_batched_wait_all<64u>(N_slots, [&](::std::size_t i) {
				return o3_pscan_coro(pf, local_sum, i);
			});
			scan_acc = local_sum;
		})};

		double const ns_sync_pread_scan{measure_median_ns(profile_only ? 3 : 5, N_slots, [&] {
			::std::uint_least64_t local_sum{};
			char buf[64];
			for (::std::size_t i{}; i != N_slots; ++i)
			{
				auto const got{::pread(raw_fd, buf, sizeof(buf), static_cast<::off_t>(i * 64u))};
				if (got <= 0) [[unlikely]]
				{
					::fast_io::fast_terminate();
				}
				::std::uint_least64_t tick{};
				::std::uint_least32_t eid{};
				auto r1{::std::from_chars(buf, buf + got, tick, 16)};
				char const *p2{r1.ptr};
				while (p2 < buf + got && (*p2 == ' ' || *p2 == '0' || *p2 == 'x'))
				{
					++p2;
				}
				(void)::std::from_chars(p2, buf + got, eid, 16);
				local_sum += tick ^ eid;
			}
			scan_acc = local_sum;
		})};

		print_row("fast_io::fmt::pprint mnp::async (io_uring QD=64)", ns_async_pprint, 50u, ns_sync_pwrite);
		print_row("Sync {fmt}/std + ::pwrite64 loop (1T baseline)", ns_sync_pwrite, 50u, ns_sync_pwrite);
		print_row("fast_io::io::pscan mnp::async (io_uring QD=64)", ns_async_pscan, 50u, ns_sync_pread_scan);
		print_row("Sync ::pread64 + std::from_chars loop (1T base)", ns_sync_pread_scan, 50u, ns_sync_pread_scan);
		(void)scan_acc;
		::unlink(pos_path.c_str());
	}
}

// ============================================================================
// 2. Real-World Scenario 1: mold Linker Parallel Section & .map Output
// ============================================================================
void run_section2_mold_linker(::std::string const &tmp_dir, ::fast_io::parallel::work_stealing_pool &pool)
{
	print_header("[MOLD] Linker Output: 64 Object Sections (16 MiB) + 131k Relocs + 65k .map Rows");

	constexpr ::std::size_t num_objs{64u};
	constexpr ::std::size_t sec_sz{256u * 1024u}; // 64 * 256 KiB = 16 MiB executable image
	constexpr ::std::size_t total_img{num_objs * sec_sz};
	constexpr ::std::size_t num_relocs{131072u};
	constexpr ::std::size_t num_syms{65536u};
	constexpr ::std::size_t map_row_stride{64u}; // exact 64B padded map rows

	::std::vector<::std::vector<::std::byte>> obj_sections(num_objs, ::std::vector<::std::byte>(sec_sz, ::std::byte{0x90}));
	for (::std::size_t o{}; o != num_objs; ++o)
	{
		obj_sections[o][0] = static_cast<::std::byte>(o);
	}

	struct reloc_entry
	{
		::std::uint_least32_t img_offset{};
		::std::int_least32_t addend{};
		::std::uint_least32_t target_va{};
	};
	::std::vector<reloc_entry> relocs(num_relocs);
	for (::std::size_t r{}; r != num_relocs; ++r)
	{
		relocs[r] = {
			static_cast<::std::uint_least32_t>((r * 121u) % (total_img - 8u)),
			-4,
			static_cast<::std::uint_least32_t>(0x401000u + (r * 16u))};
	}

	::std::string const exe_fast{tmp_dir + "/mold_exe_fast.bin"};
	::std::string const map_fast{tmp_dir + "/mold_map_fast.txt"};
	::std::string const exe_base{tmp_dir + "/mold_exe_base.bin"};
	::std::string const map_base{tmp_dir + "/mold_map_base.txt"};

	// (A) fast_io mold-style: native_region_file_writer + parallel rrtransmit_all + rwrite relocs + parallel fmt::rprint .map
	double const ns_mold_fast_mt{measure_median_ns(3, 1u, [&] {
		::fast_io::native_region_file_writer exe_w{exe_fast, total_img};
		::fast_io::native_region_file_writer map_w{map_fast, num_syms * map_row_stride};

		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_objs, 1u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t o{rng.begin()}; o != rng.end(); ++o)
				{
					::fast_io::byte_iregion_view src{obj_sections[o].data(), sec_sz};
					(void)::fast_io::io::rrtransmit_all(
						src, ::fast_io::mnp::beg(0u), exe_w, ::fast_io::mnp::beg(o * sec_sz), sec_sz);
				}
			});

		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_relocs, 2048u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				auto *base{reinterpret_cast<::std::byte *>(exe_w.data())};
				for (::std::size_t r{rng.begin()}; r != rng.end(); ++r)
				{
					auto const &rel{relocs[r]};
					::std::int_least32_t const disp{
						static_cast<::std::int_least32_t>(rel.target_va - (0x400000u + rel.img_offset)) + rel.addend};
					__builtin_memcpy(base + rel.img_offset, &disp, sizeof(disp));
				}
			});

		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_syms, 1024u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t s{rng.begin()}; s != rng.end(); ++s)
				{
					::std::uint_least64_t const vma{0x401000ULL + s * 16ULL};
					::std::uint_least32_t const sz{static_cast<::std::uint_least32_t>(16u + (s & 63u))};
					(void)::fast_io::fmt::rprint<"{:016x} {:#010x}     1 .text.sym_{:016x}   \n">(
						map_w, ::fast_io::mnp::beg(s * map_row_stride), vma, sz, s);
				}
			});
		::fast_io::operations::commit(exe_w, total_img);
		::fast_io::operations::commit(map_w, num_syms * map_row_stride);
	})};

	// (B) Baseline MT: POSIX pwrite sections + reloc buffer + {fmt}/std sharded pwrite .map
	double const ns_mold_pwrite_mt{measure_median_ns(3, 1u, [&] {
		::std::vector<::std::byte> img_buf(total_img);
		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_objs, 1u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t o{rng.begin()}; o != rng.end(); ++o)
				{
					::std::memcpy(img_buf.data() + o * sec_sz, obj_sections[o].data(), sec_sz);
				}
			});
		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_relocs, 2048u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t r{rng.begin()}; r != rng.end(); ++r)
				{
					auto const &rel{relocs[r]};
					::std::int_least32_t const disp{
						static_cast<::std::int_least32_t>(rel.target_va - (0x400000u + rel.img_offset)) + rel.addend};
					::std::memcpy(img_buf.data() + rel.img_offset, &disp, sizeof(disp));
				}
			});
		int const fd_exe{::open(exe_base.c_str(), O_CREAT | O_TRUNC | O_RDWR, 0644)};
		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_objs, 1u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t o{rng.begin()}; o != rng.end(); ++o)
				{
					if (::pwrite(fd_exe, img_buf.data() + o * sec_sz, sec_sz, static_cast<::off_t>(o * sec_sz)) < 0) [[unlikely]]
					{
						::fast_io::fast_terminate();
					}
				}
			});
		::close(fd_exe);

		int const fd_map{::open(map_base.c_str(), O_CREAT | O_TRUNC | O_RDWR, 0644)};
		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, 16u, 1u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t sh{rng.begin()}; sh != rng.end(); ++sh)
				{
					::std::size_t const b{(num_syms * sh) / 16u};
					::std::size_t const e{(num_syms * (sh + 1u)) / 16u};
					::std::string shard_str;
					shard_str.resize((e - b) * map_row_stride);
					for (::std::size_t s{b}; s != e; ++s)
					{
						::std::uint_least64_t const vma{0x401000ULL + s * 16ULL};
						::std::uint_least32_t const sz{static_cast<::std::uint_least32_t>(16u + (s & 63u))};
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
						(void)::fmt::format_to_n(shard_str.data() + (s - b) * map_row_stride, map_row_stride,
												 "{:016x} {:#010x}     1 .text.sym_{:016x}   \n", vma, sz, s);
#else
						(void)::std::format_to_n(shard_str.data() + (s - b) * map_row_stride, map_row_stride,
												 "{:016x} {:#010x}     1 .text.sym_{:016x}   \n", vma, sz, s);
#endif
					}
					if (::pwrite(fd_map, shard_str.data(), shard_str.size(), static_cast<::off_t>(b * map_row_stride)) < 0) [[unlikely]]
					{
						::fast_io::fast_terminate();
					}
				}
			});
		::close(fd_map);
	})};

	// (C) Baseline 1T: std::ofstream sequential link + .map
	double const ns_mold_ofstream_1t{measure_median_ns(3, 1u, [&] {
		{
			::std::ofstream ofs_exe{exe_base, ::std::ios::binary | ::std::ios::trunc};
			::std::vector<::std::byte> img_buf(total_img);
			for (::std::size_t o{}; o != num_objs; ++o)
			{
				::std::memcpy(img_buf.data() + o * sec_sz, obj_sections[o].data(), sec_sz);
			}
			for (::std::size_t r{}; r != num_relocs; ++r)
			{
				auto const &rel{relocs[r]};
				::std::int_least32_t const disp{
					static_cast<::std::int_least32_t>(rel.target_va - (0x400000u + rel.img_offset)) + rel.addend};
				::std::memcpy(img_buf.data() + rel.img_offset, &disp, sizeof(disp));
			}
			ofs_exe.write(reinterpret_cast<char const *>(img_buf.data()), static_cast<::std::streamsize>(total_img));
		}
		{
			::std::ofstream ofs_map{map_base, ::std::ios::binary | ::std::ios::trunc};
			char row[map_row_stride];
			for (::std::size_t s{}; s != num_syms; ++s)
			{
				::std::uint_least64_t const vma{0x401000ULL + s * 16ULL};
				::std::uint_least32_t const sz{static_cast<::std::uint_least32_t>(16u + (s & 63u))};
				auto res{::std::format_to_n(row, map_row_stride, "{:016x} {:#010x}     1 .text.sym_{:016x}   \n", vma, sz, s)};
				ofs_map.write(row, res.size);
			}
		}
	})};

	constexpr ::std::size_t total_mold_bytes{total_img + num_syms * map_row_stride};
	print_row("fast_io mold Region Writer + MT + fmt::rprint", ns_mold_fast_mt, total_mold_bytes, ns_mold_pwrite_mt);
	print_row("{fmt}/POSIX Sharded Buffer + ::pwrite (MT base)", ns_mold_pwrite_mt, total_mold_bytes, ns_mold_pwrite_mt);
	print_row("C++23 std::ofstream + std::format_to_n (1T)", ns_mold_ofstream_1t, total_mold_bytes, ns_mold_pwrite_mt);

	::unlink(exe_fast.c_str());
	::unlink(map_fast.c_str());
	::unlink(exe_base.c_str());
	::unlink(map_base.c_str());
}

// ============================================================================
// 3. Real-World Scenario 2: AllayMC / Minecraft Server Multi-World Anvil & Net
// ============================================================================
void run_section3_mcserver(::std::string const &tmp_dir, ::fast_io::parallel::work_stealing_pool &pool)
{
	print_header("[MC] AllayMC Server: 2,048 Anvil (.mca) 4KiB Chunk Saves + Async Loads + AES-CTR Net");

	constexpr ::std::size_t num_chunks{2048u};
	constexpr ::std::size_t sector_sz{4096u};
	constexpr ::std::size_t header_bytes{8192u}; // 4KiB location table + 4KiB timestamp table
	constexpr ::std::size_t mca_total_bytes{header_bytes + num_chunks * sector_sz};

	::std::string const mca_fast{tmp_dir + "/r.0.0.fast.mca"};
	::std::string const mca_base{tmp_dir + "/r.0.0.base.mca"};

	::std::vector<::std::array<::std::byte, sector_sz>> chunk_payloads(num_chunks);
	for (::std::size_t c{}; c != num_chunks; ++c)
	{
		// Anvil chunk sector header: [be32 length=4091, compression_type=2 (zlib), ascii tag + payload]
		char hdr[64];
		auto *ob{hdr};
		(void)ob;
		::fast_io::oregion_view hv{reinterpret_cast<char *>(chunk_payloads[c].data()), sector_sz};
		auto const n{::fast_io::fmt::rprint<"{:08x} {:02x} {:08x} {:016x}\n">(
			hv, ::fast_io::mnp::beg(0u), static_cast<unsigned>(4091u), 2u, static_cast<unsigned>(c), 1700000000ULL + c)};
		::std::memset(chunk_payloads[c].data() + n, static_cast<int>(c & 0xFFu), sector_sz - n);
	}

	// (A) fast_io AllayMC Save + Async Load: MT Region Writer (.mca) + io_uring QD=64 async chunk load & rscan/pscan
	::std::uint_least64_t volatile mc_acc{};
	double const ns_mc_fast{measure_median_ns(3, num_chunks, [&] {
		{
			::fast_io::native_region_file_writer mca_w{mca_fast, mca_total_bytes};
			// Write 8 KiB Anvil region header + 2,048 chunk sectors in parallel across worker pool
			::fast_io::operations::parallel_for(
				pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_chunks, 64u},
				[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
					auto *base{reinterpret_cast<::std::byte *>(mca_w.data())};
					for (::std::size_t c{rng.begin()}; c != rng.end(); ++c)
					{
						::std::uint_least32_t const loc_entry{
							static_cast<::std::uint_least32_t>(((2u + c) << 8u) | 1u)};
						if ((c < 1024u))
						{
							__builtin_memcpy(base + c * 4u, &loc_entry, 4u);
						}
						::fast_io::operations::rwrite_all_bytes(
							mca_w, ::fast_io::mnp::beg(header_bytes + c * sector_sz),
							chunk_payloads[c].data(), chunk_payloads[c].data() + sector_sz);
					}
				});
			::fast_io::operations::commit(mca_w, mca_total_bytes);
		}
		// Async io_uring QD=64 random chunk header + sector load (player teleport burst)
		::fast_io::posix_file pf_mca{mca_fast, ::fast_io::open_mode::in};
		::std::uint_least64_t sum{};
		auto mc_load_coro = [](::fast_io::posix_file &pf_r, ::std::uint_least64_t &sum_r,
							   ::std::size_t c) -> ::fast_io::async::task<void> {
			unsigned len{}, comp{}, cid{};
			::std::uint_least64_t ts{};
			(void)(co_await ::fast_io::io::pscan(
				::fast_io::mnp::async(pf_r),
				::fast_io::mnp::beg(static_cast<::fast_io::intfpos_t>(header_bytes + c * sector_sz)),
				::fast_io::mnp::hex_get<false, true>(len), ::fast_io::mnp::hex_get<false, true>(comp),
				::fast_io::mnp::hex_get<false, true>(cid), ::fast_io::mnp::hex_get<false, true>(ts)));
			sum_r += ts ^ cid ^ len ^ comp;
		};
		run_batched_wait_all<64u>(num_chunks, [&](::std::size_t idx) {
			::std::size_t const c{(idx * 73u) & (num_chunks - 1u)};
			return mc_load_coro(pf_mca, sum, c);
		});
		mc_acc = sum;
	})};

	// (B) Baseline MC Server: mutex/pwrite sector save + synchronous pread + from_chars chunk load
	double const ns_mc_sync_base{measure_median_ns(3, num_chunks, [&] {
		int const fd{::open(mca_base.c_str(), O_CREAT | O_TRUNC | O_RDWR, 0644)};
		::std::vector<::std::uint_least32_t> hdr_loc(2048u, 0u);
		for (::std::size_t c{}; c != num_chunks; ++c)
		{
			if (c < 1024u)
			{
				hdr_loc[c] = static_cast<::std::uint_least32_t>(((2u + c) << 8u) | 1u);
			}
			if (::pwrite(fd, chunk_payloads[c].data(), sector_sz, static_cast<::off_t>(header_bytes + c * sector_sz)) < 0) [[unlikely]]
			{
				::fast_io::fast_terminate();
			}
		}
		if (::pwrite(fd, hdr_loc.data(), header_bytes, 0) < 0) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}

		::std::uint_least64_t sum{};
		char sbuf[128];
		for (::std::size_t idx{}; idx != num_chunks; ++idx)
		{
			::std::size_t const c{(idx * 73u) & (num_chunks - 1u)};
			auto const got{::pread(fd, sbuf, sizeof(sbuf), static_cast<::off_t>(header_bytes + c * sector_sz))};
			if (got <= 0) [[unlikely]]
			{
				::fast_io::fast_terminate();
			}
			unsigned len{}, comp{}, cid{};
			::std::uint_least64_t ts{};
			auto r1{::std::from_chars(sbuf, sbuf + got, len, 16)};
			auto r2{::std::from_chars(r1.ptr + 1, sbuf + got, comp, 16)};
			auto r3{::std::from_chars(r2.ptr + 1, sbuf + got, cid, 16)};
			(void)::std::from_chars(r3.ptr + 1, sbuf + got, ts, 16);
			sum += ts ^ cid ^ len ^ comp;
		}
		::close(fd);
		mc_acc = sum;
	})};

	print_row("fast_io AllayMC (MT Region Save + io_uring Load)", ns_mc_fast, sector_sz, ns_mc_sync_base);
	print_row("POSIX pwrite Save + Sync pread Load (Baseline)", ns_mc_sync_base, sector_sz, ns_mc_sync_base);
	(void)mc_acc;
	::unlink(mca_fast.c_str());
	::unlink(mca_base.c_str());
}

// ============================================================================
// 4. Real-World Scenario 3: LevelDB Non-Transactional WAL, Compaction & Point Get
// ============================================================================
void run_section4_leveldb(::std::string const &tmp_dir, ::fast_io::parallel::work_stealing_pool &pool, bool profile_only)
{
	print_header("[LDB] LevelDB Non-Transactional: WAL Append + SSTable Compaction + TableCache Point Get");

	constexpr ::std::size_t N_kv{131072u};
	constexpr ::std::size_t kv_record_stride{64u}; // Fixed-stride SSTable KV slot for deterministic point lookup
	::std::string const wal_fast{tmp_dir + "/ldb_wal_fast.log"};
	::std::string const wal_base{tmp_dir + "/ldb_wal_base.log"};
	::std::string const sst_fast{tmp_dir + "/ldb_000042.ldb"};
	::std::string const sst_base{tmp_dir + "/ldb_000042_base.ldb"};

	// --- [LDB-1] WAL Append (131,072 records: 7B header + formatted KV entry) ---
	double const ns_wal_fast_obuf{measure_median_ns(3, N_kv, [&] {
		::fast_io::obuf_file obf{wal_fast, ::fast_io::open_mode::out | ::fast_io::open_mode::trunc | ::fast_io::open_mode::creat};
		for (::std::size_t i{}; i != N_kv; ++i)
		{
			::std::uint_least32_t const seq{static_cast<::std::uint_least32_t>(i)};
			::std::uint_least32_t const crc{seq ^ 0xA5A55A5Au};
			::fast_io::fmt::print<"{:08x}|{:04x}|1|user:{:016x}=val:{:016x}\n">(
				obf, crc, 52u, i, i * 6364136223846793005ULL);
		}
	})};

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	double const ns_wal_fmt_ostream{measure_median_ns(3, N_kv, [&] {
		auto out{::fmt::output_file(wal_base.c_str())};
		for (::std::size_t i{}; i != N_kv; ++i)
		{
			::std::uint_least32_t const seq{static_cast<::std::uint_least32_t>(i)};
			::std::uint_least32_t const crc{seq ^ 0xA5A55A5Au};
			out.print("{:08x}|{:04x}|1|user:{:016x}=val:{:016x}\n",
					  crc, 52u, i, i * 6364136223846793005ULL);
		}
	})};
#endif

	double const ns_wal_ofstream{measure_median_ns(3, N_kv, [&] {
		::std::ofstream ofs{wal_base, ::std::ios::binary | ::std::ios::trunc};
		char buf[96];
		for (::std::size_t i{}; i != N_kv; ++i)
		{
			::std::uint_least32_t const seq{static_cast<::std::uint_least32_t>(i)};
			::std::uint_least32_t const crc{seq ^ 0xA5A55A5Au};
			auto r{::std::format_to_n(buf, sizeof(buf), "{:08x}|{:04x}|1|user:{:016x}=val:{:016x}\n",
									  crc, 52u, i, i * 6364136223846793005ULL)};
			ofs.write(buf, r.size);
		}
	})};

	double const wal_ref{
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
		ns_wal_fmt_ostream
#else
		ns_wal_ofstream
#endif
	};
	print_row("[WAL] fast_io obuf_file + fmt::print (1T)", ns_wal_fast_obuf, 59u, wal_ref);
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	print_row("[WAL] {fmt} fmt::ostream::print (1T baseline)", ns_wal_fmt_ostream, 59u, wal_ref);
#endif
	print_row("[WAL] C++23 std::ofstream + format_to_n (1T)", ns_wal_ofstream, 59u, wal_ref);

	// --- [LDB-2] SSTable Builder / Compaction Output (131,072 sorted KV entries + CRC footer, 1T & 16T) ---
	constexpr ::std::size_t sst_total_bytes{N_kv * kv_record_stride + 64u};
	double const ns_sst_fast_mt{measure_median_ns(3, N_kv, [&] {
		::fast_io::native_region_file_writer sst_w{sst_fast, sst_total_bytes};
		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, N_kv, 1024u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t i{rng.begin()}; i != rng.end(); ++i)
				{
					::std::uint_least64_t const val{i * 11400714819323198485ULL};
					::std::uint_least32_t const crc{static_cast<::std::uint_least32_t>(val ^ (val >> 32u))};
					(void)::fast_io::fmt::rprint<"{:016x} {:016x} 0x{:08x}                    \n">(
						sst_w, ::fast_io::mnp::beg(i * kv_record_stride), i, val, crc);
				}
			});
		// 64B SSTable Footer magic at end of region
		(void)::fast_io::fmt::rprint<"LEVELDB_SST_FOOTER_V1 {:016x} {:016x}        \n">(
			sst_w, ::fast_io::mnp::beg(N_kv * kv_record_stride), 0ULL, static_cast<::std::uint_least64_t>(N_kv));
		::fast_io::operations::commit(sst_w, sst_total_bytes);
	})};

	double const ns_sst_pwrite_mt{measure_median_ns(3, N_kv, [&] {
		int const fd{::open(sst_base.c_str(), O_CREAT | O_TRUNC | O_RDWR, 0644)};
		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, 16u, 1u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t sh{rng.begin()}; sh != rng.end(); ++sh)
				{
					::std::size_t const b{(N_kv * sh) / 16u};
					::std::size_t const e{(N_kv * (sh + 1u)) / 16u};
					::std::string block_buf((e - b) * kv_record_stride, ' ');
					for (::std::size_t i{b}; i != e; ++i)
					{
						::std::uint_least64_t const val{i * 11400714819323198485ULL};
						::std::uint_least32_t const crc{static_cast<::std::uint_least32_t>(val ^ (val >> 32u))};
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
						(void)::fmt::format_to_n(block_buf.data() + (i - b) * kv_record_stride, kv_record_stride,
												 "{:016x} {:016x} 0x{:08x}                    \n", i, val, crc);
#else
						(void)::std::format_to_n(block_buf.data() + (i - b) * kv_record_stride, kv_record_stride,
												 "{:016x} {:016x} 0x{:08x}                    \n", i, val, crc);
#endif
					}
					if (::pwrite(fd, block_buf.data(), block_buf.size(), static_cast<::off_t>(b * kv_record_stride)) < 0) [[unlikely]]
					{
						::fast_io::fast_terminate();
					}
				}
			});
		::close(fd);
	})};

	print_row("[SST-Build] fast_io native_region_file_writer (MT)", ns_sst_fast_mt, kv_record_stride, ns_sst_pwrite_mt);
	print_row("[SST-Build] {fmt}/std Block Buffer + ::pwrite (MT)", ns_sst_pwrite_mt, kv_record_stride, ns_sst_pwrite_mt);

	// --- [LDB-3] TableCache Random Point Lookups (16,384 random gets: R mmap vs P io_uring QD=64 vs Sync pread vs ifstream) ---
	constexpr ::std::size_t N_gets{16384u};
	::std::vector<::std::size_t> query_keys(N_gets);
	for (::std::size_t q{}; q != N_gets; ++q)
	{
		query_keys[q] = (q * 2654435761ULL) & (N_kv - 1u);
	}
	::std::uint_least64_t volatile get_sink{};

	// (1) fast_io native_file_loader (R zero-syscall rscan, 16T & 1T)
	double const ns_get_loader_mt{measure_median_ns(profile_only ? 3 : 5, N_gets, [&] {
		::fast_io::native_file_loader loader{sst_fast};
		::std::atomic<::std::uint_least64_t> total_xor{0ULL};
		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, N_gets, 512u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				::std::uint_least64_t local_xor{};
				for (::std::size_t q{rng.begin()}; q != rng.end(); ++q)
				{
					::std::size_t const k_idx{query_keys[q]};
					::std::uint_least64_t k{}, v{};
					::std::uint_least32_t crc{};
					(void)::fast_io::io::rscan(
						loader, ::fast_io::mnp::beg(k_idx * kv_record_stride),
						::fast_io::mnp::hex_get<false, true>(k), ::fast_io::mnp::hex_get<false, true>(v), ::fast_io::mnp::hex0x_get<false, true>(crc));
					local_xor ^= (k ^ v ^ crc);
				}
				total_xor.fetch_add(local_xor, ::std::memory_order_relaxed);
			});
		get_sink = total_xor.load(::std::memory_order_relaxed);
	})};

	double const ns_get_loader_1t{measure_median_ns(profile_only ? 3 : 5, N_gets, [&] {
		::fast_io::native_file_loader loader{sst_fast};
		::std::uint_least64_t local_xor{};
		for (::std::size_t q{}; q != N_gets; ++q)
		{
			::std::size_t const k_idx{query_keys[q]};
			::std::uint_least64_t k{}, v{};
			::std::uint_least32_t crc{};
			(void)::fast_io::io::rscan(
				loader, ::fast_io::mnp::beg(k_idx * kv_record_stride),
				::fast_io::mnp::hex_get<false, true>(k), ::fast_io::mnp::hex_get<false, true>(v), ::fast_io::mnp::hex0x_get<false, true>(crc));
			local_xor ^= (k ^ v ^ crc);
		}
		get_sink = local_xor;
	})};

	// (2) fast_io mnp::async posix_file (P io_uring QD=64 non-blocking point lookups!)
	::fast_io::posix_file pf_sst{sst_fast, ::fast_io::open_mode::in};
	int const sst_fd{pf_sst.native_handle()};

	auto ldb_get_coro = [](::fast_io::posix_file &pf_r, ::std::uint_least64_t &xor_r,
						   ::std::size_t k_idx) -> ::fast_io::async::task<void> {
		::std::uint_least64_t k{}, v{};
		::std::uint_least32_t crc{};
		(void)(co_await ::fast_io::io::pscan(
			::fast_io::mnp::async(pf_r),
			::fast_io::mnp::beg(static_cast<::fast_io::intfpos_t>(k_idx * kv_record_stride)),
			::fast_io::mnp::hex_get<false, true>(k), ::fast_io::mnp::hex_get<false, true>(v), ::fast_io::mnp::hex0x_get<false, true>(crc)));
		xor_r ^= (k ^ v ^ crc);
	};
	double const ns_get_uring_async{measure_median_ns(profile_only ? 3 : 5, N_gets, [&] {
		::std::uint_least64_t local_xor{};
		run_batched_wait_all<64u>(N_gets, [&](::std::size_t q) {
			return ldb_get_coro(pf_sst, local_xor, query_keys[q]);
		});
		get_sink = local_xor;
	})};

	// (3) Synchronous ::pread64 + std::from_chars loop (1T baseline)
	double const ns_get_sync_pread{measure_median_ns(profile_only ? 3 : 5, N_gets, [&] {
		::std::uint_least64_t local_xor{};
		char rbuf[kv_record_stride];
		for (::std::size_t q{}; q != N_gets; ++q)
		{
			::std::size_t const k_idx{query_keys[q]};
			auto const got{::pread(sst_fd, rbuf, kv_record_stride, static_cast<::off_t>(k_idx * kv_record_stride))};
			if (got <= 0) [[unlikely]]
			{
				::fast_io::fast_terminate();
			}
			::std::uint_least64_t k{}, v{};
			::std::uint_least32_t crc{};
			auto r1{::std::from_chars(rbuf, rbuf + got, k, 16)};
			auto r2{::std::from_chars(r1.ptr + 1, rbuf + got, v, 16)};
			(void)::std::from_chars(r2.ptr + 3, rbuf + got, crc, 16);
			local_xor ^= (k ^ v ^ crc);
		}
		get_sink = local_xor;
	})};

	// (4) C++ std::ifstream::seekg + read + from_chars (1T)
	double const ns_get_ifstream{measure_median_ns(3, N_gets, [&] {
		::std::ifstream ifs{sst_fast, ::std::ios::binary};
		::std::uint_least64_t local_xor{};
		char rbuf[kv_record_stride];
		for (::std::size_t q{}; q != N_gets; ++q)
		{
			::std::size_t const k_idx{query_keys[q]};
			ifs.seekg(static_cast<::std::streamoff>(k_idx * kv_record_stride));
			ifs.read(rbuf, kv_record_stride);
			::std::uint_least64_t k{}, v{};
			::std::uint_least32_t crc{};
			auto r1{::std::from_chars(rbuf, rbuf + kv_record_stride, k, 16)};
			auto r2{::std::from_chars(r1.ptr + 1, rbuf + kv_record_stride, v, 16)};
			(void)::std::from_chars(r2.ptr + 3, rbuf + kv_record_stride, crc, 16);
			local_xor ^= (k ^ v ^ crc);
		}
		get_sink = local_xor;
	})};

	print_row("[PointGet] fast_io native_file_loader + rscan (MT)", ns_get_loader_mt, kv_record_stride, ns_get_sync_pread);
	print_row("[PointGet] fast_io native_file_loader + rscan (1T)", ns_get_loader_1t, kv_record_stride, ns_get_sync_pread);
	print_row("[PointGet] fast_io mnp::async pscan (io_uring QD=64)", ns_get_uring_async, kv_record_stride, ns_get_sync_pread);
	print_row("[PointGet] Sync ::pread64 + from_chars (1T base)", ns_get_sync_pread, kv_record_stride, ns_get_sync_pread);
	print_row("[PointGet] C++ std::ifstream::seekg + from_chars", ns_get_ifstream, kv_record_stride, ns_get_sync_pread);
	(void)get_sink;
	(void)fast_crc32c_sw;

	::unlink(wal_fast.c_str());
	::unlink(wal_base.c_str());
	::unlink(sst_fast.c_str());
	::unlink(sst_base.c_str());
}

} // namespace

int main(int argc, char **argv)
{
	bool const profile_only{argc > 1 && ::std::string_view{argv[1]} == "--profile"};
	char const *env_tmp{::std::getenv("TMPDIR")};
	::std::string const tmp_dir{env_tmp != nullptr ? env_tmp : "."};
	::fast_io::parallel::work_stealing_pool pool{16u};

	run_section1_orthogonal_matrix(tmp_dir, pool, profile_only);
	if (!profile_only)
	{
		run_section2_mold_linker(tmp_dir, pool);
		run_section3_mcserver(tmp_dir, pool);
	}
	run_section4_leveldb(tmp_dir, pool, profile_only);
	return 0;
}
