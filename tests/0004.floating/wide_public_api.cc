#include <array>
#include <bit>
#include <cstddef>
#include <cstdint>
#include <string_view>

#include <fast_io_format/format.h>

namespace
{

#if !defined(__SIZEOF_INT128__)
static_assert(
	!::fast_io::details::print_floating_decimal_exact_supported<long double>);
#endif

template <::std::size_t extent>
[[nodiscard]] bool equals(
	::fast_io::basic_obuffer_view<char> const &output,
	char const (&expected)[extent]) noexcept
{
	return output.size() == extent - 1u &&
		   ::std::string_view{output.data(), output.size()} ==
			   ::std::string_view{expected, extent - 1u};
}

template <typename flt>
[[nodiscard]] bool check_public_endpoints() noexcept
{
	constexpr flt value{static_cast<flt>(1.25L)};
	constexpr char raw_expected[]{"1.25|1.4p+0"};
	constexpr char format_expected[]{"1.25|0x1.4p+0"};
	char storage[128u]{};

	::fast_io::basic_obuffer_view<char> raw_output{
		storage, storage + sizeof(storage)};
	::fast_io::print(
		raw_output, value, "|", ::fast_io::mnp::hexfloat(value));
	if (!equals(raw_output, raw_expected) ||
		::fast_io::concat_std(
			value, "|", ::fast_io::mnp::hexfloat(value)) != raw_expected)
	{
		return false;
	}

	::fast_io::basic_obuffer_view<char> brace_output{
		storage, storage + sizeof(storage)};
	::fast_io::fmt::print<"{}|{:a}">(
		brace_output, value, value);
	if (!equals(brace_output, format_expected) ||
		::fast_io::fmt::concat_std<"{}|{:a}">(
			value, value) != format_expected)
	{
		return false;
	}

	/*
	The C printf grammar has no binary128 length modifier.  Its `L` conversion
	is deliberately a cast to long double, just as an ellipsis-based C call
	expects.  This endpoint check therefore proves the printf compatibility
	bridge for a value exactly representable in both domains; native binary128
	preservation is covered by the raw and brace calls above.
	*/
	::fast_io::basic_obuffer_view<char> printf_output{
		storage, storage + sizeof(storage)};
	::fast_io::fmt::printf<"%Lg|%La">(
		printf_output, value, value);
	return equals(printf_output, format_expected) &&
		   ::fast_io::fmt::concatf_std<"%Lg|%La">(
			   value, value) == format_expected;
}

template <typename flt>
[[nodiscard]] bool check_binary80_impl() noexcept
{
	if constexpr (::fast_io::details::
					  print_floating_decimal_exact_supported<flt>)
	{
		return check_public_endpoints<flt>();
	}
	return true;
}

[[nodiscard]] bool check_binary80() noexcept
{
	return check_binary80_impl<long double>();
}

[[nodiscard]] bool check_binary128() noexcept
{
#if defined(__SIZEOF_FLOAT128__) && __SIZEOF_FLOAT128__ == 16 && \
	defined(__SIZEOF_INT128__) && __SIZEOF_INT128__ == 16 &&     \
	(!defined(__FLT128_MANT_DIG__) || __FLT128_MANT_DIG__ == 113)
	return check_public_endpoints<__float128>();
#else
	return true;
#endif
}

template <typename flt>
[[nodiscard]] bool check_sparse_double_double() noexcept
{
	if constexpr (::fast_io::details::fp_floating_point_is_ibm_double_double<flt>)
	{
		constexpr char expected[]{
			"1.0000000000000000000000000000000000000000000000000000000000006"
			"2230152778611417071440640537801242405902521687211671331011166147"
			"89698834035383441183944823125713616956966589555122482124716043472"
			"2900390625"};
		volatile flt adjustment{static_cast<flt>(0x1p-200)};
		auto const source{static_cast<flt>(1) + adjustment};
		char storage[sizeof(expected) - 1u]{};
		::fast_io::basic_obuffer_view<char> output{storage, storage + sizeof(storage)};
		using words = ::std::array<::std::uint64_t, 2>;
		auto const source_bits{::std::bit_cast<words>(source)};
		::fast_io::print(output, source);
		::fast_io::basic_ibuffer_view<char> shortest_input{output.begin(), output.end()};
		flt shortest_parsed{};
		::fast_io::scan(shortest_input, shortest_parsed);
		if (shortest_input.curr_ptr != shortest_input.end_ptr ||
			::std::bit_cast<words>(shortest_parsed) != source_bits)
		{
			return false;
		}
		output.clear();
		::fast_io::print(output, ::fast_io::mnp::exact_decimal(source));
		if (!equals(output, expected))
		{
			return false;
		}
		::fast_io::basic_ibuffer_view<char> input{expected, expected + sizeof(expected) - 1u};
		flt parsed{};
		::fast_io::scan(input, parsed);
		constexpr char hex_expected[]{
			"1.00000000000000000000000000000000000000000000000001p+0"};
		char hex_storage[sizeof(hex_expected) - 1u]{};
		::fast_io::basic_obuffer_view<char> hex_output{hex_storage, hex_storage + sizeof(hex_storage)};
		::fast_io::print(hex_output, ::fast_io::mnp::hexfloat(source));
		::fast_io::basic_ibuffer_view<char> hex_input{hex_output.begin(), hex_output.end()};
		flt hex_parsed{};
		::fast_io::scan(hex_input, ::fast_io::mnp::hexfloat_get(hex_parsed));
		constexpr char inexact[]{"1.000000000000000000000000000000001"};
		::fast_io::basic_ibuffer_view<char> inexact_input{inexact, inexact + sizeof(inexact) - 1u};
		flt rounded{};
		::fast_io::scan(inexact_input, rounded);
		words const rounded_bits{::std::bit_cast<::std::uint64_t>(1.0), ::std::bit_cast<::std::uint64_t>(1e-33)};
		return input.curr_ptr == input.end_ptr &&
			   ::std::bit_cast<words>(parsed) == source_bits &&
			   equals(hex_output, hex_expected) && hex_input.curr_ptr == hex_input.end_ptr &&
			   ::std::bit_cast<words>(hex_parsed) == source_bits &&
			   inexact_input.curr_ptr == inexact_input.end_ptr &&
			   ::std::bit_cast<words>(rounded) == rounded_bits &&
			   ::fast_io::fmt::concat_std<"{:.33e}">(source) ==
				   "1.000000000000000000000000000000000e+00" &&
			   ::fast_io::concat_std(::fast_io::mnp::precision_range(
				   ::fast_io::mnp::scientific(source), 3u, 5u)) == "1e+00";
	}
	else
	{
		return true;
	}
}

} // namespace

int main()
{
	return !(check_binary80() && check_binary128() && check_sparse_double_double<long double>());
}
