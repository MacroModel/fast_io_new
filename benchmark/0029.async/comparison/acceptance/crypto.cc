/** @file @brief Checks the public symmetric cipher and digest engines against OpenSSL EVP. */
#include <fast_io_crypto.h>
#include <openssl/evp.h>

#include <algorithm>
#include <array>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <random>

namespace
{
using bytes = std::byte;
using prng = std::mt19937_64;
using evp_context = std::unique_ptr<EVP_CIPHER_CTX, decltype(&EVP_CIPHER_CTX_free)>;

/** @brief Stops at the named operation with its deterministic case number. */
[[noreturn]] void mismatch(char const *operation, std::size_t index)
{
	std::fprintf(stderr, "%s mismatch at case %zu\n", operation, index);
	std::exit(1);
}

/** @brief Fills public test fixtures reproducibly without requesting production entropy. */
void fill(prng &generator, bytes *first, std::size_t size)
{
	while (size >= sizeof(std::uint64_t))
	{
		auto word{generator()};
		__builtin_memcpy(first, &word, sizeof(word));
		first += sizeof(word);
		size -= sizeof(word);
	}
	if (size)
	{
		auto word{generator()};
		__builtin_memcpy(first, &word, size);
	}
}

/** @brief Produces an independent unpadded ECB or CTR result using an EVP context. */
bool oracle(EVP_CIPHER_CTX *context, EVP_CIPHER const *algorithm, bytes const *key, bytes const *iv,
			bytes const *input, std::size_t n, bytes *output, bool encrypt)
{
	auto *out{reinterpret_cast<unsigned char *>(output)};
	int count{}, tail{};
	return EVP_CipherInit_ex2(context, algorithm, reinterpret_cast<unsigned char const *>(key),
		reinterpret_cast<unsigned char const *>(iv), static_cast<int>(encrypt), nullptr) == 1 &&
		EVP_CIPHER_CTX_set_padding(context, 0) == 1 &&
		EVP_CipherUpdate(context, out, &count, reinterpret_cast<unsigned char const *>(input), static_cast<int>(n)) == 1 &&
		EVP_CipherFinal_ex(context, out + count, &tail) == 1 &&
		static_cast<std::size_t>(count + tail) == n;
}

/** @brief Verifies the public digest byte order and padding across an independently chosen update boundary. */
template <typename Context>
void digest(EVP_MD const *algorithm, bytes const *input, std::size_t n, std::size_t split, std::size_t index)
{
	Context context;
	context.update(input, input + split);
	context.update(input + split, input + n);
	context.do_final();
	std::array<bytes, Context::digest_size> native{};
	unsigned char expected[EVP_MAX_MD_SIZE];
	unsigned size{};
	context.digest_to_byte_ptr(native.data());
	if (EVP_Digest(input, n, expected, &size, algorithm, nullptr) != 1 || size != native.size() ||
		__builtin_memcmp(native.data(), expected, size) != 0)
	{
		mismatch(EVP_MD_get0_name(algorithm), index);
	}
}

/** @brief Verifies encryption, exact in-place decryption, fragment boundaries and counter carries. */
template <std::size_t N>
void cipher(EVP_CIPHER_CTX *context, EVP_CIPHER const *ecb, EVP_CIPHER const *ctr,
	prng &generator, bytes const *input, std::size_t n, std::size_t split, std::size_t index)
{
	bytes key[N], iv[16], actual[2080], expected[2080];
	fill(generator, key, N);
	fill(generator, iv, 16);
	if ((index & 7u) == 0)
	{
		// Run both carry propagation within the low word and carry into the high word.
		std::fill(iv + 8, iv + 16, bytes{0xff});
		iv[15] = bytes{0xfbu};
	}
	fast_io::aes_ctx<N> block(key);
	auto blocks{n / 16u};
	auto aligned{blocks * 16u};
	block.encrypt(input, blocks, actual);
	if (!oracle(context, ecb, key, nullptr, input, aligned, expected, true) ||
		__builtin_memcmp(actual, expected, aligned) != 0)
	{
		mismatch(EVP_CIPHER_get0_name(ecb), index);
	}
	block.decrypt(actual, blocks, actual);
	if (__builtin_memcmp(actual, input, aligned) != 0)
	{
		mismatch("AES inverse", index);
	}
	fast_io::transcoders::aes_ctr encrypted{key, iv}, decrypted{key, iv};
	actual[n] = bytes{0xa5u};
	encrypted.transform(input, split, actual);
	encrypted.transform(input + split, n - split, actual + split);
	if (!oracle(context, ctr, key, iv, input, n, expected, true) ||
		actual[n] != bytes{0xa5u} || __builtin_memcmp(actual, expected, n) != 0)
	{
		mismatch(EVP_CIPHER_get0_name(ctr), index);
	}
	decrypted.transform(actual, n, actual);
	if (actual[n] != bytes{0xa5u} || __builtin_memcmp(actual, input, n) != 0)
	{
		mismatch("AES-CTR inverse", index);
	}
}
}

/** @brief Runs every oracle until both the elapsed time and case count have been reached. */
int main(int argc, char **argv)
{
	if (argc != 4)
	{
		std::fprintf(stderr, "Usage %s SECONDS MINIMUM_CASES SEED\n", argv[0]);
		return 2;
	}
	auto seconds{std::strtoul(argv[1], nullptr, 10)}, minimum{std::strtoul(argv[2], nullptr, 10)};
	auto seed{std::strtoull(argv[3], nullptr, 10)};
	prng generator(seed);
	evp_context context(EVP_CIPHER_CTX_new(), EVP_CIPHER_CTX_free);
	if (!context)
	{
		return 2;
	}
	using clock = std::chrono::steady_clock;
	auto start{clock::now()};
	auto end{start + std::chrono::seconds(seconds)};
	std::size_t index{};
	constexpr std::size_t edges[]{0, 1, 15, 16, 17, 55, 56, 63, 64, 65, 111, 112, 127, 128, 129, 255, 256, 257, 2048};
	do
	{
		for (unsigned batch{}; batch != 256; ++batch, ++index)
		{
			bytes input[2048];
			auto n{index % 8 == 0 ? edges[generator() % std::size(edges)] : generator() % 513u};
			auto split{generator() % (n + 1)};
			fill(generator, input, n);
			digest<fast_io::md5_context>(EVP_md5(), input, n, split, index);
			digest<fast_io::sha1_context>(EVP_sha1(), input, n, split, index);
			digest<fast_io::sha224_context>(EVP_sha224(), input, n, split, index);
			digest<fast_io::sha256_context>(EVP_sha256(), input, n, split, index);
			digest<fast_io::sha384_context>(EVP_sha384(), input, n, split, index);
			digest<fast_io::sha512_context>(EVP_sha512(), input, n, split, index);
			digest<fast_io::sha512_224_context>(EVP_sha512_224(), input, n, split, index);
			digest<fast_io::sha512_256_context>(EVP_sha512_256(), input, n, split, index);
			cipher<16>(context.get(), EVP_aes_128_ecb(), EVP_aes_128_ctr(), generator, input, n, split, index);
			cipher<24>(context.get(), EVP_aes_192_ecb(), EVP_aes_192_ctr(), generator, input, n, split, index);
			cipher<32>(context.get(), EVP_aes_256_ecb(), EVP_aes_256_ctr(), generator, input, n, split, index);
		}
		if ((index & 0xfffffu) == 0)
		{
			std::printf("verified %zu random cases per algorithm\n", index);
			std::fflush(stdout);
		}
	} while (index < minimum || clock::now() < end);
	std::printf("complete seed=%llu cases_per_algorithm=%zu elapsed_seconds=%.3f reference=%s\n",
		seed, index, std::chrono::duration<double>(clock::now() - start).count(),
		OpenSSL_version(OPENSSL_VERSION));
}
