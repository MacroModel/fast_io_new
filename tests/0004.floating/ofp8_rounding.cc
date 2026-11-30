#include "ofp8_oracle.h"

#include <algorithm>
#include <charconv>

namespace
{
using namespace ofp8_test;
using fast_io::parse_code;

template <typename Float, rounding Policy, bool Hexadecimal = false>
void check_token(std::string_view input, parse_code expected_code, unsigned expected_bits, bool fragmented)
{
	constexpr unsigned sentinel{0x38};
	auto value{Float::from_bits(sentinel)};
	auto dest{[&] {
		if constexpr (Hexadecimal)
		{
			return fast_io::mnp::hexfloat_get<Policy, false, true>(value);
		}
		else
		{
			return fast_io::mnp::rounding_get<Policy>(value);
		}
	}()};
	using tag_type = fast_io::io_reserve_type_t<char, decltype(dest)>;
	using state_type = typename decltype(scan_context_type(tag_type{}))::type;
	state_type state{};
	auto const width{fragmented ? 1u : input.size()};
	auto *cursor{input.data()};
	auto const *const end{cursor + input.size()};
	parse_code code{parse_code::partial};
	while (cursor != end)
	{
		auto const next{cursor + std::min(width, static_cast<std::size_t>(end - cursor))};
		auto const parsed{scan_context_define(tag_type{}, state, cursor, next, dest)};
		if (parsed.iter != next || (next != end && parsed.code != parse_code::partial))
		{
			fail("fragment cursor", input, value.bits, Policy);
		}
		cursor = parsed.iter;
		code = parsed.code;
		if (code == parse_code::partial && value.bits != sentinel)
		{
			fail("partial publication", input, value.bits, Policy);
		}
	}
	if (code == parse_code::partial)
	{
		code = scan_context_eof_define(tag_type{}, state, dest);
	}
	auto const expected{expected_code == parse_code::ok ? expected_bits : sentinel};
	if (code != expected_code || value.bits != expected)
	{
		std::fprintf(stderr, "expected code=%u bits=%02x, got code=%u\n",
					 static_cast<unsigned>(expected_code), expected, static_cast<unsigned>(code));
		fail("rounding", input, value.bits, Policy);
	}
}

std::string hex_token(std::uint64_t units, int side)
{
	char digits[32];
	auto const converted{std::to_chars(digits, digits + sizeof(digits), units - static_cast<unsigned>(side < 0), 16)};
	std::string text{"0x"};
	text.append(digits, converted.ptr);
	if (side < 0)
	{
		text += ".ffffffffffff";
	}
	else if (side > 0)
	{
		text += ".000000000001";
	}
	return text + "p-17";
}

template <typename Float, rounding Policy>
void check_rounding()
{
	constexpr auto last{ocp_layout<Float>::last_finite};
	for (auto const sign : {0u, 0x80u})
	{
		auto signed_token = [sign](std::string text) {
			if (sign)
			{
				text.insert(text.begin(), '-');
			}
			return text;
		};
		for (unsigned lower{}; lower <= last; ++lower)
		{
			auto const exact{signed_token(decimal(magnitude<Float>(lower)))};
			check_token<Float, Policy>(exact, parse_code::ok, sign | lower, true);
			check_token<Float, Policy, true>(signed_token(hex_token(magnitude<Float>(lower), 0)), parse_code::ok, sign | lower, true);

			auto const midpoint{(magnitude<Float>(lower) + magnitude<Float>(lower + 1u)) / 2u};
			auto const digits{decimal(midpoint)};
			for (int side{-1}; side <= 1; ++side)
			{
				auto const input{signed_token(perturb(digits, side))};
				auto const expected{lower + static_cast<unsigned>(grows(Policy, sign != 0, lower % 2u, side))};
				auto const code{expected && expected <= last ? parse_code::ok : parse_code::overflow};
				check_token<Float, Policy>(input, code, sign | expected, false);
				check_token<Float, Policy>(input, code, sign | expected, true);
				auto const hex{signed_token(hex_token(midpoint, side))};
				check_token<Float, Policy, true>(hex, code, sign | expected, false);
				check_token<Float, Policy, true>(hex, code, sign | expected, true);
			}
		}
		constexpr bool directed{Policy == rounding::toward_zero || Policy == rounding::away_from_zero ||
								Policy == rounding::toward_plus_infinity || Policy == rounding::toward_minus_infinity};
		bool const outward{directed && grows(Policy, sign != 0, 0, 0)};
		bool const inward{directed && !outward};
		check_token<Float, Policy>(signed_token("1e-1000"), outward ? parse_code::ok : parse_code::overflow, sign | 1u, true);
		check_token<Float, Policy>(signed_token("1e1000"), inward ? parse_code::ok : parse_code::overflow, sign | last, true);
	}
}
} // namespace

int main()
{
	using namespace ofp8_test;
	check_token<e4m3, rounding::nearest_to_even>("-infinity", parse_code::overflow, 0, true);
	check_token<e5m2, rounding::nearest_to_even>("-infinity", parse_code::ok, 0xfcu, true);
	check_token<e4m3, rounding::nearest_to_even>("-nan", parse_code::ok, 0xffu, true);
	check_token<e5m2, rounding::nearest_to_even>("-nan", parse_code::ok, 0xfeu, true);
	check_token<e5m2, rounding::nearest_to_even, true>("0x1p", parse_code::invalid, 0, true);
	ofp8_test::each_rounding([]<ofp8_test::rounding Policy> {
		check_rounding<ofp8_test::e4m3, Policy>();
		check_rounding<ofp8_test::e5m2, Policy>();
	});
}
