#include <cfenv>
#include <string_view>

#ifndef FAST_IO_ENABLE_FLOATING_POINT_ENVIRONMENT
#define FAST_IO_ENABLE_FLOATING_POINT_ENVIRONMENT
#endif
#include <fast_io.h>
#include <fast_io_unit/binary.h>

namespace
{
/** @brief Checks an ordinary shortest decimal with an environment-selected rounding direction. */
template <typename T>
[[nodiscard]] bool matches(T value, ::std::string_view expected)
{
	using rounding = ::fast_io::mnp::floating_rounding;
	char storage[32u]{};
	::fast_io::obuffer_view output{storage, storage + sizeof(storage)};
	::fast_io::io::print(output, ::fast_io::mnp::rounding<rounding::current_environment>(
									 ::fast_io::mnp::fixed(value)));
	return ::std::string_view{storage, output.size()} == expected;
}
} // namespace

int main()
{
#if defined(FAST_IO_HAS_FLOATING_POINT_ENVIRONMENT) && defined(FE_UPWARD) && defined(FE_DOWNWARD)
	auto const before{::std::fegetround()};
	// 1 + 2^-10 and 1 + 2^-7 have different shortest strings under the
	// two directed policies. Both representable inputs are constructed as bits.
	auto const half{::fast_io::software_float16::from_bits(0x3c01u)};
	auto const brain{::fast_io::software_bfloat16::from_bits(0x3f81u)};
	bool const up{::std::fesetround(FE_UPWARD) == 0 &&
				  matches(half, "1.0009") && matches(brain, "1.007")};
	bool const down{::std::fesetround(FE_DOWNWARD) == 0 &&
					matches(half, "1.001") && matches(brain, "1.01")};
	if (::std::fesetround(before) != 0 || !up || !down)
	{
		return 1;
	}
#endif
}
