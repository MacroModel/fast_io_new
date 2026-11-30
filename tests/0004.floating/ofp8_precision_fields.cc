#include <fast_io.h>
#include <fast_io_unit/fp8.h>

#include <string_view>

namespace
{
/** @brief Checks the exact field length and spelling through the public print operation. */
template <typename char_type, typename field_type>
[[nodiscard]] bool matches(field_type field, ::std::basic_string_view<char_type> expected)
{
	char_type storage[64u]{};
	::fast_io::basic_obuffer_view<char_type> output{storage, storage + sizeof(storage) / sizeof(char_type)};
	::fast_io::io::print(output, field);
	return ::std::basic_string_view<char_type>{storage, output.size()} == expected;
}
} // namespace

int main()
{
	using namespace ::fast_io::mnp;
	using ::fast_io::float8_e4m3fn;
	using ::fast_io::float8_e5m2;
	constexpr auto half{float8_e4m3fn::from_bits(0x39u)};
	constexpr auto tiny{float8_e5m2::from_bits(0x01u)};
	constexpr auto negative_zero{float8_e5m2::from_bits(0x80u)};
	constexpr auto fraction{floating_precision::fractional_preserve_trailing_zero};
	return matches(exact_decimal(fixed(tiny)), ::std::string_view{"0.0000152587890625"}) &&
			   matches(fixed<fraction>(tiny, 20u), ::std::u16string_view{u"0.00001525878906250000"}) &&
			   matches(rounding<floating_rounding::nearest_to_even>(fixed<fraction>(half, 2u)),
				   ::std::string_view{"1.12"}) &&
			   matches(rounding<floating_rounding::nearest_to_odd>(fixed<fraction>(half, 2u)),
				   ::std::string_view{"1.13"}) &&
			   matches(precision_range(fixed(half), 7u, 9u), ::std::string_view{"1.125000"}) &&
			   matches(fixed<fraction>(negative_zero, 3u), ::std::string_view{"-0.000"}) ? 0 : 1;
}
