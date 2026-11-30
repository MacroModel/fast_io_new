#pragma once

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <string_view>

#include <fast_io_unit/fp8.h>

namespace ofp8_test
{

using rounding = fast_io::manipulators::floating_rounding;
using e4m3 = fast_io::float8_e4m3fn;
using e5m2 = fast_io::float8_e5m2;
constexpr std::uint64_t scale{1u << 17u};

template <typename Float>
struct ocp_layout;

template <>
struct ocp_layout<e4m3>
{
	static constexpr unsigned fraction_bits{3};
	static constexpr unsigned exponent_bias{7};
	static constexpr unsigned last_finite{0x7e};
};

template <>
struct ocp_layout<e5m2>
{
	static constexpr unsigned fraction_bits{2};
	static constexpr unsigned exponent_bias{15};
	static constexpr unsigned last_finite{0x7b};
};

// Table 2 of OCP OFP8 Revision 1.0. Integer units of 2^-17 admit every
// finite magnitude and every midpoint, including the virtual next value.
template <typename Float>
constexpr std::uint64_t magnitude(unsigned code) noexcept
{
	constexpr auto fraction_bits{ocp_layout<Float>::fraction_bits};
	constexpr auto exponent_bias{ocp_layout<Float>::exponent_bias};
	constexpr auto implicit{1u << fraction_bits};
	auto const exponent{code / implicit};
	auto const fraction{code % implicit};
	auto const shift{17u + (exponent ? exponent : 1u) - exponent_bias - fraction_bits};
	return static_cast<std::uint64_t>(exponent ? implicit + fraction : fraction) << shift;
}

inline std::string decimal(std::uint64_t units)
{
	auto result{std::to_string(units / scale)};
	auto fraction{units % scale};
	if (fraction)
	{
		result.push_back('.');
		do
		{
			fraction *= 10;
			result.push_back(static_cast<char>('0' + fraction / scale));
			fraction %= scale;
		} while (fraction);
	}
	return result;
}

// Perturb the exact midpoint below the resolution of any binary32 bridge.
inline std::string perturb(std::string digits, int side)
{
	if (side == 0)
	{
		return digits;
	}
	if (digits.find('.') == std::string::npos)
	{
		digits.push_back('.');
	}
	digits.append(33, '0');
	if (side > 0)
	{
		digits.back() = '1';
		return digits;
	}
	for (auto it{digits.rbegin()}; it != digits.rend(); ++it)
	{
		if (*it == '.')
		{
			continue;
		}
		if (*it != '0')
		{
			--*it;
			break;
		}
		*it = '9';
	}
	return digits;
}

constexpr bool grows(rounding policy, bool negative, unsigned lower_parity, int midpoint_side) noexcept
{
	switch (policy)
	{
	case rounding::toward_plus_infinity:
		return !negative;
	case rounding::toward_minus_infinity:
		return negative;
	case rounding::toward_zero:
		return false;
	case rounding::away_from_zero:
		return true;
	default:
		break;
	}
	if (midpoint_side != 0)
	{
		return midpoint_side > 0;
	}
	switch (policy)
	{
	case rounding::nearest_to_even:
		return lower_parity != 0;
	case rounding::nearest_to_odd:
		return lower_parity == 0;
	case rounding::nearest_toward_plus_infinity:
		return !negative;
	case rounding::nearest_toward_minus_infinity:
		return negative;
	case rounding::nearest_away_from_zero:
		return true;
	default:
		return false;
	}
}

template <typename Action>
void each_rounding(Action action)
{
	action.template operator()<rounding::nearest_to_even>();
	action.template operator()<rounding::nearest_to_odd>();
	action.template operator()<rounding::nearest_toward_plus_infinity>();
	action.template operator()<rounding::nearest_toward_minus_infinity>();
	action.template operator()<rounding::nearest_toward_zero>();
	action.template operator()<rounding::nearest_away_from_zero>();
	action.template operator()<rounding::toward_plus_infinity>();
	action.template operator()<rounding::toward_minus_infinity>();
	action.template operator()<rounding::toward_zero>();
	action.template operator()<rounding::away_from_zero>();
}

[[noreturn]] inline void fail(std::string_view label, std::string_view input,
							  unsigned bits, rounding policy = rounding::nearest_to_even)
{
	std::fprintf(stderr, "%.*s: bits=%02x rounding=%u input=%.*s\n",
				 static_cast<int>(label.size()), label.data(), bits, static_cast<unsigned>(policy),
				 static_cast<int>(input.size()), input.data());
	std::abort();
}

} // namespace ofp8_test
