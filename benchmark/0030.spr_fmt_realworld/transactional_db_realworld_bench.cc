/*
 * Real-World Transactional Storage & Database Benchmark Suite:
 *   - [TX-1] SQLite / InnoDB 16KiB B-Tree Slotted Page `atomic_record` Insertions (1T & 16T)
 *   - [TX-2] LevelDB / RocksDB `WriteBatch` Build + Hardware CRC32C Seal + WAL Commit (1T & 16T)
 *   - [TX-3] Durable WAL Commit (`WriteOptions::sync = true`): 2-Syscall `pwrite+fdatasync` vs
 *            Fused `pwritev2(RWF_DSYNC)` vs `QD=32` `io_uring` `wait_all_range` Group Commit
 *   - [TX-4] CXL / Persistent Memory (DAX / PMEM) `mnp::tx::persist` (`CLWB`/`CLFLUSHOPT`+`SFENCE`)
 *            vs `msync(MS_SYNC)` & Encrypted (`AES-128-CTR` + `Base64`) Transactional WAL
 */

#include <algorithm>
#include <array>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <format>
#include <string>
#include <string_view>
#include <sys/mman.h>
#include <thread>
#include <unistd.h>
#include <vector>

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
#include <fmt/compile.h>
#include <fmt/format.h>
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
	::fast_io::fmt::print<"  {:<56} | {:>9.2f} ns/op | {:>8.3f} Mop/s | {:>9.1f} MiB/s | {:>6.2f}x\n">(
		name, ns_per_op, mops, mib_s, speedup);
}

template <typename T>
inline void do_not_optimize(T const &val) noexcept
{
	asm volatile("" : : "r,m"(val) : "memory");
}

// Reference lookup-table software CRC32C (standard non-SIMD LevelDB fallback baseline)
[[nodiscard]] consteval ::std::array<::std::uint_least32_t, 256u> make_bench_crc32c_tbl() noexcept
{
	::std::array<::std::uint_least32_t, 256u> t{};
	for (::std::uint_least32_t i{}; i != 256u; ++i)
	{
		::std::uint_least32_t c{i};
		for (unsigned k{}; k != 8u; ++k)
		{
			c = (c >> 1u) ^ ((c & 1u) != 0u ? 0x82F63B78u : 0u);
		}
		t[i] = c;
	}
	return t;
}

inline constexpr auto bench_crc32c_tbl{make_bench_crc32c_tbl()};

[[nodiscard]] inline ::std::uint_least32_t sw_table_crc32c(::std::byte const *p, ::std::size_t n) noexcept
{
	::std::uint_least32_t c{~0u};
	for (::std::size_t i{}; i != n; ++i)
	{
		c = bench_crc32c_tbl[(c ^ ::std::to_integer<::std::uint_least32_t>(p[i])) & 0xFFu] ^ (c >> 8u);
	}
	return ~c;
}

inline void put_le32_raw(char *dst, ::std::uint_least32_t v) noexcept
{
	::std::memcpy(dst, &v, 4u);
}

// ============================================================================
// [TX-1] SQLite / InnoDB 16KiB B-Tree Slotted Page `atomic_record` Insertions
// ============================================================================
// Each page is 16384B; we insert 256 tuples per page (~38B each) plus probe an
// overflow boundary tuple that MUST NOT dirty the remaining tail bytes!

void bench_tx1_slotted_page_atomic_record()
{
	print_header("[TX-1] SQLite/InnoDB 16KiB Slotted Page All-or-Nothing (`atomic_record`) Insertions (65,536 Tuples)");

	constexpr ::std::size_t num_pages{256u};
	constexpr ::std::size_t tuples_per_page{256u};
	constexpr ::std::size_t total_tuples{num_pages * tuples_per_page};
	constexpr ::std::size_t page_bytes{16384u};
	constexpr ::std::size_t approx_tuple_bytes{39u};

	::std::vector<char> pages(num_pages * page_bytes, '\0');

	// 1. Baseline: C++23 `std::formatted_size` + `std::format_to_n` (2-pass No-Dirty-Prefix)
	double const ns_std_1t{measure_median_ns(7, total_tuples, [&]() {
		for (::std::size_t pg{}; pg != num_pages; ++pg)
		{
			char *base{pages.data() + pg * page_bytes};
			::std::size_t off{};
			for (::std::size_t r{}; r != tuples_per_page; ++r)
			{
				::std::uint_least64_t const row_id{pg * 1000u + r};
				::std::uint_least32_t const score{static_cast<::std::uint_least32_t>(row_id * 2654435761u)};
				::std::size_t const need{
					::std::formatted_size("TUP|{:08x}|{:010}|{:08x}|OK\n", static_cast<unsigned>(pg), row_id, score)};
				if (need <= page_bytes - off) [[likely]]
				{
					::std::format_to_n(base + off, need, "TUP|{:08x}|{:010}|{:08x}|OK\n",
									   static_cast<unsigned>(pg), row_id, score);
					off += need;
				}
			}
			do_not_optimize(base[0]);
		}
	})};
	print_row("std::formatted_size + std::format_to_n (1T)", ns_std_1t, approx_tuple_bytes, ns_std_1t);

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	// 2. `{fmt}` `FMT_COMPILE` 2-pass (`fmt::formatted_size` + `fmt::format_to`)
	double const ns_libfmt_1t{measure_median_ns(9, total_tuples, [&]() {
		for (::std::size_t pg{}; pg != num_pages; ++pg)
		{
			char *base{pages.data() + pg * page_bytes};
			::std::size_t off{};
			for (::std::size_t r{}; r != tuples_per_page; ++r)
			{
				::std::uint_least64_t const row_id{pg * 1000u + r};
				::std::uint_least32_t const score{static_cast<::std::uint_least32_t>(row_id * 2654435761u)};
				::std::size_t const need{::fmt::formatted_size(
					FMT_COMPILE("TUP|{:08x}|{:010}|{:08x}|OK\n"), static_cast<unsigned>(pg), row_id, score)};
				if (need <= page_bytes - off) [[likely]]
				{
					::fmt::format_to(base + off, FMT_COMPILE("TUP|{:08x}|{:010}|{:08x}|OK\n"),
									 static_cast<unsigned>(pg), row_id, score);
					off += need;
				}
			}
			do_not_optimize(base[0]);
		}
	})};
	print_row("{fmt} FMT_COMPILE formatted_size + format_to (1T)", ns_libfmt_1t, approx_tuple_bytes, ns_std_1t);

	// 3. `{fmt}` `FMT_COMPILE` into stack staging buffer + bounds check + `memcpy`
	double const ns_libfmt_stage_1t{measure_median_ns(9, total_tuples, [&]() {
		char stage[128];
		for (::std::size_t pg{}; pg != num_pages; ++pg)
		{
			char *base{pages.data() + pg * page_bytes};
			::std::size_t off{};
			for (::std::size_t r{}; r != tuples_per_page; ++r)
			{
				::std::uint_least64_t const row_id{pg * 1000u + r};
				::std::uint_least32_t const score{static_cast<::std::uint_least32_t>(row_id * 2654435761u)};
				char *end_p{::fmt::format_to(stage, FMT_COMPILE("TUP|{:08x}|{:010}|{:08x}|OK\n"),
											 static_cast<unsigned>(pg), row_id, score)};
				::std::size_t const n{static_cast<::std::size_t>(end_p - stage)};
				if (n <= page_bytes - off) [[likely]]
				{
					::std::memcpy(base + off, stage, n);
					off += n;
				}
			}
			do_not_optimize(base[0]);
		}
	})};
	print_row("{fmt} FMT_COMPILE stack-stage + memcpy (1T)", ns_libfmt_stage_1t, approx_tuple_bytes, ns_std_1t);
#endif

	// 4. `fast_io` Zero-Copy L1 `mnp::tx::atomic_record` (`fmt::rprint`, 1-pass O(1) bounded!)
	double const ns_fio_1t{measure_median_ns(11, total_tuples, [&]() {
		for (::std::size_t pg{}; pg != num_pages; ++pg)
		{
			char *base{pages.data() + pg * page_bytes};
			::fast_io::oregion_view reg{base, page_bytes};
			auto tx_reg{::fast_io::mnp::tx::atomic_record(reg)};
			::std::size_t off{};
			for (::std::size_t r{}; r != tuples_per_page; ++r)
			{
				::std::uint_least64_t const row_id{pg * 1000u + r};
				::std::uint_least32_t const score{static_cast<::std::uint_least32_t>(row_id * 2654435761u)};
				off = ::fast_io::fmt::rprint<"TUP|{:08x}|{:010}|{:08x}|OK\n">(
					tx_reg, ::fast_io::mnp::beg(off), static_cast<unsigned>(pg), row_id, score);
			}
			do_not_optimize(base[0]);
		}
	})};
	print_row("fast_io fmt::rprint + mnp::tx::atomic_record (1T, 0-copy)", ns_fio_1t, approx_tuple_bytes, ns_std_1t);

	// 5. Multi-Threaded 16T Comparison (`{fmt}` 16T vs `fast_io` `work_stealing_pool` 16T)
	unsigned const hw_threads{::std::min<unsigned>(16u, ::std::max<unsigned>(4u, ::std::thread::hardware_concurrency()))};
	::fast_io::parallel::work_stealing_pool pool{hw_threads};

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	double const ns_libfmt_mt{measure_median_ns(11, total_tuples, [&]() {
		::fast_io::parallel::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_pages, 4u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> const &chunk) {
				char stage[128];
				for (::std::size_t pg{chunk.begin()}; pg != chunk.end(); ++pg)
				{
					char *base{pages.data() + pg * page_bytes};
					::std::size_t off{};
					for (::std::size_t r{}; r != tuples_per_page; ++r)
					{
						::std::uint_least64_t const row_id{pg * 1000u + r};
						::std::uint_least32_t const score{static_cast<::std::uint_least32_t>(row_id * 2654435761u)};
						char *end_p{::fmt::format_to(stage, FMT_COMPILE("TUP|{:08x}|{:010}|{:08x}|OK\n"),
													 static_cast<unsigned>(pg), row_id, score)};
						::std::size_t const n{static_cast<::std::size_t>(end_p - stage)};
						if (n <= page_bytes - off) [[likely]]
						{
							::std::memcpy(base + off, stage, n);
							off += n;
						}
					}
				}
			});
		do_not_optimize(pages[0]);
	})};
	print_row("{fmt} FMT_COMPILE stack-stage + memcpy (MT)", ns_libfmt_mt, approx_tuple_bytes, ns_std_1t);
#endif

	double const ns_fio_mt{measure_median_ns(11, total_tuples, [&]() {
		::fast_io::parallel::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_pages, 4u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> const &chunk) {
				for (::std::size_t pg{chunk.begin()}; pg != chunk.end(); ++pg)
				{
					char *base{pages.data() + pg * page_bytes};
					::fast_io::oregion_view reg{base, page_bytes};
					auto tx_reg{::fast_io::mnp::tx::atomic_record(reg)};
					::std::size_t off{};
					for (::std::size_t r{}; r != tuples_per_page; ++r)
					{
						::std::uint_least64_t const row_id{pg * 1000u + r};
						::std::uint_least32_t const score{static_cast<::std::uint_least32_t>(row_id * 2654435761u)};
						off = ::fast_io::fmt::rprint<"TUP|{:08x}|{:010}|{:08x}|OK\n">(
							tx_reg, ::fast_io::mnp::beg(off), static_cast<unsigned>(pg), row_id, score);
					}
				}
			});
		do_not_optimize(pages[0]);
	})};
	print_row("fast_io fmt::rprint + mnp::tx::atomic_record (MT, 0-copy)", ns_fio_mt, approx_tuple_bytes, ns_std_1t);
}

// ============================================================================
// [TX-2] LevelDB / RocksDB `WriteBatch` Build + Masked CRC32C + WAL Append
// ============================================================================

void bench_tx2_leveldb_write_batch_crc32c(char const *dir_path)
{
	print_header("[TX-2] LevelDB/RocksDB WriteBatch Construction + Masked CRC32C Seal + WAL Append (2,048 Batches x 32 Ops)");

	constexpr ::std::size_t num_batches{2048u};
	constexpr ::std::size_t puts_per_batch{28u};
	constexpr ::std::size_t dels_per_batch{4u};

	::std::string wal_path{dir_path};
	wal_path += "/bench_tx2_wal.log";
	::fast_io::posix_file wal_pf{wal_path, ::fast_io::open_mode::out | ::fast_io::open_mode::in |
											   ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
	int const raw_fd{wal_pf.native_handle()};

	::std::size_t sample_frame_bytes{};

	// 1. Baseline: `std::string` + `std::format_to` + software table CRC32C + `pwrite`
	double const ns_std_wb{measure_median_ns(7, num_batches, [&]() {
		::std::string buf;
		buf.reserve(2048u);
		::off_t off{};
		for (::std::size_t b{}; b != num_batches; ++b)
		{
			buf.assign(12u, '\0');
			::std::uint_least32_t cnt{};
			for (::std::size_t i{}; i != puts_per_batch; ++i)
			{
				char hdr[9];
				hdr[0] = 1;
				put_le32_raw(hdr + 1, 16u);
				put_le32_raw(hdr + 5, 32u);
				buf.append(hdr, 9u);
				::std::format_to(::std::back_inserter(buf), "user_k_{:09}", b * 32u + i);
				::std::format_to(::std::back_inserter(buf), "val_payload_seq_{:016x}", (b << 8u) ^ i);
				++cnt;
			}
			for (::std::size_t i{}; i != dels_per_batch; ++i)
			{
				char hdr[5];
				hdr[0] = 0;
				put_le32_raw(hdr + 1, 16u);
				buf.append(hdr, 5u);
				::std::format_to(::std::back_inserter(buf), "dead_k_{:09}", b * 8u + i);
				++cnt;
			}
			::std::uint_least32_t const psize{static_cast<::std::uint_least32_t>(buf.size() - 12u)};
			put_le32_raw(buf.data() + 4u, psize);
			put_le32_raw(buf.data() + 8u, cnt);
			::std::uint_least32_t const crc{sw_table_crc32c(
				reinterpret_cast<::std::byte const *>(buf.data() + 8u), 4u + psize)};
			put_le32_raw(buf.data(), ::fast_io::operations::tx::mask_crc32c(crc));
			sample_frame_bytes = buf.size();
			ssize_t const wr{::pwrite(raw_fd, buf.data(), buf.size(), off)};
			if (wr < 0) [[unlikely]]
			{
				::std::abort();
			}
			off += wr;
		}
	})};
	print_row("std::string + std::format_to + Table-CRC32C + pwrite", ns_std_wb, sample_frame_bytes, ns_std_wb);

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	// 2. `{fmt}` `fmt::memory_buffer` + `FMT_COMPILE` + software table CRC32C + `pwrite`
	double const ns_fmt_wb{measure_median_ns(9, num_batches, [&]() {
		::fmt::memory_buffer buf;
		::off_t off{};
		for (::std::size_t b{}; b != num_batches; ++b)
		{
			buf.clear();
			buf.resize(12u);
			::std::uint_least32_t cnt{};
			for (::std::size_t i{}; i != puts_per_batch; ++i)
			{
				char hdr[9];
				hdr[0] = 1;
				put_le32_raw(hdr + 1, 16u);
				put_le32_raw(hdr + 5, 32u);
				buf.append(hdr, hdr + 9u);
				::fmt::format_to(::std::back_inserter(buf), FMT_COMPILE("user_k_{:09}"), b * 32u + i);
				::fmt::format_to(::std::back_inserter(buf), FMT_COMPILE("val_payload_seq_{:016x}"), (b << 8u) ^ i);
				++cnt;
			}
			for (::std::size_t i{}; i != dels_per_batch; ++i)
			{
				char hdr[5];
				hdr[0] = 0;
				put_le32_raw(hdr + 1, 16u);
				buf.append(hdr, hdr + 5u);
				::fmt::format_to(::std::back_inserter(buf), FMT_COMPILE("dead_k_{:09}"), b * 8u + i);
				++cnt;
			}
			::std::uint_least32_t const psize{static_cast<::std::uint_least32_t>(buf.size() - 12u)};
			put_le32_raw(buf.data() + 4u, psize);
			put_le32_raw(buf.data() + 8u, cnt);
			::std::uint_least32_t const crc{sw_table_crc32c(
				reinterpret_cast<::std::byte const *>(buf.data() + 8u), 4u + psize)};
			put_le32_raw(buf.data(), ::fast_io::operations::tx::mask_crc32c(crc));
			ssize_t const wr{::pwrite(raw_fd, buf.data(), buf.size(), off)};
			if (wr < 0) [[unlikely]]
			{
				::std::abort();
			}
			off += wr;
		}
	})};
	print_row("{fmt} memory_buffer + FMT_COMPILE + Table-CRC32C + pwrite", ns_fmt_wb, sample_frame_bytes, ns_std_wb);
#endif

	// 3. `fast_io::tx::write_batch` + `fmt::print` + HW SSE4.2/ARMv8 CRC32C + `pcommit_batch` (1T)
	double const ns_fio_wb_1t{measure_median_ns(11, num_batches, [&]() {
		::fast_io::tx::write_batch wb{};
		::fast_io::intfpos_t off{};
		for (::std::size_t b{}; b != num_batches; ++b)
		{
			wb.clear();
			for (::std::size_t i{}; i != puts_per_batch; ++i)
			{
				char hdr[9];
				hdr[0] = 1;
				put_le32_raw(hdr + 1, 16u);
				put_le32_raw(hdr + 5, 32u);
				::fast_io::operations::write_all(wb, hdr, hdr + 9u);
				::fast_io::fmt::print<"user_k_{:09}val_payload_seq_{:016x}">(wb, b * 32u + i, (b << 8u) ^ i);
			}
			for (::std::size_t i{}; i != dels_per_batch; ++i)
			{
				char hdr[5];
				hdr[0] = 0;
				put_le32_raw(hdr + 1, 16u);
				::fast_io::operations::write_all(wb, hdr, hdr + 5u);
				::fast_io::fmt::print<"dead_k_{:09}">(wb, b * 8u + i);
			}
			wb.add_record(static_cast<::std::uint_least32_t>(puts_per_batch + dels_per_batch));
			off = ::fast_io::operations::tx::pcommit_batch(wb, wal_pf, ::fast_io::mnp::beg(off));
		}
	})};
	print_row("fast_io tx::write_batch + HW-CRC32C + pcommit_batch (1T)", ns_fio_wb_1t, sample_frame_bytes, ns_std_wb);

	// 4. `fast_io::tx::write_batch` + Parallel Multi-Shard WAL Commit (MT)
	unsigned const hw_threads{::std::min<unsigned>(16u, ::std::max<unsigned>(4u, ::std::thread::hardware_concurrency()))};
	::fast_io::parallel::work_stealing_pool pool{hw_threads};
	::std::size_t const frame_stride{sample_frame_bytes};

	double const ns_fio_wb_mt{measure_median_ns(11, num_batches, [&]() {
		::fast_io::parallel::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, num_batches, 32u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> const &chunk) {
				::fast_io::tx::write_batch wb{};
				for (::std::size_t b{chunk.begin()}; b != chunk.end(); ++b)
				{
					wb.clear();
					for (::std::size_t i{}; i != puts_per_batch; ++i)
					{
						char hdr[9];
						hdr[0] = 1;
						put_le32_raw(hdr + 1, 16u);
						put_le32_raw(hdr + 5, 32u);
						::fast_io::operations::write_all(wb, hdr, hdr + 9u);
						::fast_io::fmt::print<"user_k_{:09}val_payload_seq_{:016x}">(wb, b * 32u + i, (b << 8u) ^ i);
					}
					for (::std::size_t i{}; i != dels_per_batch; ++i)
					{
						char hdr[5];
						hdr[0] = 0;
						put_le32_raw(hdr + 1, 16u);
						::fast_io::operations::write_all(wb, hdr, hdr + 5u);
						::fast_io::fmt::print<"dead_k_{:09}">(wb, b * 8u + i);
					}
					wb.add_record(static_cast<::std::uint_least32_t>(puts_per_batch + dels_per_batch));
					(void)::fast_io::operations::tx::pcommit_batch(
						wb, wal_pf, ::fast_io::mnp::beg(static_cast<::fast_io::intfpos_t>(b * frame_stride)));
				}
			});
	})};
	print_row("fast_io tx::write_batch + HW-CRC32C + pcommit_batch (MT)", ns_fio_wb_mt, sample_frame_bytes, ns_std_wb);
}

// ============================================================================
// [TX-3] Durable WAL Commit (`WriteOptions::sync = true`):
//        2-Syscall `pwrite + fdatasync` vs Fused `pwritev2(RWF_DSYNC)` vs
//        `QD=32` `io_uring` `wait_all_range` Multi-Shard Group-Commit!
// ============================================================================

void bench_tx3_durable_wal_sync_vs_uring(char const *dir_path)
{
	print_header("[TX-3] Durable WAL (`sync=true`): pwrite+fdatasync vs Fused RWF_DSYNC vs QD=32 io_uring Group-Commit");

	constexpr ::std::size_t qd{32u};
	constexpr ::std::size_t rounds{4u};
	constexpr ::std::size_t total_commits{qd * rounds};

	::std::vector<::fast_io::posix_file> shard_wals;
	shard_wals.reserve(qd);
	::std::vector<::fast_io::tx::write_batch> batches(qd);
	for (::std::size_t s{}; s != qd; ++s)
	{
		::std::string p{dir_path};
		p += "/bench_tx3_shard_";
		p += ::std::to_string(s);
		p += ".wal";
		shard_wals.emplace_back(
			p, ::fast_io::open_mode::out | ::fast_io::open_mode::in |
				   ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc);

		for (::std::size_t k{}; k != 16u; ++k)
		{
			batches[s].put("account:balance:key", "0000000000125000.00_USD_COMMITTED");
		}
		(void)batches[s].seal();
		// Pre-allocate 16KiB per shard so DSYNC measures pure data durability without inode extent allocation jitter!
		::std::vector<::std::byte> zero_pre(16384u, ::std::byte{0});
		::fast_io::operations::pwrite_all_bytes(shard_wals[s], ::fast_io::mnp::beg(0), zero_pre.data(), zero_pre.size());
		::fast_io::operations::tx::sync_all(shard_wals[s]);
	}
	::std::size_t const frame_sz{batches[0].frame_size()};

	// 1. Classic POSIX 2-syscall `pwrite + fdatasync` per shard commit
	double const ns_posix_2sys{measure_median_ns(5, total_commits, [&]() {
		for (::std::size_t r{}; r != rounds; ++r)
		{
			::off_t const off{static_cast<::off_t>(r * 4096u)};
			for (::std::size_t s{}; s != qd; ++s)
			{
				int const fd{shard_wals[s].native_handle()};
				ssize_t const wr{::pwrite(fd, batches[s].frame_data(), frame_sz, off)};
				if (wr != static_cast<ssize_t>(frame_sz) || ::fdatasync(fd) != 0) [[unlikely]]
				{
					::std::abort();
				}
			}
		}
	})};
	print_row("POSIX 2-syscall pwrite64 + fdatasync (serial 32 shards)", ns_posix_2sys, frame_sz, ns_posix_2sys);

	// 2. `fast_io` Fused 1-syscall `pwritev2(..., RWF_DSYNC)` (`pcommit_batch(..., data_only)`)
	double const ns_fio_fused{measure_median_ns(5, total_commits, [&]() {
		for (::std::size_t r{}; r != rounds; ++r)
		{
			::fast_io::intfpos_t const off{static_cast<::fast_io::intfpos_t>(r * 4096u)};
			for (::std::size_t s{}; s != qd; ++s)
			{
				(void)::fast_io::operations::tx::pcommit_batch(
					batches[s], shard_wals[s], ::fast_io::mnp::beg(off), ::fast_io::tx::durability_mode::data_only);
			}
		}
	})};
	print_row("fast_io Fused 1-syscall pcommit_batch(RWF_DSYNC, 1T)", ns_fio_fused, frame_sz, ns_posix_2sys);

	// 3. `fast_io` Two-Phase `io_uring` `QD=32` Multi-Shard Commit (`wait_all_range(writes)` + `wait_all_range(sync_datas)`):
	//    Avoids 32-worker `io-wq` `RWF_DSYNC` journal lock stampede, letting Linux `jbd2` coalesce all 32 shards into 1 journal commit!
	using async_wr_op_t = decltype(::fast_io::operations::tx::pcommit_batch(
		batches[0], ::fast_io::mnp::async(shard_wals[0]), ::fast_io::mnp::beg(0), ::fast_io::tx::durability_mode::none));
	using async_sync_op_t = decltype(::fast_io::operations::tx::sync_data(::fast_io::mnp::async(shard_wals[0])));

	double const ns_fio_uring_2phase{measure_median_ns(5, total_commits, [&]() {
		::std::vector<async_wr_op_t> wr_ops;
		::std::vector<async_sync_op_t> sync_ops;
		wr_ops.reserve(qd);
		sync_ops.reserve(qd);
		for (::std::size_t r{}; r != rounds; ++r)
		{
			wr_ops.clear();
			sync_ops.clear();
			::fast_io::intfpos_t const off{static_cast<::fast_io::intfpos_t>(r * 4096u)};
			for (::std::size_t s{}; s != qd; ++s)
			{
				wr_ops.push_back(::fast_io::operations::tx::pcommit_batch(
					batches[s], ::fast_io::mnp::async(shard_wals[s]), ::fast_io::mnp::beg(off),
					::fast_io::tx::durability_mode::none));
			}
			::fast_io::async::wait_all_range(wr_ops.data(), wr_ops.data() + wr_ops.size());
			for (::std::size_t s{}; s != qd; ++s)
			{
				sync_ops.push_back(::fast_io::operations::tx::sync_data(::fast_io::mnp::async(shard_wals[s])));
			}
			::fast_io::async::wait_all_range(sync_ops.data(), sync_ops.data() + sync_ops.size());
		}
	})};
	print_row("fast_io Async io_uring QD=32 2-Phase 32-Shard Commit", ns_fio_uring_2phase, frame_sz, ns_posix_2sys);

	// 4. `fast_io` Vectored Shared-WAL Group-Commit (`pcommit_batches`: 32 tx -> 1 `IORING_OP_WRITEV(RWF_DSYNC)` + 1 NVMe flush!)
	::std::string shared_wal_path{dir_path};
	shared_wal_path += "/bench_tx3_shared_group.wal";
	::fast_io::posix_file shared_wal{shared_wal_path, ::fast_io::open_mode::out | ::fast_io::open_mode::in |
														  ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
	{
		::std::vector<::std::byte> zero_pre(rounds * qd * frame_sz + 65536u, ::std::byte{0});
		::fast_io::operations::pwrite_all_bytes(shared_wal, ::fast_io::mnp::beg(0), zero_pre.data(), zero_pre.size());
		::fast_io::operations::tx::sync_all(shared_wal);
	}
	double const ns_fio_group_uring{measure_median_ns(5, total_commits, [&]() {
		::fast_io::intfpos_t off{};
		for (::std::size_t r{}; r != rounds; ++r)
		{
			off = ::fast_io::operations::tx::pcommit_batches(
					  batches.data(), batches.data() + qd, ::fast_io::mnp::async(shared_wal), ::fast_io::mnp::beg(off),
					  ::fast_io::tx::durability_mode::data_only)
					  .get();
		}
	})};
	print_row("fast_io Vectored Group-Commit pcommit_batches(io_uring)", ns_fio_group_uring, frame_sz, ns_posix_2sys);
}

// ============================================================================
// [TX-4] CXL / Persistent-Memory (PMEM / DAX) `mnp::tx::persist` vs `msync`
//        & Encrypted (`AES-128-CTR` + `Base64`) Transactional WAL
// ============================================================================

void bench_tx4_pmem_and_encrypted_tx_wal(char const *dir_path)
{
	print_header("[TX-4] CXL / Persistent-Memory (`CLWB`/`CLFLUSHOPT` + `SFENCE`) vs `msync(MS_SYNC)` & Encrypted TX-WAL");

	constexpr ::std::size_t pmem_records{4096u};
	constexpr ::std::size_t slot_stride{128u};
	constexpr ::std::size_t map_bytes{pmem_records * slot_stride};

	::std::string pmem_path{dir_path};
	pmem_path += "/bench_tx4_pmem_sim.dat";
	::fast_io::posix_file pmem_pf{pmem_path, ::fast_io::open_mode::out | ::fast_io::open_mode::in |
												 ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
	if (::ftruncate(pmem_pf.native_handle(), static_cast<::off_t>(map_bytes)) != 0) [[unlikely]]
	{
		::std::abort();
	}
	void *mapped{::mmap(nullptr, map_bytes, PROT_READ | PROT_WRITE, MAP_SHARED, pmem_pf.native_handle(), 0)};
	if (mapped == MAP_FAILED) [[unlikely]]
	{
		::std::abort();
	}
	auto *pmem_chars{static_cast<char *>(mapped)};
	::std::memset(pmem_chars, 0, map_bytes);

	// 1. Classic `mmap` + `msync(page_aligned, MS_SYNC)` (amortized over 64-record micro-batches so benchmark finishes fast!)
	constexpr ::std::size_t msync_records{256u};
	double const ns_msync{measure_median_ns(5, msync_records, [&]() {
		long const pg_sz{::sysconf(_SC_PAGESIZE)};
		::std::uintptr_t const pg_mask{~(static_cast<::std::uintptr_t>(pg_sz) - 1u)};
		for (::std::size_t i{}; i != msync_records; ++i)
		{
			char *dst{pmem_chars + i * slot_stride};
			auto const res{::std::format_to_n(dst, slot_stride, "PMEM_TX|{:08x}|{:016x}|COMMIT\n",
											  static_cast<unsigned>(i), i * 0x9E3779B97F4A7C15ULL)};
			::std::uintptr_t const addr{reinterpret_cast<::std::uintptr_t>(dst)};
			::std::uintptr_t const aligned{addr & pg_mask};
			::std::size_t const sync_len{
				static_cast<::std::size_t>((addr + static_cast<::std::size_t>(res.out - dst)) - aligned)};
			if (::msync(reinterpret_cast<void *>(aligned), sync_len, MS_SYNC) != 0) [[unlikely]]
			{
				::std::abort();
			}
		}
	})};
	print_row("POSIX mmap + std::format_to_n + msync(MS_SYNC) per tx", ns_msync, 41u, ns_msync);

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	// 2. `{fmt}` `FMT_COMPILE` stack-stage + `memcpy` + manual `clflush` + `sfence`
	double const ns_fmt_clflush{measure_median_ns(9, pmem_records, [&]() {
		char stage[128];
		for (::std::size_t i{}; i != pmem_records; ++i)
		{
			char *end_p{::fmt::format_to(stage, FMT_COMPILE("PMEM_TX|{:08x}|{:016x}|COMMIT\n"),
										 static_cast<unsigned>(i), i * 0x9E3779B97F4A7C15ULL)};
			::std::size_t const n{static_cast<::std::size_t>(end_p - stage)};
			char *dst{pmem_chars + i * slot_stride};
			if (n <= slot_stride) [[likely]]
			{
				::std::memcpy(dst, stage, n);
				::fast_io::operations::tx::persist_memory(dst, n);
			}
		}
	})};
	print_row("{fmt} FMT_COMPILE stage + memcpy + persist_memory (1T)", ns_fmt_clflush, 41u, ns_msync);
#endif

	// 3. `fast_io` Zero-Copy `fmt::rprint` + `mnp::tx::atomic_record(mnp::tx::persist(reg))`!
	double const ns_fio_pmem{measure_median_ns(11, pmem_records, [&]() {
		for (::std::size_t i{}; i != pmem_records; ++i)
		{
			::fast_io::oregion_view slot_reg{pmem_chars + i * slot_stride, slot_stride};
			(void)::fast_io::fmt::rprint<"PMEM_TX|{:08x}|{:016x}|COMMIT\n">(
				::fast_io::mnp::tx::atomic_record(::fast_io::mnp::tx::persist(slot_reg)),
				::fast_io::mnp::beg(0u), static_cast<unsigned>(i), i * 0x9E3779B97F4A7C15ULL);
		}
	})};
	print_row("fast_io 0-Copy rprint + atomic_record + tx::persist (1T)", ns_fio_pmem, 41u, ns_msync);

	// 3B. `fast_io` Epoch-Batched PMEM (`flush_cachelines_nofence` per record + 1 `memory_persist_fence` per 32-tx group!)
	double const ns_fio_pmem_epoch{measure_median_ns(11, pmem_records, [&]() {
		for (::std::size_t base{}; base != pmem_records; base += 32u)
		{
			for (::std::size_t j{}; j != 32u; ++j)
			{
				::std::size_t const i{base + j};
				char *slot_p{pmem_chars + i * slot_stride};
				::fast_io::oregion_view slot_reg{slot_p, slot_stride};
				::std::size_t const written{::fast_io::fmt::rprint<"PMEM_TX|{:08x}|{:016x}|COMMIT\n">(
					::fast_io::mnp::tx::atomic_record(slot_reg),
					::fast_io::mnp::beg(0u), static_cast<unsigned>(i), i * 0x9E3779B97F4A7C15ULL)};
				::fast_io::operations::tx::flush_cachelines_nofence(slot_p, written);
			}
			::fast_io::operations::tx::memory_persist_fence();
		}
	})};
	print_row("fast_io 0-Copy atomic_record + Epoch CLWB+SFENCE (1T)", ns_fio_pmem_epoch, 41u, ns_msync);

	// 4. Multi-Threaded 16T PMEM `atomic_record + persist`
	unsigned const hw_threads{::std::min<unsigned>(16u, ::std::max<unsigned>(4u, ::std::thread::hardware_concurrency()))};
	::fast_io::parallel::work_stealing_pool pool{hw_threads};
	double const ns_fio_pmem_mt{measure_median_ns(11, pmem_records, [&]() {
		::fast_io::parallel::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, pmem_records, 64u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> const &chunk) {
				for (::std::size_t i{chunk.begin()}; i != chunk.end(); ++i)
				{
					::fast_io::oregion_view slot_reg{pmem_chars + i * slot_stride, slot_stride};
					(void)::fast_io::fmt::rprint<"PMEM_TX|{:08x}|{:016x}|COMMIT\n">(
						::fast_io::mnp::tx::atomic_record(::fast_io::mnp::tx::persist(slot_reg)),
						::fast_io::mnp::beg(0u), static_cast<unsigned>(i), i * 0x9E3779B97F4A7C15ULL);
				}
			});
	})};
	print_row("fast_io 0-Copy rprint + atomic_record + tx::persist (MT)", ns_fio_pmem_mt, 41u, ns_msync);

	// 5. Encrypted 2-Stage (`AES-128-CTR` + `Base64`) Transactional PMEM WAL (`atomic_record + tx::persist`, 1T & MT)
	constexpr ::std::byte key[16]{
		::std::byte{1}, ::std::byte{2}, ::std::byte{3}, ::std::byte{4},
		::std::byte{5}, ::std::byte{6}, ::std::byte{7}, ::std::byte{8},
		::std::byte{9}, ::std::byte{10}, ::std::byte{11}, ::std::byte{12},
		::std::byte{13}, ::std::byte{14}, ::std::byte{15}, ::std::byte{16}};
	constexpr ::std::byte iv[16]{
		::std::byte{8}, ::std::byte{7}, ::std::byte{6}, ::std::byte{5},
		::std::byte{4}, ::std::byte{3}, ::std::byte{2}, ::std::byte{1},
		::std::byte{0}, ::std::byte{0}, ::std::byte{0}, ::std::byte{0},
		::std::byte{0}, ::std::byte{0}, ::std::byte{0}, ::std::byte{1}};

	double const ns_enc_pmem_1t{measure_median_ns(9, pmem_records, [&]() {
		for (::std::size_t i{}; i != pmem_records; ++i)
		{
			::fast_io::ioregion_view slot_reg{pmem_chars + i * slot_stride, slot_stride};
			auto enc{::fast_io::make_otranscoder<char>(
				::fast_io::make_otranscoder<char>(slot_reg, ::fast_io::transcoders::base64_encode{}),
				::fast_io::transcoders::aes_ctr<16>{key, iv})};
			(void)::fast_io::fmt::rprint<"PMEM_TX|{:08x}|{:016x}|COMMIT\n">(
				::fast_io::mnp::tx::atomic_record(::fast_io::mnp::tx::persist(enc)),
				::fast_io::mnp::beg(0u), static_cast<unsigned>(i), i * 0x9E3779B97F4A7C15ULL);
		}
	})};
	print_row("fast_io AES-128-CTR+Base64 + atomic_record + persist (1T)", ns_enc_pmem_1t, 56u, ns_msync);

	double const ns_enc_pmem_mt{measure_median_ns(9, pmem_records, [&]() {
		::fast_io::parallel::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, pmem_records, 64u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> const &chunk) {
				for (::std::size_t i{chunk.begin()}; i != chunk.end(); ++i)
				{
					::fast_io::ioregion_view slot_reg{pmem_chars + i * slot_stride, slot_stride};
					auto enc{::fast_io::make_otranscoder<char>(
						::fast_io::make_otranscoder<char>(slot_reg, ::fast_io::transcoders::base64_encode{}),
						::fast_io::transcoders::aes_ctr<16>{key, iv})};
					(void)::fast_io::fmt::rprint<"PMEM_TX|{:08x}|{:016x}|COMMIT\n">(
						::fast_io::mnp::tx::atomic_record(::fast_io::mnp::tx::persist(enc)),
						::fast_io::mnp::beg(0u), static_cast<unsigned>(i), i * 0x9E3779B97F4A7C15ULL);
				}
			});
	})};
	print_row("fast_io AES-128-CTR+Base64 + atomic_record + persist (MT)", ns_enc_pmem_mt, 56u, ns_msync);

	::munmap(mapped, map_bytes);
}

} // namespace

int main()
{
	char const *env_tmp{::std::getenv("TMPDIR")};
	char const *base_dir{(env_tmp != nullptr && env_tmp[0] != '\0') ? env_tmp : "."};

	::fast_io::fmt::print<"Active Persistent-Memory ISA Kind = {}\n">(
		static_cast<unsigned>(::fast_io::operations::tx::active_persist_isa()));

	bench_tx1_slotted_page_atomic_record();
	bench_tx2_leveldb_write_batch_crc32c(base_dir);
	bench_tx3_durable_wal_sync_vs_uring(base_dir);
	bench_tx4_pmem_and_encrypted_tx_wal(base_dir);
	return 0;
}
