/** @file @brief Copies the common language fixture using one fast_io coroutine per independent lane. */
#include <fast_io.h>
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <string>
#if defined(FAST_IO_BENCH_COPY_WRITE_ONLY) && !defined(_WIN32)
#include <fcntl.h>
#endif

#include "../counter_window.h"
#if defined(FAST_IO_BENCH_VTUNE)
#include <ittnotify.h>
#endif

#if defined(__HERBCEPTIONS__)
#define FAST_IO_COPY_THROWS throws
#else
#define FAST_IO_COPY_THROWS
#endif

namespace
{
/** @brief Keeps both independent open file descriptions alive until the asynchronous transmit reaches EOF. */
fast_io::async::task<void> lane(std::string const &directory, unsigned i) FAST_IO_COPY_THROWS
{
	auto suffix{std::to_string(i)};
	fast_io::native_file input{directory + "/in-" + suffix, fast_io::open_mode::in};
	// The cross-filesystem fixture resolves this generated name on its destination mount.
#if defined(FAST_IO_BENCH_COPY_WRITE_ONLY) && !defined(_WIN32)
	// POSIX open with explicit flags gives the benchmark a nontruncating write-only destination.
	auto const output_name{directory + "/out-" + suffix};
	constexpr int flags{O_WRONLY | O_CREAT
#ifdef O_CLOEXEC
						| O_CLOEXEC
#endif
	};
	int descriptor{::open(output_name.c_str(), flags, 0664)};
	if (descriptor < 0)
	{
		fast_io::throw_posix_error();
	}
	fast_io::native_file output{descriptor};
#elif defined(FAST_IO_BENCH_COPY_WRITE_ONLY)
	fast_io::native_file output{directory + "/out-" + suffix, fast_io::open_mode::out | fast_io::open_mode::creat | fast_io::open_mode::follow};
#else
	fast_io::native_file output{directory + "/out-" + suffix, fast_io::open_mode::out | fast_io::open_mode::in | fast_io::open_mode::follow};
#endif
#if defined(FAST_IO_BENCH_COPY_MARKS) && FAST_IO_BENCH_COPY_MARKS == 0
	fast_io::io::transmit(input, output);
	co_return;
#elif defined(FAST_IO_BENCH_COPY_MARKS) && FAST_IO_BENCH_COPY_MARKS == 1
	co_await fast_io::io::transmit(::fast_io::mnp::async(input), output);
#elif defined(FAST_IO_BENCH_COPY_MARKS) && FAST_IO_BENCH_COPY_MARKS == 2
	co_await fast_io::io::transmit(input, ::fast_io::mnp::async(output));
#else
	co_await fast_io::io::transmit(::fast_io::mnp::async(input), ::fast_io::mnp::async(output));
#endif
}

/** @brief Submits every lane before waiting for its peers. */
template <std::size_t... I>
void batch(std::string const &directory, std::index_sequence<I...>) FAST_IO_COPY_THROWS
{
	std::array jobs{lane(directory, I)...};
	fast_io::async::details::run(jobs[I]...);
	(jobs[I].get(), ...);
}
/** @brief Reports elapsed seconds for the same open-to-EOF work as each language binding. */
int measure(int argc, char **argv) FAST_IO_COPY_THROWS
{
	if (argc != 4)
	{
		return 2;
	}
	std::string dir{argv[1]};
	int lanes{std::atoi(argv[2])}, iterations{std::atoi(argv[3])};
	if ((lanes != 1 && lanes != 8
#if defined(FAST_IO_BENCH_COPY_ALL_WIDTHS)
		 && lanes != 2 && lanes != 4
#endif
		 ) ||
		iterations < 1)
	{
		return 2;
	}
	auto run = [&]() FAST_IO_COPY_THROWS {
		if (lanes == 1)
		{
			batch(dir, std::make_index_sequence<1>{});
		}
#if defined(FAST_IO_BENCH_COPY_ALL_WIDTHS)
		else if (lanes == 2)
		{
			batch(dir, std::make_index_sequence<2>{});
		}
		else if (lanes == 4)
		{
			batch(dir, std::make_index_sequence<4>{});
		}
#endif
		else
		{
			batch(dir, std::make_index_sequence<8>{});
		}
	};
	// A first-copy trial starts the counters before this process opens either file.
	if (::std::getenv("FAST_IO_BENCH_FIRST_COPY") == nullptr)
	{
		run();
	}
	else
	{
		::std::fputs("fast_io-bench first copy, no warmup\n", stderr);
	}
	fast_io_bench::counter_window counters;
	counters.change("enable\n");
#if defined(FAST_IO_BENCH_VTUNE)
	__itt_resume();
#endif
	auto start{std::chrono::steady_clock::now()};
	for (int i{}; i != iterations; ++i)
	{
		run();
	}
	auto elapsed{std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count()};
#if defined(FAST_IO_BENCH_VTUNE)
	__itt_pause();
#endif
	counters.change("disable\n");
	std::printf("%.9f\n", elapsed);
	return 0;
}
} // namespace

/** @brief Converts a benchmark failure into a nonzero process exit status for either coroutine ABI. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return measure(argc, argv);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	return measure(argc, argv);
#endif
}
