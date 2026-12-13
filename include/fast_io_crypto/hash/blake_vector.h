#pragma once

#include "../details/target.h"

#ifdef FAST_IO_DETAIL_CRYPTO_VECTOR128
#define FAST_IO_BLAKE_VECTOR

namespace fast_io::details
{

using blake_u32x4 [[gnu::vector_size(16)]] = ::std::uint32_t;

#if defined(FAST_IO_DETAIL_CRYPTO_VECTOR256) || (defined(__aarch64__) && defined(__ARM_NEON))
using blake_u64x4 [[gnu::vector_size(32)]] = ::std::uint64_t;
using blake_u32x8 [[gnu::vector_size(32)]] = ::std::uint32_t;
#define FAST_IO_BLAKE_WIDE256
#endif

/** @brief Routes byte-aligned rotations to the target's single shuffle instruction. */
template <unsigned Width, unsigned Count, typename V, ::std::size_t... I>
[[gnu::always_inline]] inline V blake_vector_rotate_bytes(V value, ::std::index_sequence<I...>) noexcept
{
	using bytes [[gnu::vector_size(sizeof(V))]] = ::std::uint8_t;
	auto const input{::std::bit_cast<bytes>(value)};
	return ::std::bit_cast<V>(__builtin_shufflevector(input, input,
		(I / (Width / 8u) * (Width / 8u) + (I + Count / 8u) % (Width / 8u))...));
}

/** @brief Rotates each unsigned lane right independently. */
template <unsigned Width, unsigned Count, typename V>
[[gnu::always_inline]] inline V blake_vector_rotate(V value) noexcept
{
#if defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__)
	if constexpr (sizeof(V) == 16u && Width == 32u && Count == 16u)
	{
		V out;
		__asm__("rev32 %0.8h, %1.8h" : "=w"(out) : "w"(value));
		return out;
	}
	if constexpr (sizeof(V) == 16u && Width == 32u && (Count == 12u || Count == 7u))
	{
		V out;
		__asm__("ushr %0.4s, %1.4s, #%c2\n\tsli %0.4s, %1.4s, #%c3"
				: "=&w"(out)
				: "w"(value), "i"(Count), "i"(32u - Count));
		return out;
	}
	if constexpr (sizeof(V) == 32u && Width == 32u && (Count == 16u || Count == 12u || Count == 7u))
	{
		blake_u32x4 lo{__builtin_shufflevector(value, value, 0, 1, 2, 3)};
		blake_u32x4 hi{__builtin_shufflevector(value, value, 4, 5, 6, 7)};
		lo = blake_vector_rotate<32u, Count>(lo);
		hi = blake_vector_rotate<32u, Count>(hi);
		return __builtin_shufflevector(lo, hi, 0, 1, 2, 3, 4, 5, 6, 7);
	}
	if constexpr (sizeof(V) == 16u && Width == 64u && Count == 63u)
	{
		V out;
		__asm__("add %0.2d, %1.2d, %1.2d\n\tsri %0.2d, %1.2d, #63"
				: "=&w"(out)
				: "w"(value));
		return out;
	}
#endif
#if defined(__SSSE3__) || defined(__ARM_NEON) || defined(__wasm_simd128__)
	if constexpr (sizeof(V) < 64u && Count % 8u == 0 && ::std::endian::native == ::std::endian::little)
	{
		return blake_vector_rotate_bytes<Width, Count>(value, ::std::make_index_sequence<sizeof(V)>{});
	}
#endif
	return (value >> Count) | (value << (Width - Count));
}

/** @brief Fused `(lhs ^ rhs) >>> Count`, exploiting Armv8.2-SHA3 `xar.2d` on 64-bit BLAKE2b / BLAKE2bp lanes. */
template <unsigned Width, unsigned Count, typename V>
[[gnu::always_inline]] inline V blake_vector_xor_ror(V lhs, V rhs) noexcept
{
#if defined(FAST_IO_DETAIL_CRYPTO_ARM_SHA3) && \
	((defined(FAST_IO_CRYPTO_ARM_SHA3) && FAST_IO_CRYPTO_ARM_SHA3) || \
	 (!defined(FAST_IO_CRYPTO_ARM_SHA3) && (defined(__APPLE__) || defined(__ARM_FEATURE_SHA3))))
	if constexpr (Width == 64u && sizeof(V) == 16u)
	{
		V out;
		__asm__("xar %0.2d, %1.2d, %2.2d, #%c3" : "=w"(out) : "w"(lhs), "w"(rhs), "i"(Count));
		return out;
	}
	if constexpr (Width == 64u && sizeof(V) == 32u)
	{
		using u64x2 [[gnu::vector_size(16)]] = ::std::uint64_t;
		u64x2 l0{__builtin_shufflevector(lhs, lhs, 0, 1)};
		u64x2 l1{__builtin_shufflevector(lhs, lhs, 2, 3)};
		u64x2 r0{__builtin_shufflevector(rhs, rhs, 0, 1)};
		u64x2 r1{__builtin_shufflevector(rhs, rhs, 2, 3)};
		u64x2 o0, o1;
		__asm__("xar %0.2d, %2.2d, %3.2d, #%c6\n\txar %1.2d, %4.2d, %5.2d, #%c6"
				: "=&w"(o0), "=w"(o1)
				: "w"(l0), "w"(r0), "w"(l1), "w"(r1), "i"(Count));
		return __builtin_shufflevector(o0, o1, 0, 1, 2, 3);
	}
#endif
	return blake_vector_rotate<Width, Count>(lhs ^ rhs);
}

/** @brief Executes the BLAKE G function on equally positioned independent words. */
template <unsigned Width, unsigned R1, unsigned R2, unsigned R3, unsigned R4, typename V>
[[gnu::always_inline]] inline void blake_vector_mix(V &a, V &b, V &c, V &d, V x, V y) noexcept
{
	a = a + b + x;
	d = blake_vector_xor_ror<Width, R1>(d, a);
	c += d;
	b = blake_vector_xor_ror<Width, R2>(b, c);
	a = a + b + y;
	d = blake_vector_xor_ror<Width, R3>(d, a);
	c += d;
	b = blake_vector_xor_ror<Width, R4>(b, c);
}

/** @brief Executes one round across independent hashes arranged by message word. */
template <unsigned Width, unsigned R1, unsigned R2, unsigned R3, unsigned R4, typename V, typename Schedule>
[[gnu::always_inline]] inline void blake_independent_round(V (&v)[16], V const (&m)[16], Schedule const &s) noexcept
{
	blake_vector_mix<Width, R1, R2, R3, R4>(v[0], v[4], v[8], v[12], m[s[0]], m[s[1]]);
	blake_vector_mix<Width, R1, R2, R3, R4>(v[1], v[5], v[9], v[13], m[s[2]], m[s[3]]);
	blake_vector_mix<Width, R1, R2, R3, R4>(v[2], v[6], v[10], v[14], m[s[4]], m[s[5]]);
	blake_vector_mix<Width, R1, R2, R3, R4>(v[3], v[7], v[11], v[15], m[s[6]], m[s[7]]);
	blake_vector_mix<Width, R1, R2, R3, R4>(v[0], v[5], v[10], v[15], m[s[8]], m[s[9]]);
	blake_vector_mix<Width, R1, R2, R3, R4>(v[1], v[6], v[11], v[12], m[s[10]], m[s[11]]);
	blake_vector_mix<Width, R1, R2, R3, R4>(v[2], v[7], v[8], v[13], m[s[12]], m[s[13]]);
	blake_vector_mix<Width, R1, R2, R3, R4>(v[3], v[4], v[9], v[14], m[s[14]], m[s[15]]);
}

/** @brief Uses four SIMD lanes for the four G calls in each half-round. */
template <unsigned Width, unsigned R1, unsigned R2, unsigned R3, unsigned R4, typename V, typename Word, typename Schedule>
[[gnu::always_inline]] inline void blake_vector_row_round(V &a, V &b, V &c, V &d, Word const (&m)[16], Schedule const &s) noexcept
{
	blake_vector_mix<Width, R1, R2, R3, R4>(a, b, c, d,
		V{m[s[0]], m[s[2]], m[s[4]], m[s[6]]}, V{m[s[1]], m[s[3]], m[s[5]], m[s[7]]});
	b = __builtin_shufflevector(b, b, 1, 2, 3, 0);
	c = __builtin_shufflevector(c, c, 2, 3, 0, 1);
	d = __builtin_shufflevector(d, d, 3, 0, 1, 2);
	blake_vector_mix<Width, R1, R2, R3, R4>(a, b, c, d,
		V{m[s[8]], m[s[10]], m[s[12]], m[s[14]]}, V{m[s[9]], m[s[11]], m[s[13]], m[s[15]]});
	b = __builtin_shufflevector(b, b, 3, 0, 1, 2);
	c = __builtin_shufflevector(c, c, 2, 3, 0, 1);
	d = __builtin_shufflevector(d, d, 1, 2, 3, 0);
}

/** @brief Selects two words from each source in every 128-bit lane. */
template <unsigned I, unsigned J, unsigned K, unsigned L, typename V>
[[gnu::always_inline]] inline V blake3_join_words(V left, V right) noexcept
{
	if constexpr (sizeof(V) == 32u)
	{
		return __builtin_shufflevector(left, right, I, J, 8u + K, 8u + L, I + 4u, J + 4u, 12u + K, 12u + L);
	}
	else
	{
		return __builtin_shufflevector(left, right, I, J, 4u + K, 4u + L);
	}
}

/** @brief Forms a scheduled message row from four 128-bit message packs via compile-time shuffles. */
template <unsigned I, unsigned J, unsigned K, unsigned L, typename V>
[[gnu::always_inline]] inline V blake3_gather_row(V const (&packs)[4]) noexcept
{
	if constexpr (I / 4u == J / 4u && K / 4u == L / 4u)
	{
		return blake3_join_words<I % 4u, J % 4u, K % 4u, L % 4u>(packs[I / 4u], packs[K / 4u]);
	}
	else if constexpr (I / 4u == J / 4u)
	{
		auto const right{blake3_join_words<K % 4u, K % 4u, L % 4u, L % 4u>(packs[K / 4u], packs[L / 4u])};
		return blake3_join_words<I % 4u, J % 4u, 0u, 2u>(packs[I / 4u], right);
	}
	else if constexpr (K / 4u == L / 4u)
	{
		auto const left{blake3_join_words<I % 4u, I % 4u, J % 4u, J % 4u>(packs[I / 4u], packs[J / 4u])};
		return blake3_join_words<0u, 2u, K % 4u, L % 4u>(left, packs[K / 4u]);
	}
	else
	{
		auto const left{blake3_join_words<I % 4u, I % 4u, J % 4u, J % 4u>(packs[I / 4u], packs[J / 4u])};
		auto const right{blake3_join_words<K % 4u, K % 4u, L % 4u, L % 4u>(packs[K / 4u], packs[L / 4u])};
		return blake3_join_words<0u, 2u, 0u, 2u>(left, right);
	}
}

/** @brief Rotates one state row by words, independently in each 128-bit lane. */
template <unsigned R, typename V>
[[gnu::always_inline]] inline V blake3_shift_row(V value) noexcept
{
	if constexpr (sizeof(V) == 32u)
	{
		return __builtin_shufflevector(value, value,
			R, (R + 1u) % 4u, (R + 2u) % 4u, (R + 3u) % 4u,
			R + 4u, (R + 1u) % 4u + 4u, (R + 2u) % 4u + 4u, (R + 3u) % 4u + 4u);
	}
	else
	{
		return __builtin_shufflevector(value, value, R, (R + 1u) % 4u, (R + 2u) % 4u, (R + 3u) % 4u);
	}
}

} // namespace fast_io::details
#endif
