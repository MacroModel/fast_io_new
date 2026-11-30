#include <fast_io_unit/binary.h>

#include <cfenv>
#include <cstdint>

#if defined(__clang__) && !defined(__FAST_MATH__)
#pragma STDC FENV_ACCESS ON
#endif

#if defined(FE_TONEAREST) && defined(FE_DOWNWARD) && defined(FE_UPWARD) && defined(FE_TOWARDZERO) && \
	defined(FE_DIVBYZERO) && defined(FE_INVALID)

namespace
{
using ::fast_io::binary128_words;
using ::fast_io::software_float16;
using ::fast_io::software_float32;
using ::fast_io::software_float128;

struct narrowing_case
{
	::std::uint_least32_t single;
	binary128_words quad;
	unsigned half;
};

constexpr narrowing_case narrowing_cases[]{
	{0x00000000u, {0u, 0u}, 0x0000u},
	{0x00000001u, {1u, 0u}, 0x0000u},
	// The zero/subnormal midpoint and its immediate successors.
	{0x33000000u, {0u, UINT64_C(0x3fe6000000000000)}, 0x0000u},
	{0x33000001u, {1u, UINT64_C(0x3fe6000000000000)}, 0x0001u},
	// The subnormal/normal midpoint rounds to the even normal.
	{0x387fdfffu, {UINT64_MAX, UINT64_C(0x3ff0ffbfffffffff)}, 0x03ffu},
	{0x387fe000u, {0u, UINT64_C(0x3ff0ffc000000000)}, 0x0400u},
	{0x3f800fffu, {UINT64_MAX, UINT64_C(0x3fff001fffffffff)}, 0x3c00u},
	{0x3f801000u, {0u, UINT64_C(0x3fff002000000000)}, 0x3c00u},
	{0x3f801001u, {1u, UINT64_C(0x3fff002000000000)}, 0x3c01u},
	{0x3f803000u, {0u, UINT64_C(0x3fff006000000000)}, 0x3c02u},
	{0x477fefffu, {UINT64_MAX, UINT64_C(0x400effdfffffffff)}, 0x7bffu},
	{0x477ff000u, {0u, UINT64_C(0x400effe000000000)}, 0x7c00u},
	{0x7f800000u, {0u, UINT64_C(0x7fff000000000000)}, 0x7c00u},
	// The diagnostic is lost entirely in the first sNaN and retained in the second.
	{0x7f800001u, {1u, UINT64_C(0x7fff000000000000)}, 0x7e00u},
	{0x7fa51000u, {UINT64_MAX, UINT64_C(0x7fff4a0000000000)}, 0x7f28u},
	{0x7fe51000u, {UINT64_MAX, UINT64_C(0x7fffca0000000000)}, 0x7f28u},
};

template <typename UInt, typename Convert>
bool check_cast(int rounding, int flags, UInt expected, Convert convert)
{
	if (::std::feclearexcept(FE_ALL_EXCEPT) || (flags && ::std::feraiseexcept(flags)))
	{
		return false;
	}
	auto const result{convert()};
	return ::std::fetestexcept(FE_ALL_EXCEPT) == flags && ::std::fegetround() == rounding && result == expected;
}

bool check_sign(int rounding, int flags, bool negative)
{
	auto const single_sign{static_cast<::std::uint_least32_t>(negative) << 31u};
	auto const quad_sign{static_cast<::std::uint_least64_t>(negative) << 63u};
	auto const half_sign{static_cast<unsigned>(negative) << 15u};
	for (auto const &c : narrowing_cases)
	{
		// Read the integer fields at runtime inside the floating environment under test.
		volatile auto single{c.single | single_sign};
		volatile auto quad_high{c.quad.high | quad_sign};
		volatile auto quad_low{c.quad.low};
		auto const expected{static_cast<::std::uint_least16_t>(c.half | half_sign)};
		if (!check_cast(rounding, flags, expected, [&] {
				return static_cast<software_float16>(software_float32::from_bits(single)).to_bits();
			}) ||
			!check_cast(rounding, flags, expected, [&] {
				return static_cast<software_float16>(software_float128::from_bits({quad_low, quad_high})).to_bits();
			}))
		{
			return false;
		}
	}
	auto const signaling{static_cast<::std::uint_least16_t>(0x7d23u | half_sign)};
	volatile auto half{signaling};
	return check_cast(rounding, flags, signaling, [&] {
			   auto const source{software_float16::from_bits(half)};
			   return static_cast<software_float16>(source).to_bits();
		   }) &&
		   check_cast(rounding, flags, 0x7fe46000u | single_sign, [&] {
			   return static_cast<software_float32>(software_float16::from_bits(half)).to_bits();
		   });
}

bool check_environment()
{
	constexpr int rounding_modes[]{FE_TONEAREST, FE_DOWNWARD, FE_UPWARD, FE_TOWARDZERO};
	constexpr int initial_flags[]{0, FE_DIVBYZERO};
	for (int rounding : rounding_modes)
	{
		if (::std::fesetround(rounding))
		{
			return false;
		}
		for (int flags : initial_flags)
		{
			if (!check_sign(rounding, flags, false) || !check_sign(rounding, flags, true))
			{
				return false;
			}
		}
	}
	return true;
}
} // namespace

int main()
{
	::std::fenv_t original{};
	if (::std::fegetenv(&original))
	{
		return 1;
	}
	auto const passed{check_environment()};
	return ::std::fesetenv(&original) || !passed;
}
#else
int main() {}
#endif
