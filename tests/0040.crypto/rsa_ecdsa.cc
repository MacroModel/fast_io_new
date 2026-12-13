/** @file @brief RFC 6979 ECDSA signatures and RSA-OAEP/PSS interoperability checks. */
#include <fast_io_crypto/secure/ecdsa.h>
#include <fast_io_crypto/secure/rsa.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_CRYPTO_TEST_THROWS throws
#else
#define FAST_IO_CRYPTO_TEST_THROWS
#endif

namespace
{
namespace sec = ::fast_io::secure;
using byte = ::std::byte;

/** @brief Decodes an exact-length hexadecimal known-answer vector. */
template <::std::size_t N>
constexpr auto hex(char const (&text)[N]) noexcept
{
	static_assert(N % 2u == 1u);
	::std::array<::std::byte, N / 2u> result{};
	auto const digit = [](char c) { return static_cast<unsigned>(c <= '9' ? c - '0' : c - 'a' + 10); };
	for (::std::size_t i{}; i != result.size(); ++i)
	{
		result[i] = static_cast<::std::byte>(16u * digit(text[2u * i]) + digit(text[2u * i + 1u]));
	}
	return result;
}

/** @brief Checks an exact RFC 6979 signature and rejects a noncanonical DER encoding. */
template <sec::ecdsa_curve Curve>
bool ecdsa_sample() FAST_IO_CRYPTO_TEST_THROWS
{
	constexpr auto message{hex("73616d706c65")};
	if constexpr (Curve == sec::ecdsa_curve::p256)
	{
		constexpr auto secret{hex("c9afa9d845ba75166b5c215767b1d6934e50c3db36e89b127b8a622b120f6721")};
		constexpr auto expected{hex("efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716"
		"f7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda8")};
		sec::ecdsa_signing_key<Curve> key{secret};
		auto const actual{key.sign(message)};
		if (actual != expected || !sec::ecdsa_verify<Curve>(key.public_key(), message, actual)) { return false; }
		auto der{sec::ecdsa_encode_der<Curve>(actual)};
		if (!sec::ecdsa_verify_der<Curve>(key.public_key(), message, {der.bytes.data(), der.size})) { return false; }
		return !sec::ecdsa_verify_der<Curve>(key.public_key(), message, {der.bytes.data(), der.size + 1u});
	}
	else if constexpr (Curve == sec::ecdsa_curve::p384)
	{
		constexpr auto secret{hex("6b9d3dad2e1b8c1c05b19875b6659f4de23c3b667bf297ba9aa47740787137d8"
		"96d5724e4c70a825f872c9ea60d2edf5")};
		constexpr auto expected{hex("94edbb92a5ecb8aad4736e56c691916b3f88140666ce9fa73d64c4ea95ad133c"
		"81a648152e44acf96e36dd1e80fabe4699ef4aeb15f178cea1fe40db2603138f"
		"130e740a19624526203b6351d0a3a94fa329c145786e679e7b82c71a38628ac8")};
		sec::ecdsa_signing_key<Curve> key{secret};
		auto const actual{key.sign(message)};
		if (actual != expected || !sec::ecdsa_verify<Curve>(key.public_key(), message, actual)) { return false; }
		auto der{sec::ecdsa_encode_der<Curve>(actual)};
		if (!sec::ecdsa_verify_der<Curve>(key.public_key(), message, {der.bytes.data(), der.size})) { return false; }
		return !sec::ecdsa_verify_der<Curve>(key.public_key(), message, {der.bytes.data(), der.size + 1u});
	}
	else if constexpr (Curve == sec::ecdsa_curve::p521)
	{
		constexpr auto secret{hex("00fad06daa62ba3b25d2fb40133da757205de67f5bb0018fee8c86e1b68c7e75"
		"caa896eb32f1f47c70855836a6d16fcc1466f6d8fbec67db89ec0c08b0e996b8"
		"3538")};
		constexpr auto expected{hex("00c328fafcbd79dd77850370c46325d987cb525569fb63c5d3bc53950e6d4c5f"
		"174e25a1ee9017b5d450606add152b534931d7d4e8455cc91f9b15bf05ec36e3"
		"77fa00617cce7cf5064806c467f678d3b4080d6f1cc50af26ca209417308281b"
		"68af282623eaa63e5b5c0723d8b8c37ff0777b1a20f8ccb1dccc43997f1ee0e4"
		"4da4a67a")};
		sec::ecdsa_signing_key<Curve> key{secret};
		auto const actual{key.sign(message)};
		if (actual != expected || !sec::ecdsa_verify<Curve>(key.public_key(), message, actual)) { return false; }
		auto der{sec::ecdsa_encode_der<Curve>(actual)};
		if (!sec::ecdsa_verify_der<Curve>(key.public_key(), message, {der.bytes.data(), der.size})) { return false; }
		return !sec::ecdsa_verify_der<Curve>(key.public_key(), message, {der.bytes.data(), der.size + 1u});
	}

}

/** @brief Imports the public Wycheproof RSA test factors and exercises the fixed SHA-256 profiles. */
bool rsa_sample() FAST_IO_CRYPTO_TEST_THROWS
{
	using key_type = sec::rsa_private_key<2048>;
	constexpr auto p{hex("dc431050f782e894fb5248247d98cb7d58b8d1e24f3b55d041c56e4de086b0d5"
		"bb028bda42eeb5d234d5681e5809d415e6a289ad4cfbf78f978f6c35814f50ee"
		"bff1c5b80a69f788e81e6bab5ddaa78369d659d143ec6f17e79813a575cfad9c"
		"569156b90113e2e9110ad9e7b48a1c9348a6e653321191290ea36cfb3a5b18f1")};
	constexpr auto q{hex("bd1a81e7977f9898122273ae3222b598ea5fb19eb4eabc38308a5e32196603b2"
		"e500ffb79f5b886816611debc472fac45544070beb057c941378a6868af3b7a0"
		"3d3f9880ec47d5e089b94fbde542aba9ae8d72c57088d7abf5b131f39098f7bc"
		"160f90536abc9492fd4e06f3ed7299d4b97bb03677207d95669f140cfbc20f25")};
	constexpr auto message{hex("313233343030")};
	constexpr auto ciphertext{hex("6583e2f176aa7e7f655d2c53497349c156c8851fb23325589e85fb83bfa85734"
		"6caba222cdaa3234e71564154298c24dbb85e18822a1d5e7faa47863a64d7687"
		"4a3cbc70f4d9f137426a344c473fac1dd7008a9973765e9f66c5b492535a647c"
		"273c4f78ceb5aa7ba963a2142f2ce4a81f804c002b9b2eabb3c75e80a3c6ceaf"
		"e5384a544c672a5d28d32bb87115f43eb79775fd9b3f4a2f6e6a89368bdd95ef"
		"1d014877b60afdb1234acd57653a65459f01b2fbe381f22a739504b4897a7e6c"
		"33b6349b276db6083abad9c169405859b800c812237634b503de6ada43013c1d"
		"86697a135be78a9784576d796d62aa7819e2ea0e2d902ffdd9cfdd1ae66212ee")};
	constexpr auto label{hex("0000000000000000")};

	auto key{key_type::import_factors(p, q)};
	::std::array<byte, key_type::max_message_size> decoded;
	decoded.fill(byte{0x5a});
	auto const untouched{decoded};
	::std::size_t written{decoded.size() + 1u};
	if (key.try_decrypt_oaep(ciphertext, {}, decoded, written) || decoded != untouched ||
		written != decoded.size() + 1u) { return false; }
	if (!key.try_decrypt_oaep(ciphertext, label, decoded, written) || written != message.size()) { return false; }
	for (::std::size_t i{}; i != written; ++i)
	{
		if (decoded[i] != message[i]) { return false; }
	}
	auto const signature{key.sign_pss(message)};
	return key.public_key().verify_pss(message, signature) && !key.public_key().verify_pss({}, signature);
}

/** @brief Confirms that the explicit configuration error uses the active exception ABI. */
bool invalid_key()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		sec::ecdsa_p256_signing_key key{::std::array<byte, 32>{}};
	}
	catch throws (::std::error error)
	{
		return error.equivalent(sec::errc::configuration);
	}
	return false;
#elif defined(__cpp_exceptions)
	try
	{
		sec::ecdsa_p256_signing_key key{::std::array<byte, 32>{}};
	}
	catch (::fast_io::error error)
	{
		return sec::equivalent_define(::fast_io::error_type<sec::errc>, error, sec::errc::configuration);
	}
	return false;
#else
	return true;
#endif
}

/** @brief Runs the three signing profiles and an independent RSA ciphertext. */
bool samples() FAST_IO_CRYPTO_TEST_THROWS
{
	return ecdsa_sample<sec::ecdsa_curve::p256>() && ecdsa_sample<sec::ecdsa_curve::p384>() &&
		ecdsa_sample<sec::ecdsa_curve::p521>() && rsa_sample() && invalid_key();
}
} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try { return !samples(); }
	catch throws (::std::error) { return 1; }
#else
	return !samples();
#endif
}

#undef FAST_IO_CRYPTO_TEST_THROWS
