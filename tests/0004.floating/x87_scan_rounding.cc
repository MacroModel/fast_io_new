#include <fast_io_freestanding.h>

#include <cstdint>
#include <string_view>

namespace
{

using ::fast_io::parse_code;
using rounding = ::fast_io::mnp::floating_rounding;

struct fields
{
	::std::uint_least64_t fraction;
	::std::uint_least32_t exponent;
	bool negative{};

	constexpr bool operator==(fields const &) const noexcept = default;
};

struct sample
{
	::std::string_view text;
	fields expected;
	parse_code code{parse_code::ok};
};

inline constexpr fields sentinel{UINT64_C(0x6000000000000000), 0x4001u};
inline constexpr fields one{0u, 0x3fffu};
inline constexpr fields one_plus_ulp{1u, 0x3fffu};
inline constexpr fields two{0u, 0x4000u};
inline constexpr fields min_subnormal{1u, 0u};
inline constexpr fields min_normal{0u, 1u};

inline constexpr sample hex_cases[]{
	sample{"0x1.0000000000000001p0", one},
	sample{"0x1.00000000000000010000000000000001p0", one_plus_ulp},
	sample{"0x80000000000000008p-67", one},
	sample{"0x80000000000000009p-67", one_plus_ulp},
	sample{"0x1.ffffffffffffffffp0", two},
	sample{"0x1.ffffffffffffffffp16383", sentinel, parse_code::overflow},
	sample{"0x1p-16445", min_subnormal},
	sample{"0x1p-16446", sentinel, parse_code::overflow},
	sample{"0x1.0000000000000001p-16446", min_subnormal},
	sample{"0x0.ffffffffffffffffp-16382", min_normal},
};

inline constexpr sample resident_dyadics[]{
	sample{"-9765625e-10;", {0u, 0x3ff5u, true}},
	sample{"7450580596923828125e-27;", {0u, 0x3fe4u}},
};

template <typename T, bool hex, rounding mode = rounding::nearest_to_even>
[[nodiscard]] bool check(sample row) noexcept
{
	auto const get_fields{[](T value) {
		auto const raw{::fast_io::details::get_punned_result(value)};
		return fields{raw.mantissa, raw.exponent, raw.sign};
	}};
	T value{7};
	auto scanner{[&] {
		if constexpr (hex)
		{
			return ::fast_io::mnp::hexfloat_get<mode, false, true>(value);
		}
		else
		{
			return ::fast_io::mnp::rounding_get<mode>(value);
		}
	}()};
	auto const first{row.text.data()};
	auto const last{first + row.text.size()};
	auto const contiguous{::fast_io::parse_by_scan(first, last, scanner)};
	if (contiguous.iter != last || contiguous.code != row.code || get_fields(value) != row.expected)
	{
		return false;
	}

	value = 7;
	auto const tag{::fast_io::io_reserve_type<char, decltype(scanner)>};
	typename decltype(scan_context_type(tag))::type state{};
	for (auto next{first}; next != last; ++next)
	{
		auto const step{scan_context_define(tag, state, next, next + 1, scanner)};
		if (step.iter != next + 1 || step.code != parse_code::partial || get_fields(value) != sentinel)
		{
			return false;
		}
	}
	return scan_context_eof_define(tag, state, scanner) == row.code && get_fields(value) == row.expected;
}

/** @brief Check a negative decimal exponent whose power of five divides the coefficient exactly.
 * @details Every proper prefix ends at a potential refill, so it must preserve the cursor and
 * destination. The final semicolon proves the boundary. The two coefficients exercise 5^10
 * and 5^27, including the largest power of five representable in an unsigned 64-bit word. */
template <typename T>
[[nodiscard]] bool check_resident_dyadics() noexcept
{
	for (auto row : resident_dyadics)
	{
		T value{7};
		auto scanner{::fast_io::mnp::rounding_get<rounding::nearest_to_even>(value)};
		auto const tag{::fast_io::io_reserve_type<char, decltype(scanner)>};
		auto const first{row.text.data()};
		auto const end{first + row.text.size()};
		for (auto last{first}; last != end; ++last)
		{
			auto const step{scan_context_current_chunk_define(tag, first, last, scanner)};
			if (step.code != parse_code::partial || step.iter != first || value != 7)
			{
				return false;
			}
		}
		auto const result{scan_context_current_chunk_define(tag, first, end, scanner)};
		// A provider may delegate a complete field to the regular context scanner.
		if (result.code == parse_code::partial)
		{
			if (result.iter != first || value != 7)
			{
				return false;
			}
			typename decltype(scan_context_type(tag))::type state{};
			auto const done{scan_context_define(tag, state, first, end, scanner)};
			if (done.code != parse_code::ok || done.iter != end - 1)
			{
				return false;
			}
		}
		else if (result.code != parse_code::ok || result.iter != end - 1)
		{
			return false;
		}
		auto const bits{::fast_io::details::get_punned_result(value)};
		if (fields{bits.mantissa, bits.exponent, bits.sign} != row.expected)
		{
			return false;
		}
	}
	return true;
}

template <typename T>
[[nodiscard]] bool check_x87() noexcept
{
	if constexpr (::fast_io::details::scan_decfloat_layout_supported_impl<T>::x87_binary80)
	{
		for (auto row : hex_cases)
		{
			if (!check<T, true>(row))
			{
				return false;
			}
		}
		return check_resident_dyadics<T>() &&
			   check<T, true, rounding::nearest_to_odd>({"0x1.0000000000000001p0", one_plus_ulp}) &&
			   check<T, true, rounding::toward_plus_infinity>({"0x1p-18000", min_subnormal}) &&
			   check<T, false>({".1234567890123456789012345678901234567", {UINT64_C(0x7cd6e9ba37b2f8e2), 0x3ffbu}}) &&
			   check<T, false>({"-9999999999999999999.00000000000000000003", {UINT64_C(0x0ac7230489e7ffff), 0x403eu, true}}) &&
			   check<T, false>({".35540111360722144515403479397e000010", {UINT64_C(0x53d5e800127ca574), 0x401eu}}) &&
			   check<T, false>({"1.99999999999999999999999999999999999", two}) &&
			   check<T, false>({"1.0000000000000000000542101086242752217003726400434970855712890625", one}) &&
			   check<T, false, rounding::nearest_to_odd>({"1.0000000000000000000542101086242752217003726400434970855712890625", one_plus_ulp});
	}
	return true;
}

} // namespace

int main()
{
	return !check_x87<long double>();
}
