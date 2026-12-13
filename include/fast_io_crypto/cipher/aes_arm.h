#pragma once

#include "../details/arm_scalable.h"

namespace fast_io::details::aes
{

using arm_aes_block [[gnu::vector_size(16)]] = ::std::uint64_t;

/** @brief Loads a full block without imposing alignment on the schedule or caller storage. */
[[gnu::always_inline]] inline arm_aes_block load_arm_aes_block(void const *p) noexcept
{
	arm_aes_block value;
	__builtin_memcpy(&value, p, sizeof(value));
	return value;
}

/** @brief Applies InvMixColumns to a state or intermediate round key. */
[[gnu::always_inline]] inline arm_aes_block arm_aes_inverse_mix(arm_aes_block value) noexcept
{
	arm_aes_block out;
	__asm__("aesimc %0.16b, %1.16b" : "=w"(out) : "w"(value));
	return out;
}

/**
 * @brief Applies the keyed substitute and row shift, optionally followed by a column mix.
 * @details Fuses `aese+aesmc` and `aesd+aesimc` in single inline-asm blocks to guarantee
 * instruction-pair adjacency for Apple Silicon / Armv9 crypto macro-fusion.
 */
template <bool Inverse, bool Mix>
[[gnu::always_inline]] inline arm_aes_block arm_aes_round(arm_aes_block value, arm_aes_block key) noexcept
{
	if constexpr (Inverse)
	{
		if constexpr (Mix)
		{
			__asm__("aesd %0.16b, %1.16b\n\taesimc %0.16b, %0.16b" : "+w"(value) : "w"(key));
		}
		else
		{
			__asm__("aesd %0.16b, %1.16b" : "+w"(value) : "w"(key));
		}
	}
	else
	{
		if constexpr (Mix)
		{
			__asm__("aese %0.16b, %1.16b\n\taesmc %0.16b, %0.16b" : "+w"(value) : "w"(key));
		}
		else
		{
			__asm__("aese %0.16b, %1.16b" : "+w"(value) : "w"(key));
		}
	}
	return value;
}

/**
 * @brief Calculates SubWord with hardware substitution and no secret-indexed table.
 */
inline ::std::uint_least32_t arm_aes_sub_word(::std::uint_least32_t word) noexcept
{
	auto const both{static_cast<::std::uint64_t>(word) | (static_cast<::std::uint64_t>(word) << 32u)};
	return static_cast<::std::uint_least32_t>(
		arm_aes_round<false, false>(arm_aes_block{both, both}, arm_aes_block{})[0]);
}

/** @brief Preloads all `Rounds + 1` round keys into vector registers (pre-applying `aesimc` once on decrypt). */
template <::std::size_t Rounds, bool Inverse>
[[gnu::always_inline]] inline void arm_aes_load_schedule(
	::std::uint_least8_t const *keys, arm_aes_block (&rk)[Rounds + 1u]) noexcept
{
	if constexpr (Inverse)
	{
		rk[0] = load_arm_aes_block(keys + 16u * Rounds);
		for (::std::size_t r{1u}; r != Rounds; ++r)
		{
			rk[r] = arm_aes_inverse_mix(load_arm_aes_block(keys + 16u * (Rounds - r)));
		}
		rk[Rounds] = load_arm_aes_block(keys);
	}
	else
	{
		for (::std::size_t r{}; r != Rounds + 1u; ++r)
		{
			rk[r] = load_arm_aes_block(keys + 16u * r);
		}
	}
}

/** @brief Scrubs register-resident round keys after bulk encryption/decryption. */
template <::std::size_t Count>
[[gnu::always_inline]] inline void arm_aes_scrub_schedule(arm_aes_block (&rk)[Count]) noexcept
{
	for (::std::size_t i{}; i != Count; ++i)
	{
		rk[i] = arm_aes_block{};
		__asm__ __volatile__("" : "+w"(rk[i]));
	}
}

template <bool Inverse, bool Mix, ::std::size_t Lanes, ::std::size_t... I>
[[gnu::always_inline]] inline void arm_aes_round_lanes_impl(
	arm_aes_block (&states)[Lanes], arm_aes_block rk, ::std::index_sequence<I...>) noexcept
{
	((states[I] = arm_aes_round<Inverse, Mix>(states[I], rk)), ...);
}

template <::std::size_t Rounds, bool Inverse, ::std::size_t Lanes, ::std::size_t... R>
[[gnu::always_inline]] inline void arm_aes_permute_preloaded_impl(
	arm_aes_block const (&rk)[Rounds + 1u], arm_aes_block (&states)[Lanes],
	::std::index_sequence<R...>) noexcept
{
	(arm_aes_round_lanes_impl<Inverse, true>(states, rk[R], ::std::make_index_sequence<Lanes>{}), ...);
}

/** @brief Permutes `Lanes` independent AES states using preloaded register-resident round keys. */
template <::std::size_t Rounds, bool Inverse, ::std::size_t Lanes>
[[gnu::always_inline]] inline void arm_aes_permute_preloaded(
	arm_aes_block const (&rk)[Rounds + 1u], arm_aes_block (&states)[Lanes]) noexcept
{
	arm_aes_permute_preloaded_impl<Rounds, Inverse>(rk, states, ::std::make_index_sequence<Rounds - 1u>{});
	for (::std::size_t i{}; i != Lanes; ++i)
	{
		states[i] = arm_aes_round<Inverse, false>(states[i], rk[Rounds - 1u]) ^ rk[Rounds];
	}
}

/** @brief Transforms one complete group using preloaded round keys, supporting exact in-place operation. */
template <::std::size_t Rounds, bool Inverse, ::std::size_t Lanes>
[[gnu::always_inline]] inline void arm_aes_group_preloaded(
	arm_aes_block const (&rk)[Rounds + 1u], ::std::byte const *from, ::std::byte *to) noexcept
{
	arm_aes_block states[Lanes];
	for (::std::size_t i{}; i != Lanes; ++i)
	{
		states[i] = load_arm_aes_block(from + 16u * i);
	}
	arm_aes_permute_preloaded<Rounds, Inverse>(rk, states);
	for (::std::size_t i{}; i != Lanes; ++i)
	{
		__builtin_memcpy(to + 16u * i, &states[i], 16u);
	}
}

#if defined(FAST_IO_CRYPTO_ARM_SVE) && defined(__ARM_FEATURE_SVE2_AES)
/**
 * @brief Scalable Armv9 SVE2-AES 4-vector pipelined ECB block transform.
 */
template <::std::size_t Rounds, bool Inverse>
[[gnu::noinline]] inline ::std::size_t arm_sve2_aes_blocks(::std::uint_least8_t const *keys,
														   ::std::byte const *from, ::std::size_t blocks, ::std::byte *to, ::std::size_t vl_bytes) noexcept
{
	auto const vec_blocks{vl_bytes / 16u};
	auto const batch_blocks{4u * vec_blocks};
	if (blocks < batch_blocks)
	{
		return 0;
	}
	__SVBool_t p_all;
	__asm__("ptrue %0.b" : "=Upl"(p_all));
	::std::size_t done{};
	for (; blocks >= batch_blocks; blocks -= batch_blocks, done += batch_blocks, from += 4u * vl_bytes, to += 4u * vl_bytes)
	{
		__SVUint8_t s0, s1, s2, s3, rk;
		__asm__ volatile(
			"ld1b {%0.b}, %4/z, [%5, #0, mul vl]\n\t"
			"ld1b {%1.b}, %4/z, [%5, #1, mul vl]\n\t"
			"ld1b {%2.b}, %4/z, [%5, #2, mul vl]\n\t"
			"ld1b {%3.b}, %4/z, [%5, #3, mul vl]"
			: "=&w"(s0), "=&w"(s1), "=&w"(s2), "=&w"(s3)
			: "Upl"(p_all), "r"(from)
			: "memory");
		if constexpr (Inverse)
		{
			__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(rk) : "Upl"(p_all), "r"(keys + 16u * Rounds), "m"(*(keys + 16u * Rounds)));
			__asm__(
				"aesd %0.b, %0.b, %4.b\n\taesimc %0.b, %0.b\n\t"
				"aesd %1.b, %1.b, %4.b\n\taesimc %1.b, %1.b\n\t"
				"aesd %2.b, %2.b, %4.b\n\taesimc %2.b, %2.b\n\t"
				"aesd %3.b, %3.b, %4.b\n\taesimc %3.b, %3.b"
				: "+&w"(s0), "+&w"(s1), "+&w"(s2), "+&w"(s3) : "w"(rk));
			for (::std::size_t r{Rounds - 1u}; r > 1u; --r)
			{
				auto mixed_k{arm_aes_inverse_mix(load_arm_aes_block(keys + 16u * r))};
				__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(rk) : "Upl"(p_all), "r"(&mixed_k), "m"(mixed_k));
				::fast_io::secure_clear(&mixed_k, sizeof(mixed_k));
				__asm__(
					"aesd %0.b, %0.b, %4.b\n\taesimc %0.b, %0.b\n\t"
					"aesd %1.b, %1.b, %4.b\n\taesimc %1.b, %1.b\n\t"
					"aesd %2.b, %2.b, %4.b\n\taesimc %2.b, %2.b\n\t"
					"aesd %3.b, %3.b, %4.b\n\taesimc %3.b, %3.b"
					: "+&w"(s0), "+&w"(s1), "+&w"(s2), "+&w"(s3) : "w"(rk));
			}
			auto penult_k{arm_aes_inverse_mix(load_arm_aes_block(keys + 16u))};
			__SVUint8_t fk;
			__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(rk) : "Upl"(p_all), "r"(&penult_k), "m"(penult_k));
			::fast_io::secure_clear(&penult_k, sizeof(penult_k));
			__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(fk) : "Upl"(p_all), "r"(keys), "m"(*keys));
			__asm__(
				"aesd %0.b, %0.b, %4.b\n\teor %0.d, %0.d, %5.d\n\t"
				"aesd %1.b, %1.b, %4.b\n\teor %1.d, %1.d, %5.d\n\t"
				"aesd %2.b, %2.b, %4.b\n\teor %2.d, %2.d, %5.d\n\t"
				"aesd %3.b, %3.b, %4.b\n\teor %3.d, %3.d, %5.d"
				: "+&w"(s0), "+&w"(s1), "+&w"(s2), "+&w"(s3) : "w"(rk), "w"(fk));
		}
		else
		{
			for (::std::size_t r{}; r != Rounds - 1u; ++r)
			{
				__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(rk) : "Upl"(p_all), "r"(keys + 16u * r), "m"(*(keys + 16u * r)));
				__asm__(
					"aese %0.b, %0.b, %4.b\n\taesmc %0.b, %0.b\n\t"
					"aese %1.b, %1.b, %4.b\n\taesmc %1.b, %1.b\n\t"
					"aese %2.b, %2.b, %4.b\n\taesmc %2.b, %2.b\n\t"
					"aese %3.b, %3.b, %4.b\n\taesmc %3.b, %3.b"
					: "+&w"(s0), "+&w"(s1), "+&w"(s2), "+&w"(s3) : "w"(rk));
			}
			__SVUint8_t fk;
			__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(rk) : "Upl"(p_all), "r"(keys + 16u * (Rounds - 1u)), "m"(*(keys + 16u * (Rounds - 1u))));
			__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(fk) : "Upl"(p_all), "r"(keys + 16u * Rounds), "m"(*(keys + 16u * Rounds)));
			__asm__(
				"aese %0.b, %0.b, %4.b\n\teor %0.d, %0.d, %5.d\n\t"
				"aese %1.b, %1.b, %4.b\n\teor %1.d, %1.d, %5.d\n\t"
				"aese %2.b, %2.b, %4.b\n\teor %2.d, %2.d, %5.d\n\t"
				"aese %3.b, %3.b, %4.b\n\teor %3.d, %3.d, %5.d"
				: "+&w"(s0), "+&w"(s1), "+&w"(s2), "+&w"(s3) : "w"(rk), "w"(fk));
		}
		__asm__ volatile(
			"st1b {%0.b}, %4, [%5, #0, mul vl]\n\t"
			"st1b {%1.b}, %4, [%5, #1, mul vl]\n\t"
			"st1b {%2.b}, %4, [%5, #2, mul vl]\n\t"
			"st1b {%3.b}, %4, [%5, #3, mul vl]"
			:
			: "w"(s0), "w"(s1), "w"(s2), "w"(s3), "Upl"(p_all), "r"(to)
			: "memory");
	}
	return done;
}

/**
 * @brief Scalable Armv9 SVE2-AES 4-vector pipelined CTR transform across arbitrary SVE vector lengths (128..2048 bits).
 */
template <::std::size_t Rounds>
[[gnu::noinline]] inline ::std::size_t arm_sve2_aes_ctr_bulk(::std::uint_least8_t const *keys,
															 ::std::uint64_t high, ::std::uint64_t &low, ::std::byte const *&source, ::std::byte *&destination,
															 ::std::size_t blocks, ::std::size_t vl_bytes) noexcept
{
	auto const vec_blocks{vl_bytes / 16u};
	auto const batch_blocks{4u * vec_blocks};
	if (blocks < batch_blocks)
	{
		return 0;
	}
	__SVBool_t p_all, p_d;
	__asm__("ptrue %0.b\n\tptrue %1.d" : "=&Upl"(p_all), "=Upl"(p_d));
	__SVUint64_t z_high, z_qoff;
	__asm__(
		"mov %0.d, %2\n\t"
		"index %1.d, #0, #1\n\t"
		"lsr %1.d, %1.d, #1"
		: "=&w"(z_high), "=&w"(z_qoff)
		: "r"(high));

	auto make_ctr_vec = [&](::std::uint64_t base_low) noexcept -> __SVUint8_t {
		__SVUint8_t out;
		__SVUint64_t tmp;
		__asm__(
			"mov %1.d, %3\n\t"
			"add %1.d, %1.d, %4.d\n\t"
			"revb %1.d, %2/m, %1.d\n\t"
			"trn1 %0.d, %5.d, %1.d"
			: "=&w"(out), "=&w"(tmp)
			: "Upl"(p_d), "r"(base_low), "w"(z_qoff), "w"(z_high));
		return out;
	};

	::std::size_t done_bytes{};
	auto const batch_bytes{4u * vl_bytes};
	for (; blocks >= batch_blocks; blocks -= batch_blocks, low += batch_blocks,
								   source += batch_bytes, destination += batch_bytes, done_bytes += batch_bytes)
	{
		__SVUint8_t s0{make_ctr_vec(low)};
		__SVUint8_t s1{make_ctr_vec(low + vec_blocks)};
		__SVUint8_t s2{make_ctr_vec(low + 2u * vec_blocks)};
		__SVUint8_t s3{make_ctr_vec(low + 3u * vec_blocks)};
		__SVUint8_t rk;
		for (::std::size_t r{}; r != Rounds - 1u; ++r)
		{
			__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(rk) : "Upl"(p_all), "r"(keys + 16u * r), "m"(*(keys + 16u * r)));
			__asm__(
				"aese %0.b, %0.b, %4.b\n\taesmc %0.b, %0.b\n\t"
				"aese %1.b, %1.b, %4.b\n\taesmc %1.b, %1.b\n\t"
				"aese %2.b, %2.b, %4.b\n\taesmc %2.b, %2.b\n\t"
				"aese %3.b, %3.b, %4.b\n\taesmc %3.b, %3.b"
				: "+&w"(s0), "+&w"(s1), "+&w"(s2), "+&w"(s3) : "w"(rk));
		}
		__SVUint8_t fk, m0, m1, m2, m3;
		__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(rk) : "Upl"(p_all), "r"(keys + 16u * (Rounds - 1u)), "m"(*(keys + 16u * (Rounds - 1u))));
		__asm__("ld1rqb {%0.b}, %1/z, [%2]" : "=w"(fk) : "Upl"(p_all), "r"(keys + 16u * Rounds), "m"(*(keys + 16u * Rounds)));
		__asm__ volatile(
			"ld1b {%4.b}, %8/z, [%9, #0, mul vl]\n\t"
			"ld1b {%5.b}, %8/z, [%9, #1, mul vl]\n\t"
			"ld1b {%6.b}, %8/z, [%9, #2, mul vl]\n\t"
			"ld1b {%7.b}, %8/z, [%9, #3, mul vl]\n\t"
			"aese %0.b, %0.b, %11.b\n\teor %0.d, %0.d, %12.d\n\teor %0.d, %0.d, %4.d\n\t"
			"aese %1.b, %1.b, %11.b\n\teor %1.d, %1.d, %12.d\n\teor %1.d, %1.d, %5.d\n\t"
			"aese %2.b, %2.b, %11.b\n\teor %2.d, %2.d, %12.d\n\teor %2.d, %2.d, %6.d\n\t"
			"aese %3.b, %3.b, %11.b\n\teor %3.d, %3.d, %12.d\n\teor %3.d, %3.d, %7.d\n\t"
			"st1b {%0.b}, %8, [%10, #0, mul vl]\n\t"
			"st1b {%1.b}, %8, [%10, #1, mul vl]\n\t"
			"st1b {%2.b}, %8, [%10, #2, mul vl]\n\t"
			"st1b {%3.b}, %8, [%10, #3, mul vl]"
			: "+&w"(s0), "+&w"(s1), "+&w"(s2), "+&w"(s3),
			  "=&w"(m0), "=&w"(m1), "=&w"(m2), "=&w"(m3)
			: "Upl"(p_all), "r"(source), "r"(destination), "w"(rk), "w"(fk)
			: "memory");
	}
	return done_bytes;
}
#endif

/** @brief Byte-reverses the upper 64-bit lane (`[1]`) of a 128-bit counter vector in NEON without touching lane `[0]`. */
[[gnu::always_inline]] inline arm_aes_block arm_aes_bswap_low64(arm_aes_block v) noexcept
{
#if defined(__aarch64__) && !defined(__AARCH64EB__)
	using u8x16 [[gnu::vector_size(16)]] = unsigned char;
	auto const b{__builtin_bit_cast(u8x16, v)};
	auto const r{__builtin_shufflevector(b, b, 0, 1, 2, 3, 4, 5, 6, 7, 15, 14, 13, 12, 11, 10, 9, 8)};
	return __builtin_bit_cast(arm_aes_block, r);
#else
	return arm_aes_block{v[0], ::fast_io::big_endian(v[1])};
#endif
}

/** @brief Interleaves eight AES chains with preloaded register-resident round keys (and SVE2-AES dispatch when wide). */
template <::std::size_t Rounds, bool Inverse>
inline void arm_aes_blocks(::std::uint_least8_t const *keys, ::std::byte const *from,
						   ::std::size_t blocks, ::std::byte *to) noexcept
{
	if (blocks == 0u)
	{
		return;
	}
#if defined(FAST_IO_CRYPTO_ARM_SVE) && defined(__ARM_FEATURE_SVE2_AES)
	if (blocks >= 16u)
	{
		auto const lanes{::fast_io::details::arm_crypto_lanes()};
		if (lanes > 4u && ::fast_io::details::arm_crypto_lanes_allowed(lanes))
		{
			auto const done{arm_sve2_aes_blocks<Rounds, Inverse>(keys, from, blocks, to, lanes * 4u)};
			blocks -= done;
			from += done * 16u;
			to += done * 16u;
		}
	}
#endif
	arm_aes_block rk[Rounds + 1u];
	arm_aes_load_schedule<Rounds, Inverse>(keys, rk);
	for (; blocks >= 8u; blocks -= 8u, from += 128u, to += 128u)
	{
		arm_aes_group_preloaded<Rounds, Inverse, 8u>(rk, from, to);
	}
	for (; blocks >= 4u; blocks -= 4u, from += 64u, to += 64u)
	{
		arm_aes_group_preloaded<Rounds, Inverse, 4u>(rk, from, to);
	}
	for (; blocks != 0u; --blocks, from += 16u, to += 16u)
	{
		arm_aes_group_preloaded<Rounds, Inverse, 1u>(rk, from, to);
	}
	arm_aes_scrub_schedule(rk);
}

/**
 * @brief Applies full CTR groups directly to caller storage using 8-block pipelined NEON AESE/AESMC with preloaded round keys.
 */
template <::std::size_t Rounds>
inline ::std::size_t arm_aes_ctr_bulk(::std::uint_least8_t const *keys, ::std::byte *counter,
									  ::std::byte const *source, ::std::byte *destination, ::std::size_t size) noexcept
{
	auto const bytes{size & ~::std::size_t{63}};
	if (bytes == 0)
	{
		return 0;
	}
	auto const start{load_arm_aes_block(counter)};
	auto const high{start[0]};
	auto low{::fast_io::big_endian(start[1])};
	auto blocks{bytes / 16u};
	if (blocks > (::std::numeric_limits<::std::uint64_t>::max)() - low)
	{
		return 0;
	}

#if defined(FAST_IO_CRYPTO_ARM_SVE) && defined(__ARM_FEATURE_SVE2_AES)
	if (blocks >= 8u)
	{
		auto const lanes{::fast_io::details::arm_crypto_lanes()};
		if (lanes >= 4u && ::fast_io::details::arm_crypto_lanes_allowed(lanes))
		{
			auto const sve_bytes{arm_sve2_aes_ctr_bulk<Rounds>(keys, high, low, source, destination, blocks, lanes * 4u)};
			blocks -= sve_bytes / 16u;
		}
	}
#endif

	arm_aes_block rk[Rounds + 1u];
	arm_aes_load_schedule<Rounds, false>(keys, rk);

	arm_aes_block ctr_base{high, low};
	constexpr arm_aes_block step8{0u, 8u};
	for (; blocks >= 8u; blocks -= 8u, low += 8u, source += 128u, destination += 128u)
	{
		arm_aes_block states[8]{
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 0u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 1u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 2u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 3u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 4u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 5u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 6u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 7u})};
		ctr_base += step8;
		arm_aes_permute_preloaded<Rounds, false>(rk, states);
		arm_aes_block const in0{load_arm_aes_block(source + 0u)};
		arm_aes_block const in1{load_arm_aes_block(source + 16u)};
		arm_aes_block const in2{load_arm_aes_block(source + 32u)};
		arm_aes_block const in3{load_arm_aes_block(source + 48u)};
		arm_aes_block const in4{load_arm_aes_block(source + 64u)};
		arm_aes_block const in5{load_arm_aes_block(source + 80u)};
		arm_aes_block const in6{load_arm_aes_block(source + 96u)};
		arm_aes_block const in7{load_arm_aes_block(source + 112u)};
		states[0] ^= in0;
		states[1] ^= in1;
		states[2] ^= in2;
		states[3] ^= in3;
		states[4] ^= in4;
		states[5] ^= in5;
		states[6] ^= in6;
		states[7] ^= in7;
		__builtin_memcpy(destination + 0u, &states[0], 16u);
		__builtin_memcpy(destination + 16u, &states[1], 16u);
		__builtin_memcpy(destination + 32u, &states[2], 16u);
		__builtin_memcpy(destination + 48u, &states[3], 16u);
		__builtin_memcpy(destination + 64u, &states[4], 16u);
		__builtin_memcpy(destination + 80u, &states[5], 16u);
		__builtin_memcpy(destination + 96u, &states[6], 16u);
		__builtin_memcpy(destination + 112u, &states[7], 16u);
	}
	for (; blocks >= 4u; blocks -= 4u, low += 4u, source += 64u, destination += 64u)
	{
		arm_aes_block states[4]{
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 0u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 1u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 2u}),
			arm_aes_bswap_low64(ctr_base + arm_aes_block{0u, 3u})};
		ctr_base += arm_aes_block{0u, 4u};
		arm_aes_permute_preloaded<Rounds, false>(rk, states);
		for (unsigned i{}; i != 4u; ++i)
		{
			auto const value{states[i] ^ load_arm_aes_block(source + 16u * i)};
			__builtin_memcpy(destination + 16u * i, &value, 16u);
		}
	}
	arm_aes_scrub_schedule(rk);
	auto const wired{::fast_io::big_endian(low)};
	__builtin_memcpy(counter + 8u, &wired, 8u);
	return bytes;
}

} // namespace fast_io::details::aes
