/** @file @brief Measures equivalent per-message digests and initialized CTR streams with the native core PMU. */
#include <fast_io_crypto.h>
#include <openssl/evp.h>
#include "../transform-matrix/meter.h"

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <memory>

namespace
{
using byte = std::byte;
alignas(64) byte input[1u << 16], output[sizeof(input) + 64];

/** @brief Records one bounded PMU window, excluding setup and result formatting. */
template <typename Fn>
void measure(int meter, char const *algorithm, char const *provider, unsigned round, std::size_t n, Fn operation)
{
	auto repetitions{8u * 1024u * 1024u / n};
	auto measurement{matrix_begin(meter)};
	for (std::size_t i{}; i != repetitions; ++i)
	{
		asm volatile("" ::: "memory");
		operation();
	}
	auto cycles{matrix_end(meter, &measurement)};
	auto elapsed{measurement.ns};
	auto count{n * repetitions};
	std::printf("%u,%s,%s,%zu,%zu,%llu,%llu,%.6f,%.4f\n", round, algorithm, provider, n, repetitions,
		static_cast<unsigned long long>(elapsed), static_cast<unsigned long long>(cycles),
		static_cast<double>(cycles) / count, count * 1e9 / elapsed / (1u << 20));
}

/** @brief Coordinates equal input sizes and reverses provider order on successive rounds. */
template <typename Own, typename Ref>
void compare(int meter, char const *algorithm, unsigned round, std::size_t n, Own own, Ref reference)
{
	if (round & 1u)
	{
		measure(meter, algorithm, "openssl", round, n, reference);
		measure(meter, algorithm, "fast_io", round, n, own);
	}
	else
	{
		measure(meter, algorithm, "fast_io", round, n, own);
		measure(meter, algorithm, "openssl", round, n, reference);
	}
}

/** @brief Reinitializes digest state for each complete message and preserves its finalized bytes. */
template <typename Context>
void digest(int meter, char const *label, char const *name, unsigned round, std::size_t n)
{
	std::unique_ptr<EVP_MD_CTX, decltype(&EVP_MD_CTX_free)> evp(EVP_MD_CTX_new(), EVP_MD_CTX_free);
	std::unique_ptr<EVP_MD, decltype(&EVP_MD_free)> md(EVP_MD_fetch(nullptr, name, nullptr), EVP_MD_free);
	auto own = [&] {
		Context state;
		state.update(input, input + n);
		state.do_final();
		state.digest_to_byte_ptr(output);
	};
	auto reference = [&] {
		unsigned produced{};
		if (EVP_DigestInit_ex2(evp.get(), md.get(), nullptr) != 1 ||
			EVP_DigestUpdate(evp.get(), input, n) != 1 ||
			EVP_DigestFinal_ex(evp.get(), reinterpret_cast<unsigned char *>(output), &produced) != 1 ||
			produced != Context::digest_size)
		{
			std::abort();
		}
	};
	if (!evp || !md)
	{
		std::abort();
	}
	compare(meter, label, round, n, own, reference);
}

/** @brief Uses previously initialized ciphers to measure the steady-state CTR update path. */
template <std::size_t N>
void ctr(int meter, char const *label, char const *name, unsigned round, std::size_t n)
{
	byte key[N]{}, iv[16]{};
	for (std::size_t i{}; i != N; ++i) { key[i] = static_cast<byte>(i); }
	fast_io::transcoders::aes_ctr<N> cipher{key, iv};
	std::unique_ptr<EVP_CIPHER_CTX, decltype(&EVP_CIPHER_CTX_free)> evp(EVP_CIPHER_CTX_new(), EVP_CIPHER_CTX_free);
	std::unique_ptr<EVP_CIPHER, decltype(&EVP_CIPHER_free)> method(EVP_CIPHER_fetch(nullptr, name, nullptr), EVP_CIPHER_free);
	if (!evp || !method || EVP_EncryptInit_ex2(evp.get(), method.get(),
		reinterpret_cast<unsigned char const *>(key), reinterpret_cast<unsigned char const *>(iv), nullptr) != 1)
	{
		std::abort();
	}
	auto own = [&] { cipher.transform(input, n, output); };
	auto reference = [&] {
		int produced{};
		if (EVP_EncryptUpdate(evp.get(), reinterpret_cast<unsigned char *>(output), &produced,
			reinterpret_cast<unsigned char const *>(input), static_cast<int>(n)) != 1 || produced != static_cast<int>(n))
		{
			std::abort();
		}
	};
	compare(meter, label, round, n, own, reference);
}
}

/** @brief Emits paired core-cycle and throughput observations for reused CTR and complete SHA-2 messages. */
int main(int argc, char **argv)
{
	if (argc != 2)
	{
		return 2;
	}
	auto rounds{std::strtoul(argv[1], nullptr, 10)};
	for (std::size_t i{}; i != sizeof(input); ++i) { input[i] = static_cast<byte>(i ^ (i >> 8u)); }
	int meter{matrix_meter()};
	std::puts("round,algorithm,provider,bytes,repetitions,elapsed_ns,core_cycles,cycles_per_byte,MiB_s");
	constexpr std::size_t sizes[]{16, 64, 256, 4096, sizeof(input)};
	for (unsigned round{}; round != rounds; ++round)
	{
		for (auto n : sizes)
		{
			ctr<16>(meter, "AES-128-CTR", "AES-128-CTR", round, n);
			ctr<24>(meter, "AES-192-CTR", "AES-192-CTR", round, n);
			ctr<32>(meter, "AES-256-CTR", "AES-256-CTR", round, n);
			digest<fast_io::sha256_context>(meter, "SHA-256", "SHA-256", round, n);
			digest<fast_io::sha512_context>(meter, "SHA-512", "SHA-512", round, n);
		}
	}
	close(meter);
}
