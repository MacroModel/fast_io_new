#include <fast_io.h>
#include <bit>
#include <cstdint>
#include <limits>
#include <string_view>

namespace
{
/** @brief Checks the precise destination and every insufficient capacity. */
template <typename Char, typename T>
constexpr bool check(T value, std::basic_string_view<Char> expected)
{
	using namespace fast_io;
	Char storage[64];
	for (std::size_t length{}; length <= expected.size(); ++length)
	{
		for (auto &unit : storage)
			unit = char_literal_v<u8'@', Char>;
		auto first{storage + 1u};
		auto last{first + length};
		auto const result{::fast_io::to_chars(first, last, value, chars_format::hex)};
		if (result.ptr != last || storage[0] != char_literal_v<u8'@', Char> || *last != char_literal_v<u8'@', Char>)
			return false;
		if (length == expected.size())
		{
			if (result.ec != charconv_errc{} || std::basic_string_view<Char>{first, length} != expected)
				return false;
		}
		else
		{
			if (result.ec != charconv_errc::value_too_large)
				return false;
			for (auto it{first}; it != last; ++it)
				if (*it != char_literal_v<u8'@', Char>)
					return false;
		}
	}
	return true;
}
}

int main()
{
	if (!check(std::bit_cast<float>(UINT32_C(1)), std::string_view{"1p-149"}) ||
		!check(std::bit_cast<double>(UINT64_C(0x8000000000000015)), std::string_view{"-1.5p-1070"}) ||
		!check(std::bit_cast<double>(UINT64_C(0x15000)), std::u16string_view{u"1.5p-1058"}))
	{
		return 1;
	}
#if defined(__SIZEOF_INT128__) && defined(__SIZEOF_FLOAT128__)
	if (!check(std::bit_cast<__float128>(static_cast<__uint128_t>(0x15u)), std::string_view{"1.5p-16490"}))
		return 2;
#endif
	return 0;
}
