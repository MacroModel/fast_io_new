#include <fast_io_crypto.h>
#include <array>

template <typename Context, ::std::size_t N>
constexpr bool check(char const (&hex)[N])
{
	Context ctx;
	constexpr ::std::byte input[]{::std::byte{0x61}, ::std::byte{0x62}, ::std::byte{0x63}};
	ctx.update(input, input + 3);
	ctx.do_final();
	::std::array<::std::byte, Context::digest_size> digest{};
	ctx.digest_to_byte_ptr(digest.data());
	constexpr char digits[]{"0123456789abcdef"};
	for (::std::size_t i{}; i != digest.size(); ++i)
	{
		auto v{::std::to_integer<unsigned>(digest[i])};
		if (hex[2 * i] != digits[v >> 4] || hex[2 * i + 1] != digits[v & 15])
		{
			return false;
		}
	}
	return true;
}
constexpr bool all()
{
	return check<::fast_io::sha224_context>("23097d223405d8228642a477bda255b32aadbce4bda0b3f7e36c9da7") &&
		   check<::fast_io::sha256_context>("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") &&
		   check<::fast_io::sha384_context>("cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7") &&
		   check<::fast_io::sha512_context>("ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f") &&
		   check<::fast_io::sha512_224_context>("4634270f707b6a54daae7530460842e20e37ed265ceee9a43e8924aa") &&
		   check<::fast_io::sha512_256_context>("53048e2681941ef99b2e29b76b4c7dabe4c2d0c634fc6d46e0e2f13107e7af23");
}
// Exercise both wire byte orders independently of the host endianness.
template <::std::endian order>
constexpr bool words()
{
	constexpr ::std::uint32_t input[]{0x01234567u, 0x89abcdefu, 0x10203040u, 0x50607080u};
	constexpr unsigned char be[]{1, 35, 69, 103, 137, 171, 205, 239, 16, 32, 48, 64, 80, 96, 112, 128};
	::std::byte out[16]{};
	::fast_io::details::hash_digest_to_byte_ptr_common_impl<order>(input, 4, out);
	for (::std::size_t i{}; i != 16; ++i)
	{
		auto j{order == ::std::endian::big ? i : (i / 4 * 4 + 3 - i % 4)};
		if (out[i] != static_cast<::std::byte>(be[j]))
		{
			return false;
		}
	}
#if (!defined(_MSC_VER) || defined(__clang__)) && (defined(__SSE4_2__) || defined(__wasm_simd128__))
	::std::byte simd[16]{};
	::fast_io::details::hash_digest_to_byte_ptr_simd16_impl<order>(input, 4, simd);
	for (::std::size_t i{}; i != 16; ++i)
	{
		if (simd[i] != out[i])
		{
			return false;
		}
	}
#endif
	return true;
}
static_assert(all());
static_assert(words<::std::endian::little>() && words<::std::endian::big>());
int main()
{
	return all() && words<::std::endian::little>() && words<::std::endian::big>() ? 0 : 1;
}
