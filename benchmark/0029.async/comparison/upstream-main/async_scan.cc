/** @file @brief Measures a completed, verified batch of buffered asynchronous decimal reads. */
#if defined(UPSTREAM)
#include "../upstream-native-includes.h"
#else
#include <fast_io.h>
#include <fast_io_device.h>
#endif
#include "window.h"
#include <array>
#include <cstdio>
#include <cstdlib>
#include <fcntl.h>
#include <string>

namespace
{
namespace io = fast_io;
#if defined(UPSTREAM)
using operation = io::io_async_task<>;
using scheduler = io::linux_io_uring_observer;
#else
using operation = io::async::task<void>;
struct scheduler
{};
#endif

/** @brief Checks the decimal width distribution selected when building the paired benchmarks. */
inline constexpr bool expected_fields(unsigned row, unsigned a, unsigned b, unsigned c) noexcept
{
#if defined(FAST_IO_BENCH_SCAN_TINY)
	return a == 1u && b == row % 10u && c == 7u;
#elif defined(FAST_IO_BENCH_SCAN_EIGHT_NINE)
	return a == 12345678u && b == 100000000u + row && c == 987654321u;
#elif defined(FAST_IO_BENCH_SCAN_TEN)
	return a == 4000000001u && b == 1000000000u + row && c == 4294967295u;
#else
	return a == 123u && b == 100000u + row % 900000u && c == 456u;
#endif
}

/** @brief Owns the input buffer through every suspension and checks each field before reusing storage. */
operation scan_lane([[maybe_unused]] scheduler ring, std::string path, unsigned n) throws
{
	int fd{::open(path.c_str(), O_RDONLY)};
	if (fd < 0)
	{
		std::abort();
	}
	io::basic_ibuf<io::posix_file> file{io::posix_file{fd}};
	for (unsigned i{}; i != n; ++i)
	{
		unsigned a{}, b{}, c{};
#if defined(UPSTREAM)
#if defined(GROUPED)
		co_await io::io::async_scan(ring, {}, file, a, b, c);
#else
		co_await io::io::async_scan(ring, {}, file, a);
		co_await io::io::async_scan(ring, {}, file, b);
		co_await io::io::async_scan(ring, {}, file, c);
#endif
#else
#if defined(GROUPED)
		co_await io::io::scan(io::async::async(file), a, b, c);
#else
		co_await io::io::scan(io::async::async(file), a);
		co_await io::io::scan(io::async::async(file), b);
		co_await io::io::scan(io::async::async(file), c);
#endif
#endif
		if (!expected_fields(i, a, b, c))
		{
			std::abort();
		}
	}
	unsigned last{};
#if defined(UPSTREAM)
	co_await io::io::async_scan(ring, {}, file, last);
#else
	co_await io::io::scan(io::async::async(file), last);
#endif
	if (last != 918273u)
	{
		std::abort();
	}
}

/** @brief Completes every root before timing another pass. */
template <std::size_t... I>
void batch(scheduler ring, char const *directory, unsigned n, std::index_sequence<I...>) throws
{
	std::array jobs{scan_lane(ring, std::string{directory} + "/in-" + std::to_string(I), n)...};
#if defined(UPSTREAM)
	(jobs[I].resume(), ...);
	while (!(jobs[I].done() && ...))
	{
		io::io_async_wait(ring);
	}
	(jobs[I].rethrow_if_error(), ...);
#else
	io::async::details::run(jobs[I]...);
	(jobs[I].get(), ...);
#endif
}

/** @brief Times completed batches on an initialized scheduler with independent named input files. */
int run(int argc, char **argv) throws
{
	if (argc != 5)
	{
		return 2;
	}
	auto lanes{std::stoul(argv[2])}, records{std::stoul(argv[3])}, passes{std::stoul(argv[4])};
	if ((lanes != 1 && lanes != 8) || records > 2000000 || !records || !passes)
	{
		return 2;
	}
#if defined(UPSTREAM)
	io::linux_io_uring owner{io::native_interface, 64, 0};
	scheduler ring{owner.native_handle()};
#else
	scheduler ring;
#endif
	auto execute = [&]() throws {
		if (lanes == 1)
		{
			batch(ring, argv[1], records, std::make_index_sequence<1>{});
		}
		else
		{
			batch(ring, argv[1], records, std::make_index_sequence<8>{});
		}
	};
	execute();
	measured_window window{};
	window.begin();
	for (unsigned i{}; i != passes; ++i)
	{
		execute();
	}
	auto ns{window.finish()};
	std::printf("%llu,%llu\n", static_cast<unsigned long long>(lanes * records * passes), static_cast<unsigned long long>(ns));
	return 0;
}
} // namespace
/** @brief Reports HC failures without treating an incomplete batch as a timing result. */
int main(int argc, char **argv)
{
	try
	{
		return run(argc, argv);
	}
	catch throws(std::error error)
	{
		std::fprintf(stderr, "HC %zu\n", error.code());
		return 1;
	}
}
