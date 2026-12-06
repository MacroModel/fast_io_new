/** @file @brief Checks public floating scan options at refill and terminal boundaries. */
#ifndef FAST_IO_ENABLE_FLOATING_POINT_ENVIRONMENT
#define FAST_IO_ENABLE_FLOATING_POINT_ENVIRONMENT
#endif
#include <fast_io.h>
#include <fast_io_unit/binary.h>
#include <fast_io_unit/fp8.h>

#include <algorithm>
#include <array>
#include <bit>
#include <concepts>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <string>
#include <string_view>

namespace
{

namespace fio = ::fast_io;
namespace mnp = fio::mnp;
using fio::parse_code;
using format = mnp::floating_format;
using payload = mnp::floating_nan_payload_scan;
using precision = mnp::floating_precision;
using rounding = mnp::floating_rounding;

static_assert(std::numeric_limits<float>::is_iec559 && std::numeric_limits<float>::digits == 24 &&
			  std::numeric_limits<float>::max_exponent == 128);
constexpr float sentinel{-42.25f};
constexpr auto sentinel_bits{std::bit_cast<std::uint32_t>(sentinel)};
constexpr std::uint32_t sign_bit{0x80000000u};
constexpr std::uint32_t infinity_bits{0x7f800000u};
constexpr std::uint32_t nan_kind_bit{0x00400000u};
constexpr std::uint32_t quiet_nan_bits{0x7fc00000u};
constexpr std::uint32_t signaling_nan_bits{0x7f800001u};
constexpr auto native_quiet_nan{std::bit_cast<std::uint32_t>(std::numeric_limits<float>::quiet_NaN())};
constexpr bool native_nan2008{(native_quiet_nan & nan_kind_bit) != 0u};

struct short_reader
{
	using input_char_type = char;
	std::string_view text;
	std::size_t split;
	bool bytewise;
	std::size_t position{};
};

short_reader &input_stream_ref_define(short_reader &source) noexcept
{
	return source;
}

char *read_some_underflow_define(short_reader &source, char *first, char *last) noexcept
{
	auto const limit{source.position < source.split ? source.split : source.text.size()};
	auto const available{std::min(limit - source.position, static_cast<std::size_t>(last - first))};
	auto const count{source.bytewise ? std::min(available, std::size_t{1}) : available};
	if (count != 0u)
	{
		std::copy_n(source.text.data() + source.position, count, first);
		source.position += count;
	}
	return first + count;
}

using buffer_traits = fio::basic_io_buffer_traits<fio::buffer_mode::in, fio::native_global_allocator, char, void, 128>;
using buffer = fio::basic_io_buffer<short_reader, buffer_traits>;

template <typename Input, typename Field>
parse_code public_scan(Input &in, Field field, bool marked)
{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try
	{
#endif
#if !defined(FAST_IO_TEST_SYNC_ONLY)
		if (marked)
		{
			auto job{fio::io::scan(fio::mnp::async(in), field)};
			job.get();
		}
		else
#else
	(void)marked;
#endif
		{
			fio::io::scan(in, field);
		}
		return parse_code::ok;
#if defined(__HERBCEPTIONS__)
	}
	catch throws(std::error error)
	{
		for (auto code : {parse_code::end_of_file, parse_code::invalid, parse_code::overflow})
		{
			if (error == static_cast<std::parse_errc>(code))
			{
				return code;
			}
		}
		std::abort();
	}
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
}
catch (fio::error error)
{
	for (auto code : {parse_code::end_of_file, parse_code::invalid, parse_code::overflow})
	{
		if (error == code)
		{
			return code;
		}
	}
	std::abort();
}
#endif
}

struct expected
{
	std::uint32_t bits{sentinel_bits};
	parse_code code{parse_code::ok};
	// By default the complete token, but neither delimiter nor subsequent field, is consumed.
	std::size_t consumed{std::string_view::npos};
	bool rewind_last_at_eof{};
};

constexpr expected number(float value, std::size_t consumed = std::string_view::npos) noexcept
{
	return {std::bit_cast<std::uint32_t>(value), parse_code::ok, consumed};
}

constexpr expected error(parse_code code, std::size_t consumed = std::string_view::npos) noexcept
{
	return {sentinel_bits, code, consumed};
}

template <mnp::scalar_flags flags>
constexpr auto scalar = [](float &value) {
	return mnp::scalar_manip_t<flags, float &>{value};
};

std::size_t sync_checks{}, async_checks{}, borrowed_checks{}, failed{};

bool equivalent_bits(std::uint32_t want, std::uint32_t actual, bool legacy_native_nan) noexcept
{
	auto const magnitude{want & ~sign_bit};
	if (legacy_native_nan && (magnitude == quiet_nan_bits || magnitude == signaling_nan_bits))
	{
		// Native legacy NaNs reverse the quiet bit. The payload is implementation-defined.
		return (actual & (sign_bit | infinity_bits)) == (want & (sign_bit | infinity_bits)) &&
			   (actual & 0x007fffffu) != 0u && ((actual ^ want) & nan_kind_bit) != 0u;
	}
	return want == actual;
}

void compare(char const *name, std::string_view text, expected const &want, std::size_t expected_cursor,
			 parse_code code, std::size_t consumed, std::uint32_t bits, std::size_t split,
			 bool bytewise, bool marked, bool borrowed, bool legacy_native_nan)
{
	++(marked ? async_checks : sync_checks);
	borrowed_checks += borrowed;
	if (code != want.code || consumed != expected_cursor || !equivalent_bits(want.bits, bits, legacy_native_nan))
	{
		if (++failed <= 200u)
		{
			std::fprintf(stderr, "%s %s %s '%.*s', split=%zu bytewise=%d, got %u/%zu/%08lx, expected %u/%zu/%08lx%s\n",
						 name, marked ? "async" : "sync", borrowed ? "borrowed" : "refill",
						 static_cast<int>(text.size()), text.data(), split,
						 static_cast<int>(bytewise), static_cast<unsigned>(code), consumed, static_cast<unsigned long>(bits),
						 static_cast<unsigned>(want.code), expected_cursor, static_cast<unsigned long>(want.bits),
						 legacy_native_nan ? " (native legacy NaN rules apply)" : "");
		}
	}
}

template <typename T>
std::uint32_t representation(T const &value) noexcept
{
	if constexpr (std::same_as<T, float>)
	{
		return std::bit_cast<std::uint32_t>(value);
	}
	else
	{
		return value.to_bits();
	}
}

template <typename MakeField, typename T = float>
void check_input(char const *name, std::string_view text, expected want, MakeField make, bool trailing_field,
				 T initial = sentinel)
{
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
	if (want.code != parse_code::ok)
	{
		return;
	}
#endif
	auto scan_target = [&](auto &in, T &target, bool marked) {
#if defined(FAST_IO_HAS_FLOATING_POINT_ENVIRONMENT) && defined(FE_INVALID)
		bool const signaling{std::same_as<T, fio::float8_e5m2> ? (want.bits & 0x7fu) == 0x7du : (want.bits & ~sign_bit) == signaling_nan_bits};
		if (signaling)
		{
			std::feclearexcept(FE_INVALID);
		}
#endif
		auto const code{public_scan(in, make(target), marked)};
#if defined(FAST_IO_HAS_FLOATING_POINT_ENVIRONMENT) && defined(FE_INVALID)
		if (signaling && std::fetestexcept(FE_INVALID))
		{
			if (++failed <= 200u)
			{
				std::fprintf(stderr, "%s raised FE_INVALID while scanning '%.*s'\n",
							 name, static_cast<int>(text.size()), text.data());
			}
		}
#endif
		return code;
	};
	constexpr bool legacy_native_nan{std::same_as<T, float> && !native_nan2008};
	auto run = [&](std::size_t split, bool bytewise, bool marked) {
		buffer in{short_reader{text, split, bytewise}};
		T target{initial};
		auto const code{scan_target(in, target, marked)};
		auto ref{fio::operations::input_stream_ref(in)};
		auto const curr{ibuffer_curr(ref)};
		auto const end{ibuffer_end(ref)};
		auto const unread{curr == end ? std::size_t{} : static_cast<std::size_t>(end - curr)};
		auto const consumed{in.handle.position - unread};
		auto expected_cursor{want.consumed};
		if (want.rewind_last_at_eof)
		{
			// A malformed decimal special word discovered at EOF rewinds the retained chunk.
			expected_cursor = bytewise ? text.size() - 1u : split;
		}
		compare(name, text, want, expected_cursor, code, consumed, representation(target), split, bytewise, marked,
				false, legacy_native_nan);
		if (trailing_field && code == parse_code::ok && consumed == want.consumed)
		{
			char delimiter{};
			bool const semicolon_ok{text[consumed] != ';' ||
									(public_scan(in, mnp::ch_get(delimiter), marked) == parse_code::ok && delimiter == ';')};
			unsigned following{};
			if (!semicolon_ok ||
				public_scan(in, fio::scan_alias_define(fio::io_alias, following), marked) != parse_code::ok ||
				following != 47u)
			{
				std::fprintf(stderr, "%s lost the delimiter or following field in '%.*s'\n",
							 name, static_cast<int>(text.size()), text.data());
				++failed;
			}
		}
	};
#if defined(FAST_IO_TEST_SYNC_ONLY)
	constexpr std::array deliveries{false};
#else
	constexpr std::array deliveries{false, true};
#endif
	for (bool marked : deliveries)
	{
		fio::ibuffer_view terminal{text.data(), text.data() + text.size()};
		T target{initial};
		auto const code{scan_target(terminal, target, marked)};
		auto const expected_cursor{want.rewind_last_at_eof ? std::size_t{} : want.consumed};
		compare(name, text, want, expected_cursor, code,
				static_cast<std::size_t>(terminal.curr_ptr - text.data()), representation(target), 0u, false, marked,
				true, legacy_native_nan);
		run(0u, false, marked);
		for (std::size_t split{1u}; split < text.size(); ++split)
		{
			run(split, false, marked);
		}
		run(0u, true, marked);
	}
}

template <typename MakeField, typename T = float>
void check(char const *name, std::string_view token, expected want, MakeField make, T initial = sentinel)
{
	if (want.consumed == std::string_view::npos)
	{
		want.consumed = token.size();
	}
	for (std::string_view suffix : {"", ";47", " \t47"})
	{
		std::string text{token};
		text += suffix;
		auto terminal_expectation{want};
		terminal_expectation.rewind_last_at_eof &= suffix.empty();
		check_input(name, text, terminal_expectation, make, !suffix.empty() && want.consumed == token.size(), initial);
	}
}

constexpr auto decimal = [](float &value) { return mnp::decimal_get(value); };
constexpr auto scientific = [](float &value) { return mnp::scientific_get(value); };
constexpr auto prefixed_hex = [](float &value) { return mnp::hexfloat0x_get(value); };

void grammar()
{
	check_input("empty", "", error(parse_code::end_of_file, 0u), decimal, false);
	check_input("blank", " \t\r\n\v\f", error(parse_code::end_of_file, 6u), decimal, false);
	check("decimal/marker", " \t-12.5e-1", number(-1.25f), decimal);
	check("decimal/dot", ".125", number(0.125f), decimal);
	check("decimal/trailing radix", "25.", number(25.0f), decimal);
	check("decimal/leading zeros", "-000.00E+0013", number(-0.0f), decimal);
	check("decimal/optional exponent", "1.25e+", number(1.25f), decimal);
	check("decimal/optional exponent", "1E", number(1.0f), decimal);
	check("decimal/leading plus forbidden", "+1.25", error(parse_code::invalid, 0u), decimal);
	check("decimal/second sign", "--1", error(parse_code::invalid, 1u), decimal);
	check("decimal/no digits", "-.", error(parse_code::invalid), decimal);
	check("decimal/sign only", "-", error(parse_code::invalid), decimal);
	check("decimal/overflow", "1e1000", {infinity_bits, parse_code::overflow}, decimal);
	check("decimal/underflow", "-1e-1000", {sign_bit, parse_code::overflow}, decimal);
	check("decimal/comma is a delimiter", "12,5", number(12.0f, 2u), decimal);
	check("decimal/comma", " +12,5E-1", number(1.25f),
		  [](float &value) { return mnp::comma_decimal_get<rounding::nearest_to_even, true>(value); });
	check("decimal/dot is a delimiter", "12.5", number(12.0f, 2u),
		  [](float &value) { return mnp::comma_decimal_get(value); });

	constexpr auto general{scalar<mnp::scalar_flags{.floating = format::general}>};
	check("general/fixed spelling", " \r-12.5", number(-12.5f), general);
	check("general/exponent spelling", "125E-1", number(12.5f), general);
	check("general/optional incomplete exponent", "125e-", number(125.0f), general);
	constexpr auto fixed = [](float &value) { return mnp::fixed_get(value); };
	check("fixed/EOF", "-12.5", number(-12.5f), fixed);
	check("fixed/does not consume exponent", "-12.5e+1", number(-12.5f, 5u), fixed);
	check("fixed/comma", " +12,5E1", number(12.5f, 6u),
		  [](float &value) { return mnp::comma_fixed_get<rounding::nearest_to_even, true>(value); });

	check("scientific/mandatory exponent", "12.5", error(parse_code::invalid), scientific);
	check("scientific/bare exponent marker", "12.5e", error(parse_code::invalid), scientific);
	check("scientific/bare exponent sign", "12.5E-", error(parse_code::invalid), scientific);
	check("scientific/exponent", "-12.5e+1", number(-125.0f), scientific);
	check("scientific/comma", "+12,5E1", number(125.0f),
		  [](float &value) { return mnp::comma_scientific_get<rounding::nearest_to_even, true>(value); });

	constexpr auto tight{scalar<mnp::scalar_flags{
		.noskipws = true, .floating = format::decimal, .allow_leading_plus = true}>};
	check("decimal/noskipws", " +1", error(parse_code::invalid, 0u), tight);
	check("decimal/noskipws plus", "+1", number(1.0f), tight);
	// The integer skip-leading-zero flag is irrelevant to the floating grammar.
	check("decimal/leading zero with full flag", "00012.5", number(12.5f),
		  scalar<mnp::scalar_flags{.full = true, .floating = format::decimal}>);

	check("hex/prefix", " \t-0X1.Ap-1", number(-0x1.ap-1f), prefixed_hex);
	check("hex/zero", "-0x0.0P+321", number(-0.0f), prefixed_hex);
	check("hex/prefix missing", "1.8p1", error(parse_code::invalid, 0u), prefixed_hex);
	check("hex/prefix incomplete", "0x", error(parse_code::invalid), prefixed_hex);
	check("hex/exponent required", "0x1.8", error(parse_code::invalid), prefixed_hex);
	check("hex/exponent sign", "0x1.8P+", error(parse_code::invalid), prefixed_hex);
	check("hex/overflow", "0x1p2000", error(parse_code::overflow), prefixed_hex);
	check("hex/underflow", "-0x1p-2000", error(parse_code::overflow), prefixed_hex);
	check("hex/no prefix", "0001.aP+1", number(0x1.ap+1f),
		  [](float &value) { return mnp::hexfloat_get(value); });
	check("hex/leading plus forbidden", "+0x1p0", error(parse_code::invalid, 0u), prefixed_hex);
	constexpr auto comma_hex = [](float &value) { return mnp::comma_hexfloat0x_get<true, true>(value); };
	check("hex/comma", "+0x1,8P+1", number(3.0f), comma_hex);
	check("hex/dot invalid in comma mode", "0x1.8P+1", error(parse_code::invalid, 3u), comma_hex);
	check("hex/noskipws", "\t0x1p0", error(parse_code::invalid, 0u), comma_hex);
}

template <format grammar, payload rule, bool preserve_sign>
constexpr auto special = scalar<mnp::scalar_flags{
	.showbase = grammar == format::hexfloat,
	.floating = grammar,
	.nan_parse_sign = preserve_sign,
	.nan_payload_scan = rule,
	.allow_leading_plus = true}>;

template <format grammar>
void specials()
{
	constexpr auto consume{special<grammar, payload::consume, true>};
	constexpr auto preserve{special<grammar, payload::preserve, true>};
	constexpr auto no_sign{special<grammar, payload::preserve, false>};
	constexpr auto none{special<grammar, payload::none, false>};

	check("special/inf", "iNf", {infinity_bits}, consume);
	check("special/infinity", " -InFiNiTy", {sign_bit | infinity_bits}, consume);
	check("special/plus infinity", "+INF", {infinity_bits}, no_sign);
	check("special/sign flag does not affect infinity", "-Inf", {sign_bit | infinity_bits}, no_sign);
	check("special/quiet NaN", "NaN", {quiet_nan_bits}, consume);
	check("special/empty payload", "+NaN()", {quiet_nan_bits}, consume);
	check("special/arbitrary payload", "-nAn(PayLoad_29)", {sign_bit | quiet_nan_bits}, preserve);
	check("special/discard signaling kind", "-NaN(sNaN)", {sign_bit | quiet_nan_bits}, consume);
	check("special/preserve signaling kind", "-NaN(SnAn)", {sign_bit | signaling_nan_bits}, preserve);
	check("special/preserve positive signaling kind", "+NaN(SnAn)", {signaling_nan_bits}, preserve);
	check("special/suppress sign", "-NaN(sNaN)", {signaling_nan_bits}, no_sign);
	check("special/indeterminate", "+NaN(InD)", {sign_bit | quiet_nan_bits}, no_sign);
	check("special/leave payload", "-NaN(sNaN)", {quiet_nan_bits, parse_code::ok, 4u}, none);
	auto malformed{error(parse_code::invalid)};
	malformed.rewind_last_at_eof = grammar != format::hexfloat;
	check("special/invalid short infinity", "infi", malformed, consume);
	check("special/invalid NaN continuation", "nan_1", malformed, consume);
}

template <format grammar>
void fp8_specials()
{
	auto const get = [](fio::float8_e5m2 &value) {
		constexpr mnp::scalar_flags flags{
			.floating = grammar,
			.nan_payload_scan = payload::preserve,
			.allow_leading_plus = true,
		};
		return mnp::scalar_manip_t<flags, fio::float8_e5m2 &>{value};
	};
	constexpr auto initial{fio::float8_e5m2::from_bits(0x38u)};
	check("e5m2/negative signaling NaN", "-NaN(sNaN)", {0xfdu}, get, initial);
	check("e5m2/positive signaling NaN", "+NaN(sNaN)", {0x7du}, get, initial);
}

template <format grammar>
void software_binary32_specials()
{
	auto const get = [](fio::software_float32 &value) {
		constexpr mnp::scalar_flags flags{
			.floating = grammar,
			.nan_payload_scan = payload::preserve,
		};
		return mnp::scalar_manip_t<flags, fio::software_float32 &>{value};
	};
	constexpr auto initial{fio::software_float32::from_bits(0x3f800000u)};
	check("software binary32/quiet NaN", "NaN", {quiet_nan_bits}, get, initial);
	check("software binary32/negative signaling NaN", "-NaN(sNaN)", {sign_bit | signaling_nan_bits}, get, initial);
}

template <rounding mode>
void binary_rounding(char const *name, std::array<bool, 6> const &larger)
{
	// Midpoints above binary32 significands ending in even and odd bits, then a quarter ulp.
	constexpr std::array<std::string_view, 3> decimal_texts{
		"1.000000059604644775390625", "1.000000178813934326171875", "1.0000000298023223876953125"};
	constexpr std::array<std::string_view, 3> hex_texts{"0x1.000001p0", "0X1.000003P+0", "0x1.0000008p0"};
	constexpr std::array<std::uint32_t, 3> lower{0x3f800000u, 0x3f800001u, 0x3f800000u};
	for (std::size_t sign{}; sign != 2u; ++sign)
	{
		for (std::size_t index{}; index != lower.size(); ++index)
		{
			auto const magnitude{lower[index] + static_cast<unsigned>(larger[sign * lower.size() + index])};
			auto const bits{(sign ? sign_bit : 0u) | magnitude};
			auto const prefix{sign ? "-" : ""};
			check(name, prefix + std::string(decimal_texts[index]), {bits},
				  [](float &value) { return mnp::rounding_get<mode>(value); });
			check(name, prefix + std::string(hex_texts[index]), {bits},
				  [](float &value) { return mnp::hexfloat0x_get<mode>(value); });
		}
	}
}

void explicit_rounding()
{
	binary_rounding<rounding::nearest_to_even>("nearest even", {0, 1, 0, 0, 1, 0});
	binary_rounding<rounding::nearest_to_odd>("nearest odd", {1, 0, 0, 1, 0, 0});
	binary_rounding<rounding::nearest_toward_plus_infinity>("nearest plus", {1, 1, 0, 0, 0, 0});
	binary_rounding<rounding::nearest_toward_minus_infinity>("nearest minus", {0, 0, 0, 1, 1, 0});
	binary_rounding<rounding::nearest_toward_zero>("nearest toward zero", {0, 0, 0, 0, 0, 0});
	binary_rounding<rounding::nearest_away_from_zero>("nearest away from zero", {1, 1, 0, 1, 1, 0});
	binary_rounding<rounding::toward_plus_infinity>("directed plus", {1, 1, 1, 0, 0, 0});
	binary_rounding<rounding::toward_minus_infinity>("directed minus", {0, 0, 0, 1, 1, 1});
	binary_rounding<rounding::toward_zero>("toward zero", {0, 0, 0, 0, 0, 0});
	binary_rounding<rounding::away_from_zero>("away from zero", {1, 1, 1, 1, 1, 1});
}

void environment_rounding()
{
#if defined(FAST_IO_HAS_FLOATING_POINT_ENVIRONMENT) && defined(FE_TONEAREST) && defined(FE_UPWARD) && \
	defined(FE_DOWNWARD) && defined(FE_TOWARDZERO)
	auto const initial{std::fegetround()};
	struct environment_case
	{
		int mode;
		std::array<bool, 6> larger;
		float expected_precision;
	};
	for (auto const &row : {environment_case{FE_TONEAREST, {0, 1, 0, 0, 1, 0}, 2.0f},
							environment_case{FE_UPWARD, {1, 1, 1, 0, 0, 0}, 3.0f},
							environment_case{FE_DOWNWARD, {0, 0, 0, 1, 1, 1}, 2.0f},
							environment_case{FE_TOWARDZERO, {0, 0, 0, 0, 0, 0}, 2.0f}})
	{
		if (std::fesetround(row.mode) != 0)
		{
			++failed;
			continue;
		}
		binary_rounding<rounding::current_environment>("current environment", row.larger);
		check("current environment precision", "2.5", number(row.expected_precision), [](float &value) {
			return mnp::fixed_get<precision::fractional, rounding::current_environment>(value, 0u);
		});
		check("explicit rounding ignores environment", "0x1.000001p0", number(1.0f), prefixed_hex);
		if (std::fegetround() != row.mode)
		{
			++failed;
		}
	}
	if (std::fesetround(initial) != 0)
	{
		++failed;
	}
#else
	binary_rounding<rounding::current_environment>("default environment", {0, 1, 0, 0, 1, 0});
#endif
}

void precision_modes()
{
	constexpr std::array<std::size_t, 3> digits{0u, 1u, 2u};
	constexpr std::array<float, 3> rounded{10.0f, 10.0f, 12.0f};
	for (std::size_t index{}; index != digits.size(); ++index)
	{
		auto const count{digits[index]};
		check("decimal/significant precision", "12.500", number(rounded[index]), [count](float &value) {
			return mnp::decimal_get<precision::significant>(value, count);
		});
	}
	check("decimal/significant trailing zeros", "1350.0", number(1400.0f), [](float &value) {
		return mnp::decimal_get<precision::significant_preserve_trailing_zero>(value, 2u);
	});
	check("fixed/fractional precision", "-2.500e+1", number(-2.0f, 6u), [](float &value) {
		return mnp::fixed_get<precision::fractional>(value, 0u);
	});
	check("fixed/comma trailing zeros", " +2,500", number(3.0f), [](float &value) {
		return mnp::comma_fixed_get<precision::fractional_preserve_trailing_zero,
									rounding::nearest_away_from_zero, true>(value, 0u);
	});
	check("scientific/comma precision", "+1,250E+0", number(1.0f), [](float &value) {
		return mnp::comma_scientific_get<precision::fractional, rounding::nearest_to_even, true>(value, 0u);
	});
	check("scientific/precision requires exponent", "12.5", error(parse_code::invalid), [](float &value) {
		return mnp::scientific_get<precision::significant>(value, 2u);
	});
	check("general/charconv-significant grid", "125e-1", number(12.0f), [](float &value) {
		constexpr mnp::scalar_flags flags{.floating = format::general, .precision = precision::charconv_significant};
		return mnp::scalar_manip_precision_t<flags, float &>{value, 2u};
	});
	check("decimal/precision does not alter NaN", "-NaN(sNaN)", {sign_bit | quiet_nan_bits}, [](float &value) {
		return mnp::decimal_get<precision::significant>(value, 0u);
	});
}

} // namespace

int main()
{
	grammar();
	specials<format::decimal>();
	specials<format::hexfloat>();
	fp8_specials<format::decimal>();
	fp8_specials<format::hexfloat>();
	software_binary32_specials<format::decimal>();
	software_binary32_specials<format::hexfloat>();
	check("scientific/special exempt from exponent", "-iNf", {sign_bit | infinity_bits}, scientific);
	explicit_rounding();
	environment_rounding();
	precision_modes();
	std::printf("floating terminal options: %zu sync, %zu marked async (%zu borrowed), %zu failures\n",
				sync_checks, async_checks, borrowed_checks, failed);
	return failed != 0u;
}
