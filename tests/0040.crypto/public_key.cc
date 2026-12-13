/** @file @brief RFC 7748 and RFC 8032 vectors, key movement, scalar decoding and strict verification. */
#include <fast_io_crypto/secure/public_key.h>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <source_location>
#include <string_view>

namespace
{
namespace sec = fast_io::secure;
using byte = std::byte;

void require(bool value, std::source_location at = std::source_location::current())
{
	if (!value)
	{
		std::fprintf(stderr, "%s:%u: public key check failed\n", at.file_name(), at.line());
		std::abort();
	}
}

template <std::size_t N>
auto hex(std::string_view value)
{
	std::array<byte, N> result{};
	require(value.size() == 2 * N);
	auto digit = [](char c) { return static_cast<unsigned>(c <= '9' ? c - '0' : c - 'a' + 10); };
	for (std::size_t i{}; i != N; ++i)
	{
		result[i] = static_cast<byte>(16 * digit(value[2 * i]) + digit(value[2 * i + 1]));
	}
	return result;
}

/** @brief Checks the published two-party exchange and the iterative scalar-multiplication vectors. */
void x25519_vectors()
{
	auto alice_seed = hex<32>("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a");
	auto bob_seed = hex<32>("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb");
	sec::x25519_private_key alice{alice_seed}, bob{bob_seed};
	auto alice_public = hex<32>("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a");
	auto bob_public = hex<32>("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f");
	auto shared = hex<32>("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742");
	require(alice.public_key() == alice_public && bob.public_key() == bob_public);
	std::array<byte, 32> output{};
	require(alice.try_agree(bob_public, output) && output == shared);
	require(bob.try_agree(alice_public, output) && output == shared);
	// The destination may alias the public input. Its bytes are published after the ladder finishes.
	auto alias = bob_public;
	require(alice.try_agree(alias, alias) && alias == shared);
	// RFC 7748 ignores these private bits and the high bit of the encoded Montgomery coordinate.
	alice_seed[0] ^= byte{7};
	alice_seed[31] ^= byte{192};
	sec::x25519_private_key decoded{alice_seed};
	require(decoded.public_key() == alice_public);
	bob_public[31] ^= byte{128};
	require(decoded.try_agree(bob_public, output) && output == shared);
	// RFC 7748 accepts a noncanonical encoding of the Montgomery base point.
	auto unreduced_base = hex<32>("f6ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f");
	require(alice.try_agree(unreduced_base, output) && output == alice_public);

	std::array<byte, 32> scalar{}, point{};
	scalar[0] = point[0] = byte{9};
	for (unsigned i{}; i != 1000; ++i)
	{
		sec::x25519_private_key key{scalar};
		require(key.try_agree(point, output));
		point = scalar;
		scalar = output;
		if (i == 0)
		{
			require(scalar == hex<32>("422c8e7a6227d7bca1350b3e2bb7279f7897b87bb6854b783c60e80311ae3079"));
		}
	}
	require(scalar == hex<32>("684cf59ba83309552800ef566f2f4d3c1c3887c49360e3875f2eb94d99532c51"));
	output.fill(byte{0xa5});
	auto before = output;
	for (auto low : {std::array<byte, 32>{}, std::array<byte, 32>{byte{1}},
					 hex<32>("edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f")})
	{
		require(!alice.try_agree(low, output) && output == before);
	}
	sec::x25519_private_key moved{std::move(alice)};
	require(!alice.try_agree(point, output) && output == before);
	require(moved.public_key() == alice_public);
}

/** @brief Compares all bytes with a published Ed25519 signature and rejects changed or noncanonical encodings. */
template <std::size_t N>
void ed25519_vector(std::string_view seed, std::string_view public_key, std::array<byte, N> message, std::string_view signature)
{
	sec::ed25519_signing_key key{hex<32>(seed)};
	auto pk = hex<32>(public_key);
	auto sig = hex<64>(signature);
	require(key.public_key() == pk && key.sign(message) == sig && sec::ed25519_verify(pk, message, sig));
	sec::ed25519_signing_key moved{std::move(key)};
	require(moved.sign(message) == sig);
	auto altered = sig;
	for (unsigned position : {0u, 31u, 32u, 63u})
	{
		altered[position] ^= byte{1};
		require(!sec::ed25519_verify(pk, message, altered));
		altered[position] ^= byte{1};
	}
	auto order = hex<32>("edd3f55c1a631258d69cf7a2def9de1400000000000000000000000000000010");
	std::copy(order.begin(), order.end(), altered.begin() + 32);
	require(!sec::ed25519_verify(pk, message, altered));
	auto noncanonical = hex<32>("edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f");
	require(!sec::ed25519_verify(noncanonical, message, sig));
	std::array<byte, 32> identity{byte{1}};
	require(!sec::ed25519_verify(identity, message, sig));
	std::copy(identity.begin(), identity.end(), altered.begin());
	std::copy(sig.begin() + 32, sig.end(), altered.begin() + 32);
	require(!sec::ed25519_verify(pk, message, altered));
}

void ed25519_vectors()
{
	ed25519_vector("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
				   "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", std::array<byte, 0>{},
				   "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555f"
				   "b8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b");
	ed25519_vector("4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
				   "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", hex<1>("72"),
				   "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da0"
				   "85ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00");
	ed25519_vector("c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7",
				   "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025", hex<2>("af82"),
				   "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18"
				   "ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a");
	sec::ed25519_signing_key prehash{hex<32>("833fe62409237b9d62ec77587520911e9a759cec1d19755b7da901b96dca3d42")};
	auto digest = hex<64>("ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2"
						  "192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f");
	auto sig = hex<64>("98a70222f0b8121aa9d30f813d683f809e462b469c7ff87639499bb94e6dae4131"
					   "f85042463c2a355a2003d062adf5aaa10b8c61e636062aaad11c2a26083406");
	require(prehash.public_key() == hex<32>("ec172b93ad5e563bf4932c70e1245034c35467ef2efd4d64ebf819683467e2bf"));
	require(prehash.sign_prehashed(digest) == sig && sec::ed25519ph_verify(prehash.public_key(), digest, sig));
	require(!sec::ed25519_verify(prehash.public_key(), digest, sig));
}
} // namespace

int main()
{
	x25519_vectors();
	ed25519_vectors();
	std::puts("PASS RFC 7748 exchange and 1000 iterations; RFC 8032 Ed25519/Ed25519ph; rejected encodings and moved keys");
}
