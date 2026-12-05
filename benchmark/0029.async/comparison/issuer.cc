/** @file @brief Measures issuer CPU time, lazy return and completion latency on memory and a Linux buffered file. */
#include "record_fixture.h"
#include <algorithm>
#include <array>
#include <cstdio>
#include <ctime>
#include <fstream>
#include <linux/perf_event.h>
#include <optional>
#include <sys/ioctl.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#include <unistd.h>
#include <vector>
#if defined(FAST_IO_BENCH_VTUNE)
#include <ittnotify.h>
#endif

namespace
{

enum class mode
{
	synchronous,
	get,
	await
};
enum class kind : unsigned
{
	hit,
	rollover,
	initial
};
using instant = clock_type::time_point;

/** @brief Measures execution time on one thread or across the process, including kernel execution on its behalf. */
std::uint64_t cpu_clock(clockid_t clock)
{
	timespec time{};
	check(clock_gettime(clock, &time) == 0);
	return static_cast<std::uint64_t>(time.tv_sec) * 1000000000u + static_cast<std::uint64_t>(time.tv_nsec);
}

/** @brief Records actual non-inherited issuer cycles. Scaling or unavailable hardware is reported as missing. */
struct issuer_cycles
{
	int fd{-1};
	issuer_cycles()
	{
#if !defined(FAST_IO_BENCH_VTUNE)
		perf_event_attr attr{};
		attr.size = sizeof(attr);
		attr.type = PERF_TYPE_HARDWARE;
		attr.config = PERF_COUNT_HW_CPU_CYCLES;
		attr.disabled = 1;
		attr.exclude_hv = 1;
		attr.read_format = PERF_FORMAT_TOTAL_TIME_ENABLED | PERF_FORMAT_TOTAL_TIME_RUNNING;
		fd = static_cast<int>(::syscall(SYS_perf_event_open, &attr, 0, -1, -1, PERF_FLAG_FD_CLOEXEC));
#endif
	}
	/** @brief Enables the issuer event immediately before the measured public operations. */
	void start() const
	{
		if (fd >= 0)
		{
			check(::ioctl(fd, PERF_EVENT_IOC_ENABLE, 0) == 0);
		}
	}
	/** @brief Requires a running ratio of at least 99.9 percent for an actual count. */
	long long finish() const
	{
		if (fd < 0)
		{
			return -1;
		}
		check(::ioctl(fd, PERF_EVENT_IOC_DISABLE, 0) == 0);
		std::uint64_t data[3]{};
		check(::read(fd, data, sizeof(data)) == sizeof(data));
		return data[1] && static_cast<double>(data[2]) / static_cast<double>(data[1]) >= .999 ? static_cast<long long>(data[0]) : -1;
	}
	~issuer_cycles()
	{
		if (fd >= 0)
		{
			::close(fd);
		}
	}
};

/** @brief Keeps a per-observation return, observation-to-completion and full latency, in nanoseconds. */
struct times
{
	long long issue, consume, total;
};
using samples = std::array<std::vector<times>, 3>;
using fields = std::array<unsigned, 3>;

/** @brief Times only selected records. The uninstrumented specialization eliminates every clock from the loop. */
template <bool Sample, bool Scan>
struct observation
{
	instant start{}, returned{};
	kind state{kind::hit};
	bool enabled{};

	/** @brief Records the cursor before the operation and samples every short window and one in 1,024 hits. */
	template <typename Device>
	observation(Device &device, unsigned index)
	{
		if constexpr (Sample)
		{
			auto remaining = [&]() -> std::ptrdiff_t {
				if constexpr (Scan)
				{
					auto ref{fast_io::operations::input_stream_ref(device)};
					auto p{ibuffer_curr(ref)};
					return p ? ibuffer_end(ref) - p : -1;
				}
				else
				{
					auto ref{fast_io::operations::output_stream_ref(device)};
					if constexpr (requires { obuffer_curr(ref); obuffer_end(ref); })
					{
						auto p{obuffer_curr(ref)};
						return p ? obuffer_end(ref) - p : -1;
					}
					else
					{
						return -2;
					}
				}
			}();
			// A raw descriptor has no put area. Sample its direct writes at the steady-state cadence.
			if (remaining == -2)
			{
				state = kind::hit;
			}
			else if (remaining < 0)
			{
				state = kind::initial;
			}
			else if (remaining < (Scan && index ? 16 : 15))
			{
				state = kind::rollover;
			}
			enabled = state != kind::hit || (index & 1023u) == 641u;
			if (enabled)
			{
				start = clock_type::now();
			}
		}
	}

	/** @brief Measures return to a caller retaining a named awaitable and its stable operands. */
	template <typename Job>
	void issued(Job const &job)
	{
		if constexpr (Sample)
		{
			if (enabled)
			{
				asm volatile("" : : "g"(&job) : "memory");
				returned = clock_type::now();
			}
		}
	}

	/** @brief Closes the inclusive completion interval before mutating the statistics. */
	template <bool Mark>
	void finish(samples &observations)
	{
		if constexpr (Sample)
		{
			if (enabled)
			{
				auto end{clock_type::now()};
				if constexpr (!Mark)
				{
					returned = end;
				}
				auto ns = [](auto first, auto last) { return std::chrono::duration_cast<std::chrono::nanoseconds>(last - first).count(); };
				observations[static_cast<unsigned>(state)].push_back({ns(start, returned), ns(returned, end), ns(start, end)});
			}
		}
	}
};

/** @brief Uses the same public record and scalar storage in both kinds of consumer. */
template <bool Scan, typename Device>
inline auto pending(Device &device, fields *values, unsigned i)
{
#if defined(FAST_IO_BENCH_SINGLE_STAGE)
	if constexpr (Scan)
	{
		return fast_io::io::scan(fast_io::mnp::async(device), values[i][0], values[i][1], values[i][2]);
	}
	else
	{
		return fast_io::io::print(fast_io::mnp::async(device), 123, " ", value(i), " 456\n");
	}
#elif defined(FAST_IO_BENCH_KERNEL_PRINT)
	if constexpr (Scan)
	{
		return fast_io::io::scan(::fast_io::mnp::async(device), values[i][0], values[i][1], values[i][2]);
	}
	else if constexpr (requires { fast_io::io::print(::fast_io::mnp::async<0>(device), 123, " ", value(i), " 456\n"); })
	{
		return fast_io::io::print(::fast_io::mnp::async<0>(device), 123, " ", value(i), " 456\n");
	}
	else
	{
		return fast_io::io::print(::fast_io::mnp::async(device), 123, " ", value(i), " 456\n");
	}
#else
	if constexpr (Scan)
	{
		return fast_io::io::scan(::fast_io::mnp::async(device), values[i][0], values[i][1], values[i][2]);
	}
	else
	{
		return fast_io::io::print(::fast_io::mnp::async(device), 123, " ", value(i), " 456\n");
	}
#endif
}

/** @brief Measures a synchronous caller and an explicit blocking get without installing a parent scheduler. */
template <bool Scan, bool Sample, mode Mode, typename Device>
void ordinary(Device &device, unsigned count, samples &observations, fields *values)
{
	for (unsigned i{}; i != count; ++i)
	{
		observation<Sample, Scan> time{device, i};
		if constexpr (Mode == mode::get)
		{
			auto job{pending<Scan>(device, values, i)};
			time.issued(job);
			job.get();
		}
		else if constexpr (Scan)
		{
			fast_io::io::scan(device, values[i][0], values[i][1], values[i][2]);
		}
		else
		{
			fast_io::io::print(device, 123, " ", value(i), " 456\n");
		}
		time.template finish<Mode == mode::get>(observations);
	}
}

/** @brief Runs an awaiting parent; buffer misses may hand off to a worker and suspend this issuer. */
template <bool Scan, bool Sample, typename Device>
fast_io::async::task<void> parent(Device &device, unsigned count, samples &observations, fields *values)
{
	for (unsigned i{}; i != count; ++i)
	{
		observation<Sample, Scan> time{device, i};
		auto job{pending<Scan>(device, values, i)};
		time.issued(job);
		co_await static_cast<decltype(job) &&>(job);
		time.template finish<true>(observations);
	}
}

/** @brief Drives both passes with the same scalar producer, then flushes the production buffer into its actual sink. */
template <bool Scan, bool Sample, mode Mode, typename Device>
void measure(Device &out, unsigned count, fields *parsed)
{
	samples observations;
	if constexpr (Sample)
	{
		for (auto &bucket : observations)
		{
			bucket.reserve(count / 256 + 16);
		}
	}
	rusage usage_start{}, usage_end{};
	issuer_cycles counter;
	if constexpr (!Sample)
	{
		counter.start();
	}
	check(getrusage(RUSAGE_THREAD, &usage_start) == 0);
	auto process{cpu_clock(CLOCK_PROCESS_CPUTIME_ID)}, issuer{cpu_clock(CLOCK_THREAD_CPUTIME_ID)};
#if defined(FAST_IO_BENCH_VTUNE)
	__itt_resume();
#endif
	auto t0{clock_type::now()};
	if constexpr (Mode == mode::await)
	{
		parent<Scan, Sample>(out, count, observations, parsed).get();
	}
	else
	{
		ordinary<Scan, Sample, Mode>(out, count, observations, parsed);
	}
	auto before_flush{clock_type::now()};
	if constexpr (Scan)
	{
	}
	else if constexpr (requires { output_stream_finish_define(fast_io::operations::output_stream_ref(out)); })
	{
		fast_io::operations::output_stream_finish(out);
	}
	else if constexpr (requires { output_stream_buffer_flush_define(fast_io::operations::output_stream_ref(out)); })
	{
		fast_io::operations::output_stream_buffer_flush(out);
	}
	auto end{clock_type::now()};
#if defined(FAST_IO_BENCH_VTUNE)
	__itt_pause();
#endif
	auto main_ns{cpu_clock(CLOCK_THREAD_CPUTIME_ID) - issuer}, process_ns{cpu_clock(CLOCK_PROCESS_CPUTIME_ID) - process};
	check(getrusage(RUSAGE_THREAD, &usage_end) == 0);
	if constexpr (Sample)
	{
		for (unsigned which{}; which != observations.size(); ++which)
		{
			auto &v{observations[which]};
			if (v.empty())
			{
				continue;
			}
			for (auto [name, member] : {std::pair{"return", &times::issue}, {"consume", &times::consume}, {"completion", &times::total}})
			{
				if constexpr (Mode == mode::synchronous)
				{
					if (member != &times::total)
					{
						continue;
					}
				}
				std::sort(v.begin(), v.end(), [=](auto &x, auto &y) { return x.*member < y.*member; });
				auto q = [&](unsigned pc) { return v[(v.size() - 1) * pc / 100].*member; };
				std::printf("latency,%s,%s,%zu,%lld,%lld,%lld\n", std::array{"hit", "rollover", "initial"}[which], name, v.size(), q(50), q(95), q(99));
			}
		}
	}
	else
	{
		auto wall{std::chrono::duration_cast<std::chrono::nanoseconds>(end - t0).count()};
		auto flush{std::chrono::duration_cast<std::chrono::nanoseconds>(end - before_flush).count()};
		std::printf("work,%u,%lld,%llu,%llu,%lld,%lld,%ld,%ld\n", count, static_cast<long long>(wall), static_cast<unsigned long long>(main_ns),
					static_cast<unsigned long long>(process_ns), counter.finish(), static_cast<long long>(flush),
					usage_end.ru_nvcsw - usage_start.ru_nvcsw, usage_end.ru_nivcsw - usage_start.ru_nivcsw);
	}
}

/** @brief Dispatches outside the clocks so each public operation has a compile-time consumption mode. */
template <bool Scan, typename Device>
void run(Device &out, std::string_view name, bool sample, unsigned count, fields *parsed = nullptr)
{
	auto dispatch = [&]<bool Sample>() {
		if (name == "sync")
		{
			measure<Scan, Sample, mode::synchronous>(out, count, parsed);
		}
		else if (name == "get")
		{
			measure<Scan, Sample, mode::get>(out, count, parsed);
		}
		else if (name == "await")
		{
			measure<Scan, Sample, mode::await>(out, count, parsed);
		}
		else
		{
			std::abort();
		}
	};
	if (sample)
	{
		dispatch.template operator()<true>();
	}
	else
	{
		dispatch.template operator()<false>();
	}
}
} // namespace
/** @brief Runs a checked isolated pass. File completion includes the final flush into the Linux page cache. */
static int checked_pass(int argc, char **argv)
{
	if (argc != 7)
	{
		return 2;
	}
	std::string_view op{argv[1]}, device{argv[2]}, name{argv[3]}, pass{argv[4]};
#if defined(FAST_IO_BENCH_KERNEL_PRINT)
	if (op != "print" || (device != "raw" && device != "file"))
	{
		return 2;
	}
	static_assert(requires(fast_io::native_file &raw, fast_io::obuf_file &buffered) {
		fast_io::io::print(::fast_io::mnp::async<0>(raw), 123, " ", value(0), " 456\n");
		fast_io::io::print(::fast_io::mnp::async<1>(buffered), 123, " ", value(0), " 456\n");
	});
#endif
	if (op != "print" && op != "scan")
	{
		return 2;
	}
	if (pass != "work" && pass != "latency" && pass != "clock")
	{
		return 2;
	}
	auto count{static_cast<unsigned>(std::strtoul(argv[5], nullptr, 10))};
	if (!count)
	{
		return 2;
	}
	if (pass == "clock")
	{
		std::vector<long long> blank(count);
		for (auto &v : blank)
		{
			auto before{clock_type::now()};
			asm volatile("" : : : "memory");
			v = std::chrono::duration_cast<std::chrono::nanoseconds>(clock_type::now() - before).count();
		}
		std::sort(blank.begin(), blank.end());
		std::printf("clock,%lld,%lld,%lld\n", blank[(count - 1) / 2], blank[(count - 1) * 95ull / 100], blank[(count - 1) * 99ull / 100]);
		return 0;
	}
	auto gold{reference(count, device == "stack")};
	bool observe{pass == "latency"};
	auto path{fast_io::mnp::os_c_str(argv[6])};
	if (op == "scan")
	{
		std::vector<fields> parsed(count);
		auto read = [&](auto &in) { run<true>(in, name, observe, count, parsed.data()); };
		if (device == "file" || device == "stack")
		{
			{
				std::ofstream seed{argv[6], std::ios::binary};
				seed.write(gold.data(), static_cast<std::streamsize>(gold.size()));
				seed.close();
				check(bool(seed));
			}
			if (device == "file")
			{
				fast_io::ibuf_file in{path};
				read(in);
			}
			else
			{
				using fast_io::transcoders::crlf_to_lf;
				fast_io::native_file source{path, fast_io::open_mode::in};
				auto chain{fast_io::make_itranscoder(source, crlf_to_lf{}, crlf_to_lf{})};
				fast_io::basic_ibuf<decltype(chain)> in{std::move(chain)};
				read(in);
			}
		}
		else if (device == "view")
		{
			fast_io::ibuffer_view in{gold};
			read(in);
		}
		else if (device == "buffer")
		{
			fast_io::basic_ibuf<fast_io::ibuffer_view> in{fast_io::ibuffer_view{gold}};
			read(in);
		}
		else
		{
			return 2;
		}
		for (unsigned i{}; i != count; ++i)
		{
			check(parsed[i] == fields{123, value(i), 456});
		}
		return 0;
	}
	if (device == "file" || device == "stack" || device == "raw")
	{
		if (device == "raw")
		{
			fast_io::native_file file{path, fast_io::open_mode::out};
			run<false>(file, name, observe, count);
		}
		else if (device == "file")
		{
			fast_io::obuf_file file{path};
			run<false>(file, name, observe, count);
		}
		else
		{
			using fast_io::transcoders::lf_to_crlf;
			fast_io::native_file file{path, fast_io::open_mode::out};
			auto chain{fast_io::make_otranscoder(file, lf_to_crlf{}, lf_to_crlf{})};
			run<false>(chain, name, observe, count);
		}
		std::ifstream file{argv[6], std::ios::binary};
		std::string contents(gold.size(), '\0');
		file.read(contents.data(), static_cast<std::streamsize>(contents.size()));
		check(static_cast<std::size_t>(file.gcount()) == gold.size() && contents == gold && file.peek() == std::ifstream::traits_type::eof());
	}
	else
	{
		std::string storage(gold.size(), '\0');
		fast_io::obuffer_view view{storage};
		if (device == "view")
		{
			run<false>(view, name, observe, count);
		}
		else if (device == "buffer")
		{
			fast_io::basic_obuf<fast_io::obuffer_view> buffered{std::move(view)};
			run<false>(buffered, name, observe, count);
		}
		else
		{
			return 2;
		}
		check(storage == gold);
	}
	return 0;
}

/** @brief Repeats complete checked windows within one profiled process, keeping allocation and validation outside ITT. */
int main(int argc, char **argv)
{
	unsigned passes{1};
#if defined(FAST_IO_BENCH_VTUNE)
	if (auto const *value = std::getenv("FAST_IO_BENCH_PROFILE_PASSES"))
	{
		auto const end = value + std::char_traits<char>::length(value);
		auto parsed = std::from_chars(value, end, passes);
		if (parsed.ec != std::errc{} || parsed.ptr != end || passes == 0)
		{
			return 2;
		}
	}
#endif
	for (unsigned i{}; i != passes; ++i)
	{
		auto result = checked_pass(argc, argv);
		if (result)
		{
			return result;
		}
	}
	return 0;
}
