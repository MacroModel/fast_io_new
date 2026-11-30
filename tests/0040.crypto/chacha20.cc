#include <fast_io_crypto.h>
#include <algorithm>
#include <array>
#include <cstdlib>

namespace
{
/** @brief Decodes a complete hexadecimal test vector at compile time. */
template <std::size_t N>
consteval auto hex(char const (&text)[N])
{
	std::array<std::byte, (N - 1u) / 2u> result{};
	auto digit = [](char c) { return static_cast<unsigned>(c <= '9' ? c - '0' : c - 'a' + 10); };
	for (std::size_t i{}; i != result.size(); ++i)
	{
		result[i] = static_cast<std::byte>(digit(text[2u * i]) * 16u + digit(text[2u * i + 1u]));
	}
	return result;
}

/** @brief Verifies a condition in both debug and optimized builds. */
void check(bool valid)
{
	if (!valid) { std::abort(); }
}

/** @brief Checks AEAD bytes, in-place operation, and transactional rejection of every changed tag byte. */
template <typename Key>
void aead(std::array<std::byte, Key::nonce_size> const &nonce, std::array<std::byte, 130> const &expected)
{
	constexpr auto key{hex("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f")};
	constexpr auto aad{hex("50515253c0c1c2c3c4c5c6c7")};
	constexpr auto message{hex(
		"4c616469657320616e642047656e746c656d656e206f662074686520636c617373206f66202739393a204966204920636f"
		"756c64206f6666657220796f75206f6e6c79206f6e652074697020666f7220746865206675747572652c2073756e73637265656e2077"
		"6f756c642062652069742e")};
	Key cipher{key};
	std::array<std::byte, 130> sealed{};
	std::array<std::byte, message.size()> opened{};
	check(cipher.try_seal(nonce, aad, message, sealed) && sealed == expected);
	check(cipher.try_open(nonce, aad, sealed, opened) && opened == message);
	check(cipher.try_open(nonce, aad, sealed, std::span{sealed}.first(message.size())));
	check(std::equal(message.begin(), message.end(), sealed.begin()));
	check(cipher.try_seal(nonce, aad, std::span{sealed}.first(message.size()), sealed) && sealed == expected);
	opened.fill(std::byte{0xa5});
	auto const sentinel{opened};
	for (std::size_t offset{message.size()}; offset != sealed.size(); ++offset)
	{
		sealed[offset] ^= std::byte{1};
		check(!cipher.try_open(nonce, aad, sealed, opened) && opened == sentinel);
		sealed[offset] ^= std::byte{1};
	}
	check(!cipher.try_seal(nonce, aad, std::span{sealed}.subspan(1u, message.size()), sealed));
	check(sealed == expected);
	check(!cipher.try_open(nonce, aad, std::span{sealed}.first(15u), opened) && opened == sentinel);
}
}

int main()
{
	constexpr auto key{hex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f")};
	constexpr auto nonce{hex("000000090000004a00000000")};
	constexpr auto block{hex(
		"10f1e7e4d13b5915500fdd1fa32071c4c7d1f4c733c068030422aa9ac3d46c4e"
		"d2826446079faa0914c2d705d98b02a2b5129cd1de164eb9cbd083e8a2503c4e")};
	std::byte empty[65]{};
	std::array<std::byte, 64> stream{};
	fast_io::chacha20_key cipher{key};
	check(cipher.try_xor(nonce, 1, std::span{empty}.first<64>(), stream) && stream == block);
	check(cipher.try_xor(nonce, UINT32_MAX, std::span{empty}.first<64>(), stream));
	std::array<std::byte, 65> outside{};
	outside.fill(std::byte{0xff});
	auto const sentinel{outside};
	check(!cipher.try_xor(nonce, UINT32_MAX, empty, outside) && outside == sentinel);

	// This independent libsodium digest crosses the SSE2, AVX2 and AVX-512 batch boundaries.
	std::array<std::byte, 1089> long_input;
	for (std::size_t i{}; i != long_input.size(); ++i) { long_input[i] = static_cast<std::byte>((i * 73u + i / 97u) & 255u); }
	constexpr auto expected_long{hex("3fb511a860f26cf3e572335356023346825758711e836d5106ae98fe330fcd3f")};
	auto long_output{long_input};
	check(!cipher.try_xor(nonce, UINT32_MAX - 16u, long_output, long_output) && long_output == long_input);
	check(cipher.try_xor(nonce, UINT32_MAX - 17u, long_output, long_output));
	fast_io::sha256_context digest;
	digest.update(long_output.data(), long_output.data() + long_output.size());
	digest.do_final();
	std::array<std::byte, 32> actual_long;
	digest.digest_to_byte_ptr(actual_long.data());
	check(actual_long == expected_long);

	constexpr auto poly_key{hex("85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b")};
	constexpr auto expected_tag{hex("a8061dc1305136c6c22b8baf0c0127a9")};
	constexpr char input[]{"Cryptographic Forum Research Group"};
	std::array<std::byte, 16> tag{};
	fast_io::poly1305_authenticate(poly_key, std::as_bytes(std::span{input}.first<sizeof(input) - 1u>()), tag);
	check(tag == expected_tag);

	aead<fast_io::chacha20_poly1305_key>(hex("070000004041424344454647"), hex(
		"d31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d63dbea45e8ca9671282fafb69da92728b1a"
		"71de0a9e060b2905d6a5b67ecd3b3692ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc3ff"
		"4def08e4b7a9de576d26586cec64b61161ae10b594f09e26a7e902ecbd0600691"));
	aead<fast_io::xchacha20_poly1305_key>(hex("404142434445464748494a4b4c4d4e4f5051525354555657"), hex(
		"bd6d179d3e83d43b9576579493c0e939572a1700252bfaccbed2902c21396cbb731c7f1b0b4aa6440bf3a82f4eda7e39ae"
		"64c6708c54c216cb96b72e1213b4522f8c9ba40db5d945b11b69b982c1bb9e3f3fac2bc369488f76b2383565d3fff921"
		"f9664c97637da9768812f615c68b13b52ec0875924c1c7987947deafd8780acf49"));
	return 0;
}
