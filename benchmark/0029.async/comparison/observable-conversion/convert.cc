#include <fast_io.h>
#include <cstdio>
#include <cstdlib>
#include <chrono>
#include <cstring>
#if !defined(FAST_IO_UPSTREAM_CONVERSION)
#include "value.h"
#endif
namespace bench
{


/** @brief Formats two decimal fragments and scans the resulting unsigned value for every deterministic input. */
template <bool Async>
std::uint64_t batch(unsigned count, unsigned seed)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	std::uint64_t checksum{};
	for (unsigned i{}; i != count; ++i)
	{
		seed = 1664525u * seed + 1013904223u;
		unsigned a{1 + (seed >> 16u) % 9u}, b{seed % 10000u};
#if !defined(FAST_IO_UPSTREAM_CONVERSION)
		if constexpr (Async)
		{
			checksum += fast_io::to<unsigned>(::fast_io::mnp::async(digit{a}), b).get();
		}
		else
#endif
			checksum += fast_io::to<unsigned>(a, b);
	}
	return checksum;
}
} // namespace bench
/** @brief Reports the number of conversions, checksum and elapsed nanoseconds for the measured loop. */
int main(int argc, char **argv)
{
	unsigned count = argc > 2 ? static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10)) : 1000000;
	bool async = argc > 1 && std::strcmp(argv[1], "async") == 0;
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		auto start = std::chrono::steady_clock::now();
		auto sum = async ? bench::batch<true>(count, 31337) : bench::batch<false>(count, 31337);
		auto ns = std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - start).count();
		std::printf("%u,%llu,%lld\n", count, static_cast<unsigned long long>(sum), static_cast<long long>(ns));
#if defined(__HERBCEPTIONS__)
	}
	catch throws(std::error)
	{
		return 1;
	}
#endif
}
