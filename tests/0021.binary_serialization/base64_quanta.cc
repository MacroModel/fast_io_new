#include <fast_io_unit/base64.h>

namespace
{
/** @brief Generates the RFC 4648 reference independently of the executable encoder and decoder. */
consteval auto reference(unsigned seed)
{
	constexpr char symbols[]{"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"};
	::fast_io::freestanding::array<char, 68> result{};
	for (unsigned i{}; i != 17; ++i)
	{
		unsigned a{(seed + (3u * i) * 137u) & 255u};
		unsigned b{(seed + (3u * i + 1u) * 137u) & 255u};
		unsigned c{(seed + (3u * i + 2u) * 137u) & 255u};
		result[4u * i] = symbols[a / 4u];
		result[4u * i + 1u] = symbols[(a % 4u) * 16u + b / 16u];
		result[4u * i + 2u] = symbols[(b % 16u) * 4u + c / 64u];
		result[4u * i + 3u] = symbols[c % 64u];
	}
	return result;
}

/** @brief Exercises each 12-byte vector group and its scalar tail using an independent RFC 4648 alphabet. */
bool exercise(unsigned seed, char const *expected)
{
	unsigned char input[51]{}, decoded[52]{};
	char encoded[69]{};
	for (unsigned i{}; i != 51; ++i)
	{
		input[i] = static_cast<unsigned char>(seed + i * 137u);
	}
	for (unsigned groups{}; groups <= 17; ++groups)
	{
		encoded[4 * groups] = '@';
		decoded[3 * groups] = 91;
		::fast_io::transcoders::base64_encode_blocks(input, groups, encoded);
		if (encoded[4 * groups] != '@') { return false; }
		for (unsigned i{}; i != 4 * groups; ++i)
		{
			if (encoded[i] != expected[i]) { return false; }
		}
		if (::fast_io::transcoders::base64_decode_blocks(encoded, groups, decoded) != groups || decoded[3 * groups] != 91)
		{ return false; }
		for (unsigned i{}; i != 3 * groups; ++i) { if (input[i] != decoded[i]) { return false; } }
	}
	for (unsigned i{}; i != 68; ++i)
	{
		auto saved{encoded[i]};
		encoded[i] = '=';
		if (::fast_io::transcoders::base64_decode_blocks(encoded, 17, decoded) != i / 4u) { return false; }
		encoded[i] = saved;
	}
	return true;
}
}

/** @brief Includes high-bit data and all invalid-symbol positions within a vector block. */
int main()
{
	volatile unsigned seed{193};
	constexpr auto expected{reference(193)};
	return exercise(seed, expected.data()) ? 0 : 1;
}
