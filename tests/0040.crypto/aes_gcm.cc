#include <fast_io_crypto/secure/aead.h>
#include <algorithm>
#include <array>
#include <cstring>

namespace
{

template <::std::size_t n>
constexpr auto unhex(char const (&text)[n]) noexcept
{
	::std::array<unsigned char, (n - 1) / 2> result{};
	auto digit = [](char c) { return static_cast<unsigned>(c <= '9' ? c - '0' : c - 'a' + 10); };
	for (::std::size_t i{}; i != result.size(); ++i)
	{
		result[i] = static_cast<unsigned char>((digit(text[2 * i]) << 4u) | digit(text[2 * i + 1]));
	}
	return result;
}

/** @brief NIST CAVP gcmEncryptExtIV128.rsp: 96-bit IVs and complete 128-bit tags. */
template <::std::size_t a, ::std::size_t p>
bool vector(char const (&key_hex)[33], char const (&nonce_hex)[25], char const (&aad_hex)[a],
			char const (&plain_hex)[p], char const (&cipher_hex)[p], char const (&tag_hex)[33])
{
	auto key{unhex(key_hex)};
	auto nonce_bytes{unhex(nonce_hex)};
	auto aad{unhex(aad_hex)};
	auto plain{unhex(plain_hex)}, ciphertext{unhex(cipher_hex)};
	auto expected{unhex(tag_hex)};
	unsigned char nonce[12], tag[16];
	::std::memcpy(nonce, nonce_bytes.data(), sizeof(nonce));
	::fast_io::secure::details::aes128gcm_key cipher{reinterpret_cast<::std::byte const *>(key.data())};
	auto aad_view{::std::span{reinterpret_cast<::std::byte const *>(aad.data()), aad.size()}};
	::std::array<unsigned char, (p - 1) / 2> output{};
	cipher.crypt(nonce, plain.data(), plain.size(), output.data());
	if (output != ciphertext)
	{
		return false;
	}
	cipher.tag(nonce, output.data(), output.size(), tag, aad_view);
	if (!::std::equal(expected.begin(), expected.end(), tag))
	{
		return false;
	}
	cipher.crypt(nonce, output.data(), output.size(), output.data());
	if (output != plain)
	{
		return false;
	}
	cipher.crypt(nonce, output.data(), output.size(), output.data());
	if (output != ciphertext)
	{
		return false;
	}
	for (unsigned i{}; i != 16; ++i)
	{
		auto changed{expected};
		changed[i] ^= 1u;
		if (cipher.equal_tag(tag, changed.data()))
		{
			return false;
		}
	}
	return cipher.equal_tag(tag, expected.data());
}

/** @brief An invalid record must retain ciphertext in its private buffer and expose no decrypted bytes. */
bool reject_before_decrypt()
{
	::std::array<::std::byte, 16> key{};
	for (unsigned damaged{}; damaged != 16; ++damaged)
	{
		::fast_io::secure::details::aes128gcm_records<512> record{key, {}};
		record.record.fill(0);
		record.cipher.emplace(key.data());
		record.record_size = 128;
		record.used = 128;
		unsigned char nonce[12]{}, plain[112]{};
		for (unsigned i{}; i != 111; ++i)
		{
			plain[i] = static_cast<unsigned char>(i + 1u);
		}
		plain[111] = 2;
		record.cipher->crypt(nonce, plain, sizeof(plain), record.record.data());
		record.cipher->tag(nonce, record.record.data(), sizeof(plain), record.record.data() + sizeof(plain));
		record.record[sizeof(plain) + damaged] ^= 1u;
		auto before{record.record};
		bool rejected{};
		try
		{
			record.open();
		}
		catch (::fast_io::error const &)
		{
			rejected = true;
		}
		if (!rejected || record.record != before)
		{
			return false;
		}
	}
	return true;
}

} // namespace

int main()
{
	return !(vector("11754cd72aec309bf52f7687212e8957", "3c819d9a9bed087615030b65", "", "", "",
					"250327c674aaf477aef2675748cf6971") &&
			 vector("fe9bb47deb3a61e423c2231841cfd1fb", "4d328eb776f500a2f7fb47aa", "",
					"f1cc3818e421876bb6b8bbd6c9", "b88c5c1977b35b517b0aeae967", "43fd4727fe5cdb4b5b42818dea7ef8c9") &&
			 vector("7fddb57453c241d03efbed3ac44e371c", "ee283a3fc75575e33efd4887", "",
					"d5de42b461646c255c87bd2962d3b9a2", "2ccda4a5415cb91e135c2a0f78c9b2fd", "b36d1df9b9d5e596f83e8b7f52971cb3") &&
			 vector("9971071059abc009e4f2bd69869db338", "07a9a95ea3821e9c13c63251", "",
					"f54bc3501fed4f6f6dfb5ea80106df0bd836e6826225b75c0222f6e859b35983",
					"0556c159f84ef36cb1602b4526b12009c775611bffb64dc0d9ca9297cd2c6a01", "7870d9117f54811a346970f1de090c41") &&
			 vector("594157ec4693202b030f33798b07176d", "49b12054082660803a1df3df", "",
					"3feef98a976a1bd634f364ac428bb59cd51fb159ec1789946918dbd50ea6c9d594a3a31a5269b0da6936c29d063a5fa2cc8a1c",
					"c1b7a46a335f23d65b8db4008a49796906e225474f4fe7d39e55bf2efd97fd82d4167de082ae30fa01e465a601235d8d68bc69",
					"ba92d3661ce8b04687e8788d55417dc2") &&
			 vector("fe47fcce5fc32665d2ae399e4eec72ba", "5adb9609dbaeb58cbd6e7275", "88319d6e1d3ffa5f987199166c8a9b56c2aeba5a",
					"7c0e88c88899a779228465074797cd4c2e1498d259b54390b85e3eef1c02df60e743f1b840382c4bccaf3bafb4ca8429bea063",
					"98f4826f05a265e6dd2be82db241c0fbbbf9ffb1c173aa83964b7cf5393043736365253ddbc5db8778371495da76d269e5db3e",
					"291ef1982e4defedaa2249f898556b47") &&
			 vector("48b7f337cdf9252687ecc760bd8ec184", "3e894ebb16ce82a53c3e05b2",
					"7d924cfd37b3d046a96eb5e132042405c8731e06509787bbeb41f258275746495e884d69871f77634c584bb007312234",
					"bb2bac67a4709430c39c2eb9acfabc0d456c80d30aa1734e57997d548a8f0603",
					"d263228b8ce051f67e9baf1ce7df97d10cd5f3bc972362055130c7d13c3ab2e7", "71446737ca1fa92e6d026d7d2ed1aa9c") &&
			 reject_before_decrypt());
}
