#pragma once

#include <fast_io.h>

namespace bench
{
namespace ax = fast_io::async;
struct digit
{
	unsigned n;
};
enum class stage
{
	enter
};
/** @brief Captures the leading digit by value at issue. */
inline digit async_print_capture_define(fast_io::io_reserve_type_t<char, digit>, digit d) noexcept
{
	return d;
}
/** @brief Declares entry into the application formatter. */
inline constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, digit>) noexcept
{
	return ax::ordered_start_points<stage, 1, ax::point_kind::argument>{};
}
/** @brief Retains one entry flag in the operation frame. */
inline constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, digit>) noexcept
{
	return fast_io::io_type<bool>;
}
/** @brief Announces entry on the first call and emits one digit on the second. */
inline ax::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, digit>, bool &entered, digit const &d, char *p, char *) noexcept
{
	if (!entered)
	{
		entered = true;
		return {p, false, ax::value_checkpoint::start(stage::enter)};
	}
	*p = static_cast<char>('0' + d.n);
	return {p + 1, true, {}};
}
} // namespace bench
