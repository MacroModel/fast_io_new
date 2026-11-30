#pragma once

#include "../counter_window.h"
#if defined(FAST_IO_BENCH_VTUNE)
#include <ittnotify.h>
#endif
#include <cstdint>
#include <cstdlib>
#include <ctime>

/** @brief Times the verified operation loop with a raw monotonic clock and optional counter gates. */
struct measured_window
{
	fast_io_bench::counter_window counter;
	std::uint64_t start{};

	/** @brief Reads the same kernel clock used for VTune instruction-window attribution. */
	static std::uint64_t now() noexcept
	{
		::timespec time;
		if (::clock_gettime(CLOCK_MONOTONIC_RAW, &time) != 0)
		{
			std::abort();
		}
		return static_cast<std::uint64_t>(time.tv_sec) * 1000000000u + static_cast<std::uint64_t>(time.tv_nsec);
	}

	/** @brief Starts counting after the workload has warmed up. */
	void begin() noexcept
	{
		counter.change("enable\n");
#if defined(FAST_IO_BENCH_VTUNE)
		__itt_resume();
#endif
		start = now();
	}

	/** @brief Stops counting before the independent output checks. */
	std::uint64_t finish() noexcept
	{
		auto const elapsed{now() - start};
#if defined(FAST_IO_BENCH_VTUNE)
		__itt_pause();
#endif
		counter.change("disable\n");
		return elapsed;
	}
};
