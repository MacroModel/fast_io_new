#include <fast_io.h>
#include <fast_io_unit/decimal.h>
#include <fast_io_format/format.h>
#include <string_view>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_DECIMAL_TEST_THROWS throws
#else
#define FAST_IO_DECIMAL_TEST_THROWS
#endif

namespace
{
using namespace fast_io;
using rounding = mnp::floating_rounding;
using precision = mnp::floating_precision;

template <typename T>
constexpr bool same_bits(T a, T b) noexcept
{
	auto const x{details::decimal_bits(a)};
	auto const y{details::decimal_bits(b)};
	return x.low == y.low && x.high == y.high;
}

template <typename T>
constexpr bool format_is(T value, ::std::string_view expected)
{
	constexpr auto tag{io_reserve_type<char, T>};
	char buffer[160]{};
	for (auto &c : buffer)
	{
		c = '?';
	}
	auto const size{print_reserve_precise_size(tag, value)};
	if (size != expected.size() || size + 1u >= sizeof(buffer))
	{
		return false;
	}
	auto end{print_reserve_precise_define(tag, buffer + 1, size, value)};
	return end == buffer + 1 + size && *end == '?' && buffer[0] == '?' &&
		   ::std::string_view(buffer + 1, size) == expected;
}

template <typename T>
constexpr bool scan_check(::std::string_view input, T &out, ::std::string_view expected)
{
	auto scanner{scan_alias_define(io_alias, out)};
	constexpr auto tag{io_reserve_type<char, decltype(scanner)>};
	auto result{scan_contiguous_define(tag, input.data(), input.data() + input.size(), scanner)};
	if (result.code != parse_code::ok || result.iter != input.data() + input.size() || !format_is(mnp::hexfloat(out), expected))
	{
		return false;
	}
	auto target{out};
	for (::std::size_t split{}; split <= input.size(); ++split)
	{
		using state_type = typename decltype(scan_context_type(tag))::type;
		state_type state{};
		target = T{};
		auto destination{scan_alias_define(io_alias, target)};
		auto mid{input.data() + split};
		auto end{input.data() + input.size()};
		auto prefix{scan_context_define(tag, state, input.data(), mid, destination)};
		auto suffix{scan_context_define(tag, state, mid, end, destination)};
		if (prefix.iter != mid || prefix.code != parse_code::partial || suffix.iter != end || suffix.code != parse_code::partial ||
			scan_context_eof_define(tag, state, destination) != parse_code::ok || !same_bits(target, out))
		{
			return false;
		}
	}
	return true;
}

template <typename T>
constexpr bool shared_examples()
{
	T value{};
	return scan_check("1.00", value, "1.00") && format_is(mnp::decimal(value), "1") &&
		   scan_check("100e+1", value, "1.00e+3") &&
		   scan_check("-0.00", value, "-0.00") && format_is(mnp::decimal(value), "-0") &&
		   scan_check("0e-12", value, "0e-12") &&
		   scan_check("0.000001", value, "0.000001") && scan_check("0.0000001", value, "1e-7") &&
		   scan_check("12.5000", value, "12.5000") &&
		   format_is(mnp::fixed<precision::fractional_preserve_trailing_zero>(value, 3), "12.500") &&
		   format_is(mnp::fixed<precision::fractional, rounding::nearest_to_even>(value, 0), "12") &&
		   format_is(mnp::fixed<precision::fractional, rounding::nearest_to_odd>(value, 0), "13") &&
		   format_is(mnp::scientific<precision::significant_preserve_trailing_zero>(value, 5u), "1.2500e+01") &&
		   format_is(mnp::precision_range(value, 5u, 8u), "12.500") &&
		   format_is(mnp::exact_decimal(value), "12.5") &&
		   scan_check("inf", value, "inf") && scan_check("-nan", value, "-nan");
}

// Published DPD compression examples exercise all four possible large/small
// digit counts. All 24 redundant codes for three eights/nines decode identically.
constexpr bool wire_vectors()
{
	using namespace fast_io::details;
	if (decimal_declets.to_dpd[923] != 0x1adu || decimal_declets.to_dpd[999] != 0xffu ||
		decimal_declets.to_dpd[555] != 0x2d5u || decimal_declets.to_dpd[99] != 0x5fu)
	{
		return false;
	}
	for (unsigned i{}; i != 1000u; ++i)
	{
		auto code{decimal_declets.to_dpd[i]};
		auto bcd{(i / 100u << 8u) | (i / 10u % 10u << 4u) | (i % 10u)};
		if (decimal_declets.from_dpd[code] != bcd)
		{
			return false;
		}
		if (i / 100u >= 8 && i / 10u % 10u >= 8 && i % 10u >= 8)
		{
			for (unsigned alias{1}; alias != 4; ++alias)
			{
				if (decimal_declets.from_dpd[code | (alias << 8u)] != bcd)
				{
					return false;
				}
			}
		}
	}
	return true;
}

// Constructing a number from an integer and importing an interchange word are
// different operations. This also guards C++20 parenthesized aggregate casts.
template <typename T>
concept integer_cast_available = requires(unsigned raw) { static_cast<T>(raw); };

static_assert(integer_cast_available<decimal32_dpd> && integer_cast_available<decimal32_bid>);
static_assert(decimal32_dpd::from_bits(42u).to_bits() == 42u);

static_assert(wire_vectors());
static_assert(shared_examples<decimal32_bid>());
static_assert(shared_examples<decimal32_dpd>());

template <rounding mode>
bool rounded_scan(::std::string_view token, ::std::string_view expected)
{
	decimal32_dpd value{};
	auto leaf{mnp::rounding_get<mode>(value)};
	auto result{scan_contiguous_define(io_reserve_type<char, decltype(leaf)>, token.data(), token.data() + token.size(), leaf)};
	return result.code == parse_code::ok && result.iter == token.data() + token.size() && format_is(mnp::hexfloat(value), expected);
}

bool public_examples() FAST_IO_DECIMAL_TEST_THROWS
{
	auto a{to<decimal32_dpd>("9512345e90")};
	auto b{to<decimal64_bid>("-1.2500")};
	auto c{to<decimal128_dpd>("1234567890123456789012345678901234e-6176")};
	if (fmt::concatf_std<"%.3Ha|%.2Ha|%.1Ha">(a, a, a) != "9.51e+96|9.5e+96|1e+97" ||
		fmt::concatf_std<"%08Da|%#.1Df|%.2Dg">(b, b, b) != "-01.2500|-1.2|-1.2" ||
		fmt::concat_std<"{:a}|{:08a}|{:.1f}|{:.2g}">(b, b, b, b) != "-1.2500|-01.2500|-1.2|-1.2" ||
		fmt::concatf_std<"%DDA">(c) != "1.234567890123456789012345678901234E-6143")
	{
		return false;
	}
	::std::string_view text{" -1.25 99999995e-1"};
	ibuffer_view input{text};
	decimal32_dpd first{}, second{};
	io::scan(input, first, second);
	if (concat_std(mnp::hexfloat(first), " ", mnp::hexfloat(second)) != "-1.25 1.000000e+7")
	{
		return false;
	}
	return rounded_scan<rounding::nearest_to_even>("1.2345645", "1.234564") &&
		   rounded_scan<rounding::nearest_to_even>("9.830560431e-101", "1.0e-100") &&
		   rounded_scan<rounding::nearest_to_odd>("1.2345645", "1.234565") &&
		   rounded_scan<rounding::nearest_toward_zero>("1.2345645", "1.234564") &&
		   rounded_scan<rounding::nearest_away_from_zero>("-1.2345645", "-1.234565") &&
		   rounded_scan<rounding::nearest_toward_plus_infinity>("-1.2345645", "-1.234564") &&
		   rounded_scan<rounding::nearest_toward_minus_infinity>("-1.2345645", "-1.234565") &&
		   rounded_scan<rounding::nearest_to_even>("1.234564500000000000000000000000000001", "1.234565") &&
		   rounded_scan<rounding::toward_plus_infinity>("1e-10000", "1e-101") &&
		   rounded_scan<rounding::toward_minus_infinity>("-1e-10000", "-1e-101") &&
		   rounded_scan<rounding::toward_zero>("1e99999", "9.999999e+96") &&
		   rounded_scan<rounding::away_from_zero>("0.0000000100000001", "1.000001e-8");
}

bool random_patterns() FAST_IO_DECIMAL_TEST_THROWS
{
	::std::uint_least64_t rng{7654321u};
	auto next = [&]() {
		rng ^= rng << 13u;
		rng ^= rng >> 7u;
		rng ^= rng << 17u;
		return rng;
	};
	auto check = [&]<typename T>() FAST_IO_DECIMAL_TEST_THROWS {
		auto source{details::decimal_from_bits<T>({next(), next()})};
		auto fields{details::decimal_decode(source)};
		if (fields.category != details::decimal_class::finite)
		{
			return true;
		}
		auto spelling{concat_std(mnp::hexfloat(source))};
		auto result{to<T>(::std::string_view{spelling})};
		// Input may be a noncanonical BID zero or contain a redundant DPD
		// declet. Comparing its canonical encoding also checks both quantum
		// and coefficient; numeric comparisons would silently erase cohorts.
		return same_bits(details::decimal_encode<T>(fields), result);
	};
	for (unsigned i{}; i != 12000u; ++i)
	{
		if (!check.template operator()<decimal32_bid>() || !check.template operator()<decimal32_dpd>() ||
			!check.template operator()<decimal64_bid>() || !check.template operator()<decimal64_dpd>() ||
			!check.template operator()<decimal128_bid>() || !check.template operator()<decimal128_dpd>())
		{
			return false;
		}
	}
	return true;
}

} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
	return !(shared_examples<decimal64_bid>() && shared_examples<decimal64_dpd>() &&
			 shared_examples<decimal128_bid>() && shared_examples<decimal128_dpd>() && shared_examples<decimal32>() &&
			 shared_examples<decimal64>() && shared_examples<decimal128>() && public_examples() && random_patterns());
#if defined(__HERBCEPTIONS__)
	}
	catch throws (::std::error)
	{
		return 1;
	}
#endif
}

#undef FAST_IO_DECIMAL_TEST_THROWS
