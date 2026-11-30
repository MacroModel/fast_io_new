#pragma once

#include <cstddef>
#include <cstdio>
#include <cstdlib>
#if defined(__linux__)
#include <cerrno>
#include <unistd.h>
#endif

namespace fast_io_bench
{
/**
 * @brief Enables or disables an optional Linux PMU event group at the measured loop boundaries.
 * @details perf stat acknowledges each command. Its system-wide counters include the issuer, kernel
 * workers and goroutines assigned to the selected CPUs. The warm-up and output verification run outside.
 */
struct counter_window
{
	int command{-1}, reply{-1};
	counter_window() noexcept
	{
#if defined(__linux__)
		if (auto text = std::getenv("FAST_IO_BENCH_CONTROL"))
		{
			if (std::sscanf(text, "%d,%d", &command, &reply) != 2) { std::abort(); }
		}
#endif
	}

	/** @brief Waits until the event group has entered the requested state. */
	template <std::size_t N>
	void change([[maybe_unused]] char const (&value)[N]) const noexcept
	{
#if defined(__linux__)
		if (command < 0) { return; }
		for (std::size_t i{}; i != N - 1u;)
		{
			auto n{::write(command, value + i, N - 1u - i)};
			if (n < 0 && errno == EINTR) { continue; }
			if (n <= 0) { std::abort(); }
			i += static_cast<std::size_t>(n);
		}
		char c{};
		do
		{
			auto n{::read(reply, &c, 1)};
			if (n < 0 && errno == EINTR) { continue; }
			if (n != 1) { std::abort(); }
		} while (c != '\n');
#endif
	}
};
} // namespace fast_io_bench
