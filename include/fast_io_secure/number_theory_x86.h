#pragma once

#if defined(FAST_IO_DETAIL_CRYPTO_HARDWARE) && defined(__x86_64__) && defined(__BMI2__) && defined(__ADX__) && defined(__SIZEOF_INT128__) && \
	(defined(__clang__) || defined(__GNUC__))
#define FAST_IO_MONTGOMERY_X86_ADX

#define FAST_IO_MONTGOMERY_ADX_LIMB(offset, previous, next) \
	"{mulxq " offset "(%[src]), %[lo], %[" next "]|mulx %[" next "], %[lo], QWORD PTR [%[src] + " offset "]}\n\t" \
	"{adcxq %c[shift]+" offset "(%[dst]), %[lo]|adcx %[lo], QWORD PTR [%[dst] + %c[shift] + " offset "]}\n\t" \
	"{adoxq %[" previous "], %[lo]|adox %[lo], %[" previous "]}\n\t" \
	"{movq %[lo], " offset "(%[dst])|mov QWORD PTR [%[dst] + " offset "], %[lo]}\n\t"

/**
 * @brief Adds a fixed number of products to a limb array using two independent carry chains.
 * @details MULX leaves flags unchanged. The carry chains for the existing limb
 * and the previous high product are independent until they meet in the next
 * limb. The final ADCX and ADOX add both carries to the high product. This
 * loop accesses the same limbs in the same order for every factor and input.
 * Reduce consumes the zero-producing limb first and stores each following
 * limb one place to the left. Folding that shift into the stores avoids
 * copying the accumulator between Montgomery steps.
 */
template <::std::size_t N, bool Reduce = false>
	requires (N >= 16u && N % 4u == 0)
inline crypto_limb montgomery_addmul_x86(crypto_limb *destination, crypto_limb const *source,
	crypto_limb multiplier) noexcept
{
	::std::size_t groups{N / 4u - static_cast<unsigned>(Reduce)};
	crypto_limb even{};
	if constexpr (Reduce)
	{
		// The canceled low limb is zero. Start the shifted store at the following limb.
		even = static_cast<crypto_limb>((static_cast<crypto_wide_limb>(*source++) * multiplier +
			destination[0]) >> crypto_limb_bits);
	}
	crypto_limb low, odd, zero;
	__asm__(
		"{xorq %[zero], %[zero]|xor %[zero], %[zero]}\n"
		".Lfast_io_adx_loop%=:\n\t"
		FAST_IO_MONTGOMERY_ADX_LIMB("0", "even", "odd")
		FAST_IO_MONTGOMERY_ADX_LIMB("8", "odd", "even")
		FAST_IO_MONTGOMERY_ADX_LIMB("16", "even", "odd")
		FAST_IO_MONTGOMERY_ADX_LIMB("24", "odd", "even")
		"{leaq 32(%[src]), %[src]|lea %[src], [%[src] + 32]}\n\t"
		"{leaq 32(%[dst]), %[dst]|lea %[dst], [%[dst] + 32]}\n\t"
		"{leaq -1(%%rcx), %%rcx|lea rcx, [rcx - 1]}\n\t"
		"jrcxz .Lfast_io_adx_end%=\n\t"
		"jmp .Lfast_io_adx_loop%=\n"
		".Lfast_io_adx_end%=:\n\t"
		".if %c[shift]\n\t"
		FAST_IO_MONTGOMERY_ADX_LIMB("0", "even", "odd")
		FAST_IO_MONTGOMERY_ADX_LIMB("8", "odd", "even")
		FAST_IO_MONTGOMERY_ADX_LIMB("16", "even", "odd")
		"{movq %[odd], %[even]|mov %[even], %[odd]}\n\t"
		".endif\n\t"
		"{adcxq %[zero], %[even]|adcx %[even], %[zero]}\n\t"
		"{adoxq %[zero], %[even]|adox %[even], %[zero]}"
		: [src] "+&r"(source), [dst] "+&r"(destination), "+c"(groups),
		  [lo] "=&r"(low), [even] "+&r"(even), [odd] "=&r"(odd), [zero] "=&r"(zero)
		: "d"(multiplier), [shift] "i"(Reduce ? crypto_limb_bytes : 0u)
		: "cc", "memory");
	return even;
}

#undef FAST_IO_MONTGOMERY_ADX_LIMB
#endif
