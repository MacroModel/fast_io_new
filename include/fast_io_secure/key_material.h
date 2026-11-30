#pragma once
#include "../fast_io_crypto/primitives.h"
#include <array>
#include <span>

namespace fast_io::secure::details
{
using bytes_view = ::std::span<::std::byte const>;

inline unsigned char *octets(::std::byte *p) noexcept { return reinterpret_cast<unsigned char *>(p); }
inline unsigned char const *octets(::std::byte const *p) noexcept { return reinterpret_cast<unsigned char const *>(p); }

template <::std::size_t N>
struct private_bytes
{
	::std::array<::std::byte,N> value{};
	private_bytes() = default;
	private_bytes(private_bytes const &) = delete;
	private_bytes &operator=(private_bytes const &) = delete;
	private_bytes(private_bytes &&other) noexcept : value(other.value) { other.clear(); }
	void clear() noexcept { ::fast_io::secure_clear(value.data(),N); }
	~private_bytes() { clear(); }
};

inline void hash_part(auto &hash, bytes_view part) noexcept
{
	if (!part.empty()) hash.update(part.data(),part.data()+part.size());
}

template <::std::size_t N>
inline bytes_view label_bytes(char8_t const (&label)[N]) noexcept
{
	return {reinterpret_cast<::std::byte const *>(label),N-1};
}

/**
 * @brief Computes HMAC with a fixed-output hash and its compression block size.
 * @details The encoding and pad handling are independent of key contents.
 * The destination may alias an input that has already been absorbed.
 */
template <typename Hash, ::std::size_t Block, typename... Parts>
inline void fixed_hash_hmac(bytes_view key, ::std::byte *result, Parts const &...parts) noexcept
{
	Hash hash;
	::fast_io::secure_clear_guard erase_hash{&hash,1};
	private_bytes<Block + Hash::digest_size> message;
	::std::span<::std::byte, Block> pad{message.value.data(), Block};
	if (key.size() > Block)
	{
		hash_part(hash,key);
		hash.do_final();
		hash.digest_to_byte_ptr(pad.data());
		hash.reset();
	}
	else if (!key.empty()) ::fast_io::freestanding::my_memcpy(pad.data(),key.data(),key.size());
	for (auto &b : pad) b ^= ::std::byte{0x36};
	hash_part(hash,pad);
	(hash_part(hash,parts),...);
	hash.do_final();
	// Build the outer pad and inner digest as one contiguous hash input.
	hash.digest_to_byte_ptr(message.value.data() + Block);
	hash.reset();
	for (auto &b : pad) b ^= ::std::byte{0x36 ^ 0x5c};
	hash_part(hash,message.value);
	hash.do_final();
	hash.digest_to_byte_ptr(result);
}

/** @brief Preserves the existing SHA-256 HMAC interface for TLS, HPKE and AEAD. */
template <typename... Parts>
inline void sha256_hmac(bytes_view key, ::std::byte *result, Parts const &...parts) noexcept
{
	fixed_hash_hmac<::fast_io::sha256_context, 64>(key, result, parts...);
}
} // namespace fast_io::secure::details
