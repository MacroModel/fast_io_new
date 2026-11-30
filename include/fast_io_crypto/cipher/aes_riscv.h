#pragma once

#include "../hash/word_io.h"

namespace fast_io::details::aes
{

struct riscv_aes_block
{
	::std::uint64_t low, high;
};

/** @brief Loads both column pairs of an unaligned AES block in canonical byte order. */
inline riscv_aes_block riscv_aes_load(void const *source) noexcept
{
	auto bytes{static_cast<::std::byte const *>(source)};
	return {crypto_load_le<::std::uint64_t>(bytes), crypto_load_le<::std::uint64_t>(bytes + 8u)};
}

#ifdef FAST_IO_DETAIL_CRYPTO_RISCV_AES_ENCRYPT
/** @brief Computes SubWord using Zkne with four identical AES columns. */
inline ::std::uint_least32_t riscv_aes_sub_word(::std::uint_least32_t word) noexcept
{
	auto const repeated{(static_cast<::std::uint64_t>(word) << 32u) | word};
	::std::uint64_t substituted;
	// Identical columns leave every row unchanged by ShiftRows.
	__asm__("aes64es %0, %1, %1" : "=r"(substituted) : "r"(repeated));
	return static_cast<::std::uint_least32_t>(substituted);
}
#endif

/**
 * @brief Transforms both halves of one AES state with the selected round instructions.
 * @details Both instructions must read the original pair. Early-clobber prevents
 * the first output from aliasing either input before the second operation reads it.
 */
template <bool Inverse, bool Last>
[[gnu::always_inline]] inline void riscv_aes_round(riscv_aes_block &state, riscv_aes_block key) noexcept
{
	riscv_aes_block value;
	if constexpr (Inverse && Last)
	{
		__asm__("aes64ds %0, %2, %3\n\taes64ds %1, %3, %2"
			: "=&r"(value.low), "=r"(value.high) : "r"(state.low), "r"(state.high));
	}
	else if constexpr (Inverse)
	{
		__asm__("aes64dsm %0, %2, %3\n\taes64dsm %1, %3, %2"
			: "=&r"(value.low), "=r"(value.high) : "r"(state.low), "r"(state.high));
	}
	else if constexpr (Last)
	{
		__asm__("aes64es %0, %2, %3\n\taes64es %1, %3, %2"
			: "=&r"(value.low), "=r"(value.high) : "r"(state.low), "r"(state.high));
	}
	else
	{
		__asm__("aes64esm %0, %2, %3\n\taes64esm %1, %3, %2"
			: "=&r"(value.low), "=r"(value.high) : "r"(state.low), "r"(state.high));
	}
	state = {value.low ^ key.low, value.high ^ key.high};
}

/**
 * @brief Processes one or two independent AES blocks with a single canonical key schedule.
 * @details The inverse round transforms the corresponding middle round key before XOR.
 * All loads and stores use fixed offsets, and the instructions have data-independent
 * latency under the RISC-V scalar cryptography extension contract.
 */
template <::std::size_t Rounds, bool Inverse, ::std::size_t Blocks>
inline void riscv_aes_group(::std::uint_least8_t const *schedule, ::std::byte const *first, ::std::byte *out) noexcept
{
	riscv_aes_block states[Blocks];
	auto const initial{riscv_aes_load(schedule + (Inverse ? 16u * Rounds : 0u))};
	for (::std::size_t i{}; i != Blocks; ++i)
	{
		auto const source{riscv_aes_load(first + 16u * i)};
		states[i] = {source.low ^ initial.low, source.high ^ initial.high};
	}
	for (::std::size_t round{1u}; round != Rounds; ++round)
	{
		auto key{riscv_aes_load(schedule + 16u * (Inverse ? Rounds - round : round))};
		if constexpr (Inverse)
		{
			__asm__("aes64im %0, %0" : "+r"(key.low));
			__asm__("aes64im %0, %0" : "+r"(key.high));
		}
		for (auto &state : states) { riscv_aes_round<Inverse, false>(state, key); }
	}
	auto const final{riscv_aes_load(schedule + (Inverse ? 0u : 16u * Rounds))};
	for (::std::size_t i{}; i != Blocks; ++i)
	{
		auto &state{states[i]};
		riscv_aes_round<Inverse, true>(state, final);
		crypto_store_le(out + 16u * i, state.low);
		crypto_store_le(out + 16u * i + 8u, state.high);
	}
}

/** @brief Transforms consecutive complete AES blocks with bounded single-block tails. */
template <::std::size_t Rounds, bool Inverse>
inline void riscv_aes_blocks(::std::uint_least8_t const *schedule, ::std::byte const *first, ::std::size_t count,
	::std::byte *out) noexcept
{
	for (; count >= 2u; count -= 2u, first += 32u, out += 32u)
	{
		riscv_aes_group<Rounds, Inverse, 2u>(schedule, first, out);
	}
	if (count != 0) { riscv_aes_group<Rounds, Inverse, 1u>(schedule, first, out); }
}

} // namespace fast_io::details::aes
