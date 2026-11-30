/** @file @brief Independently checks AES block backends and compares whole-buffer throughput to OpenSSL EVP. */
#include "meter.h"
#include <array>
#include <bit>
#include <cstdio>
#include <cstring>
#include <memory>
#include <openssl/evp.h>
#include <vector>
#include <fast_io_crypto.h>

namespace
{
using byte = std::byte;
using ctx_ptr = std::unique_ptr<EVP_CIPHER_CTX, decltype(&EVP_CIPHER_CTX_free)>;

/** @brief Builds an independent unpadded EVP block-cipher context matching the supplied fast_io key. */
template <std::size_t N>
ctx_ptr oracle(byte const *key, bool inverse)
{
	auto cipher{N == 16 ? EVP_aes_128_ecb() : N == 24 ? EVP_aes_192_ecb() : EVP_aes_256_ecb()};
	ctx_ptr ctx{EVP_CIPHER_CTX_new(), EVP_CIPHER_CTX_free};
	if (!ctx || EVP_CipherInit_ex(ctx.get(), cipher, nullptr, reinterpret_cast<unsigned char const *>(key), nullptr, !inverse) != 1 ||
		EVP_CIPHER_CTX_set_padding(ctx.get(), 0) != 1) { std::abort(); }
	return ctx;
}

/** @brief Requires EVP to consume complete blocks and emit exactly their size. */
void run_evp(EVP_CIPHER_CTX *ctx, byte const *src, std::size_t blocks, byte *dest)
{
	int written{};
	if (EVP_CipherUpdate(ctx, reinterpret_cast<unsigned char *>(dest), &written,
		reinterpret_cast<unsigned char const *>(src), static_cast<int>(16 * blocks)) != 1 ||
		written != static_cast<int>(16 * blocks)) { std::abort(); }
}

/** @brief Tests every small remainder around 4- and 16-block groups with unaligned and overlapping-in-place operands. */
template <std::size_t N>
void verify(byte const *key)
{
	fast_io::aes_ctx<N> fast{key};
	auto ref{oracle<N>(key, false)};
	std::array<byte, 16 * 260> plain{}, expected{}, actual{};
	for (std::size_t i{}; i < plain.size(); ++i) { plain[i] = static_cast<byte>((i * 79u + (i >> 3)) & 255u); }
	for (auto offset : {0u, 1u, 7u, 15u})
	{
		for (unsigned n{}; n <= 257; ++n)
		{
			auto *src{plain.data() + offset};
			auto *dest{actual.data() + offset};
			run_evp(ref.get(), src, n, expected.data());
			fast.encrypt(src, n, dest);
			if (std::memcmp(expected.data(), dest, 16u * n)) { std::abort(); }
			fast.decrypt(dest, n, dest);
			if (std::memcmp(src, dest, 16u * n)) { std::abort(); }
			fast.encrypt(dest, n, dest);
			fast.decrypt(dest, n, expected.data());
			if (std::memcmp(src, expected.data(), 16u * n)) { std::abort(); }
		}
	}
}

/** @brief Measures runtime-selected encrypt/decrypt calls on fresh operands and checks the final bytes after timing. */
template <std::size_t N>
void sample(byte const *key, int fd, unsigned reps)
{
	fast_io::aes_ctx<N> fast{key};
	constexpr unsigned blocks{4096};
	std::vector<byte> input(16 * blocks), output(input.size()), expected(input.size());
	for (std::size_t i{}; i != input.size(); ++i) { input[i] = static_cast<byte>((i*131u + (i>>5)) & 255u); }
	for (bool inverse : {false, true})
	{
		auto ref{oracle<N>(key, inverse)};
		run_evp(ref.get(), input.data(), blocks, expected.data());
		for (bool evp : {false, true})
		{
			auto measurement{matrix_begin(fd)};
			for (unsigned i{}; i != reps; ++i)
			{
				if (evp) { run_evp(ref.get(), input.data(), blocks, output.data()); }
				else if (inverse) { fast.decrypt(input.data(), blocks, output.data()); }
				else { fast.encrypt(input.data(), blocks, output.data()); }
				// Force the entire destination to be observable at each iteration.
				asm volatile("" : : "r"(output.data()) : "memory");
			}
			auto const cycles{matrix_end(fd, &measurement)};
			if (expected != output) { std::abort(); }
			std::printf("%zu,%s,%s,%u,%zu,%llu,%llu\n", N*8, inverse ? "decrypt" : "encrypt",
				evp ? "OpenSSL" : "fast_io", reps, input.size(), (unsigned long long)measurement.ns, (unsigned long long)cycles);
		}
	}
}
} // namespace

/** @brief Runs independent correctness trials before opening the timed hardware window. */
int main(int argc, char **argv)
{
	std::array<byte,32> key{};
	for (std::size_t i{}; i != key.size(); ++i) { key[i] = static_cast<byte>(i); }
	verify<16>(key.data()); verify<24>(key.data()); verify<32>(key.data());
	if (argc == 1) { return 0; }
	int fd{matrix_meter()};
	auto reps{static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10))};
	sample<16>(key.data(), fd, reps); sample<24>(key.data(), fd, reps); sample<32>(key.data(), fd, reps);
	close(fd);
}
