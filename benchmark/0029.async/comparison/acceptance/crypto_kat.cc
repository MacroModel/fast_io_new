/** @file @brief Replays the published AES ECB and SHA known-answer results without linking a crypto provider. */
#include <fast_io_crypto.h>

#include <array>
#include <cstring>
#include <iostream>
#include <string>
#include <vector>

namespace
{
using byte = std::byte;

/** @brief Decodes a byte string from the NIST vector stream, including the empty input. */
std::vector<byte> decode(std::string const &text)
{
	std::vector<byte> result;
	if (text == "-")
	{
		return result;
	}
	auto digit = [](unsigned char c) {
		if (c >= '0' && c <= '9') { return c - '0'; }
		if (c >= 'a' && c <= 'f') { return c - 'a' + 10; }
		if (c >= 'A' && c <= 'F') { return c - 'A' + 10; }
		std::abort();
	};
	if (text.size() % 2u)
	{
		std::abort();
	}
	for (std::size_t i{}; i != text.size(); i += 2)
	{
		result.push_back(static_cast<byte>((digit(text[i]) << 4) | digit(text[i + 1])));
	}
	return result;
}

/** @brief Compares encryption and exact in-place decryption with the published cipher and plaintext bytes. */
template <std::size_t N>
bool block(std::vector<byte> const &key, std::vector<byte> const &input, std::vector<byte> const &expected)
{
	if (key.size() != N || input.size() != expected.size() || input.size() % 16u)
	{
		return false;
	}
	fast_io::aes_ctx<N> context(key.data());
	std::vector<byte> result(input.size());
	context.encrypt(input.data(), input.size() / 16u, result.data());
	if (result != expected)
	{
		return false;
	}
	context.decrypt(result.data(), input.size() / 16u, result.data());
	return result == input;
}

/** @brief Compares the complete message digest in the byte order used by the standard. */
template <typename T>
bool digest(std::vector<byte> const &input, std::vector<byte> const &expected)
{
	T context;
	byte empty{};
	auto ptr{input.empty() ? &empty : input.data()};
	context.update(ptr, ptr + input.size());
	context.do_final();
	std::array<byte, T::digest_size> output;
	context.digest_to_byte_ptr(output.data());
	return expected.size() == output.size() && __builtin_memcmp(expected.data(), output.data(), output.size()) == 0;
}
}

/** @brief Processes all known-answer records and checks the full input grammar. */
int main()
{
	std::string algorithm, first, second, third;
	std::size_t count{};
	while (std::cin >> algorithm)
	{
		if (!(std::cin >> first >> second))
		{
			return 2;
		}
		auto value{decode(first)}, expected{decode(second)};
		bool ok{};
		if (algorithm == "AES")
		{
			if (!(std::cin >> third))
			{
				return 2;
			}
			auto encrypted{decode(third)};
			if (value.size() == 16) { ok = block<16>(value, expected, encrypted); }
			else if (value.size() == 24) { ok = block<24>(value, expected, encrypted); }
			else if (value.size() == 32) { ok = block<32>(value, expected, encrypted); }
		}
		else if (algorithm == "SHA1") { ok = digest<fast_io::sha1_context>(value, expected); }
		else if (algorithm == "SHA224") { ok = digest<fast_io::sha224_context>(value, expected); }
		else if (algorithm == "SHA256") { ok = digest<fast_io::sha256_context>(value, expected); }
		else if (algorithm == "SHA384") { ok = digest<fast_io::sha384_context>(value, expected); }
		else if (algorithm == "SHA512") { ok = digest<fast_io::sha512_context>(value, expected); }
		else if (algorithm == "SHA512_224") { ok = digest<fast_io::sha512_224_context>(value, expected); }
		else if (algorithm == "SHA512_256") { ok = digest<fast_io::sha512_256_context>(value, expected); }
		if (!ok)
		{
			std::cerr << algorithm << " vector " << count << " failed\n";
			return 1;
		}
		++count;
	}
	std::cout << count << " NIST known-answer records passed\n";
	return count == 0;
}
