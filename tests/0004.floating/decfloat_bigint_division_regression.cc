#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <limits>

#include <fast_io_freestanding.h>

namespace
{

using word = ::std::uint_least64_t;
using bigint = ::fast_io::details::scan_decfloat_bigint<8u>;
using quotient_type = ::fast_io::details::scan_decfloat_quotient_type;

constexpr word high_bit{word{1u} << 63u};
constexpr word max_word{(::std::numeric_limits<word>::max)()};

struct division_case
{
	char const *name;
	bigint numerator;
	bigint denominator;
	::std::int_least64_t binary_shift;
	word quotient_low;
	word quotient_high;
	int midpoint;
	bool remainder_nonzero;
	bool quotient_overflow;
};

// The operands are little-endian words in radix B = 2^64.
constexpr division_case cases[]{
	// N = 2D - 1 passes the leading-word check with trial 2 and needs one add-back.
	{"add-back", {{1u, 0u, 0u, 1u}, 4u}, {{1u, 0u, high_bit}, 3u}, 0, 1u, 0u, 1, true, false},
	// This N = 2D - 1 also grows by one word during normalization.
	{"normalized add-back", {{1u, 0u, high_bit}, 3u}, {{1u, 0u, high_bit / 2u}, 3u}, 0, 1u, 0u, 1, true, false},
	// The trial B - 1 needs two corrections. The second correction wraps the trial remainder.
	{"two corrections", {{0u, high_bit, high_bit - 1u}, 3u}, {{max_word, high_bit}, 2u}, 0, max_word - 2u, 0u, -1, true, false},
	// The leading words are equal. Saturating the trial quotient wraps the trial remainder.
	{"equal top with carry", {{0u, high_bit, high_bit}, 3u}, {{max_word, high_bit}, 2u}, 0, max_word, 0u, -1, true, false},
	// Equal leading words with a small second word need one correction after saturation.
	{"equal top without carry", {{0u, 0u, high_bit}, 3u}, {{max_word, high_bit}, 2u}, 0, max_word - 1u, 0u, -1, true, false},
	{"one-word divisor overflow", {{7u, 0u, 3u}, 3u}, {{3u}, 1u}, 0, 2u, 0u, -1, true, true},
	{"one-word divisor with two-word quotient", {{5u, 0u, 1u}, 3u}, {{max_word}, 1u}, 0, 1u, 1u, -1, true, false},
	{"multiword divisor overflow", {{13u, 0u, 5u, high_bit}, 4u}, {{3u, high_bit}, 2u}, 0, 4u, 0u, -1, true, true},
	{"multiword exact midpoint", {{0u, 0u, 3u}, 3u}, {{0u, 0u, 2u}, 3u}, 0, 1u, 0u, 0, true, false},
	{"doubling needs a spare word", {{max_word - 1u, max_word, max_word}, 3u}, {{max_word, max_word, max_word}, 3u}, 0, 0u, 0u, 1, true, false},
	{"longer divisor", {{max_word, max_word}, 2u}, {{0u, 0u, 1u}, 3u}, 0, 0u, 0u, 1, true, false},
	{"63-bit normalization", {{5u, 3u, 1u}, 3u}, {{0u, 1u}, 2u}, 0, 3u, 1u, -1, true, false},
	{"scaled denominator", {{9u, 0u, 3u}, 3u}, {{3u}, 1u}, -1, 1u, high_bit, 0, true, false},
	{"scaled numerator", {{max_word, max_word}, 2u}, {{2u}, 1u}, 1, max_word, max_word, -1, false, false},
	{"zero numerator", {{}, 0u}, {{0u, 0u, 1u}, 3u}, 0, 0u, 0u, -1, false, false},
};

/** @brief Verifies low quotient words, overflow and exact rounding classification for one scaled ratio. */
[[nodiscard]] constexpr bool matches(division_case const &test) noexcept
{
	auto const result{::fast_io::details::scan_decfloat_bigint_div_shifted_to_quotient(
		test.numerator, test.denominator, test.binary_shift)};
	auto quotient{static_cast<quotient_type>(test.quotient_low)};
	bool overflow{test.quotient_overflow};
#if defined(__SIZEOF_INT128__)
	quotient |= static_cast<quotient_type>(test.quotient_high) << 64u;
#else
	overflow |= test.quotient_high != 0u;
#endif
	return result.quotient == quotient && result.quotient_overflow == overflow &&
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

/** @brief Repeats the constant-evaluation assertions using runtime limb loads. */
int main()
{
	for (::std::size_t index{}; index < sizeof(cases) / sizeof(cases[0]); ++index)
	{
		// Load the index at runtime to exercise the target-specific integer divider.
		::std::size_t const volatile runtime_index{index};
		auto const &test{cases[runtime_index]};
		if (!matches(test))
		{
			::std::fprintf(stderr, "decimal bigint division failed for %s\n", test.name);
			return 1;
		}
	}
	return 0;
}
