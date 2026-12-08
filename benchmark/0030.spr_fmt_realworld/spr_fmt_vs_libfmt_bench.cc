/**
 * @file spr_fmt_vs_libfmt_bench.cc
 * @brief Comprehensive S/P/R + fast_io::fmt::{print,pprint,rprint,printf,pprintf,rprintf}
 *        vs fast_io::io vs {fmt} (runtime & FMT_COMPILE, unbounded & bounded format_to_n & fmt::ostream)
 *        vs C++23 std::format_to / std::format_to_n vs snprintf vs <iostream>,
 *        plus real-world 1T & 16T native_region_file_writer / native_file_loader / allocation_region_file_writer ETL.
 */

#include <algorithm>
#include <array>
#include <atomic>
#include <charconv>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <format>
#include <fstream>
#include <sstream>
#include <string>
#include <string_view>
#include <thread>
#include <vector>

#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
#include <fcntl.h>
#include <sys/mman.h>
#include <unistd.h>
#endif

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
#include <fmt/compile.h>
#include <fmt/format.h>
#include <fmt/os.h>
#include <fmt/printf.h>
#endif

#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto.h>
#include <fast_io_unit/encoding.h>
#include <fast_io_format/format.h>

namespace
{

template <typename T>
inline void do_not_optimize(T const &val) noexcept
{
#if defined(__GNUC__) || defined(__clang__)
	asm volatile("" : : "r,m"(val) : "memory");
#else
	auto volatile sink{val};
	(void)sink;
#endif
}

inline void clobber_memory() noexcept
{
#if defined(__GNUC__) || defined(__clang__)
	asm volatile("" : : : "memory");
#endif
}

template <typename Fn>
double measure_median_ns(int trials, ::std::size_t ops_per_trial, Fn &&fn)
{
	// Warmup
	fn();
	::std::vector<double> samples;
	samples.reserve(static_cast<::std::size_t>(trials));
	for (int t{}; t < trials; ++t)
	{
		auto const t0{::std::chrono::steady_clock::now()};
		fn();
		auto const t1{::std::chrono::steady_clock::now()};
		double const total_ns{::std::chrono::duration<double, ::std::nano>(t1 - t0).count()};
		samples.push_back(total_ns / static_cast<double>(ops_per_trial));
	}
	::std::sort(samples.begin(), samples.end());
	return samples[samples.size() / 2u];
}

void print_row(::std::string_view name, double ns_per_op, ::std::size_t bytes_per_op, double baseline_ns)
{
	double const mops{1000.0 / ns_per_op};
	double const mib_s{(static_cast<double>(bytes_per_op) * 1e9 / ns_per_op) / (1024.0 * 1024.0)};
	double const speedup{baseline_ns > 0.0 ? (baseline_ns / ns_per_op) : 1.0};
	::fast_io::fmt::print<"  {:<46} | {:>8.2f} ns/op | {:>8.2f} Mop/s | {:>9.1f} MiB/s | {:>6.2f}x\n">(
		::fast_io::c_stdout(), name, ns_per_op, mops, mib_s, speedup);
}

struct bench_input
{
	::std::int_least64_t ts;
	::std::uint_least32_t code;
	double latency;
	::std::string_view route;
};

constexpr ::std::array<::std::string_view, 8> routes{
	"/api/v2/region/commit",
	"/api/v2/stream/ingest",
	"/api/v2/pos/pwrite64",
	"/metrics/blake3/tree",
	"/symbol/reloc/x86_64",
	"/chunk/allay/world0",
	"/healthz/ready",
	"/trace/span/export"};

::std::vector<bench_input> make_dataset(::std::size_t n)
{
	::std::vector<bench_input> data;
	data.reserve(n);
	for (::std::size_t i{}; i < n; ++i)
	{
		::std::int_least64_t const ts{1733400000000LL + static_cast<::std::int_least64_t>(i * 137u) -
									  static_cast<::std::int_least64_t>((i & 1u) ? 500000LL : 0LL)};
		::std::uint_least32_t const code{static_cast<::std::uint_least32_t>(0x10a000u + ((i * 2654435761u) & 0xfffffu))};
		double const lat{0.125 + static_cast<double>((i * 17u) % 9973u) * 0.013};
		data.push_back({ts, code, lat, routes[i & 7u]});
	}
	return data;
}

// ============================================================================
// PART 1: IN-MEMORY STREAM (`S`) & BOUNDED REGION (`R`) MICRO-BENCHMARKS (1T)
// ============================================================================
void run_part1_in_memory_and_bounded()
{
	constexpr ::std::size_t N{200000u};
	constexpr int trials{7};
	auto const data{make_dataset(N)};
	alignas(64) char scratch[256]{};

	// Compute average bytes/op and verify exact format output parity!
	::std::size_t total_bytes{};
	for (auto const &d : data)
	{
		::fast_io::oregion_view reg{scratch, sizeof(scratch)};
		total_bytes += ::fast_io::fmt::rprint<"{} {:#010x} {:.3f} {}\n">(
			reg, ::fast_io::mnp::beg(0u), d.ts, d.code, d.latency, d.route);
	}
	::std::size_t const avg_bytes{total_bytes / N};

	{
		char b_fio[256]{}, b_std[256]{};
		::fast_io::oregion_view r_fio{b_fio, sizeof(b_fio)};
		auto const n_fio{::fast_io::fmt::rprint<"{} {:#010x} {:.3f} {}\n">(
			r_fio, ::fast_io::mnp::beg(0u), data[0].ts, data[0].code, data[0].latency, data[0].route)};
		auto const r_std{::std::format_to_n(
			b_std, sizeof(b_std), "{} {:#010x} {:.3f} {}\n", data[0].ts, data[0].code, data[0].latency, data[0].route)};
		if (n_fio != static_cast<::std::size_t>(r_std.size) || ::std::memcmp(b_fio, b_std, n_fio) != 0)
		{
			::fast_io::io::perrln("Parity mismatch in A1!");
			::fast_io::fast_terminate();
		}
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
		char b_fmt[256]{};
		auto const r_libfmt{::fmt::format_to_n(
			b_fmt, sizeof(b_fmt), "{} {:#010x} {:.3f} {}\n", data[0].ts, data[0].code, data[0].latency, data[0].route)};
		if (n_fio != r_libfmt.size || ::std::memcmp(b_fio, b_fmt, n_fio) != 0)
		{
			::fast_io::io::perrln("libfmt parity mismatch in A1!");
			::fast_io::fast_terminate();
		}
#endif
	}

	::fast_io::io::println(
		"\n========================================================================================================\n"
		"[A1] Mixed Telemetry Record (int64 + #010x + .3f + string_view, N=200k, ~",
		avg_bytes, " B/op, 1T)\n"
				   "========================================================================================================");

	double const ns_std_n{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			auto r{::std::format_to_n(scratch, sizeof(scratch), "{} {:#010x} {:.3f} {}\n", d.ts, d.code, d.latency, d.route)};
			sum += static_cast<::std::size_t>(r.size);
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_fio_io_s{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			::fast_io::obuffer_view ob{scratch, scratch + sizeof(scratch)};
			::fast_io::io::println(
				ob, d.ts, " ", ::fast_io::mnp::right(::fast_io::mnp::hex0x(d.code), 10u, '0'),
				" ", ::fast_io::mnp::fixed(d.latency, 3u), " ", d.route);
			sum += ob.size();
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_fio_fmt_s{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			::fast_io::obuffer_view ob{scratch, scratch + sizeof(scratch)};
			::fast_io::fmt::print<"{} {:#010x} {:.3f} {}\n">(ob, d.ts, d.code, d.latency, d.route);
			sum += ob.size();
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_fio_printf_s{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			::fast_io::obuffer_view ob{scratch, scratch + sizeof(scratch)};
			::fast_io::fmt::printf<"%lld %#010x %.3f %s\n">(ob, static_cast<long long>(d.ts), d.code, d.latency, d.route);
			sum += ob.size();
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_fio_io_r{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		::fast_io::oregion_view reg{scratch, sizeof(scratch)};
		for (auto const &d : data)
		{
			sum += ::fast_io::io::rprintln(
				reg, ::fast_io::mnp::beg(0u), d.ts, " ", ::fast_io::mnp::internal(::fast_io::mnp::hex0x(d.code), 10u, '0'),
				" ", ::fast_io::mnp::fixed(d.latency, 3u), " ", d.route);
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_fio_fmt_r{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		::fast_io::oregion_view reg{scratch, sizeof(scratch)};
		for (auto const &d : data)
		{
			sum += ::fast_io::fmt::rprint<"{} {:#010x} {:.3f} {}\n">(
				reg, ::fast_io::mnp::beg(0u), d.ts, d.code, d.latency, d.route);
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_fio_printf_r{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		::fast_io::oregion_view reg{scratch, sizeof(scratch)};
		for (auto const &d : data)
		{
			sum += ::fast_io::fmt::rprintf<"%lld %#010x %.3f %s\n">(
				reg, ::fast_io::mnp::beg(0u), static_cast<long long>(d.ts), d.code, d.latency, d.route);
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	double const ns_libfmt_to{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			char *end{::fmt::format_to(scratch, "{} {:#010x} {:.3f} {}\n", d.ts, d.code, d.latency, d.route)};
			sum += static_cast<::std::size_t>(end - scratch);
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_libfmt_n{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			auto r{::fmt::format_to_n(scratch, sizeof(scratch), "{} {:#010x} {:.3f} {}\n", d.ts, d.code, d.latency, d.route)};
			sum += r.size;
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_libfmt_comp_n{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			auto r{::fmt::format_to_n(scratch, sizeof(scratch), FMT_COMPILE("{} {:#010x} {:.3f} {}\n"), d.ts, d.code, d.latency, d.route)};
			sum += r.size;
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};
#endif

	double const ns_snprintf{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			int n{::std::snprintf(scratch, sizeof(scratch), "%lld %#010x %.3f %.*s\n",
								  static_cast<long long>(d.ts), d.code, d.latency,
								  static_cast<int>(d.route.size()), d.route.data())};
			sum += static_cast<::std::size_t>(n);
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	constexpr ::std::size_t N_oss{20000u};
	double const ns_oss{measure_median_ns(3, N_oss, [&] {
		::std::size_t sum{};
		::std::ostringstream oss;
		for (::std::size_t i{}; i < N_oss; ++i)
		{
			auto const &d{data[i]};
			oss.str("");
			oss.clear();
			oss << d.ts << " 0x" << ::std::hex << d.code << ::std::dec << ' ' << d.latency << ' ' << d.route << '\n';
			sum += static_cast<::std::size_t>(oss.tellp());
		}
		do_not_optimize(sum);
	})};

	double const ref_ns{
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
		ns_libfmt_n
#else
		ns_std_n
#endif
	};

	print_row("fast_io::fmt::print (S obuffer_view)", ns_fio_fmt_s, avg_bytes, ref_ns);
	print_row("fast_io::fmt::printf (S obuffer_view)", ns_fio_printf_s, avg_bytes, ref_ns);
	print_row("fast_io::io::println (S obuffer_view)", ns_fio_io_s, avg_bytes, ref_ns);
	print_row("fast_io::fmt::rprint (R bounded oregion)", ns_fio_fmt_r, avg_bytes, ref_ns);
	print_row("fast_io::fmt::rprintf (R bounded oregion)", ns_fio_printf_r, avg_bytes, ref_ns);
	print_row("fast_io::io::rprintln (R bounded oregion)", ns_fio_io_r, avg_bytes, ref_ns);
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	print_row("{fmt} fmt::format_to_n(FMT_COMPILE) (bounded)", ns_libfmt_comp_n, avg_bytes, ref_ns);
	print_row("{fmt} fmt::format_to (unbounded ptr)", ns_libfmt_to, avg_bytes, ref_ns);
	print_row("{fmt} fmt::format_to_n (bounded baseline)", ns_libfmt_n, avg_bytes, ref_ns);
#endif
	print_row("C++23 std::format_to_n (bounded)", ns_std_n, avg_bytes, ref_ns);
	print_row("C std::snprintf (bounded)", ns_snprintf, avg_bytes, ref_ns);
	print_row("C++ std::ostringstream", ns_oss, avg_bytes, ref_ns);

	// ---- [A2] mold/readelf Symbol Table Row (Aligned Width + Hex + Padding) ----
	::std::size_t sym_bytes{};
	{
		::fast_io::oregion_view reg{scratch, sizeof(scratch)};
		sym_bytes = ::fast_io::fmt::rprint<"{:016x} {:>8d} {:<24} {:#06x}\n">(
			reg, ::fast_io::mnp::beg(0u), static_cast<::std::uint_least64_t>(data[0].ts), data[0].code & 0xffffu, data[0].route, 0x2au);
	}
	::fast_io::io::println(
		"\n========================================================================================================\n"
		"[A2] Aligned Symbol-Map Row (\"{:016x} {:>8d} {:<24} {:#06x}\\n\", N=200k, ",
		sym_bytes, " B/op, 1T)\n"
				   "========================================================================================================");

	double const ns_sym_fio_fmt_r{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		::fast_io::oregion_view reg{scratch, sizeof(scratch)};
		for (auto const &d : data)
		{
			sum += ::fast_io::fmt::rprint<"{:016x} {:>8d} {:<24} {:#06x}\n">(
				reg, ::fast_io::mnp::beg(0u), static_cast<::std::uint_least64_t>(d.ts), d.code & 0xffffu, d.route, 0x2au);
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_sym_fio_io_r{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		::fast_io::oregion_view reg{scratch, sizeof(scratch)};
		for (auto const &d : data)
		{
			sum += ::fast_io::io::rprintln(
				reg, ::fast_io::mnp::beg(0u),
				::fast_io::mnp::hex<false, true>(static_cast<::std::uint_least64_t>(d.ts)), " ",
				::fast_io::mnp::right(d.code & 0xffffu, 8u), " ",
				::fast_io::mnp::left(d.route, 24u), " ",
				::fast_io::mnp::internal(::fast_io::mnp::hex0x(0x2au), 6u, '0'));
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_sym_std_n{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			auto r{::std::format_to_n(scratch, sizeof(scratch), "{:016x} {:>8d} {:<24} {:#06x}\n",
									  static_cast<::std::uint_least64_t>(d.ts), d.code & 0xffffu, d.route, 0x2au)};
			sum += static_cast<::std::size_t>(r.size);
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	double const ns_sym_libfmt_n{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			auto r{::fmt::format_to_n(scratch, sizeof(scratch), "{:016x} {:>8d} {:<24} {:#06x}\n",
									  static_cast<::std::uint_least64_t>(d.ts), d.code & 0xffffu, d.route, 0x2au)};
			sum += r.size;
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};

	double const ns_sym_libfmt_comp{measure_median_ns(trials, N, [&] {
		::std::size_t sum{};
		for (auto const &d : data)
		{
			auto r{::fmt::format_to_n(scratch, sizeof(scratch), FMT_COMPILE("{:016x} {:>8d} {:<24} {:#06x}\n"),
									  static_cast<::std::uint_least64_t>(d.ts), d.code & 0xffffu, d.route, 0x2au)};
			sum += r.size;
			do_not_optimize(scratch[0]);
		}
		do_not_optimize(sum);
	})};
#endif

	double const sym_ref{
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
		ns_sym_libfmt_n
#else
		ns_sym_std_n
#endif
	};

	print_row("fast_io::fmt::rprint (R bounded oregion)", ns_sym_fio_fmt_r, sym_bytes, sym_ref);
	print_row("fast_io::io::rprintln (R bounded oregion)", ns_sym_fio_io_r, sym_bytes, sym_ref);
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	print_row("{fmt} fmt::format_to_n(FMT_COMPILE)", ns_sym_libfmt_comp, sym_bytes, sym_ref);
	print_row("{fmt} fmt::format_to_n (baseline)", ns_sym_libfmt_n, sym_bytes, sym_ref);
#endif
	print_row("C++23 std::format_to_n", ns_sym_std_n, sym_bytes, sym_ref);
}

// ============================================================================
// PART 2: POSITIONED FILE I/O (`P`) & REAL-WORLD FILE LOADER / REGION WRITER (`1T` & `16T`)
// ============================================================================
void run_part2_realworld_file_scenarios()
{
	constexpr ::std::size_t N_pos{32768u};
	constexpr ::std::size_t N_etl{262144u};
	unsigned const hw_threads{::std::min(16u, ::std::max(4u, ::std::thread::hardware_concurrency()))};
	::fast_io::parallel::work_stealing_pool pool{hw_threads};

	auto const data_etl{make_dataset(N_etl)};

	// ---- [B1] Positioned (`P`) Disjoint Slot Updates (AllayMC / DB Page Slot Style, 16T) ----
	constexpr char const pos_file[]{".tmp/bench_positioned_slots.dat"};
	{
		::fast_io::posix_file pf{pos_file, ::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
		(void)::fast_io::operations::pfill(pf, ::fast_io::mnp::beg(0), N_pos * 64u, ::std::byte{0});

		::fast_io::io::println(
			"\n========================================================================================================\n"
			"[B1] Positioned File Slot Updates (",
			N_pos, " x 64B slots via pwrite64, ", hw_threads, "T parallel)\n"
															  "========================================================================================================");

		double const ns_pos_fio_fmt{measure_median_ns(5, N_pos, [&] {
			::fast_io::operations::parallel_for(
				pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, N_pos, 256u},
				[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
					for (::std::size_t i{rng.begin()}; i != rng.end(); ++i)
					{
						auto const &d{data_etl[i]};
						(void)::fast_io::fmt::pprint<"{:016x}|{:#010x}|{:.2f}\n">(
							pf, ::fast_io::mnp::beg(static_cast<::fast_io::intfpos_t>(i * 64u)),
							static_cast<::std::uint_least64_t>(d.ts), d.code, d.latency);
					}
				});
		})};

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
		int const raw_fd{pf.native_handle()};
		double const ns_pos_libfmt{measure_median_ns(5, N_pos, [&] {
			::fast_io::operations::parallel_for(
				pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, N_pos, 256u},
				[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
					::fmt::memory_buffer mbuf;
					for (::std::size_t i{rng.begin()}; i != rng.end(); ++i)
					{
						auto const &d{data_etl[i]};
						mbuf.clear();
						::fmt::format_to(::std::back_inserter(mbuf), "{:016x}|{:#010x}|{:.2f}\n",
										 static_cast<::std::uint_least64_t>(d.ts), d.code, d.latency);
						if (::pwrite(raw_fd, mbuf.data(), mbuf.size(), static_cast<::off_t>(i * 64u)) < 0) [[unlikely]]
						{
							::fast_io::fast_terminate();
						}
					}
				});
		})};
#endif

		int const raw_fd2{pf.native_handle()};
		double const ns_pos_std{measure_median_ns(5, N_pos, [&] {
			::fast_io::operations::parallel_for(
				pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, N_pos, 256u},
				[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
					char lbuf[64];
					for (::std::size_t i{rng.begin()}; i != rng.end(); ++i)
					{
						auto const &d{data_etl[i]};
						auto r{::std::format_to_n(lbuf, sizeof(lbuf), "{:016x}|{:#010x}|{:.2f}\n",
												  static_cast<::std::uint_least64_t>(d.ts), d.code, d.latency)};
						if (::pwrite(raw_fd2, lbuf, static_cast<::size_t>(r.size), static_cast<::off_t>(i * 64u)) < 0) [[unlikely]]
						{
							::fast_io::fast_terminate();
						}
					}
				});
		})};

		double const pos_ref{
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
			ns_pos_libfmt
#else
			ns_pos_std
#endif
		};
		print_row("fast_io::fmt::pprint (P direct stack->pwrite)", ns_pos_fio_fmt, 36u, pos_ref);
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
		print_row("{fmt} memory_buffer + ::pwrite (baseline)", ns_pos_libfmt, 36u, pos_ref);
#endif
		print_row("C++23 std::format_to_n + ::pwrite", ns_pos_std, 36u, pos_ref);
	}
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
	::unlink(pos_file);
#endif

	// ---- [B2] Real-World End-to-End Log Writer (262,144 records -> Disk File, 1T & 16T) ----
	constexpr char const log_file[]{".tmp/bench_realworld_telemetry.log"};
	::std::size_t written_file_bytes{};

	::fast_io::io::println(
		"\n========================================================================================================\n"
		"[B2] Real-World End-to-End File Writer (262,144 telemetry lines -> disk file, 1T & ",
		hw_threads, "T)\n"
					"========================================================================================================");

	double const ns_w_rwriter_mt{measure_median_ns(5, N_etl, [&] {
		::fast_io::native_region_file_writer writer{log_file, 24u * 1024u * 1024u};
		::std::size_t const end_off{::fast_io::io::rprint(
			::fast_io::mnp::parallel(pool, writer), ::fast_io::mnp::beg(0u),
			::fast_io::mnp::parallel_records<char>(
				N_etl, 80u,
				[&](::fast_io::basic_obuffer_view<char> &v, ::std::size_t i) {
					auto const &d{data_etl[i]};
					::fast_io::fmt::print<"{} {:#010x} {:.3f} {}\n">(v, d.ts, d.code, d.latency, d.route);
				}))};
		::fast_io::operations::commit(writer, end_off);
		written_file_bytes = end_off;
		writer.close_async_unmap();
	})};

	double const ns_w_rwriter_1t{measure_median_ns(5, N_etl, [&] {
		::fast_io::native_region_file_writer writer{log_file, 24u * 1024u * 1024u};
		::std::size_t off{};
		for (auto const &d : data_etl)
		{
			off = ::fast_io::fmt::rprint<"{} {:#010x} {:.3f} {}\n">(
				writer, ::fast_io::mnp::beg(off), d.ts, d.code, d.latency, d.route);
		}
		::fast_io::operations::commit(writer, off);
		writer.close_async_unmap();
	})};

	double const ns_w_obuf_1t{measure_median_ns(5, N_etl, [&] {
		::fast_io::obuf_file obf{log_file};
		for (auto const &d : data_etl)
		{
			::fast_io::fmt::print<"{} {:#010x} {:.3f} {}\n">(obf, d.ts, d.code, d.latency, d.route);
		}
	})};

#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	double const ns_w_libfmt_os_1t{measure_median_ns(5, N_etl, [&] {
		auto out{::fmt::output_file(log_file)};
		for (auto const &d : data_etl)
		{
			out.print("{} {:#010x} {:.3f} {}\n", d.ts, d.code, d.latency, d.route);
		}
		out.close();
	})};

	double const ns_w_libfmt_mt{measure_median_ns(5, N_etl, [&] {
		int fd{::open(log_file, O_WRONLY | O_CREAT | O_TRUNC, 0644)};
		::std::size_t const shards{hw_threads};
		::std::vector<::fmt::memory_buffer> bufs(shards);
		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, shards, 1u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t s{rng.begin()}; s != rng.end(); ++s)
				{
					::std::size_t const b{(s * N_etl) / shards};
					::std::size_t const e{((s + 1u) * N_etl) / shards};
					auto &mb{bufs[s]};
					mb.reserve((e - b) * 56u);
					for (::std::size_t i{b}; i != e; ++i)
					{
						auto const &d{data_etl[i]};
						::fmt::format_to(::std::back_inserter(mb), "{} {:#010x} {:.3f} {}\n",
										 d.ts, d.code, d.latency, d.route);
					}
				}
			});
		::std::vector<::std::size_t> offs(shards + 1u, 0u);
		for (::std::size_t s{}; s != shards; ++s)
		{
			offs[s + 1u] = offs[s] + bufs[s].size();
		}
		::fast_io::operations::parallel_for(
			pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, shards, 1u},
			[&](::fast_io::parallel::blocked_range<::std::size_t> rng) {
				for (::std::size_t s{rng.begin()}; s != rng.end(); ++s)
				{
					if (::pwrite(fd, bufs[s].data(), bufs[s].size(), static_cast<::off_t>(offs[s])) < 0) [[unlikely]]
					{
						::fast_io::fast_terminate();
					}
				}
			});
		::close(fd);
	})};
#endif

	double const ns_w_ofstream_1t{measure_median_ns(3, N_etl, [&] {
		::std::ofstream ofs{log_file, ::std::ios::binary | ::std::ios::trunc};
		char lbuf[128];
		for (auto const &d : data_etl)
		{
			auto r{::std::format_to_n(lbuf, sizeof(lbuf), "{} {:#010x} {:.3f} {}\n", d.ts, d.code, d.latency, d.route)};
			ofs.write(lbuf, static_cast<::std::streamsize>(r.size));
		}
	})};

	::std::size_t const line_avg{written_file_bytes / N_etl};
	double const w_ref_1t{
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
		ns_w_libfmt_os_1t
#else
		ns_w_ofstream_1t
#endif
	};

	print_row("fast_io native_region_file_writer + fmt (MT)", ns_w_rwriter_mt, line_avg, w_ref_1t);
	print_row("fast_io native_region_file_writer + fmt::rprint (1T)", ns_w_rwriter_1t, line_avg, w_ref_1t);
	print_row("fast_io obuf_file + fmt::print (1T)", ns_w_obuf_1t, line_avg, w_ref_1t);
#if defined(FAST_IO_BENCH_HAS_LIBFMT)
	print_row("{fmt} shard memory_buffer + ::pwrite (MT)", ns_w_libfmt_mt, line_avg, w_ref_1t);
	print_row("{fmt} fmt::ostream::print (1T baseline)", ns_w_libfmt_os_1t, line_avg, w_ref_1t);
#endif
	print_row("C++23 std::ofstream + std::format_to_n (1T)", ns_w_ofstream_1t, line_avg, w_ref_1t);

	// Re-write clean canonical file via native_region_file_writer before B3 ingestion benchmark
	{
		::fast_io::native_region_file_writer writer{log_file, 24u * 1024u * 1024u};
		::std::size_t const end_off{::fast_io::io::rprint(
			::fast_io::mnp::parallel(pool, writer), ::fast_io::mnp::beg(0u),
			::fast_io::mnp::parallel_records<char>(
				N_etl, 80u,
				[&](::fast_io::basic_obuffer_view<char> &v, ::std::size_t i) {
					auto const &d{data_etl[i]};
					::fast_io::fmt::print<"{} {:#010x} {:.3f} {}\n">(v, d.ts, d.code, d.latency, d.route);
				}))};
		::fast_io::operations::commit(writer, end_off);
		written_file_bytes = end_off;
		writer.close();
	}

	// ---- [B3] Real-World File Ingestion + Parse + Index Writer (`native_file_loader` -> `allocation_region_file_writer`) ----
	constexpr char const idx_file[]{".tmp/bench_realworld_telemetry.idx"};
	::fast_io::io::println(
		"\n========================================================================================================\n"
		"[B3] Real-World Log Ingestion ETL (",
		written_file_bytes / 1024u, " KiB file -> parse 262,144 lines -> summary index, 1T & ", hw_threads, "T)\n"
																											"========================================================================================================");

	::std::uint_least64_t expected_hash{};
	double const ns_etl_fio_mt{measure_median_ns(5, N_etl, [&] {
		::fast_io::posix_mmap_options mopts{PROT_READ, MAP_PRIVATE, ::fast_io::file_loader_extra_bytes{64u}};
		::fast_io::native_file_loader loader{mopts, log_file};
		::std::uint_least64_t total_acc{};
		(void)::fast_io::io::rscan(
			::fast_io::mnp::parallel(pool, loader), ::fast_io::mnp::beg(0u),
			::fast_io::mnp::parallel_lines_ordered(
				[](auto shard, ::std::size_t) {
					::std::uint_least64_t acc{};
					char const *p{reinterpret_cast<char const *>(shard.data())};
					char const *const e{p + shard.size()};
					while (p < e)
					{
						char const *nl{static_cast<char const *>(::std::memchr(p, '\n', static_cast<::std::size_t>(e - p)))};
						char const *le{nl ? nl : e};
						if (p != le)
						{
							::fast_io::basic_padded_ibuffer_view<char> vw{p, le, 64u};
							::std::int_least64_t ts{};
							::std::uint_least32_t code{};
							::fast_io::operations::scan_explicit(vw, ts, ::fast_io::mnp::hex0x_get<false, true>(code));
							acc += static_cast<::std::uint_least64_t>(ts) ^ code;
						}
						p = nl ? (nl + 1) : e;
					}
					return acc;
				},
				[&](::std::size_t, ::std::uint_least64_t part) {
					total_acc += part;
				}));
		expected_hash = total_acc;
		::fast_io::allocation_region_file_writer idx_w{idx_file, 512u};
		auto const off{::fast_io::fmt::rprint<"ETL_OK records={} acc={:#018x}\n">(
			idx_w, ::fast_io::mnp::beg(0u), N_etl, total_acc)};
		::fast_io::operations::commit(idx_w, off);
		idx_w.close();
		do_not_optimize(total_acc);
	})};

	double const ns_etl_fio_1t{measure_median_ns(5, N_etl, [&] {
		::fast_io::posix_mmap_options mopts{PROT_READ, MAP_PRIVATE, ::fast_io::file_loader_extra_bytes{64u}};
		::fast_io::native_file_loader loader{mopts, log_file};
		::std::uint_least64_t acc{};
		char const *p{loader.data()};
		char const *const e{p + loader.size()};
		while (p < e)
		{
			char const *nl{static_cast<char const *>(::std::memchr(p, '\n', static_cast<::std::size_t>(e - p)))};
			char const *le{nl ? nl : e};
			if (p != le)
			{
				::fast_io::basic_padded_ibuffer_view<char> vw{p, le, 64u};
				::std::int_least64_t ts{};
				::std::uint_least32_t code{};
				::fast_io::operations::scan_explicit(vw, ts, ::fast_io::mnp::hex0x_get<false, true>(code));
				acc += static_cast<::std::uint_least64_t>(ts) ^ code;
			}
			p = nl ? (nl + 1) : e;
		}
		if (acc != expected_hash) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		::fast_io::allocation_region_file_writer idx_w{idx_file, 512u};
		auto const off{::fast_io::fmt::rprint<"ETL_OK records={} acc={:#018x}\n">(
			idx_w, ::fast_io::mnp::beg(0u), N_etl, acc)};
		::fast_io::operations::commit(idx_w, off);
		idx_w.close();
		do_not_optimize(acc);
	})};

	double const ns_etl_std_1t{measure_median_ns(3, N_etl, [&] {
		::std::ifstream ifs{log_file, ::std::ios::binary};
		::std::string line;
		::std::uint_least64_t acc{};
		while (::std::getline(ifs, line))
		{
			if (line.empty())
			{
				continue;
			}
			char const *b{line.data()};
			char const *e{b + line.size()};
			::std::int_least64_t ts{};
			auto r1{::std::from_chars(b, e, ts, 10)};
			char const *p{r1.ptr};
			while (p < e && *p == ' ')
			{
				++p;
			}
			if (p + 2 <= e && p[0] == '0' && (p[1] == 'x' || p[1] == 'X'))
			{
				p += 2;
			}
			::std::uint_least32_t code{};
			(void)::std::from_chars(p, e, code, 16);
			acc += static_cast<::std::uint_least64_t>(ts) ^ code;
		}
		if (acc != expected_hash) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		::std::ofstream ofs{idx_file, ::std::ios::binary | ::std::ios::trunc};
		char obuf[128];
		auto r{::std::format_to_n(obuf, sizeof(obuf), "ETL_OK records={} acc={:#018x}\n", N_etl, acc)};
		ofs.write(obuf, static_cast<::std::streamsize>(r.size));
		do_not_optimize(acc);
	})};

	print_row("fast_io native_file_loader + parallel_lines + fmt (MT)", ns_etl_fio_mt, line_avg, ns_etl_std_1t);
	print_row("fast_io native_file_loader + scan + fmt::rprint (1T)", ns_etl_fio_1t, line_avg, ns_etl_std_1t);
	print_row("C++23 std::ifstream + from_chars + format_to_n (1T)", ns_etl_std_1t, line_avg, ns_etl_std_1t);

#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
	::unlink(log_file);
	::unlink(idx_file);
#endif
}

} // namespace

int main()
{
	run_part1_in_memory_and_bounded();
	run_part2_realworld_file_scenarios();
	return 0;
}
