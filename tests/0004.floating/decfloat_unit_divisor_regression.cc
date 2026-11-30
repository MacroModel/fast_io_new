#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <limits>

#include <fast_io_freestanding.h>

namespace
{

using word = ::std::uint_least64_t;
using bigint = ::fast_io::details::scan_decfloat_bigint<4u>;
using quotient_type = ::fast_io::details::scan_decfloat_quotient_type;
using shift_type = ::std::int_least64_t;

constexpr word high_bit{word{1u} << 63u};
constexpr bigint unit{{1u}, 1u};
constexpr bigint three_words{{UINT64_C(0xfedcba9876543211), UINT64_C(0x8123456789abcdef), 3u}, 3u};
constexpr shift_type min_shift{(::std::numeric_limits<shift_type>::min)()};
constexpr shift_type max_shift{(::std::numeric_limits<shift_type>::max)()};
constexpr shift_type beyond_32_bits{shift_type{1u} << 32u};

struct division_case
{
	bigint numerator;
	shift_type shift;
	word quotient_low;
	word quotient_high;
	int midpoint;
	bool remainder_nonzero;
	bool quotient_overflow{};
};

constexpr division_case cases[]{
	// Left shifts up to and beyond the quotient carrier's width.
	{unit, 63, high_bit, 0u, -1, false},
	{unit, 64, 0u, 1u, -1, false},
	{unit, 127, 0u, high_bit, -1, false},
	{unit, 128, 0u, 0u, -1, false, true},
	{{{high_bit + 1u, 2u}, 2u}, 1, 2u, 5u, -1, false},
	// Right shifts around each word boundary exercise aligned and unaligned windows.
	{three_words, -63, UINT64_C(0x02468acf13579bdf), 7u, 1, true},
	{three_words, -64, UINT64_C(0x8123456789abcdef), 3u, 1, true},
	{three_words, -65, UINT64_C(0xc091a2b3c4d5e6f7), 1u, 1, true},
	{three_words, -127, 7u, 0u, -1, true},
	{three_words, -128, 3u, 0u, 1, true},
	{three_words, -129, 1u, 0u, 1, true},
	// On a 64-bit carrier, this unaligned extraction takes bits from two source words.
	{{{UINT64_C(0xfedcba9876543211), UINT64_C(0x8123456789abcdef), 1u}, 3u}, -65, UINT64_C(0xc091a2b3c4d5e6f7), 0u, 1, true},
	// Even when the quotient is zero or overflows, compare the discarded bits with half.
	{{{0u, high_bit}, 2u}, -128, 0u, 0u, 0, true},
	{{{1u, high_bit}, 2u}, -128, 0u, 0u, 1, true},
	{{{0u, 1u}, 2u}, -64, 1u, 0u, -1, false},
	{{{1u, high_bit, 1u, 1u}, 4u}, -64, 0u, 0u, -1, true, true},
	{{{high_bit, 0u, 0u, 1u}, 4u}, -64, 0u, 0u, 0, true, true},
	{unit, min_shift, 0u, 0u, -1, true},
	{unit, max_shift, 0u, 0u, -1, false, true},
	{unit, -beyond_32_bits, 0u, 0u, -1, true},
	{unit, beyond_32_bits, 0u, 0u, -1, false, true},
	{{}, min_shift, 0u, 0u, -1, false},
	{{}, max_shift, 0u, 0u, -1, false},
};

/** @brief Verifies the exact quotient window and the classification of its discarded bits. */
[[nodiscard]] constexpr bool matches(division_case const &test) noexcept
{
	auto const result{::fast_io::details::scan_decfloat_bigint_div_shifted_to_quotient(test.numerator, unit, test.shift)};
	auto quotient{static_cast<quotient_type>(test.quotient_low)};
	bool overflow{test.quotient_overflow};
#if defined(__SIZEOF_INT128__)
	quotient |= static_cast<quotient_type>(test.quotient_high) << 64u;
#else
	overflow |= test.quotient_high != 0u;
#endif
	return result.quotient == (overflow ? 0u : quotient) && result.quotient_overflow == overflow &&
		   result.twice_remainder_compare == test.midpoint && result.remainder_nonzero == test.remainder_nonzero;
}

static_assert([] {
	for (auto const &test : cases)
	{
		if (!matches(test))
		{
			return false;
		}
	}
	return true;
}());

} // namespace

/** @brief Exercises the word loads and shifts with runtime input. */
int main()
{
	for (::std::size_t index{}; index < sizeof(cases) / sizeof(cases[0]); ++index)
	{
		::std::size_t const volatile runtime_index{index};
		if (!matches(cases[runtime_index]))
		{
			::std::fprintf(stderr, "decimal unit division failed for case %zu\n", index);
			return 1;
		}
	}
	return 0;
}
