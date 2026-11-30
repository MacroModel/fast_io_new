#pragma once
#include <charconv>
#include <string>
#include <fast_io_format.h>
#include <fast_io_device.h>
#include "../workload.h"

#if defined(__HERBCEPTIONS__)
#define FAST_IO_BENCH_THROWS throws
#else
#define FAST_IO_BENCH_THROWS
#endif

namespace
{
using async_benchmark::check;
using clock_type = std::chrono::steady_clock;

/** @brief Generates changing six-digit operands outside the formatter's constant tier. */
constexpr unsigned value(unsigned index) noexcept
{
	return 100000u + index % 900000u;
}

/** @brief Encodes independent reference bytes with std::to_chars, including both optional newline layers. */
std::string reference(unsigned count, bool decorated)
{
	std::string text;
	text.reserve(static_cast<std::size_t>(count) * 17);
	for (unsigned index{}; index != count; ++index)
	{
		char digits[16];
		auto end{std::to_chars(digits, digits + sizeof(digits), value(index)).ptr};
		text.append("123 ").append(digits, end).append(decorated ? " 456\r\r\n" : " 456\n");
	}
	return text;
}

} // namespace
