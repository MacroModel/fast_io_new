#pragma once

#if defined(FAST_IO_DETAIL_CRYPTO_HARDWARE) && defined(__PCLMUL__) && \
	FAST_IO_HAS_BUILTIN(__builtin_ia32_pclmulqdq128) && defined(__CHAR_BIT__) && __CHAR_BIT__ == 8
#define FAST_IO_DETAIL_CRC32_FOLD_X86

using crc32_x86_block [[gnu::vector_size(16)]] = long long;

/** @brief Returns the non-leading coefficients of the selected normal CRC polynomial. */
template <crc32_option option>
inline constexpr ::std::uint_least32_t crc32_polynomial{
	option == crc32_option::crc32 ? 0x04c11db7u : 0x1edc6f41u};

/** @brief Reverses the 32 coefficients of a residue for use with least-significant-bit-first input. */
inline consteval ::std::uint_least32_t crc32_reflect_residue(::std::uint_least32_t normal) noexcept
{
	::std::uint_least32_t reflected{};
	for (unsigned bit{}; bit != 32; ++bit)
	{
		reflected = (reflected << 1) | (normal & 1u);
		normal >>= 1;
	}
	return reflected;
}

/** @brief Computes the reflected remainder of x to the given power modulo the normal polynomial. */
template <crc32_option option>
inline consteval ::std::uint_least32_t crc32_reflected_power(unsigned power) noexcept
{
	::std::uint_least32_t remainder{1};
	while (power-- != 0)
	{
		auto const high{remainder >> 31};
		remainder = ((remainder << 1) & 0xffffffffu) ^ (high * crc32_polynomial<option>);
	}
	return crc32_reflect_residue(remainder);
}

/** @brief Returns the reflected degree-32 divisor with its constant coefficient included. */
template <crc32_option option>
inline constexpr unsigned long long crc32_reflected_divisor{
	(static_cast<unsigned long long>(crc32_reflect_residue(crc32_polynomial<option>)) << 1) | 1u};

/** @brief Inverts the reflected divisor modulo x^32 to cancel the leading 32 coefficients. */
template <crc32_option option>
inline consteval unsigned long long crc32_reflected_reciprocal() noexcept
{
	auto dividend{crc32_reflected_divisor<option>};
	unsigned long long inverse{1};
	for (unsigned bit{1}; bit != 32; ++bit)
	{
		auto const term{dividend & (1ull << bit)};
		inverse ^= term;
		dividend ^= term * crc32_reflected_divisor<option>;
	}
	return inverse;
}

/** @brief Loads a whole block from a range already checked by the folding loop. */
template <typename Block>
inline Block crc32_load_block(::std::byte const *input) noexcept
{
	Block block;
	__builtin_memcpy(__builtin_addressof(block), input, sizeof(Block));
	return block;
}

/**
 * @brief Moves a reflected 128-bit polynomial forward by the given byte distance modulo P(x).
 * @details Reversing the product of a 64-bit lane and a 32-bit residue into 128 bits
 * contributes x^33. The first lane represents the higher 64 polynomial coefficients.
 * Subtract 33 from both exponents and add 64 for the first lane to account for this.
 */
template <crc32_option option, unsigned bytes>
inline crc32_x86_block crc32_fold_x86(crc32_x86_block current) noexcept
{
	constexpr crc32_x86_block powers{
		crc32_reflected_power<option>(8 * bytes + 31), crc32_reflected_power<option>(8 * bytes - 33)};
	return __builtin_ia32_pclmulqdq128(current, powers, 0) ^
		__builtin_ia32_pclmulqdq128(current, powers, 0x11);
}

/**
 * @brief Appends the CRC's implicit 32 zero bits and reduces a folded block to its raw remainder.
 * @details Each multiply replaces the highest coefficients with a congruent lower polynomial.
 * The first two steps leave 96 then 64 coefficients. Multiplication by the truncated reflected
 * reciprocal determines the 32-bit quotient, which cancels the lowest reflected word.
 */
template <crc32_option option>
inline ::std::uint_least32_t crc32_reduce_x86(crc32_x86_block block) noexcept
{
	constexpr crc32_x86_block powers{
		static_cast<long long>(crc32_reflected_power<option>(96)) << 1,
		static_cast<long long>(crc32_reflected_power<option>(64)) << 1};
	auto const small{__builtin_ia32_pclmulqdq128(block, powers, 0) ^ crc32_x86_block{block[1], 0}};
	using words [[gnu::vector_size(16)]] = unsigned;
	auto const lanes{__builtin_bit_cast(words, small)};
#if FAST_IO_HAS_BUILTIN(__builtin_shufflevector)
	auto const tail{__builtin_shufflevector(lanes, words{}, 1, 2, 3, 4)};
	auto const leading{__builtin_shufflevector(lanes, words{}, 0, 4, 4, 4)};
#else
	words const tail{lanes[1], lanes[2], lanes[3], 0};
	words const leading{lanes[0], 0, 0, 0};
#endif
	auto const last{__builtin_bit_cast(crc32_x86_block, tail) ^
		__builtin_ia32_pclmulqdq128(__builtin_bit_cast(crc32_x86_block, leading), powers, 0x10)};
	constexpr crc32_x86_block divisor{
		static_cast<long long>(crc32_reflected_reciprocal<option>()),
		static_cast<long long>(crc32_reflected_divisor<option>)};
	auto const quotient{__builtin_ia32_pclmulqdq128(last, divisor, 0)};
	auto const low_quotient{__builtin_bit_cast(words, quotient) & words{0xffffffffu, 0, 0, 0}};
	auto const rem{last ^ __builtin_ia32_pclmulqdq128(__builtin_bit_cast(crc32_x86_block, low_quotient),
		divisor, 0x10)};
	return __builtin_bit_cast(words, rem)[1];
}

#if defined(__AVX2__) && defined(__VPCLMULQDQ__) && \
	(FAST_IO_HAS_BUILTIN(__builtin_ia32_pclmulqdq256) || FAST_IO_HAS_BUILTIN(__builtin_ia32_vpclmulqdq_v4di))
#define FAST_IO_CRC32_X86_WIDE_FOLD
using crc32_x86_wide_block [[gnu::vector_size(32)]] = long long;

/** @brief Folds two 128-bit streams with one vector carry-less multiply per half. */
template <crc32_option option, unsigned bytes>
inline crc32_x86_wide_block crc32_fold_x86(crc32_x86_wide_block current) noexcept
{
	constexpr auto lo{crc32_reflected_power<option>(8 * bytes + 31)};
	constexpr auto hi{crc32_reflected_power<option>(8 * bytes - 33)};
	constexpr crc32_x86_wide_block powers{lo, hi, lo, hi};
#if defined(__clang__)
	return __builtin_ia32_pclmulqdq256(current, powers, 0) ^
		__builtin_ia32_pclmulqdq256(current, powers, 0x11);
#else
	return __builtin_ia32_vpclmulqdq_v4di(current, powers, 0) ^
		__builtin_ia32_vpclmulqdq_v4di(current, powers, 0x11);
#endif
}
#endif

/**
 * @brief Updates an existing CRC across a nonempty range of complete 16-byte blocks.
 * @details Independent lanes represent interleaved blocks at fixed distances. Each fold
 * advances a lane by that distance. Recombining at the original spacing preserves the
 * polynomial of the stream, including any prior CRC injected into the first block.
 * The caller has established that at least one block is available.
 */
template <crc32_option option>
[[__gnu__::__noinline__]] inline ::std::uint_least32_t crc32_fold_blocks_x86(::std::uint_least32_t crc,
	::std::byte const *first, ::std::size_t size) noexcept
{
	crc32_x86_block current;
#ifdef FAST_IO_CRC32_X86_WIDE_FOLD
	if (size >= 128)
	{
		using wide = crc32_x86_wide_block;
		auto a{crc32_load_block<wide>(first) ^ wide{static_cast<long long>(crc), 0, 0, 0}};
		auto b{crc32_load_block<wide>(first + 32)};
		auto c{crc32_load_block<wide>(first + 64)};
		auto d{crc32_load_block<wide>(first + 96)};
		for (first += 128, size -= 128; size >= 128; first += 128, size -= 128)
		{
			a = crc32_fold_x86<option, 128>(a) ^ crc32_load_block<wide>(first);
			b = crc32_fold_x86<option, 128>(b) ^ crc32_load_block<wide>(first + 32);
			c = crc32_fold_x86<option, 128>(c) ^ crc32_load_block<wide>(first + 64);
			d = crc32_fold_x86<option, 128>(d) ^ crc32_load_block<wide>(first + 96);
		}
		auto const ab{crc32_fold_x86<option, 32>(a) ^ b};
		auto const cd{crc32_fold_x86<option, 32>(c) ^ d};
		auto const combined{crc32_fold_x86<option, 64>(ab) ^ cd};
#if FAST_IO_HAS_BUILTIN(__builtin_shufflevector)
		current = crc32_fold_x86<option, 16>(__builtin_shufflevector(combined, combined, 0, 1)) ^
			__builtin_shufflevector(combined, combined, 2, 3);
#else
		current = crc32_fold_x86<option, 16>(crc32_x86_block{combined[0], combined[1]}) ^
			crc32_x86_block{combined[2], combined[3]};
#endif
	}
	else
#endif
	if (size >= 64)
	{
		using block = crc32_x86_block;
		auto a{crc32_load_block<block>(first) ^ block{static_cast<long long>(crc), 0}};
		auto b{crc32_load_block<block>(first + 16)};
		auto c{crc32_load_block<block>(first + 32)};
		auto d{crc32_load_block<block>(first + 48)};
		for (first += 64, size -= 64; size >= 64; first += 64, size -= 64)
		{
			a = crc32_fold_x86<option, 64>(a) ^ crc32_load_block<block>(first);
			b = crc32_fold_x86<option, 64>(b) ^ crc32_load_block<block>(first + 16);
			c = crc32_fold_x86<option, 64>(c) ^ crc32_load_block<block>(first + 32);
			d = crc32_fold_x86<option, 64>(d) ^ crc32_load_block<block>(first + 48);
		}
		auto const ab{crc32_fold_x86<option, 16>(a) ^ b};
		auto const cd{crc32_fold_x86<option, 16>(c) ^ d};
		current = crc32_fold_x86<option, 32>(ab) ^ cd;
	}
	else
	{
		current = crc32_load_block<crc32_x86_block>(first) ^
			crc32_x86_block{static_cast<long long>(crc), 0};
		first += 16;
		size -= 16;
	}
	for (; size >= 16; first += 16, size -= 16)
	{
		current = crc32_fold_x86<option, 16>(current) ^ crc32_load_block<crc32_x86_block>(first);
	}
	return crc32_reduce_x86<option>(current);
}
#undef FAST_IO_CRC32_X86_WIDE_FOLD
#endif
