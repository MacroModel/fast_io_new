#include <bit>
#include <string>
#include <type_traits>
#include <utility>

#include <fast_io.h>

#include "ofp8_oracle.h"

namespace
{
using namespace ofp8_test;
namespace mnp = fast_io::mnp;
using precision = fast_io::manipulators::floating_precision;

template <typename... Args>
void scan_values(fast_io::ibuffer_view &input, Args &&...args)
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		fast_io::io::scan(input, std::forward<Args>(args)...);
#if defined(__HERBCEPTIONS__)
	}
	catch throws(::std::error)
	{
		fail("public scan rejected input", "", 0);
	}
#endif
}

constexpr std::uint64_t power10(unsigned exponent) noexcept
{
	std::uint64_t value{1};
	for (; exponent; --exponent)
	{
		value *= 10;
	}
	return value;
}

std::string exponent_text(int exponent)
{
	auto const digits{std::to_string(exponent < 0 ? -exponent : exponent)};
	return std::string(exponent < 0 ? "e-" : "e+") + (digits.size() == 1 ? "0" : "") + digits;
}

struct scientific_digits
{
	std::string coefficient;
	int exponent;
};

scientific_digits normalize(std::string fixed)
{
	auto dot{fixed.find('.')};
	if (dot == std::string::npos)
	{
		dot = fixed.size();
	}
	else
	{
		fixed.erase(dot, 1);
	}
	auto const first{fixed.find_first_not_of('0')};
	if (first == std::string::npos)
	{
		return {"0", 0};
	}
	fixed.erase(0, first);
	while (fixed.back() == '0')
	{
		fixed.pop_back();
	}
	return {fixed, static_cast<int>(dot) - static_cast<int>(first) - 1};
}

std::string signed_text(std::string text, bool negative)
{
	if (negative)
	{
		text.insert(text.begin(), '-');
	}
	return text;
}

std::string point(std::string digits, unsigned fractional)
{
	if (fractional)
	{
		auto const width{static_cast<std::size_t>(fractional) + 1u};
		if (digits.size() < width)
		{
			digits.insert(0, width - digits.size(), '0');
		}
		digits.insert(digits.size() - fractional, 1, '.');
	}
	return digits;
}

std::uint64_t decimal_grid(std::uint64_t units, int decimal_shift, bool negative, rounding policy)
{
	auto denominator{scale};
	if (decimal_shift < 0)
	{
		denominator *= power10(static_cast<unsigned>(-decimal_shift));
	}
	else
	{
		units *= power10(static_cast<unsigned>(decimal_shift));
	}
	auto quotient{units / denominator};
	auto const remainder{units % denominator};
	if (remainder)
	{
		auto const halfway{denominator / 2u};
		int const side{(remainder > halfway) - (remainder < halfway)};
		quotient += static_cast<unsigned>(grows(policy, negative, static_cast<unsigned>(quotient & 1u), side));
	}
	return quotient;
}

template <typename Float, rounding Policy>
void check_public_scan(std::string_view text, Float expected)
{
	std::string input{text};
	input += " 19";
	fast_io::ibuffer_view in{input.data(), input.data() + input.size()};
	Float decoded{};
	unsigned following{};
	scan_values(in, mnp::rounding_get<Policy>(decoded), following);
	if (decoded.bits != expected.bits || following != 19u)
	{
		fail("public scan", text, expected.bits, Policy);
	}
}

template <typename Float>
void check_all_encodings()
{
	using namespace mnp;
	constexpr auto last{ocp_layout<Float>::last_finite};
	for (unsigned raw{}; raw != 256u; ++raw)
	{
		auto const value{Float::from_bits(static_cast<std::uint_least8_t>(raw))};
		auto const code{raw & 127u};
		bool const negative{raw >= 128u};
		auto const expanded{static_cast<float>(value)};
		auto const word{std::bit_cast<std::uint32_t>(expanded)};
		if (value.to_bits() != raw || (word >> 31u) != static_cast<unsigned>(negative))
		{
			fail("raw encoding/sign", "", raw);
		}
		auto const output{fast_io::concat_std(value)};
		if (code > last)
		{
			bool const infinity{std::is_same_v<Float, e5m2> && code == 0x7cu};
			auto const magnitude_bits{word & 0x7fffffffu};
			if ((infinity && magnitude_bits != 0x7f800000u) ||
				(!infinity && magnitude_bits <= 0x7f800000u) ||
				(output.starts_with('-') != negative) ||
				(output.find(infinity ? "inf" : "nan") == std::string::npos))
			{
				fail("special encoding", output, raw);
			}
			continue;
		}

		auto const units{magnitude<Float>(code)};
		auto const abs_value{static_cast<double>(units) / static_cast<double>(scale)};
		if (static_cast<double>(expanded) != (negative ? -abs_value : abs_value))
		{
			fail("widening", output, raw);
		}
		auto const expected_fixed{decimal(units)};
		auto const exact_fixed{fast_io::concat_std(exact_decimal(fixed(value)))};
		if (exact_fixed != signed_text(expected_fixed, negative))
		{
			fail("exact fixed", exact_fixed, raw);
		}
		auto const spec{normalize(expected_fixed)};
		auto const scientific_coefficient{point(spec.coefficient, static_cast<unsigned>(spec.coefficient.size() - 1u))};
		auto const exact_scientific{fast_io::concat_std(exact_decimal(scientific(value)))};
		if (exact_scientific != signed_text(scientific_coefficient + exponent_text(spec.exponent), negative))
		{
			fail("exact scientific", exact_scientific, raw);
		}
		check_public_scan<Float, rounding::nearest_to_even>(output, value);

		auto text{fast_io::concat_std(hexfloat0x(value))};
		text += " 23";
		fast_io::ibuffer_view in{text.data(), text.data() + text.size()};
		Float decoded{};
		unsigned following{};
		scan_values(in, hexfloat_get<false, true>(decoded), following);
		if (decoded.bits != raw || following != 23u)
		{
			fail("public hexadecimal scan", text, raw);
		}
	}
}

template <typename Float, rounding Policy>
void check_presentation_policy()
{
	using namespace mnp;
	constexpr auto last{ocp_layout<Float>::last_finite};
	for (unsigned raw{}; raw != 256u; ++raw)
	{
		auto const code{raw & 127u};
		if (code > last)
		{
			continue;
		}
		auto const value{Float::from_bits(static_cast<std::uint_least8_t>(raw))};
		bool const negative{raw >= 128u};
		auto const units{magnitude<Float>(code)};
		auto const normalized{normalize(decimal(units))};
		check_public_scan<Float, Policy>(fast_io::concat_std(mnp::rounding<Policy>(fixed(value))), value);
		auto const scientific_style{mnp::rounding<Policy>(scientific(value))};
		auto const shortest{fast_io::concat_std(scientific_style)};
		check_public_scan<Float, Policy>(shortest, value);
		auto const range{fast_io::concat_std(precision_range(scientific_style, 1u, 3u))};
		if (range != shortest)
		{
			fail("range preserving shortest", range, raw, Policy);
		}

		for (auto const digits : {0u, 2u, 3u, 4u})
		{
			auto const fixed_coefficient{decimal_grid(units, static_cast<int>(digits), negative, Policy)};
			auto const expected_fixed{signed_text(point(std::to_string(fixed_coefficient), digits), negative)};
			auto const output_fixed{fast_io::concat_std(fixed<precision::fractional_preserve_trailing_zero, Policy>(value, digits))};
			if (output_fixed != expected_fixed)
			{
				fail("fixed precision", output_fixed, raw, Policy);
			}

			auto exponent{normalized.exponent};
			auto scientific_coefficient{decimal_grid(units, static_cast<int>(digits) - exponent, negative, Policy)};
			if (scientific_coefficient >= power10(digits + 1u))
			{
				scientific_coefficient /= 10;
				++exponent;
			}
			auto const expected_scientific{
				signed_text(point(std::to_string(scientific_coefficient), digits) + exponent_text(exponent), negative)};
			auto const output_scientific{
				fast_io::concat_std(scientific<precision::fractional_preserve_trailing_zero, Policy>(value, digits))};
			if (output_scientific != expected_scientific)
			{
				fail("scientific precision", output_scientific, raw, Policy);
			}
			if (digits == 3)
			{
				auto const padded{fast_io::concat_std(precision_range(scientific_style, 4u, 4u))};
				if (padded != expected_scientific)
				{
					fail("precision range minimum", padded, raw, Policy);
				}
			}
			if (digits == 0)
			{
				auto const rounded{fast_io::concat_std(precision_range(scientific_style, 1u, 1u))};
				auto const &expected{shortest.find('.') == std::string::npos ? shortest : expected_scientific};
				if (rounded != expected)
				{
					fail("precision range maximum", rounded, raw, Policy);
				}
			}
		}
	}
}

} // namespace

int main()
{
	constexpr char input[]{"-1.5"};
	fast_io::ibuffer_view source{input, input + sizeof(input) - 1u};
	e4m3 value{};
	scan_values(source, value);
	if (value.bits != 0xbcu)
	{
		fail("public scan alias", input, value.bits);
	}
	check_all_encodings<e4m3>();
	check_all_encodings<e5m2>();
	ofp8_test::each_rounding([]<ofp8_test::rounding Policy> {
		check_presentation_policy<e4m3, Policy>();
		check_presentation_policy<e5m2, Policy>();
	});
}
