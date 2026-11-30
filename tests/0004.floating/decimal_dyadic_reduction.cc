/** @file @brief Independently verifies the decimal-to-binary64 exact reduction on each target ABI. */
#include <fast_io_freestanding.h>

#include <bit>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <limits>

namespace
{
using word = std::uint64_t;
constexpr auto maximum{std::numeric_limits<word>::max()};

/** @brief Compare the scanner's speculative result against ordinary unsigned division and exact scaling.
 * @details A finite odd coefficient needs at most 53 bits to fit binary64 exactly. Removing trailing
 * binary zeroes makes this a necessary as well as a sufficient test for the exponent range used here.
 * The conversion and ldexp in the oracle are exact, independently of the active rounding mode.
 */
bool check(word input, int exponent, word power, bool negative)
{
	word coefficient{input};
	bool exact{input != 0 && -27 <= exponent && exponent <= 27};
	if (exact && exponent < 0)
	{
		exact = input % power == 0;
		coefficient = input / power;
	}
	else if (exact)
	{
		exact = input <= maximum / power;
		coefficient = input * power;
	}

	double expected{-42.25};
	if (exact)
	{
		auto const shift{std::countr_zero(coefficient)};
		coefficient >>= shift;
		exact = std::bit_width(coefficient) <= 53;
		if (exact)
		{
			expected = std::ldexp(static_cast<double>(coefficient), exponent + shift);
			if (negative)
			{
				expected = -expected;
			}
		}
	}
	double value{-42.25};
	auto const handled{::fast_io::details::scan_decfloat_try_exact_dyadic(value, negative, input, exponent)};
	if (handled == exact && std::bit_cast<word>(value) == std::bit_cast<word>(expected))
	{
		return true;
	}
	std::fprintf(stderr, "input=%llu exponent=%d negative=%u handled=%u expected=%u\n",
		static_cast<unsigned long long>(input), exponent, unsigned(negative), unsigned(handled), unsigned(exact));
	return false;
}
} // namespace

int main()
{
	word state{0x71312b943df84c79ULL}, power{1};
	for (int scale{}; scale <= 27; ++scale)
	{
		auto const limit{maximum / power};
		for (unsigned iteration{}; iteration != 4096; ++iteration)
		{
			state ^= state << 13;
			state ^= state >> 7;
			state ^= state << 17;
			auto const quotient{state % limit + 1};
			auto const multiple{quotient * power};
			for (auto input : {state, multiple, multiple - 1, multiple + 1, limit, limit + 1, word{1} << 53})
			{
				for (int exponent : {-scale, scale})
				{
					if (!check(input, exponent, power, (iteration & 1u) != 0))
					{
						return 1;
					}
				}
			}
		}
		if (scale < 27)
		{
			power *= 5;
		}
	}
	return !(check(0, 0, 1, false) && check(1, 28, 1, true) && check(1, -28, 1, false));
}
