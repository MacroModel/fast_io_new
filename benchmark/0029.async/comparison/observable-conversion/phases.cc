/** @file @brief Measures issue and join separately for a batch of independent in-memory conversions. */
#include "value.h"
#include <cstdio>
#include <cstdlib>
#include <ctime>
#include <new>

namespace bench
{
/** @brief Reads wall time or issuer-thread CPU time in nanoseconds. */
std::uint_least64_t now(clockid_t clock) noexcept
{
	timespec stamp{};
	if (clock_gettime(clock, &stamp))
	{
		std::abort();
	}
	return static_cast<std::uint_least64_t>(stamp.tv_sec) * 1000000000u + static_cast<std::uint_least64_t>(stamp.tv_nsec);
}

/** @brief Issues 128 independent jobs before any joins and accumulates wall and thread CPU times for each phase. */
void phases(unsigned count)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	using job_type = decltype(fast_io::to<unsigned>(::fast_io::mnp::async(digit{}), 0u));
	constexpr unsigned width{128u};
	alignas(job_type) std::byte slots[width][sizeof(job_type)];
	unsigned lead[width], suffix[width], seed{31337};
	std::uint_least64_t sum{}, issue_wall{}, issue_cpu{}, join_wall{}, join_cpu{};
	for (unsigned base{}; base < count;)
	{
		unsigned n{count - base < width ? count - base : width};
		for (unsigned i{}; i < n; ++i)
		{
			seed = 1664525u * seed + 1013904223u;
			lead[i] = 1u + (seed >> 16u) % 9u;
			suffix[i] = seed % 10000u;
		}
		auto w0{now(CLOCK_MONOTONIC_RAW)}, c0{now(CLOCK_THREAD_CPUTIME_ID)};
		for (unsigned i{}; i < n; ++i)
		{
			::new (static_cast<void *>(slots[i])) job_type(fast_io::to<unsigned>(::fast_io::mnp::async(digit{lead[i]}), suffix[i]));
		}
		auto c1{now(CLOCK_THREAD_CPUTIME_ID)}, w1{now(CLOCK_MONOTONIC_RAW)};
		for (unsigned i{}; i < n; ++i)
		{
			auto *job{std::launder(reinterpret_cast<job_type *>(slots[i]))};
			sum += job->get();
			job->~job_type();
		}
		auto c2{now(CLOCK_THREAD_CPUTIME_ID)}, w2{now(CLOCK_MONOTONIC_RAW)};
		issue_wall += w1 - w0;
		issue_cpu += c1 - c0;
		join_wall += w2 - w1;
		join_cpu += c2 - c1;
		base += n;
	}
	std::printf("%u,%llu,%llu,%llu,%llu,%llu\n", count, static_cast<unsigned long long>(sum), static_cast<unsigned long long>(issue_wall),
				static_cast<unsigned long long>(issue_cpu), static_cast<unsigned long long>(join_wall), static_cast<unsigned long long>(join_cpu));
}
} // namespace bench

/** @brief Runs the same public marking call under the selected exception ABI. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		bench::phases(argc > 1 ? static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10)) : 2500000u);
#if defined(__HERBCEPTIONS__)
	}
	catch throws(std::error)
	{
		return 1;
	}
#endif
}
