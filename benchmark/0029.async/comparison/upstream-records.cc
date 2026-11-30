/** @file @brief Adapts the upstream async print and scan APIs to the checked named-record fixture. */
#include "upstream-native-includes.h"
#include "counter_window.h"
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fcntl.h>
#include <string>

namespace
{
namespace fi = fast_io;

/** @brief Parses every field or emits the same changing integer operands, then completes the file. */
template<bool Scan>
fi::io_async_task<> record_lane(fi::linux_io_uring_observer ring, std::string name, unsigned records) throws
{
	if constexpr (Scan)
	{
		fi::basic_ibuf<fi::posix_file> input{fi::posix_file{::open(name.c_str(), O_RDONLY)}};
		for (unsigned row{}; row != records; ++row)
		{
			unsigned a{}, b{}, c{};
			#if defined(FAST_IO_BENCH_UPSTREAM_LOWERED)
			co_await fi::io::async_scan(ring, {}, input, a, b, c);
#else
			co_await fi::io::async_scan(ring, {}, input, a);
			co_await fi::io::async_scan(ring, {}, input, b);
			co_await fi::io::async_scan(ring, {}, input, c);
#endif
			if (a != 123u || b != 100000u + row % 900000u || c != 456u) std::abort();
		}
		unsigned extra{};
		if (co_await fi::operations::async_scan_some_freestanding(ring, {}, input, extra)) std::abort();
	}
	else
	{
#if defined(FAST_IO_BENCH_UPSTREAM_LOWERED)
		fi::basic_obuf<fi::posix_file> output{fi::posix_file{::open(name.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0666)}};
		for (unsigned row{}; row != records; ++row)
		{
			co_await fi::io::async_print(ring, {}, output, 123, " ", 100000u + row % 900000u, " 456\n");
		}
		co_await fi::operations::async_output_stream_flush(ring, {}, output);
#else
		std::abort();
#endif
	}
}

/** @brief Drives all upstream coroutines and observes each completion before the timer can stop. */
template<bool Scan, std::size_t... I>
void batch(fi::linux_io_uring_observer ring, std::string const &directory, unsigned records, std::index_sequence<I...>) throws
{
	std::array jobs{record_lane<Scan>(ring, directory + (Scan ? "/in-" : "/out-") + std::to_string(I), records)...};
	(jobs[I].resume(), ...);
	while (!(jobs[I].done() && ...)) fi::io_async_wait(ring);
	(jobs[I].rethrow_if_error(), ...);
}

/** @brief Uses the shared timing contract after warming the chosen upstream scheduler. */
int run(int argc, char **argv) throws
{
	if (argc != 6) return 2;
	std::string mode{argv[1]}, directory{argv[2]};
	auto lanes{static_cast<unsigned>(std::strtoul(argv[3], nullptr, 10))};
	auto records{static_cast<unsigned>(std::strtoul(argv[4], nullptr, 10))};
	auto repeats{static_cast<unsigned>(std::strtoul(argv[5], nullptr, 10))};
	if ((mode != "print" && mode != "scan") || (lanes != 1 && lanes != 8) || records == 0 || repeats == 0) return 2;
	fi::linux_io_uring ring_owner{std::getenv("UPSTREAM_BENCH_SQPOLL") != nullptr ?
		fi::linux_io_uring{fi::io_async} : fi::linux_io_uring{fi::native_interface, 64, 0}};
	auto const ring{fi::linux_io_uring_observer{ring_owner.native_handle()}};
	auto once = [&]<std::size_t... I>(std::index_sequence<I...> lanes_seq) throws {
		if (mode == "print") batch<false>(ring, directory, records, lanes_seq);
		else batch<true>(ring, directory, records, lanes_seq);
	};
	auto execute = [&]() throws {
		if (lanes == 1) once(std::make_index_sequence<1>{});
		else once(std::make_index_sequence<8>{});
	};
	execute();
	fast_io_bench::counter_window meter;
	meter.change("enable\n");
	auto start{std::chrono::steady_clock::now()};
	for (unsigned i{}; i != repeats; ++i) execute();
	auto seconds{std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count()};
	meter.change("disable\n");
	std::printf("%.9f\n", seconds);
	return 0;
}
}

/** @brief Reports the upstream native error code when the common workload cannot complete. */
int main(int argc, char **argv)
{
	try { return run(argc, argv); }
	catch throws(std::error failure)
	{
		std::fprintf(stderr, "upstream record error %zu\n", failure.code());
		return 1;
	}
}
