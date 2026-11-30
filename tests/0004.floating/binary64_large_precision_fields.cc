#include <bit>
#include <cstdint>
#include <limits>
#include <string_view>

#include <fast_io.h>

namespace
{
/** @brief Checks the cached shift for the least positive binary64 at translation time. */
constexpr auto least_subnormal{
	::fast_io::details::da::compute_binary64_subnormal_scientific_precision<16u>(1u)};
static_assert(least_subnormal.success && least_subnormal.significand == UINT64_C(4940656458412465) &&
	least_subnormal.exponent == -324);

struct decimal_reference
{
	unsigned char digits[769u]{};
	::std::size_t length{};
	int exponent{};
};

/**
 * @brief Expands a nonzero binary64 magnitude with a nonpositive binary exponent.
 * @details For x = n * 2^-k the integer coefficient is n * 5^k and the decimal
 *          scale is 10^-k. The test constructs this coefficient in radix ten,
 *          independently of the library's caches and the target C formatter.
 */
[[nodiscard]] decimal_reference make_reference(::std::uint_least64_t bits)
{
	constexpr auto implicit{UINT64_C(1) << 52u};
	auto const raw_exponent{static_cast<int>((bits >> 52u) & 2047u)};
	auto const k{1075 - (raw_exponent ? raw_exponent : 1)};
	auto coefficient{(bits & (implicit - 1u)) | (raw_exponent ? implicit : 0u)};
	decimal_reference result{};
	for (; coefficient; coefficient /= 10u)
	{
		result.digits[result.length++] = static_cast<unsigned char>(coefficient % 10u);
	}
	for (int power{}; power != k; ++power)
	{
		unsigned carry{};
		for (::std::size_t index{}; index != result.length; ++index)
		{
			auto const product{result.digits[index] * 5u + carry};
			result.digits[index] = static_cast<unsigned char>(product % 10u);
			carry = product / 10u;
		}
		if (carry)
		{
			result.digits[result.length++] = static_cast<unsigned char>(carry);
		}
	}
	result.exponent = static_cast<int>(result.length) - k - 1;
	return result;
}

/** @brief Writes the nearest-even scientific spelling from the exact decimal coefficient. */
[[nodiscard]] ::std::size_t write_reference(char *out, decimal_reference const &reference,
	bool negative, ::std::size_t fraction)
{
	unsigned char leading[513u]{};
	auto const keep{fraction + 1u};
	auto exponent{reference.exponent};
	for (::std::size_t index{}; index < keep && index < reference.length; ++index)
	{
		leading[index] = reference.digits[reference.length - index - 1u];
	}
	if (keep < reference.length)
	{
		auto const guard_index{reference.length - keep - 1u};
		auto const guard{reference.digits[guard_index]};
		bool sticky{};
		for (::std::size_t index{}; index != guard_index; ++index)
		{
			sticky |= reference.digits[index] != 0u;
		}
		if (5u < guard || (guard == 5u && (sticky || (leading[keep - 1u] & 1u))))
		{
			auto index{keep};
			while (index && leading[index - 1u] == 9u)
			{
				leading[--index] = 0u;
			}
			if (index)
			{
				++leading[index - 1u];
			}
			else
			{
				leading[0u] = 1u;
				++exponent;
			}
		}
	}
	char *iter{out};
	if (negative)
	{
		*iter++ = '-';
	}
	*iter++ = static_cast<char>('0' + leading[0u]);
	*iter++ = '.';
	for (::std::size_t index{1u}; index != keep; ++index)
	{
		*iter++ = static_cast<char>('0' + leading[index]);
	}
	*iter++ = 'e';
	*iter++ = exponent < 0 ? '-' : '+';
	auto const magnitude{exponent < 0 ? -exponent : exponent};
	if (100 <= magnitude)
	{
		*iter++ = static_cast<char>('0' + magnitude / 100);
	}
	*iter++ = static_cast<char>('0' + magnitude / 10 % 10);
	*iter++ = static_cast<char>('0' + magnitude % 10);
	return static_cast<::std::size_t>(iter - out);
}

/** @brief Checks bounded and long subnormal precision with exact buffer capacity. */
template <typename T>
[[nodiscard]] bool check_binary64()
{
	if constexpr (sizeof(T) == sizeof(::std::uint_least64_t) &&
		::std::numeric_limits<T>::digits == 53 && ::std::numeric_limits<T>::max_exponent == 1024)
	{
		using policy = ::fast_io::mnp::floating_precision;
		constexpr ::std::uint_least64_t fields[]{
			UINT64_C(0x000fffffffffffff),
			UINT64_C(0x800123456789abcd), UINT64_C(0x0010000000000000),
			UINT64_C(0x0b30000000000001)};
		constexpr unsigned subnormal_widths{52u};
		for (unsigned index{}; index != subnormal_widths + sizeof(fields) / sizeof(fields[0]); ++index)
		{
			// Exercise the entry for every possible leading bit of a nonzero subnormal.
			auto const bits{index < subnormal_widths ? UINT64_C(1) << index : fields[index - subnormal_widths]};
			auto const value{::std::bit_cast<T>(bits)};
			auto const reference{make_reference(bits)};
			for (int digits : {15, 16, 17, 18, 19, 20, 24, 25, 27, 32, 512})
			{
				char expected[1040u]{};
				char output[1040u]{};
				auto const fraction{static_cast<::std::size_t>(digits)};
				auto const size{write_reference(expected, reference, static_cast<bool>(bits >> 63u), fraction)};
				::std::string_view const spelling{expected, size};
				output[size] = '#';
				auto const result{::fast_io::to_chars(output, output + size, value, ::fast_io::chars_format::scientific, digits)};
				if (result.ec != ::fast_io::charconv_errc{} || result.ptr != output + size ||
					output[size] != '#' || ::std::string_view{output, size} != spelling)
				{
					return false;
				}
				::fast_io::obuffer_view destination{output, output + size};
				::fast_io::io::print(destination,
					::fast_io::mnp::scientific<policy::fractional_preserve_trailing_zero>(value, fraction));
				if (destination.size() != size || output[size] != '#' ||
					::std::string_view{output, size} != spelling)
				{
					return false;
				}
			}
		}
	}
	return true;
}
} // namespace

int main()
{
	return check_binary64<double>() ? 0 : 1;
}
