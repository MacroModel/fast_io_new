/** @file @brief Measures the same observable conversion with all-success, sparse and all-error decimal inputs. */
#include "value.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>

/** @brief An invalid leading character exercises the parse error retained by the conversion coroutine. */
int main(int argc, char **argv)
{
	if (argc != 3)
	{
		return 2;
	}
	unsigned const n{static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10))};
	unsigned period{};
	if (!std::strcmp(argv[1], "sparse"))
	{
		period = 1024;
	}
	else if (!std::strcmp(argv[1], "all"))
	{
		period = 1;
	}
	else if (std::strcmp(argv[1], "none"))
	{
		return 2;
	}
	unsigned seed{31337}, failures{};
	std::uint_least64_t checksum{};
	auto start{std::chrono::steady_clock::now()};
	for (unsigned i{}; i != n; ++i)
	{
		seed = seed * 1664525u + 1013904223u;
		bool const invalid{period && !(i & (period - 1u))};
		unsigned a{invalid ? 17u : 1u + (seed >> 16u) % 9u};
		try
		{
			auto value{fast_io::to<unsigned>(bench:: ::fast_io::mnp::async(bench::digit{a}), seed % 10000u).get()};
			if (invalid)
			{
				std::abort();
			}
			checksum += value;
		}
#if defined(__HERBCEPTIONS__)
		catch throws(std::error error)
		{
			if (!invalid || error != std::parse_errc::invalid)
			{
				std::abort();
			}
			++failures;
		}
#else
		catch (fast_io::error error)
		{
			if (!invalid || error != fast_io::parse_code::invalid)
			{
				std::abort();
			}
			++failures;
		}
#endif
	}
	auto ns = std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - start).count();
	std::printf("%u,%u,%llu,%lld\n", n, failures, static_cast<unsigned long long>(checksum), static_cast<long long>(ns));
}
