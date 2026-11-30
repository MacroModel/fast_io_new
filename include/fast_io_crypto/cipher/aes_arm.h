#pragma once

namespace fast_io::details::aes
{

using arm_aes_block [[gnu::vector_size(16)]] = ::std::uint64_t;

/** @brief Loads a full block without imposing alignment on the schedule or caller storage. */
inline arm_aes_block load_arm_aes_block(void const *p) noexcept
{
	arm_aes_block value;
	__builtin_memcpy(&value, p, sizeof(value));
	return value;
}

/** @brief Applies InvMixColumns to a state or intermediate round key. */
inline arm_aes_block arm_aes_inverse_mix(arm_aes_block value) noexcept
{
	arm_aes_block out;
	__asm__("aesimc %0.16b, %1.16b" : "=w"(out) : "w"(value));
	return out;
}

/**
 * @brief Applies the keyed substitute and row shift, optionally followed by a column mix.
 * @details AESE and AESD XOR the key before nonlinear substitution. This differs
 * from AESENC and AESDEC, so the full block schedule calls these rounds in its
 * own order. Operands and results stay in vector registers.
 */
template <bool Inverse, bool Mix>
inline arm_aes_block arm_aes_round(arm_aes_block value, arm_aes_block key) noexcept
{
	if constexpr (Inverse)
	{
		__asm__("aesd %0.16b, %1.16b" : "+w"(value) : "w"(key));
		if constexpr (Mix) { value = arm_aes_inverse_mix(value); }
	}
	else
	{
		__asm__("aese %0.16b, %1.16b" : "+w"(value) : "w"(key));
		if constexpr (Mix) { __asm__("aesmc %0.16b, %0.16b" : "+w"(value)); }
	}
	return value;
}

/**
 * @brief Calculates SubWord with hardware substitution and no secret-indexed table.
 * @details Four identical columns are invariant under ShiftRows. AESE with a
 * zero round key substitutes the four bytes of the input independently.
 */
inline ::std::uint_least32_t arm_aes_sub_word(::std::uint_least32_t word) noexcept
{
	auto const both{static_cast<::std::uint64_t>(word) | (static_cast<::std::uint64_t>(word) << 32u)};
	return static_cast<::std::uint_least32_t>(
		arm_aes_round<false, false>(arm_aes_block{both, both}, arm_aes_block{})[0]);
}

/**
 * @brief Transforms independent AES states under the canonical FIPS 197 schedule.
 * @details Encryption mixes each state after its pre-substitution key XOR.
 * For decryption, InvMixColumns is linear, so each intermediate key can be
 * transformed independently and supplied to the following AESD. The outside
 * keys are used unchanged. Key indices depend on the public round number.
 */
template <::std::size_t Rounds, bool Inverse, ::std::size_t Lanes>
inline void arm_aes_permute(::std::uint_least8_t const *keys, arm_aes_block (&states)[Lanes]) noexcept
{
	if constexpr (Inverse)
	{
		auto const initial{load_arm_aes_block(keys + 16u * Rounds)};
		for (auto &state : states) { state = arm_aes_round<true, true>(state, initial); }
		for (::std::size_t r{Rounds - 1u}; r > 1u; --r)
		{
			auto const key{arm_aes_inverse_mix(load_arm_aes_block(keys + 16u * r))};
			for (auto &state : states) { state = arm_aes_round<true, true>(state, key); }
		}
		auto const penultimate{arm_aes_inverse_mix(load_arm_aes_block(keys + 16u))};
		auto const final{load_arm_aes_block(keys)};
		for (auto &state : states) { state = arm_aes_round<true, false>(state, penultimate) ^ final; }
	}
	else
	{
		for (::std::size_t r{}; r != Rounds - 1u; ++r)
		{
			auto const key{load_arm_aes_block(keys + 16u * r)};
			for (auto &state : states) { state = arm_aes_round<false, true>(state, key); }
		}
		auto const penultimate{load_arm_aes_block(keys + 16u * (Rounds - 1u))};
		auto const final{load_arm_aes_block(keys + 16u * Rounds)};
		for (auto &state : states) { state = arm_aes_round<false, false>(state, penultimate) ^ final; }
	}
}

/** @brief Transforms one complete group, including exact in-place source and destination. */
template <::std::size_t Rounds, bool Inverse, ::std::size_t Lanes>
inline void arm_aes_group(::std::uint_least8_t const *keys, ::std::byte const *from, ::std::byte *to) noexcept
{
	arm_aes_block states[Lanes];
	for (::std::size_t i{}; i != Lanes; ++i) { states[i] = load_arm_aes_block(from + 16u * i); }
	arm_aes_permute<Rounds, Inverse>(keys, states);
	for (::std::size_t i{}; i != Lanes; ++i) { __builtin_memcpy(to + 16u * i, &states[i], 16u); }
}

/** @brief Interleaves four AES chains for full groups and finishes one complete block at a time. */
template <::std::size_t Rounds, bool Inverse>
inline void arm_aes_blocks(::std::uint_least8_t const *keys, ::std::byte const *from,
	::std::size_t blocks, ::std::byte *to) noexcept
{
	for (; blocks >= 4u; blocks -= 4u, from += 64u, to += 64u)
	{
		arm_aes_group<Rounds, Inverse, 4u>(keys, from, to);
	}
	for (; blocks != 0; --blocks, from += 16u, to += 16u)
	{
		arm_aes_group<Rounds, Inverse, 1u>(keys, from, to);
	}
}

/**
 * @brief Applies full CTR groups directly to caller storage.
 * @details The counter is the public network-order 128-bit initial value.
 * A group that would carry into the upper word is left for the portable
 * increment path. For accepted groups only the low 64 bits advance.
 */
template <::std::size_t Rounds>
inline ::std::size_t arm_aes_ctr_bulk(::std::uint_least8_t const *keys, ::std::byte *counter,
	::std::byte const *source, ::std::byte *destination, ::std::size_t size) noexcept
{
	auto const bytes{size & ~::std::size_t{63}};
	if (bytes == 0) { return 0; }
	auto const start{load_arm_aes_block(counter)};
	auto const high{start[0]};
	auto low{::fast_io::big_endian(start[1])};
	auto const blocks{bytes / 16u};
	if (blocks > (::std::numeric_limits<::std::uint64_t>::max)() - low) { return 0; }
	for (auto const end{low + blocks}; low != end; low += 4u, source += 64u, destination += 64u)
	{
		arm_aes_block states[4]{
			{high, ::fast_io::big_endian(low)}, {high, ::fast_io::big_endian(low + 1u)},
			{high, ::fast_io::big_endian(low + 2u)}, {high, ::fast_io::big_endian(low + 3u)}};
		arm_aes_permute<Rounds, false>(keys, states);
		for (unsigned i{}; i != 4u; ++i)
		{
			auto const value{states[i] ^ load_arm_aes_block(source + 16u * i)};
			__builtin_memcpy(destination + 16u * i, &value, 16u);
		}
	}
	auto const wired{::fast_io::big_endian(low)};
	__builtin_memcpy(counter + 8u, &wired, 8u);
	return bytes;
}

} // namespace fast_io::details::aes
