/** @file @brief Echoes inherited stream pairs to EOF using one coroutine per lane. */
#if defined(FAST_IO_BENCH_UPSTREAM)
#include "upstream-native-includes.h"
#else
#include <fast_io.h>
#endif
#include <array>
#include <cstdio>
#include <cstdlib>
#include <utility>

namespace
{
using fast_io::posix_io_observer;
struct endpoints
{
	int input;
	int output;
};

/** @brief Uses the timed range's public EOF transfer contract for one independent lane. */
#if defined(FAST_IO_BENCH_UPSTREAM)
fast_io::io_async_task<> echo(fast_io::linux_io_uring_observer ring, endpoints fds) throws
{
	co_await fast_io::operations::async_transmit_all_bytes(ring, {}, posix_io_observer{fds.output}, {},
														   posix_io_observer{fds.input}, {}, {});
}
#else
fast_io::async::task<void> echo(endpoints fds, std::size_t expected)
{
	posix_io_observer source{fds.input}, sink{fds.output};

	auto result{co_await fast_io::io::transmit(::fast_io::mnp::async(source), ::fast_io::mnp::async(sink))};
	if (result.transmitted != expected)
	{
		std::abort();
	}
}
#endif

/** @brief Runs every lane concurrently and observes all native failures. */
template <std::size_t... I>
void run([[maybe_unused]] std::size_t expected, endpoints const *lanes, std::index_sequence<I...>)
#if defined(FAST_IO_BENCH_UPSTREAM)
	throws
#endif
{
#if defined(FAST_IO_BENCH_UPSTREAM)
	fast_io::linux_io_uring ring{fast_io::native_interface, 64, 0};
	fast_io::linux_io_uring_observer issuer{ring.native_handle()};
	std::array jobs{echo(issuer, lanes[I])...};
	(jobs[I].resume(), ...);
	while (!(jobs[I].done() && ...))
	{
		fast_io::io_async_wait(issuer);
	}
	(jobs[I].rethrow_if_error(), ...);
#else
	std::array jobs{echo(lanes[I], expected)...};
	fast_io::async::details::run(jobs[I]...);
	(jobs[I].get(), ...);
#endif
}

/** @brief Decodes the inherited descriptor inventory and drives the chosen library. */
int execute(int argc, char **argv)
#if defined(FAST_IO_BENCH_UPSTREAM)
	throws
#endif
{
	if (argc != 5 && argc != 19)
	{
		return 2;
	}
	auto expected{static_cast<std::size_t>(std::strtoull(argv[2], nullptr, 10))};
	endpoints lanes[8];
	for (int j{3}; j < argc; j += 2)
	{
		lanes[(j - 3) / 2] = {std::atoi(argv[j]), std::atoi(argv[j + 1])};
	}
	if (argc == 5)
	{
		run(expected, lanes, std::make_index_sequence<1>{});
	}
	else
	{
		run(expected, lanes, std::make_index_sequence<8>{});
	}
	return 0;
}
} // namespace

/** @brief Reports any upstream failure before returning the process status to the driver. */
int main(int argc, char **argv)
{
#if defined(FAST_IO_BENCH_UPSTREAM)
	try
	{
		return execute(argc, argv);
	}
	catch throws(std::error failure)
	{
		std::fprintf(stderr, "upstream stream error %zu\n", failure.code());
		return 1;
	}
#else
	return execute(argc, argv);
#endif
}
