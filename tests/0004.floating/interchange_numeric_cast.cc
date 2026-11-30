#include <fast_io_unit/binary.h>
#include <fast_io_unit/decimal.h>
#include <fast_io_unit/fp8.h>
#include <bit>
#include <limits>
#include <string_view>
#include <type_traits>

namespace
{
using namespace fast_io;

template <typename D>
constexpr D read_decimal(::std::string_view text)
{
	D result{};
	auto leaf{scan_alias_define(io_alias, result)};
	auto parsed{scan_contiguous_define(io_reserve_type<char, decltype(leaf)>, text.data(), text.data() + text.size(), leaf)};
	if (parsed.code != parse_code::ok || parsed.iter != text.data() + text.size())
	{
		fast_terminate();
	}
	return result;
}

template <typename D>
constexpr bool numeric_integers()
{
	return !::std::is_convertible_v<int, D> && !::std::is_convertible_v<D, int> &&
		   static_cast<int>(D{42}) == 42 && static_cast<int>(D{-42.875}) == -42 &&
		   static_cast<unsigned>(D{-0.25}) == 0u && static_cast<bool>(D{-0.25}) &&
		   !static_cast<bool>(D{-0.0}) && static_cast<bool>(D{true}) && !static_cast<bool>(D{false}) &&
		   static_cast<signed char>(D{-128}) == -128 && static_cast<unsigned char>(D{255}) == 255u;
}
static_assert(numeric_integers<decimal32_bid>() && numeric_integers<decimal64_dpd>() && numeric_integers<decimal128_bid>());
static_assert(static_cast<int>(decimal64_bid::from_bits(42u)) == 0 && static_cast<int>(decimal64_bid{42}) == 42);
static_assert(static_cast<int>(decimal32_bid{16777217u}) == 16777220);
static_assert(static_cast<int>(float8_e4m3fn{42}) == 40 && static_cast<int>(float8_e5m2{42}) == 40);
static_assert(float8_e4m3fn{464}.to_bits() == 126u && float8_e4m3fn{465}.to_bits() == 127u);
static_assert(float8_e5m2{61440u}.to_bits() == 124u && float8_e5m2{-61439}.to_bits() == 251u);
static_assert(static_cast<bool>(float8_e5m2::from_bits(125u)) && !static_cast<bool>(float8_e4m3fn::from_bits(128u)));
static_assert(static_cast<::std::uint_least64_t>(decimal128_dpd{UINT64_MAX}) == UINT64_MAX);
static_assert(static_cast<::std::int_least64_t>(decimal128_bid{INT64_MIN}) == INT64_MIN);

template <typename T>
constexpr bool binary_roundtrips()
{
	auto const x{static_cast<T>(1.25L)};
	auto const negative_zero{-static_cast<T>(0)};
	auto const a{static_cast<decimal64_dpd>(x)};
	auto const b{static_cast<float8_e5m2>(x)};
	return static_cast<T>(a) == x && static_cast<T>(b) == x &&
		   static_cast<decimal32_bid>(b).bits == read_decimal<decimal32_bid>("1.25").bits &&
		   static_cast<float8_e4m3fn>(a).to_bits() == 0x3au &&
		   static_cast<float8_e5m2>(negative_zero).to_bits() == 0x80u &&
		   details::decimal_decode(static_cast<decimal64_dpd>(negative_zero)).negative;
}
static_assert(binary_roundtrips<float>() && binary_roundtrips<double>());

constexpr bool midpoints()
{
	using D = decimal128_dpd;
	// Narrowing these decimal values to binary64 first erases the perturbation
	// from the OFP8 midpoint. Compare the original 34-digit coefficient.
	return float8_e4m3fn{read_decimal<D>("1.062500000000000000000000000000001")}.to_bits() == 0x39u &&
		   float8_e4m3fn{read_decimal<D>("-1.062499999999999999999999999999999")}.to_bits() == 0xb8u &&
		   float8_e5m2{read_decimal<D>("1.125000000000000000000000000000001")}.to_bits() == 0x3du &&
		   float8_e5m2{read_decimal<D>("1.124999999999999999999999999999999")}.to_bits() == 0x3cu &&
		   float8_e4m3fn{read_decimal<D>("0.0009765625")}.to_bits() == 0u &&
		   float8_e5m2{read_decimal<D>("-0.000007629394531250000000000000001")}.to_bits() == 0x81u &&
		   std::bit_cast<unsigned>(static_cast<float>(read_decimal<D>("1.000000059604644775390625000000001"))) == 0x3f800001u;
}
static_assert(midpoints());

static_assert(static_cast<decimal32_bid>(
	read_decimal<decimal64_dpd>("9.999995e-96")).to_bits() == UINT32_C(0x000f4240));
static_assert(static_cast<decimal32_dpd>(
	read_decimal<decimal64_bid>("-9.5e-101")).to_bits() ==
	read_decimal<decimal32_dpd>("-10e-101").to_bits());

constexpr bool nan_formats()
{
	auto const d{decimal32_bid::from_bits(0xfe000001u)};
	auto const raw_copy{static_cast<decimal32_bid>(d)};
	auto const widened{static_cast<decimal64_bid>(d)};
	return raw_copy.bits == d.bits && widened.bits == UINT64_C(0xfc0000003b9aca00) &&
		   static_cast<decimal32_bid>(static_cast<decimal64_dpd>(d)).bits == 0xfc000001u &&
		   static_cast<decimal64_bid>(read_decimal<decimal128_dpd>("-0e-6000")).bits == UINT64_C(0x8000000000000000) &&
		   details::decimal_decode(static_cast<decimal32_bid>(read_decimal<decimal128_dpd>("0e+6000"))).exponent == 90 &&
		   std::bit_cast<unsigned>(static_cast<float>(float8_e5m2::from_bits(0xfdu))) == 0xffe00000u &&
		   std::bit_cast<unsigned>(static_cast<float>(float8_e4m3fn::from_bits(0x7fu))) == 0x7ff00000u &&
		   static_cast<float8_e5m2>(std::bit_cast<double>(UINT64_C(0xfff4000000000001))).to_bits() == 255u &&
		   static_cast<float8_e4m3fn>(-std::numeric_limits<float>::infinity()).to_bits() == 255u &&
		   static_cast<float8_e5m2>(-std::numeric_limits<float>::infinity()).to_bits() == 252u;
}
static_assert(nan_formats());

constexpr bool software_midpoints()
{
	auto const q = [](::std::uint_least64_t high, ::std::uint_least64_t low) constexpr {
		return software_float128::from_bits(binary128_words{low, high});
	};
	// Halfway between the first two half numbers at 1.0 is exactly 1+2^-11.
	// Adjacent quad values coincide in every narrower intermediate format.
	constexpr auto midpoint{UINT64_C(0x3fff002000000000)};
	auto const below{q(midpoint - 1u, UINT64_MAX)}, tie{q(midpoint, 0u)}, above{q(midpoint, 1u)};
	if (software_float16(below).bits != 0x3c00u || software_float16(tie).bits != 0x3c00u ||
		software_float16(above).bits != 0x3c01u || software_float16(q(midpoint | UINT64_C(0x8000000000000000), 1)).bits != 0xbc01u)
	{
		return false;
	}
	auto const odd_tie{q(UINT64_C(0x3fff006000000000), 0)};
	if (software_float16(odd_tie).bits != 0x3c02u)
	{
		return false;
	}
	// Every binary128 subnormal/overflow endpoint below exercises the same
	// two-word implementation on targets lacking an unsigned 128-bit scalar.
	auto const least{q(0u, 1u)}, largest{q(UINT64_C(0x7ffeffffffffffff), UINT64_MAX)};
	auto const minus_zero{q(UINT64_C(0x8000000000000000), 0u)};
	if (software_float16(least).bits != 0 || software_float64(largest).bits != UINT64_C(0x7ff0000000000000) ||
		software_float32(minus_zero).bits != UINT32_C(0x80000000) || static_cast<bool>(minus_zero) ||
		!static_cast<bool>(least))
	{
		return false;
	}
	// Smallest bfloat16 signaling diagnostic to the top binary32 diagnostic bit.
	auto snan{software_bfloat16::from_bits(0xff81u)};
	auto widened{software_float32(snan)};
	if (widened.bits != UINT32_C(0xffc10000) || software_bfloat16(widened).bits != 0xffc1u ||
		software_float32(float8_e5m2::from_bits(0xfdu)).bits != UINT32_C(0xffe00000))
	{
		return false;
	}
	auto const quad_nan{q(UINT64_C(0xffff000000000001), UINT64_C(0x0102030405060708))};
	auto const decimal{decimal128_dpd(quad_nan)};
	auto const quiet_back{details::binary_interchange_words(software_float128(decimal))};
	if (quiet_back.high != UINT64_C(0xffff800000000001) || quiet_back.low != UINT64_C(0x0102030405060708))
	{
		return false;
	}
#if defined(__SIZEOF_FLOAT128__) || defined(__FLOAT128__)
	if (software_float16(static_cast<__float128>(above)).bits != 0x3c01u)
	{
		return false;
	}
#endif
	return true;
}
static_assert(software_midpoints());

template <typename T>
constexpr bool software_casts()
{
	using D = decimal128_dpd;
	auto const x{T{-3.5}}, y{T{D{-3.5}}};
	return static_cast<int>(x) == -3 && static_cast<float>(y) == -3.5f &&
		   static_cast<int>(D{x}) == -3 && static_cast<float>(float8_e4m3fn{x}) == -3.5f &&
		   static_cast<float>(T{float8_e5m2{x}}) == -3.5f &&
		   !::std::is_convertible_v<T, float> && !::std::is_convertible_v<int, T>;
}
static_assert(software_casts<software_float16>() && software_casts<software_bfloat16>() &&
			  software_casts<software_float32>() && software_casts<software_float64>() && software_casts<software_float128>());
static_assert(static_cast<::std::int_least64_t>(software_float128{INT64_MIN}) == INT64_MIN);
static_assert(static_cast<::std::uint_least64_t>(software_float128{UINT64_MAX}) == UINT64_MAX);
static_assert(static_cast<unsigned>(software_float128{-0.5}) == 0u);
#if defined(__SIZEOF_INT128__)
constexpr __uint128_t quad_exact_integer{(static_cast<__uint128_t>(1u) << 112u) + 13u};
static_assert(static_cast<__uint128_t>(software_float128{quad_exact_integer}) == quad_exact_integer);
#endif

// The decimal rational 1 + 2^-113 is the exact midpoint above binary128 1.
// Extend its coefficient to the scanner's full window. A single further
// nonzero digit must break a tie whose guard begins near the opposite end.
bool software_full_decimal_window()
{
	struct digits_type
	{
		unsigned char digits[12001]{};
		::std::size_t size{12001u};
		int exponent{-12000};
	} decimal{};
	constexpr ::std::string_view midpoint{"100000000000000000000000000000000009629649721936179265279889712924636592690508241076940976199693977832794189453125"};
	for (::std::size_t i{}; i != midpoint.size(); ++i)
	{
		decimal.digits[i] = static_cast<unsigned char>(midpoint[i] - '0');
	}
	auto convert = [&]() {
		return details::binary_interchange_words(details::binary_interchange_from_decimal<software_float128>(decimal, false));
	};
	auto const even{convert()};
	decimal.digits[12000] = 1u;
	auto const above{convert()};
	--decimal.digits[midpoint.size() - 1u];
	for (::std::size_t i{midpoint.size()}; i != decimal.size; ++i)
	{
		decimal.digits[i] = 9u;
	}
	auto const below{convert()};
	return even.high == UINT64_C(0x3fff000000000000) && !even.low &&
		   above.high == even.high && above.low == 1u && below.high == even.high && !below.low;
}

template <typename T>
bool native_ibm_cast_endpoints()
{
#if defined(__SIZEOF_INT128__)
	if constexpr (details::fp_floating_point_is_ibm_double_double<T>)
	{
		auto components = [](auto input) {
			return ::std::bit_cast<details::ibm_double_double_storage>(static_cast<T>(input));
		};
		auto sparse{components(read_decimal<decimal128_dpd>("1.000000000000000000000000000000001"))};
		if (sparse.high != 1.0 || sparse.low != 1e-33)
		{
			return false;
		}
		auto const signaling{::std::bit_cast<T>(details::ibm_double_double_storage{
			::std::bit_cast<double>(UINT64_C(0xfff0000000000007)), 0.0})};
		if (static_cast<decimal32_bid>(signaling).to_bits() != UINT32_C(0xfc000007) ||
			static_cast<decimal64_dpd>(signaling).to_bits() != UINT64_C(0xfc00000000000007))
		{
			return false;
		}
		auto const quiet{components(decimal32_bid::from_bits(UINT32_C(0xfe000007)))};
		if (::std::bit_cast<::std::uint_least64_t>(quiet.high) != UINT64_C(0xfff8000000000007) ||
			quiet.low != 0.0)
		{
			return false;
		}
		for (bool negative : {false, true})
		{
			auto sign{static_cast<::std::uint_least64_t>(negative) << 63u};
			auto quad = [&](int exponent, ::std::uint_least64_t tail = 0) {
				return software_float128::from_bits(binary128_words{tail, sign | (static_cast<::std::uint_least64_t>(16383 + exponent) << 48u)});
			};
			auto check = [&](auto input, ::std::uint_least64_t hi, ::std::uint_least64_t lo = 0) {
				auto p{components(input)};
				return ::std::bit_cast<::std::uint_least64_t>(p.high) == (hi | sign) &&
					   (lo ? ::std::bit_cast<::std::uint_least64_t>(p.low) == (lo | sign) : p.low == 0.0);
			};
			// Half the first binary64 subnormal is also the IBM zero boundary.
			// The first quad ulp above it must select the least IBM subnormal.
			if (!check(quad(2000), UINT64_C(0x7ff0000000000000)) ||
				!check(quad(-2000), 0u) || !check(quad(-1075), 0u) || !check(quad(-1075, 1), 1u) ||
				!check(quad(-1074), 1u) || !check(quad(0, 1), UINT64_C(0x3ff0000000000000), UINT64_C(0x38f0000000000000)) ||
				!check(read_decimal<decimal128_dpd>(negative ? "-1e6000" : "1e6000"), UINT64_C(0x7ff0000000000000)) ||
				!check(read_decimal<decimal128_dpd>(negative ? "-1e-6000" : "1e-6000"), 0u))
			{
				return false;
			}
		}
	}
#endif
	return true;
}

bool software_radix_extremes()
{
	using D = decimal128_dpd;
	auto const least{software_float128::from_bits(binary128_words{1u, 0u})};
	auto const largest{software_float128::from_bits(binary128_words{UINT64_MAX, UINT64_C(0x7ffeffffffffffff)})};
	auto const below{read_decimal<D>("3e-4966")}, above{read_decimal<D>("4e-4966")};
	auto half0{details::binary_interchange_words(software_float128(below))};
	auto half1{details::binary_interchange_words(software_float128(above))};
	if (half0.low || half0.high || half1.low != 1u || half1.high)
	{
		return false;
	}
	auto recovered{details::binary_interchange_words(software_float128(D{least}))};
	if (recovered.low != 1u || recovered.high)
	{
		return false;
	}
	auto max_decimal{D{largest}};
	auto infinity{details::binary_interchange_words(software_float128(read_decimal<D>("1e6000")))};
	auto zero{details::binary_interchange_words(software_float128(read_decimal<D>("-1e-6000")))};
	if (!static_cast<bool>(max_decimal) || details::decimal_decode(max_decimal).category != details::decimal_class::finite ||
		infinity.high != UINT64_C(0x7fff000000000000) || infinity.low ||
		zero.high != UINT64_C(0x8000000000000000) || zero.low)
	{
		return false;
	}
	// Decimal128 resolves values immediately on opposite sides of a half midpoint.
	if (software_float16(read_decimal<D>("1.000488281250000000000000000000001")).bits != 0x3c01u ||
		software_float16(read_decimal<D>("1.000488281249999999999999999999999")).bits != 0x3c00u)
	{
		return false;
	}

	return true;
}

bool extremes()
{
	using D = decimal128_dpd;
	for (bool negative : {false, true})
	{
		auto large{read_decimal<D>(negative ? "-1e6000" : "1e6000")};
		auto small{read_decimal<D>(negative ? "-1e-6000" : "1e-6000")};
		auto const sign{static_cast<::std::uint64_t>(negative) << 63u};
		if (std::bit_cast<::std::uint64_t>(static_cast<double>(large)) != (UINT64_C(0x7ff0000000000000) | sign) ||
			std::bit_cast<::std::uint64_t>(static_cast<double>(small)) != sign)
		{
			return false;
		}
#if defined(__FLT16_MANT_DIG__) && !defined(FAST_IO_DETAIL_I386_SOFTWARE_SHORT_FLOAT)
		if (std::bit_cast<::std::uint16_t>(static_cast<_Float16>(large)) != (0x7c00u | (static_cast<unsigned>(negative) << 15u)) ||
			std::bit_cast<::std::uint16_t>(static_cast<_Float16>(small)) != (static_cast<unsigned>(negative) << 15u))
		{
			return false;
		}
#endif
	}
#if defined(__FLT16_MANT_DIG__) && !defined(FAST_IO_DETAIL_I386_SOFTWARE_SHORT_FLOAT)
	if (!binary_roundtrips<_Float16>() ||
		std::bit_cast<::std::uint16_t>(static_cast<_Float16>(read_decimal<D>("65519.99999999999999999999999999999"))) != 0x7bffu ||
		std::bit_cast<::std::uint16_t>(static_cast<_Float16>(read_decimal<D>("65520"))) != 0x7c00u)
	{
		return false;
	}
#endif
	if (std::bit_cast<::std::uint64_t>(static_cast<double>(read_decimal<D>("1.797693134862315807937289714053034e308"))) != UINT64_C(0x7fefffffffffffff) ||
		std::bit_cast<::std::uint64_t>(static_cast<double>(read_decimal<D>("1.797693134862315807937289714053035e308"))) != UINT64_C(0x7ff0000000000000))
	{
		return false;
	}
#if defined(__SIZEOF_INT128__)
	auto const u{static_cast<__uint128_t>(1234567890123456789ULL) * UINT64_C(1000000000000000) + 5u};
	if (static_cast<__uint128_t>(static_cast<decimal128_dpd>(u)) != u)
	{
		return false;
	}
#endif
	if constexpr (::fast_io::details::scan_decfloat_supported_floating_point<long double>)
	{
		if (!binary_roundtrips<long double>())
		{
			return false;
		}
		if constexpr (std::numeric_limits<long double>::digits == 64)
		{
			if (static_cast<long double>(read_decimal<D>("1.000000000000000000054210108624276")) != 0x1.0000000000000002p0L ||
				static_cast<long double>(read_decimal<D>("1.000000000000000000054210108624275")) != 1.L)
			{
				return false;
			}
		}
	}
#if defined(__SIZEOF_FLOAT128__) && defined(__SIZEOF_INT128__)
	if (!binary_roundtrips<__float128>())
	{
		return false;
	}
#endif
#if defined(FAST_IO_HAS_NATIVE_DECIMAL_FLOAT)
	auto const native{static_cast<decimal64>(read_decimal<D>("-1.2500"))};
	if (!details::decimal_decode(static_cast<decimal32_dpd>(native)).negative || static_cast<float8_e4m3fn>(native).to_bits() != 0xbau)
	{
		return false;
	}
#endif
	return true;
}

} // namespace

int main()
{
	return !(extremes() && midpoints() && nan_formats() && software_midpoints() && software_radix_extremes() && native_ibm_cast_endpoints<long double>() && software_full_decimal_window());
}
