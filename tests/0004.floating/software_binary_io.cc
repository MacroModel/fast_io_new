#include <fast_io.h>
#include <fast_io_unit/binary.h>
#include <fast_io_format/format.h>

#include <array>
#include <bit>
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <random>
#include <string>
#include <string_view>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_BINARY_TEST_THROWS throws
#else
#define FAST_IO_BINARY_TEST_THROWS
#endif

// Exercise the portable text implementation even on targets with a matching
// native floating type. The native values below remain independent references.
namespace fast_io::details
{
template <>
inline constexpr bool binary_io_native_available<software_float16> = false;
template <>
inline constexpr bool binary_io_native_available<software_bfloat16> = false;
template <>
inline constexpr bool binary_io_native_available<software_float32> = false;
template <>
inline constexpr bool binary_io_native_available<software_float64> = false;
template <>
inline constexpr bool binary_io_native_available<software_float128> = false;
} // namespace fast_io::details

namespace
{
using namespace fast_io;
using rounding = mnp::floating_rounding;
using precision = mnp::floating_precision;

[[noreturn]] void fail(char const *operation, std::string_view token, binary_format format)
{
	std::fprintf(stderr, "binary format %u %s failed for '%.*s'\n", static_cast<unsigned>(format),
				 operation, static_cast<int>(token.size()), token.data());
	std::abort();
}

template <typename T>
constexpr auto words(T value) noexcept
{
	return details::binary_interchange_words(value);
}

template <typename T>
constexpr bool same_bits(T a, T b) noexcept
{
	return words(a).low == words(b).low && words(a).high == words(b).high;
}

constexpr binary128_words bit(unsigned index) noexcept
{
	return index < 64u ? binary128_words{UINT64_C(1) << index, 0}
					   : binary128_words{0, UINT64_C(1) << (index - 64u)};
}

constexpr binary128_words merge(binary128_words a, binary128_words b) noexcept
{
	return {a.low | b.low, a.high | b.high};
}

template <typename T>
constexpr T raw(binary128_words w) noexcept
{
	return details::binary_interchange_from_words<T>(w);
}

template <typename T>
using layout = details::binary_interchange_layout<T::format>;

template <typename T, rounding mode, bool hex>
void scan_token(std::string_view token, parse_code expected_code, T expected) noexcept
{
	auto const sentinel{raw<T>({7, 0})};
	auto target{sentinel};
	auto field{[&] {
		if constexpr (hex)
		{
			return mnp::hexfloat_get<mode, false, true>(target);
		}
		else
		{
			return mnp::rounding_get<mode>(target);
		}
	}()};
	auto const first{token.data()};
	auto const last{first + token.size()};
	auto const contiguous{parse_by_scan(first, last, field)};
	if (contiguous.iter != last || contiguous.code != expected_code ||
		!same_bits(target, expected_code == parse_code::ok ? expected : sentinel))
	{
		fail(hex ? "contiguous hexadecimal scan" : "contiguous decimal scan", token, T::format);
	}

	target = sentinel;
	auto const tag{io_reserve_type<char, decltype(field)>};
	using state_type = typename decltype(scan_context_type(tag))::type;
	state_type state{};
	for (auto p{first}; p != last; ++p)
	{
		auto const result{scan_context_define(tag, state, p, p + 1u, field)};
		if (result.iter != p + 1u || result.code != parse_code::partial || !same_bits(target, sentinel))
		{
			fail(hex ? "fragmented hexadecimal scan" : "fragmented decimal scan", token, T::format);
		}
	}
	if (scan_context_eof_define(tag, state, field) != expected_code ||
		!same_bits(target, expected_code == parse_code::ok ? expected : sentinel))
	{
		fail(hex ? "hexadecimal EOF" : "decimal EOF", token, T::format);
	}
}

template <typename T>
constexpr std::string_view midpoint_decimal() noexcept
{
	if constexpr (T::format == binary_format::binary16)
	{
		return "1.00048828125";
	}
	if constexpr (T::format == binary_format::bfloat16)
	{
		return "1.00390625";
	}
	if constexpr (T::format == binary_format::binary32)
	{
		return "1.000000059604644775390625";
	}
	if constexpr (T::format == binary_format::binary64)
	{
		return "1.00000000000000011102230246251565404236316680908203125";
	}
	return "1.00000000000000000000000000000000009629649721936179265279889712924636592690508241076940976199693977832794189453125";
}

template <rounding mode>
constexpr bool midpoint_up(bool negative, bool odd, int side) noexcept
{
	if constexpr (mode == rounding::toward_zero)
	{
		return false;
	}
	if constexpr (mode == rounding::away_from_zero)
	{
		return true;
	}
	if constexpr (mode == rounding::toward_plus_infinity)
	{
		return !negative;
	}
	if constexpr (mode == rounding::toward_minus_infinity)
	{
		return negative;
	}
	if (side != 0)
	{
		return side > 0;
	}
	if constexpr (mode == rounding::nearest_to_even)
	{
		return odd;
	}
	if constexpr (mode == rounding::nearest_to_odd)
	{
		return !odd;
	}
	if constexpr (mode == rounding::nearest_toward_plus_infinity)
	{
		return !negative;
	}
	if constexpr (mode == rounding::nearest_toward_minus_infinity)
	{
		return negative;
	}
	return mode == rounding::nearest_away_from_zero;
}

template <typename T, rounding mode>
void rounding_cases(binary128_words one) FAST_IO_BINARY_TEST_THROWS
{
	constexpr unsigned bit_index{layout<T>::mbits + 1u};
	constexpr char digits[]{"0123456789abcdef"};
	for (bool const negative : {false, true})
	{
		auto const sign{negative ? bit(layout<T>::bits - 1u) : binary128_words{}};
		for (int side{-1}; side <= 1; ++side)
		{
			std::string decimal{midpoint_decimal<T>()};
			decimal.back() = static_cast<char>(decimal.back() + side);
			std::string hex{"0x1."};
			hex.append((bit_index - 1u) / 4u, '0');
			hex += digits[1u << ((4u - bit_index % 4u) % 4u)];
			if (side < 0)
			{
				--hex.back();
				hex += "ffffffff";
			}
			else if (side > 0)
			{
				hex += "00000001";
			}
			hex += "p+0";
			if (negative)
			{
				decimal.insert(decimal.begin(), '-');
				hex.insert(hex.begin(), '-');
			}
			auto const expected{raw<T>(merge(merge(one, sign), {midpoint_up<mode>(negative, false, side), 0}))};
			scan_token<T, mode, false>(decimal, parse_code::ok, expected);
			scan_token<T, mode, true>(hex, parse_code::ok, expected);
		}
	}
}

template <typename T>
void public_examples(binary128_words one, binary128_words one_and_quarter) FAST_IO_BINARY_TEST_THROWS
{
	auto const x{raw<T>(one_and_quarter)};
	auto const sign{bit(layout<T>::bits - 1u)};
	auto const negative_zero{raw<T>(sign)};
	char text[96]{};
	obuffer_view output{text, text + sizeof(text)};
	io::print(output, x, "|", mnp::hexfloat0x(x), "|", mnp::exact_decimal(negative_zero));
	if (std::string_view{text, output.size()} != "1.25|0x1.4p+0|-0" ||
		concat_std(mnp::fixed<precision::fractional_preserve_trailing_zero>(x, 3u)) != "1.250" ||
		concat_std(mnp::scientific<precision::fractional_preserve_trailing_zero>(x, 2u)) != "1.25e+00" ||
		fmt::concat_std<"{:.2f}|{:a}">(x, x) != "1.25|0x1.4p+0" ||
		!same_bits(to<T>("1.25"), x) || !same_bits(to<T>("-0.00e+7"), negative_zero))
	{
		fail("print, concat, fmt or to", "1.25", T::format);
	}
	std::string_view input{" 1.25 -0x0p+0 1"};
	ibuffer_view source{input};
	T first{}, second{}, third{};
	io::scan(source, first, mnp::hexfloat_get<false, true>(second), third);
	if (!same_bits(first, x) || !same_bits(second, negative_zero) || !same_bits(third, raw<T>(one)))
	{
		fail("public buffered scan", input, T::format);
	}
}

template <typename T>
void compare_native(T value) FAST_IO_BINARY_TEST_THROWS
{
	using N = details::binary_io_native<T::format>;
	if constexpr (details::scan_decfloat_supported_floating_point<N> && sizeof(N) == sizeof(T))
	{
		auto const native{std::bit_cast<N>(value.to_bits())};
		auto const decimal{concat_std(native)};
		auto const portable_decimal{concat_std(value)};
		auto const hex{concat_std(mnp::hexfloat0x(native))};
		auto const exact{concat_std(mnp::exact_decimal(native))};
		// Both one-digit spellings round-trip. The portable choice is closer
		// to this format's minimum subnormal, 2^-133.
		bool const minimum_bfloat{T::format == binary_format::bfloat16 && words(value).low == 1u};
		bool const valid_decimal{minimum_bfloat ? (decimal == "1e-40" && portable_decimal == "9e-41") : portable_decimal == decimal};
		if (!valid_decimal)
		{
			fail("native shortest decimal differential", decimal, T::format);
		}
		if (concat_std(mnp::hexfloat0x(value)) != hex)
		{
			fail("native hexadecimal differential", hex, T::format);
		}
		if (concat_std(mnp::exact_decimal(value)) != exact)
		{
			fail("native exact decimal differential", exact, T::format);
		}
		scan_token<T, rounding::nearest_to_even, false>(decimal, parse_code::ok, value);
		scan_token<T, rounding::nearest_to_even, true>(hex, parse_code::ok, value);
		if (minimum_bfloat)
		{
			scan_token<T, rounding::nearest_to_even, false>(portable_decimal, parse_code::ok, value);
			N target{};
			auto const p{portable_decimal.data()};
			auto const end{p + portable_decimal.size()};
			auto const result{parse_by_scan(p, end, target)};
			if (result.iter != end || result.code != parse_code::ok ||
				!same_bits(T::from_bits(std::bit_cast<typename T::storage_type>(target)), value))
			{
				fail("native scan of the portable bfloat16 spelling", portable_decimal, T::format);
			}
		}
	}
}

template <typename T>
void exercise(binary128_words one) FAST_IO_BINARY_TEST_THROWS
{
	constexpr auto sign{bit(layout<T>::bits - 1u)};
	auto const one_and_quarter{merge(one, bit(layout<T>::mbits - 2u))};
	public_examples<T>(one, one_and_quarter);
	rounding_cases<T, rounding::nearest_to_even>(one);
	rounding_cases<T, rounding::nearest_to_odd>(one);
	rounding_cases<T, rounding::nearest_toward_plus_infinity>(one);
	rounding_cases<T, rounding::nearest_toward_minus_infinity>(one);
	rounding_cases<T, rounding::nearest_toward_zero>(one);
	rounding_cases<T, rounding::nearest_away_from_zero>(one);
	rounding_cases<T, rounding::toward_plus_infinity>(one);
	rounding_cases<T, rounding::toward_minus_infinity>(one);
	rounding_cases<T, rounding::toward_zero>(one);
	rounding_cases<T, rounding::away_from_zero>(one);

	auto const least_normal{bit(layout<T>::mbits)};
	auto const magnitude_mask{details::decimal_low_bits({UINT64_MAX, UINT64_MAX}, layout<T>::mbits)};
	auto const unsigned_mask{details::decimal_low_bits({UINT64_MAX, UINT64_MAX}, layout<T>::bits - 1u)};
	auto const largest{binary128_words{unsigned_mask.low & ~least_normal.low, unsigned_mask.high & ~least_normal.high}};
	for (auto const bits : std::array<binary128_words, 8>{{{}, {1, 0}, magnitude_mask, least_normal, one, one_and_quarter, largest, sign}})
	{
		compare_native(raw<T>(bits));
	}
	std::mt19937_64 rng{4657185u + layout<T>::mbits};
	for (unsigned i{}; i != 96u; ++i)
	{
		// Keep the binary exponent near one for this randomized part. The
		// directed cases above separately cover each extreme exponent.
		auto const fraction{details::decimal_low_bits({rng(), rng()}, layout<T>::mbits)};
		auto const bits{merge(merge(one, fraction), rng() % 2u ? sign : binary128_words{})};
		compare_native(raw<T>(bits));
	}
}
} // namespace

int main()
{
	exercise<software_float16>({0x3c00u, 0});
	exercise<software_bfloat16>({0x3f80u, 0});
	exercise<software_float32>({0x3f800000u, 0});
	exercise<software_float64>({UINT64_C(0x3ff0000000000000), 0});
	exercise<software_float128>({0, UINT64_C(0x3fff000000000000)});
}
