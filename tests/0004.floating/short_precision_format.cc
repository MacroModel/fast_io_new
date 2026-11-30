#include <fast_io.h>
#include <fast_io_format/format.h>
#include <array>
#include <bit>
#include <charconv>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <random>
#include <string_view>
#include <type_traits>

template <bool scientific, typename T>
void check(T value, int precision)
{
	std::array<char, 64u> expected{}, observed{};
	constexpr auto format{scientific ? std::chars_format::scientific : std::chars_format::general};
	auto const reference{std::to_chars(expected.data(), expected.data() + expected.size(), value, format, precision)};
	if (reference.ec != std::errc{})
	{
		std::abort();
	}
	std::string_view const text{expected.data(), reference.ptr};
	auto const end{observed.data() + text.size()};
	fast_io::obuffer_view out{observed.data(), end};
	if constexpr (scientific)
	{
		if (precision == 6)
		{
			fast_io::fmt::print<"{:e}">(out, value);
		}
		else
		{
			fast_io::fmt::print<"{:.{}e}">(out, value, precision);
		}
	}
	else
	{
		if (precision == 6)
		{
			fast_io::fmt::print<"{:g}">(out, value);
		}
		else
		{
			fast_io::fmt::print<"{:.{}g}">(out, value, precision);
		}
	}
	if (std::string_view{observed.data(), out.curr_ptr} != text || *end != '\0')
	{
		std::fprintf(stderr, "binary%zu %c with precision %d and value %a produced %.*s, expected %.*s\n",
			sizeof(T) * 8u, scientific ? 'e' : 'g', precision, static_cast<double>(value),
			static_cast<int>(out.curr_ptr - observed.data()), observed.data(),
			static_cast<int>(text.size()), text.data());
		std::abort();
	}
}

template <typename T>
void check_precisions(T value)
{
	for (int precision{}; precision != 10; ++precision)
	{
		check<true>(value, precision);
		check<false>(value, precision);
	}
}

template <typename T>
void check_type(std::mt19937_64 &random, std::size_t count)
{
	using U = std::conditional_t<sizeof(T) == 4u, std::uint32_t, std::uint64_t>;
	check_precisions(T{});
	check_precisions(-T{});
	auto const max{(std::numeric_limits<T>::max)()};
	auto const min_normal{(std::numeric_limits<T>::min)()};
	auto const min_subnormal{std::numeric_limits<T>::denorm_min()};
	for (auto value : {max, min_normal, min_subnormal, std::nextafter(min_normal, T{}),
		T{9.5}, T{10.5}, T{1.015625}})
	{
		check_precisions(value);
		check_precisions(-value);
	}
	// Probe both sides of every decimal decade, through the subnormal range.
	for (int exponent{std::numeric_limits<T>::min_exponent10 - std::numeric_limits<T>::max_digits10};
		 exponent <= std::numeric_limits<T>::max_exponent10; ++exponent)
	{
		std::array<char, 24u> digits{'1', 'e'};
		auto const decimal_exponent{std::to_chars(digits.data() + 2u, digits.data() + digits.size(), exponent)};
		T power{};
		auto const parsed{std::from_chars(digits.data(), decimal_exponent.ptr, power)};
		if (parsed.ec == std::errc{})
		{
			check_precisions(std::nextafter(power, T{}));
			check_precisions(power);
			check_precisions(std::nextafter(power, max));
		}
	}
	for (std::size_t index{}; index != count; ++index)
	{
		auto const value{std::bit_cast<T>(static_cast<U>(random()))};
		if (std::isfinite(value))
		{
			check<true>(value, static_cast<int>(random() % 9u));
			check<false>(value, static_cast<int>(random() % 10u));
		}
	}
}

int main(int argc, char **argv)
{
	using precision = fast_io::manipulators::floating_precision;
	using rounding = fast_io::manipulators::floating_rounding;
	constexpr auto fractional{precision::fractional_preserve_trailing_zero};
	using fast_io::mnp::scientific;
	if (fast_io::concat_std(scientific<fractional, rounding::nearest_to_even>(10.5, 1u)) != "1.0e+01" ||
		fast_io::concat_std(scientific<fractional, rounding::nearest_to_odd>(10.5, 1u)) != "1.1e+01" ||
		fast_io::concat_std(fast_io::mnp::comma_scientific<fractional, rounding::nearest_to_odd>(1.015625f, 5u)) !=
			"1,01563e+00")
	{
		std::abort();
	}
	std::mt19937_64 random{0x7b03223a6005d8f2u};
	auto const count{argc == 2 ? static_cast<std::size_t>(std::strtoull(argv[1], nullptr, 10)) : 30000u};
	check_type<float>(random, count);
	check_type<double>(random, count);
	for (double value : {-10.25, 0x1.123456789abcdp-400, 0x1.fedcba9876543p500,
		std::numeric_limits<double>::denorm_min(), (std::numeric_limits<double>::max)()})
	{
		check<true>(value, 24);
	}
}
