#include <fast_io_core.h>

namespace
{

/** @brief Compares the reserve writer against a scalar hexadecimal reference. */
template <bool uppercase, typename Char, typename Word>
constexpr bool check(Word value) noexcept
{
	constexpr auto alphabet{[] {
		::fast_io::freestanding::array<Char, 16> digits{};
		for (unsigned i{}; i != 10; ++i)
		{
			digits[i] = static_cast<Char>(::fast_io::char_literal_v<u8'0', Char> + i);
		}
		for (unsigned i{}; i != 6; ++i)
		{
			digits[10 + i] = static_cast<Char>(
				::fast_io::char_literal_v<uppercase ? u8'A' : u8'a', Char> + i);
		}
		return digits;
	}()};
	Char output[2u * sizeof(Word) + 1u]{};
	auto const last{::fast_io::details::uprsv::uprsv_main<16, uppercase>(output, value)};
	auto cursor{last};
	do
	{
		if (cursor == output || *--cursor != alphabet[static_cast<unsigned>(value & 15u)])
		{
			return false;
		}
		value >>= 4u;
	} while (value != 0);
	return cursor == output;
}

static_assert(check<false, char>(0x12abu));
static_assert(check<true, char16_t>(0xabcd0011u));

} // namespace

/** @brief Exhausts the low word and every high-nibble alignment through the affected three/four-digit branch. */
int main()
{
	for (::std::uint_least32_t value{}; value != 65536; ++value)
	{
		auto const paired{(static_cast<::std::uint_least64_t>(value) << 32) | 0xdead1234u};
		if (!check<false, char>(value) || !check<true, char8_t>(value) ||
			!check<false, char16_t>(value) || !check<true, char32_t>(paired))
		{
			return 1;
		}
#ifdef __SIZEOF_INT128__
		auto const wide{(static_cast<__uint128_t>(value) << 64) | 0xfb2170003000ee67ull};
		if (!check<false, wchar_t>(wide))
		{
			return 1;
		}
#endif
	}
	return 0;
}
