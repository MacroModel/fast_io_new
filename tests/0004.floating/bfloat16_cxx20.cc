#include <bit>
#include <cstddef>
#include <cstdint>
#include <string_view>

#include <fast_io.h>
#include <fast_io_unit/binary.h>
#include <fast_io_format/format.h>
#include <fast_io_freestanding.h>

namespace
{
template <typename value_type>
bool check_software_alias()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	using namespace ::fast_io;
	if constexpr (::std::same_as<value_type, software_bfloat16>)
	{
		static_assert(!details::binary_io_native_available<value_type>);
		constexpr auto sample{value_type::from_bits(0x3fa0u)};
		constexpr auto negative_zero{value_type::from_bits(0x8000u)};
		static_assert(static_cast<float>(sample) == 1.25f);
		static_assert(static_cast<value_type>(static_cast<decimal64_dpd>(sample)).to_bits() == sample.to_bits());
		static_assert(static_cast<value_type>(static_cast<decimal32_bid>(negative_zero)).to_bits() == 0x8000u);
		static_assert(static_cast<value_type>(2).to_bits() == 0x4000u);
		static_assert(static_cast<value_type>(1.00390625).to_bits() == 0x3f80u);

		char buffer[96]{};
		obuffer_view output{buffer, buffer + sizeof(buffer)};
		::fast_io::print(output, sample, "|", mnp::hexfloat0x(sample));
		if (::std::string_view{buffer, output.size()} != "1.25|0x1.4p+0" ||
			fmt::concat_std<"{:.2f}|{:a}">(sample, sample) != "1.25|0x1.4p+0" ||
			concat_std(mnp::exact_decimal(negative_zero)) != "-0" ||
			to<value_type>("9e-41").to_bits() != 1u)
		{
			return false;
		}

		::std::string_view token{" 1.25 -0x0p+0"};
		ibuffer_view input{token};
		value_type decimal{}, hexadecimal{};
		::fast_io::scan(input, decimal, mnp::hexfloat_get<false, true>(hexadecimal));
		constexpr char midpoint[]{"1.00390625"};
		auto rounded{sample};
		auto field{mnp::rounding_get<mnp::floating_rounding::nearest_to_even>(rounded)};
		auto const tag{io_reserve_type<char, decltype(field)>};
		using state_type = typename decltype(scan_context_type(tag))::type;
		state_type state{};
		for (auto p{midpoint}; p != midpoint + sizeof(midpoint) - 1u; ++p)
		{
			auto const result{scan_context_define(tag, state, p, p + 1u, field)};
			if (result.iter != p + 1u || result.code != parse_code::partial ||
				rounded.to_bits() != sample.to_bits())
			{
				return false;
			}
		}
		return decimal.to_bits() == sample.to_bits() && hexadecimal.to_bits() == 0x8000u &&
			   scan_context_eof_define(tag, state, field) == parse_code::ok && rounded.to_bits() == 0x3f80u;
	}
	return true;
}
} // namespace

int main()
{
#if defined(FAST_IO_FORCE_SOFTWARE_BFLOAT16) || defined(FAST_IO_DETAIL_I386_SOFTWARE_SHORT_FLOAT) || \
	(!defined(FAST_IO_CLANG_HAS_BFLOAT16_TYPE) && !defined(__STDCPP_BFLOAT16_T__) && !defined(__BFLT16_MANT_DIG__))
	static_assert(::std::same_as<::fast_io::bfloat16, ::fast_io::software_bfloat16>);
#endif
	if (!check_software_alias<::fast_io::bfloat16>())
	{
		return 7;
	}
	// GCC exposes the __bf16 type in C++20 before the standard bf16 literal
	// suffix becomes available.  This guard tests precisely that vendor domain;
	// other frontends and targets cannot name the type and therefore have no
	// corresponding compile-time contract to exercise here.
#if defined(__GNUC__) && !defined(__clang__) && defined(__BFLT16_MANT_DIG__) && \
	!defined(FAST_IO_DETAIL_I386_SOFTWARE_SHORT_FLOAT)
	static_assert(::fast_io::details::my_floating_point<__bf16>);
#if !defined(FAST_IO_FORCE_SOFTWARE_BFLOAT16)
	static_assert(::std::same_as<::fast_io::bfloat16, __bf16>);
#endif
	using namespace ::fast_io::mnp;
	__bf16 value{static_cast<__bf16>(0.10009765625f)};
	char buffer[128u];
	auto decimal_manip{fixed<
		::fast_io::manipulators::floating_precision::fractional,
		::fast_io::manipulators::floating_rounding::toward_zero>(value, 1u)};
	auto decimal_end{::fast_io::print_reserve_define(
		::fast_io::io_reserve_type_t<char, decltype(decimal_manip)>{},
		buffer, decimal_manip)};
	if (decimal_end - buffer != 3 || buffer[0] != '0' ||
		buffer[1] != '.' || buffer[2] != '1')
	{
		return 1;
	}

	// Hexadecimal formatting reaches iec559_traits<__bf16>.  A nonempty result
	// proves that the C++20 vendor-type specialization is visible without using
	// the C++23-only literal suffix in the library headers.
	auto hex_manip{hexfloat(value)};
	auto hex_end{::fast_io::print_reserve_define(
		::fast_io::io_reserve_type_t<char, decltype(hex_manip)>{},
		buffer, hex_manip)};
	if (hex_end == buffer)
	{
		return 2;
	}
#endif

	/*
	Clang x86 can rematerialize a nested __bf16 scalar copy through a narrowing
	operation.  For raw bit pattern one, that may produce zero before a lower
	formatter can recover the IEC 60559 fields.  The upper CPO therefore extracts
	integer fields from its owning object.  Without AVX512-BF16 that CPO borrows
	the manipulator; with AVX512-BF16 the owning aggregate uses its ordinary
	by-value ABI and the field extraction occurs from the local copy.  Exercise
	the scalar boundary, not merely the runtime-precision backend.
	*/
#if defined(FAST_IO_CLANG_HAS_BFLOAT16_TYPE) && defined(__clang__) && \
	(defined(__x86_64__) || defined(_M_X64))
	static_assert(sizeof(__bf16) == sizeof(::std::uint_least16_t));
#if !defined(FAST_IO_FORCE_SOFTWARE_BFLOAT16)
	static_assert(::std::same_as<::fast_io::bfloat16, __bf16>);
#endif
	static_assert(
		::fast_io::details::print_floating_requires_object_field_capture<
			__bf16>);
#if defined(__AVX512BF16__)
	static_assert(
		!::fast_io::details::print_floating_decimal_requires_integer_transport<
			__bf16>);
	// Native AVX512BF16 transports __bf16 in an XMM register. The source-level
	// integer proxy is intentionally restricted to the simulated ABI so that
	// public manipulators cannot demote this native calling convention to a GPR.
	static_assert(
		!::fast_io::details::floating_scalar_requires_integer_proxy<__bf16>);
#else
	static_assert(
		::fast_io::details::print_floating_decimal_requires_integer_transport<
			__bf16>);
	static_assert(
		::fast_io::details::floating_scalar_requires_integer_proxy<__bf16>);
#endif
	auto const subnormal{::std::bit_cast<__bf16>(::std::uint_least16_t{1u})};
	constexpr auto scalar_flags{[]() constexpr noexcept {
		auto flags{::fast_io::manipulators::floating_point_default_scalar_flags};
		flags.floating = ::fast_io::manipulators::floating_format::decimal;
		return flags;
	}()};
	using scalar_type =
		::fast_io::manipulators::scalar_manip_t<scalar_flags, __bf16>;
	static_assert(::fast_io::precise_reserve_printable<char, scalar_type>);
	scalar_type scalar{subnormal};
	char ordinary[64u];
	char storage[96u];
	for (auto &element : storage)
	{
		element = static_cast<char>(0x5a);
	}
	constexpr ::std::size_t prefix{16u};
	auto *const precise{storage + prefix};
	auto const size{::fast_io::print_reserve_precise_size(
		::fast_io::io_reserve_type_t<char, scalar_type>{}, scalar)};
	auto const ordinary_end{::fast_io::print_reserve_define(
		::fast_io::io_reserve_type_t<char, scalar_type>{}, ordinary, scalar)};
	auto const precise_end{::fast_io::print_reserve_precise_define(
		::fast_io::io_reserve_type_t<char, scalar_type>{}, precise, size, scalar)};
	if (ordinary_end != ordinary + size || precise_end != precise + size ||
		!size || ordinary[0] == '0')
	{
		return 3;
	}
	for (::std::size_t index{}; index != size; ++index)
	{
		if (ordinary[index] != precise[index])
		{
			return 4;
		}
	}
	for (::std::size_t index{}; index != prefix; ++index)
	{
		if (storage[index] != static_cast<char>(0x5a))
		{
			return 5;
		}
	}
	for (auto index{prefix + size}; index != sizeof(storage); ++index)
	{
		if (storage[index] != static_cast<char>(0x5a))
		{
			return 6;
		}
	}
#endif
}
