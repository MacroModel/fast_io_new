#include <bit>
#include <cstddef>
#include <limits>
#include <string_view>

#include <fast_io.h>
#include <fast_io_unit/binary.h>

namespace
{

/** @brief Checks the 512-place spelling and the exact-capacity destination. */
template <typename Float>
[[nodiscard]] bool check_scientific(Float value, ::std::string_view expected)
{
	using precision = ::fast_io::mnp::floating_precision;
	char output[600u];
	output[expected.size()] = '#';
	if constexpr (requires {
		::fast_io::to_chars(output, output + expected.size(), value, ::fast_io::chars_format::scientific, 512);
	})
	{
		auto const result{::fast_io::to_chars(output, output + expected.size(), value,
			::fast_io::chars_format::scientific, 512)};
		if (result.ec != ::fast_io::charconv_errc{} || result.ptr != output + expected.size() ||
			output[expected.size()] != '#' || ::std::string_view{output, expected.size()} != expected)
		{
			return false;
		}
	}
	::fast_io::obuffer_view destination{output, output + expected.size()};
	::fast_io::io::print(destination,
		::fast_io::mnp::scientific<precision::fractional_preserve_trailing_zero>(value, 512u));
	return destination.size() == expected.size() && output[expected.size()] == '#' &&
	       ::std::string_view{output, expected.size()} == expected;
}

/** @brief Checks ties and both integer writers for bounded fixed precision. */
template <typename Float>
[[nodiscard]] bool check_fixed(Float value)
{
	using precision = ::fast_io::mnp::floating_precision;
	using rounding = ::fast_io::mnp::floating_rounding;
	auto expect = []<rounding rule>(Float operand, unsigned digits, ::std::string_view expected) {
		char output[32u];
		output[expected.size()] = '#';
		::fast_io::obuffer_view destination{output, output + expected.size()};
		::fast_io::io::print(destination,
			::fast_io::mnp::fixed<precision::fractional_preserve_trailing_zero, rule>(operand, digits));
		return destination.size() == expected.size() && output[expected.size()] == '#' &&
		       ::std::string_view{output, expected.size()} == expected;
	};
	// The bounded digit writer accepts up to sixteen coefficient digits.
	// Check the exact-fit destination on both sides of this dispatch.
	return expect.template operator()<rounding::nearest_to_even>(value, 1u, "10.2") &&
		   expect.template operator()<rounding::nearest_to_odd>(value, 1u, "10.3") &&
		   expect.template operator()<rounding::toward_zero>(value, 1u, "10.2") &&
		   expect.template operator()<rounding::away_from_zero>(value, 1u, "10.3") &&
		   expect.template operator()<rounding::nearest_to_even>(
			   Float{9'999'999.125}, 9u, "9999999.125000000") &&
		   expect.template operator()<rounding::nearest_to_even>(
			   Float{10'000'001.125}, 9u, "10000001.125000000") &&
		   expect.template operator()<rounding::nearest_to_even>(
			   Float{999'999'999.125}, 9u, "999999999.125000000");
}

} // namespace

int main()
{
#if defined(__SIZEOF_INT128__) && defined(__LDBL_MANT_DIG__) && __LDBL_MANT_DIG__ == 64
	// 2^-16445, rounded independently from the integer 5^16445.
	if (!check_scientific(__builtin_ldexpl(1.0L, -16445),
		"3.64519953188247460252840593361941981639905081569356334372098048702837168863"
		"3397736809560708625827205197247347347203531101966985632622032169973508075589"
		"8090054838225811779316785692252638056335597566215625659834107289403197935535"
		"2726859124079995417281101551853838304605476871542244929530585971826821426262"
		"2067532355460844068079259753739688226338971902813354664211957293812000216762"
		"6722920322774336390308456055297955188552992122553211711634876291384629300355"
		"1385275016031328457858734656685808334905312370519398870398e-4951") || !check_fixed(10.25L))
	{
		return 1;
	}
#endif
	// 2^-16494, rounded independently from the integer 5^16494.
	constexpr ::std::string_view binary128_reference{
		"6.47517511943802511092443895822764655249956933803468100968988438919703954012"
		"4119371017671491276649940255878141476848119676587219886382542046685110071972"
		"6179830427927107513349344167346256384717402394485265055539903914555562521711"
		"4806807082203468825698247627282878910302835733756134803106238656459263982622"
		"6991907907867663262065711211583064657196068308332845234453069760526489447660"
		"9645793137514034026318043500399488700752556487133680661178794031557667133034"
		"6743493706240941168521513760733313942284383505166898356717e-4966"};
	using software = ::fast_io::software_float128;
	if (!check_scientific(software::from_bits(::fast_io::binary128_words{1u, 0u}), binary128_reference) ||
		!check_fixed(software{10.25}))
	{
		return 1;
	}
#if defined(__SIZEOF_INT128__)
	if constexpr (::std::numeric_limits<long double>::digits == 113)
	{
		if (!check_scientific((::std::numeric_limits<long double>::denorm_min)(), binary128_reference) ||
			!check_fixed(10.25L))
		{
			return 1;
		}
	}
#endif
#if defined(__SIZEOF_FLOAT128__) && defined(__SIZEOF_INT128__)
	if (!check_scientific(::std::bit_cast<__float128>(static_cast<__uint128_t>(1u)), binary128_reference) ||
		!check_fixed(static_cast<__float128>(10.25)))
	{
		return 1;
	}
#endif
	return 0;
}
