#pragma once
/*
https://en.wikipedia.org/wiki/Salsa20#ChaCha_variant
*/
namespace fast_io
{

namespace details::chacha
{

inline constexpr ::std::uint_least32_t chacha_rotl32(::std::uint_least32_t v, unsigned k) noexcept
{
	v &= 0xFFFFFFFFu;
	return ((v << k) | (v >> (32u - k))) & 0xFFFFFFFFu;
}

inline constexpr void chachaqr(::std::uint_least32_t &__restrict a, ::std::uint_least32_t &__restrict b,
							   ::std::uint_least32_t &__restrict c, ::std::uint_least32_t &__restrict d) noexcept
{
	a = (a + b) & 0xFFFFFFFFu;
	d ^= a;
	d = chacha_rotl32(d, 16u);

	c = (c + d) & 0xFFFFFFFFu;
	b ^= c;
	b = chacha_rotl32(b, 12u);

	a = (a + b) & 0xFFFFFFFFu;
	d ^= a;
	d = chacha_rotl32(d, 8u);

	c = (c + d) & 0xFFFFFFFFu;
	b ^= c;
	b = chacha_rotl32(b, 7u);
}

#if __has_cpp_attribute(__gnu__::__flatten__)
[[__gnu__::__flatten__]]
#endif
inline
#if (__cpp_lib_is_constant_evaluated >= 201811L || __cpp_if_consteval >= 202106L) && __cpp_lib_bit_cast >= 201806L
	constexpr
#endif
	void chacha_main_routine(::std::byte *__restrict outdata, ::std::uint_least32_t const *__restrict indata) noexcept
{
	constexpr ::std::size_t n{16};
	::std::uint_least32_t x[n];
	for (::std::size_t i{}; i != n; ++i)
	{
		x[i] = indata[i] & 0xFFFFFFFFu;
	}
	constexpr ::std::uint_least8_t rounds{20};
	constexpr ::std::uint_least8_t roundsdiv2{rounds / 2};
	for (::std::uint_fast8_t i{}; i != roundsdiv2; ++i)
	{
		// Odd round
		chachaqr(x[0], x[4], x[8], x[12]);  // column 0
		chachaqr(x[1], x[5], x[9], x[13]);  // column 1
		chachaqr(x[2], x[6], x[10], x[14]); // column 2
		chachaqr(x[3], x[7], x[11], x[15]); // column 3
		// Even round
		chachaqr(x[0], x[5], x[10], x[15]); // diagonal 1 (main diagonal)
		chachaqr(x[1], x[6], x[11], x[12]); // diagonal 2
		chachaqr(x[2], x[7], x[8], x[13]);  // diagonal 3
		chachaqr(x[3], x[4], x[9], x[14]);  // diagonal 4
	}

	for (::std::size_t i{}; i != n; ++i)
	{
		::std::uint32_t const res{static_cast<::std::uint32_t>((x[i] + indata[i]) & 0xFFFFFFFFu)};
		outdata[i * 4u + 0u] = static_cast<::std::byte>(res & 0xFFu);
		outdata[i * 4u + 1u] = static_cast<::std::byte>((res >> 8u) & 0xFFu);
		outdata[i * 4u + 2u] = static_cast<::std::byte>((res >> 16u) & 0xFFu);
		outdata[i * 4u + 3u] = static_cast<::std::byte>((res >> 24u) & 0xFFu);
	}
	if (!__builtin_is_constant_evaluated())
	{
		::fast_io::secure_clear_array(x);
	}
}

} // namespace details::chacha

} // namespace fast_io
