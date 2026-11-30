#include <fast_io_crypto.h>
#include <array>

template <::std::size_t N>
constexpr bool text_kat(char const (&text)[N], ::std::uint64_t expected)
{
	::std::array<::std::byte, N> input{};
	for (::std::size_t i{}; i != N - 1; ++i)
	{
		input[i] = static_cast<::std::byte>(text[i]);
	}
	return ::fast_io::rapidhash64{}.do_hash(input.data(), input.data() + N - 1) == expected;
}
constexpr bool vectors()
{
	// These upstream V3 vectors describe the little-endian runtime algorithm.
	if constexpr (::std::endian::native != ::std::endian::little)
	{
		return true;
	}
	if (!(text_kat("", 0x0338dc4be2cecdae) &&
		  text_kat("a", 0x599f47df33a2e1eb) &&
		  text_kat("abc", 0xcb475beafa9c0da2) &&
		  text_kat("abcd", 0xf8f44f4a65e26132) &&
		  text_kat("abcdefgh", 0xab159e602a29f41f) &&
		  text_kat("abcdefghijklmnop", 0xc78ae6a1774adb1e) &&
		  text_kat("abcdefghijklmnopq", 0x00c427c11a4463b8) &&
		  text_kat("The quick brown fox jumps over the lazy dog", 0x91722dc8d52a3f7b)))
	{
		return false;
	}
	::std::byte input[1024]{};
	for (::std::size_t i{}; i != 1024; ++i)
	{
		input[i] = static_cast<::std::byte>(i & 255u);
	}
	constexpr ::std::size_t sizes[]{113, 150, 224, 225, 336, 500, 1024};
	constexpr ::std::uint64_t expected[]{0xabaf0e2bdacf7e23, 0x548edfe200a7b543, 0xeefa9c2e54fc0df1, 0xf6c6e7081ab8456d, 0x6ee01e545d9e26b3, 0xb943a1d6f7b18de4, 0x1457ae9b031a8d70};
	for (::std::size_t i{}; i != 7; ++i)
	{
		if (::fast_io::rapidhash64{}.do_hash(input, input + sizes[i]) != expected[i])
		{
			return false;
		}
	}
	for (::std::size_t i{}; i != 112; ++i)
	{
		input[i] = static_cast<::std::byte>((i * 7 + 3) & 255u);
	}
	return ::fast_io::rapidhash64{}.do_hash(input, input + 112) == 0xbde27e659c073097;
}
constexpr auto boundary_hashes()
{
	::std::array<::std::uint64_t, 258> result{};
	::std::byte input[258]{};
	for (::std::size_t i{}; i != 258; ++i)
	{
		input[i] = static_cast<::std::byte>((i * 13 + 11) & 255u);
	}
	for (::std::size_t i{}; i != 258; ++i)
	{
		result[i] = ::fast_io::rapidhash64{0x123456789abcdef0}.do_hash(input + 1, input + 1 + i);
	}
	return result;
}
static_assert(vectors());
constexpr auto expected_boundaries{boundary_hashes()};
int main()
{
	if (!vectors() || boundary_hashes() != expected_boundaries)
	{
		return 1;
	}
#if !defined(__STDC_HOSTED__) || __STDC_HOSTED__
	// Heap spans put every tail immediately against an ASan redzone.
#else
	::std::byte input[258];
#endif
	for (::std::size_t n{}; n != expected_boundaries.size(); ++n)
	{
#if !defined(__STDC_HOSTED__) || __STDC_HOSTED__
		auto input{new ::std::byte[n + 1]};
#endif
		for (::std::size_t i{}; i != n + 1; ++i)
		{
			input[i] = static_cast<::std::byte>((i * 13 + 11) & 255u);
		}
		auto got{::fast_io::rapidhash64{0x123456789abcdef0}.do_hash(input + 1, input + n + 1)};
#if !defined(__STDC_HOSTED__) || __STDC_HOSTED__
		delete[] input;
#endif
		if (got != expected_boundaries[n])
		{
			return 1;
		}
	}
	return ::fast_io::rapidhash64{}.do_hash(nullptr, nullptr) == ::fast_io::details::rapidhash_64bits_fio(nullptr, 0) ? 0 : 1;
}
