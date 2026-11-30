#include <bit>
#include <cstdint>
#include <string>
#include <string_view>
#include <fast_io.h>

namespace
{
namespace fio = ::fast_io;
using precision = fio::mnp::floating_precision;
using rounding = fio::mnp::floating_rounding;

/** @brief Verifies a decimal grid projection through both cursor protocols. */
template <precision Mode, rounding Round>
[[nodiscard]] bool check(std::string const &token, std::size_t digits, std::uint64_t expected)
{
	double value{};
	auto field{fio::mnp::fixed_get<Mode, Round>(value, digits)};
	constexpr auto tag{fio::io_reserve_type<char, decltype(field)>};
	char const *const first{token.data()};
	char const *const last{first + token.size()};
	auto const parsed{scan_contiguous_define(tag, first, last, field)};
	if (parsed.code != fio::parse_code::ok || parsed.iter != last - 1u ||
		std::bit_cast<std::uint64_t>(value) != expected)
	{
		return false;
	}
	for (std::size_t width : {1u, 3u, 17u, 33u})
	{
		using context = typename decltype(scan_context_type(tag))::type;
		context state{};
		value = 0.0;
		auto next{first};
		do
		{
			auto const count{static_cast<std::size_t>(last - next)};
			auto const end{next + (width < count ? width : count)};
			auto const result{scan_context_define(tag, state, next, end, field)};
			next = result.iter;
			if (result.code == fio::parse_code::ok)
			{
				if (next != last - 1u || std::bit_cast<std::uint64_t>(value) != expected)
				{
					return false;
				}
				break;
			}
			if (result.code != fio::parse_code::partial || next != end || next == last)
			{
				return false;
			}
		} while (true);
	}
	return true;
}

} // namespace

int main()
{
	constexpr auto one{UINT64_C(0x3ff0000000000000)};
	constexpr auto next{one + 1u};
	// This decimal is exactly the midpoint between 1 and the next binary64.
	std::string const middle{"1.00000000000000011102230246251565404236316680908203125"};
	auto above{middle};
	above.back() = '6';
	above += ';';
	if (!check<precision::significant, rounding::nearest_to_even>(above, 20u, one) ||
		!check<precision::fractional, rounding::nearest_to_even>(above, 20u, one))
	{
		return 1;
	}

	auto zero_tail{middle};
	zero_tail.resize(802u, '0');
	auto const below_grid_half{zero_tail + "1;"};
	auto const on_grid_half{zero_tail + "5;"};
	auto const above_grid_half{zero_tail + "501;"};
	if (!check<precision::fractional, rounding::nearest_to_even>(below_grid_half, 800u, one) ||
		!check<precision::significant, rounding::nearest_to_even>(below_grid_half, 801u, one) ||
		!check<precision::fractional, rounding::nearest_to_even>(on_grid_half, 800u, one) ||
		!check<precision::fractional, rounding::nearest_to_even>(above_grid_half, 800u, next))
	{
		return 2;
	}

	auto nine_tail{middle};
	nine_tail.back() = '4';
	nine_tail.resize(802u, '9');
	auto const carry_to_boundary{nine_tail + "51;"};
	auto const stay_below{nine_tail + "499;"};
	if (!check<precision::fractional, rounding::nearest_to_odd>(carry_to_boundary, 800u, next) ||
		!check<precision::fractional, rounding::nearest_to_odd>(stay_below, 800u, one))
	{
		return 3;
	}
	return 0;
}
