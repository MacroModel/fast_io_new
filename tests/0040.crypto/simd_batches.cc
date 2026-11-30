#include <fast_io_crypto/cipher/chacha20.h>
#include <fast_io_crypto/hash/blake3.h>
#include <algorithm>
#include <array>
#include <cstdlib>

namespace
{

using byte = std::byte;

constexpr std::size_t maximum_length{2u * 4096u + 1u};
constexpr byte guard{0x9b};

/** @brief Fails in optimized and debug builds when an invariant is violated. */
void check(bool result)
{
	if (!result) { std::abort(); }
}

/** @brief Generates deterministic bytes and boundary selections for repeatable differential tests. */
std::uint32_t next(std::uint32_t &state)
{
	state ^= state << 13u;
	state ^= state >> 17u;
	state ^= state << 5u;
	return state;
}

/** @brief Computes RFC 8439 blocks through the scalar permutation and explicit little-endian storage. */
#if defined(__mips_msa) && defined(__MIPSEB__) && defined(__GNUC__) && !defined(__clang__)
// Keep GCC's MSA vectorizer out of the independent scalar reference.
[[gnu::noinline, gnu::optimize("no-tree-vectorize")]]
#endif
void scalar_chacha(std::array<byte, 32> const &key, std::array<byte, 12> const &nonce, std::uint32_t counter,
	std::span<byte const> input, std::span<byte> output)
{
	using namespace fast_io::details;
	std::uint32_t words[8];
	for (std::size_t i{}; i != 8u; ++i) { words[i] = crypto_load_le<std::uint32_t>(key.data() + 4u * i); }
	auto state{chacha_initialize(words, nonce.data(), counter)};
	for (std::size_t p{}; p < input.size(); p += 64u, ++state[12])
	{
		auto result{state};
		chacha_permute(result);
		byte stream[64];
		for (unsigned i{}; i != 16u; ++i) { crypto_store_le(stream + i * 4u, result[i] + state[i]); }
		for (std::size_t i{}; i != std::min<std::size_t>(64u, input.size() - p); ++i)
		{
			output[p + i] = stream[i] ^ input[p + i];
		}
	}
}

/** @brief Checks exact in-place operation, guards and the last legal block range. */
void chacha_case(std::size_t size, unsigned alignment, std::uint32_t &random)
{
	std::array<byte, 32> key;
	std::array<byte, 12> nonce;
	for (auto &b : key) { b = static_cast<byte>(next(random) & 255u); }
	for (auto &b : nonce) { b = static_cast<byte>(next(random) & 255u); }
	std::array<byte, maximum_length + 32u> input, expected, actual;
	input.fill(guard);
	actual.fill(guard);
	expected.fill(guard);
	auto message{std::span{input}.subspan(alignment, size)};
	auto out{std::span{actual}.subspan(alignment, size)};
	for (auto &b : message) { b = static_cast<byte>(next(random) & 255u); }
	auto const blocks{static_cast<std::uint32_t>((size + 63u) / 64u)};
	auto const last_start{UINT32_MAX - blocks + 1u};
	fast_io::chacha20_key cipher{key};
	scalar_chacha(key, nonce, last_start, message, std::span{expected}.subspan(alignment, size));
	check(cipher.try_xor(nonce, last_start, message, out) && actual == expected);
	check(cipher.try_xor(nonce, last_start, out, out) && actual == input);
	if (blocks > 1u) { check(!cipher.try_xor(nonce, last_start + 1u, out, out) && actual == input); }
}

#ifdef FAST_IO_CRYPTO_ARM_SVE
/** @brief Compares high chunk-counter carry against one independent BLAKE3 compression chain per lane. */
void blake_counter_carry(std::uint32_t &random)
{
	using namespace fast_io::details;
	if (auto const lanes{arm_crypto_lanes()}; lanes >= blake3_sve_minimum_lanes)
	{
		std::array<byte, arm_crypto_max_lanes * blake3_chunk_bytes> input;
		blake3_cv actual[arm_crypto_max_lanes];
		for (auto &b : input) { b = static_cast<byte>(next(random) & 255u); }
		constexpr std::uint64_t first{0x12345678fffffffcULL};
		blake3_hash_chunks_sve(input.data(), blake3_default_key, first, 0u, actual, lanes);
		for (std::size_t i{}; i != lanes; ++i)
		{
			auto cv{blake3_default_key};
			for (unsigned block{}; block != 16u; ++block)
			{
				std::uint32_t message[16];
				blake3_load_block(message, input.data() + i * blake3_chunk_bytes + block * blake3_block_bytes);
				auto const flags{(block == 0 ? blake3_chunk_start : 0u) |
					(block == 15u ? blake3_chunk_end : 0u)};
				blake3_compress<false, false>(cv, message, first + i, 64u, flags, cv.lane);
			}
			check(std::ranges::equal(actual[i].lane, cv.lane));
		}
	}
}
#endif

} // namespace

int main()
{
	std::uint32_t random{0x510e527fu};
	chacha_case(0u, 0u, random);
	chacha_case(1u, 31u, random);
	chacha_case(maximum_length, 15u, random);
	// Cover all valid SVE vector lengths and both sides of every batch boundary.
	for (unsigned lanes{4}; lanes <= 64u; lanes += 4u)
	{
		for (std::size_t batches{1}; batches <= 2u; ++batches)
		{
			auto const size_here{batches * lanes * 64u};
			chacha_case(size_here - 1u, lanes % 32u, random);
			chacha_case(size_here, (lanes + 1u) % 32u, random);
			chacha_case(size_here + 1u, (lanes + 2u) % 32u, random);
		}
	}
	for (unsigned i{}; i != 128u; ++i)
	{
		chacha_case(next(random) % maximum_length, i % 32u, random);
	}
#ifdef FAST_IO_CRYPTO_ARM_SVE
	blake_counter_carry(random);
#endif
	return 0;
}
