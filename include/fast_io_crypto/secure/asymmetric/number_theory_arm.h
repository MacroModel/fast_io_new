#pragma once

#if defined(FAST_IO_DETAIL_CRYPTO_HARDWARE) && defined(__aarch64__) && !defined(__AARCH64EB__) && \
	defined(__SIZEOF_INT128__) && (defined(__clang__) || defined(__GNUC__))
#define FAST_IO_MONTGOMERY_ARM64

/** @brief Single limb AArch64 `(carry_out : lo_out) = s * mul + carry + d` in 6 flag-safe instructions. */
FAST_IO_GNU_ALWAYS_INLINE inline void arm64_madd_limb(
	crypto_limb &lo_out, crypto_limb &carry, crypto_limb s, crypto_limb mul, crypto_limb d) noexcept
{
	crypto_limb lo, hi;
	__asm__(
		"mul %[lo], %[s], %[mul]\n\t"
		"umulh %[hi], %[s], %[mul]\n\t"
		"adds %[lo], %[lo], %[carry]\n\t"
		"adc %[hi], %[hi], xzr\n\t"
		"adds %[lo], %[lo], %[d]\n\t"
		"adc %[carry], %[hi], xzr"
		: [lo] "=&r"(lo), [hi] "=&r"(hi), [carry] "+&r"(carry)
		: [s] "r"(s), [mul] "r"(mul), [d] "r"(d)
		: "cc");
	lo_out = lo;
}

template <unsigned ShiftLimbs, ::std::size_t... I>
FAST_IO_GNU_ALWAYS_INLINE inline void montgomery_addmul_count_arm64_impl(
	crypto_limb *destination, crypto_limb const *source, crypto_limb multiplier,
	crypto_limb &carry, ::std::index_sequence<I...>) noexcept
{
	(arm64_madd_limb(destination[I], carry, source[I], multiplier, destination[I + ShiftLimbs]), ...);
}

template <::std::size_t Count, unsigned ShiftLimbs = 0u>
	requires(Count >= 1u)
FAST_IO_GNU_ALWAYS_INLINE inline crypto_limb montgomery_addmul_count_arm64(
	crypto_limb *destination, crypto_limb const *source, crypto_limb multiplier, crypto_limb initial_carry = 0u) noexcept
{
	crypto_limb carry{initial_carry};
	montgomery_addmul_count_arm64_impl<ShiftLimbs>(
		destination, source, multiplier, carry, ::std::make_index_sequence<Count>{});
	return carry;
}

/** @brief Branchless constant-time final conditional subtraction on 256-bit Montgomery candidate `[t4 : t3..t0]`. */
FAST_IO_GNU_ALWAYS_INLINE inline fixed_nat<4> montgomery_reduce_arm64_4(
	crypto_limb t0, crypto_limb t1, crypto_limb t2, crypto_limb t3, crypto_limb t4,
	fixed_nat<4> const &m) noexcept
{
	crypto_limb s0, s1, s2, s3, borrow_hi;
	__asm__(
		"subs %[s0], %[t0], %[m0]\n\t"
		"sbcs %[s1], %[t1], %[m1]\n\t"
		"sbcs %[s2], %[t2], %[m2]\n\t"
		"sbcs %[s3], %[t3], %[m3]\n\t"
		"sbcs %[bh], %[t4], xzr\n\t"
		"csel %[t0], %[s0], %[t0], hs\n\t"
		"csel %[t1], %[s1], %[t1], hs\n\t"
		"csel %[t2], %[s2], %[t2], hs\n\t"
		"csel %[t3], %[s3], %[t3], hs"
		: [t0] "+&r"(t0), [t1] "+&r"(t1), [t2] "+&r"(t2), [t3] "+&r"(t3),
		  [s0] "=&r"(s0), [s1] "=&r"(s1), [s2] "=&r"(s2), [s3] "=&r"(s3), [bh] "=&r"(borrow_hi)
		: [t4] "r"(t4), [m0] "r"(m.limb[0]), [m1] "r"(m.limb[1]), [m2] "r"(m.limb[2]), [m3] "r"(m.limb[3])
		: "cc");
	return {{t0, t1, t2, t3}};
}

template <::std::size_t N, bool Reduce = false>
	requires(N >= 4u)
FAST_IO_GNU_ALWAYS_INLINE inline crypto_limb montgomery_addmul_arm64(
	crypto_limb *destination, crypto_limb const *source, crypto_limb multiplier) noexcept
{
	if constexpr (Reduce)
	{
		crypto_limb dummy;
		crypto_limb carry{};
		arm64_madd_limb(dummy, carry, source[0], multiplier, destination[0]);
		return montgomery_addmul_count_arm64<N - 1u, 1u>(destination, source + 1u, multiplier, carry);
	}
	else
	{
		return montgomery_addmul_count_arm64<N, 0u>(destination, source, multiplier, 0u);
	}
}

/** @brief 100% register-resident 256-bit CIOS Montgomery multiplication on AArch64 (31 GPRs). */
FAST_IO_GNU_ALWAYS_INLINE inline fixed_nat<4> montgomery_mul_arm64_4(
	fixed_nat<4> const &a, fixed_nat<4> const &b, fixed_nat<4> const &m, crypto_limb ninv) noexcept
{
	crypto_limb const a0{a.limb[0]}, a1{a.limb[1]}, a2{a.limb[2]}, a3{a.limb[3]};
	crypto_limb const m0{m.limb[0]}, m1{m.limb[1]}, m2{m.limb[2]}, m3{m.limb[3]};
	crypto_limb t0{}, t1{}, t2{}, t3{}, t4{};

	for (unsigned i{}; i != 4u; ++i)
	{
		crypto_limb const bi{b.limb[i]};
		crypto_limb carry{};
		arm64_madd_limb(t0, carry, a0, bi, t0);
		arm64_madd_limb(t1, carry, a1, bi, t1);
		arm64_madd_limb(t2, carry, a2, bi, t2);
		arm64_madd_limb(t3, carry, a3, bi, t3);
		crypto_limb top_lo, top_hi;
		__asm__("adds %0, %2, %3\n\tadc %1, xzr, xzr" : "=&r"(top_lo), "=r"(top_hi) : "r"(t4), "r"(carry) : "cc");

		crypto_limb const q{t0 * ninv};
		crypto_limb dummy;
		carry = 0;
		arm64_madd_limb(dummy, carry, m0, q, t0);
		arm64_madd_limb(t0, carry, m1, q, t1);
		arm64_madd_limb(t1, carry, m2, q, t2);
		arm64_madd_limb(t2, carry, m3, q, t3);
		__asm__("adds %0, %2, %3\n\tadc %1, %4, xzr" : "=&r"(t3), "=r"(t4) : "r"(top_lo), "r"(carry), "r"(top_hi) : "cc");
	}

	return montgomery_reduce_arm64_4(t0, t1, t2, t3, t4, m);
}

/** @brief 100% register-resident 256-bit symmetric Montgomery squaring on AArch64 (26 muls vs 32 in CIOS mul). */
FAST_IO_GNU_ALWAYS_INLINE inline fixed_nat<4> montgomery_sqr_arm64_4(
	fixed_nat<4> const &a, fixed_nat<4> const &m, crypto_limb ninv) noexcept
{
	crypto_limb const a0{a.limb[0]}, a1{a.limb[1]}, a2{a.limb[2]}, a3{a.limb[3]};
	crypto_limb r0{}, r1{}, r2{}, r3{}, r4{}, r5{}, r6{}, r7{};

	{
		crypto_limb carry{};
		arm64_madd_limb(r1, carry, a1, a0, 0u);
		arm64_madd_limb(r2, carry, a2, a0, 0u);
		arm64_madd_limb(r3, carry, a3, a0, 0u);
		r4 = carry;
	}
	{
		crypto_limb carry{};
		arm64_madd_limb(r3, carry, a2, a1, r3);
		arm64_madd_limb(r4, carry, a3, a1, r4);
		r5 = carry;
	}
	{
		crypto_limb carry{};
		arm64_madd_limb(r5, carry, a3, a2, r5);
		r6 = carry;
	}

	r7 = r6 >> 63u;
	r6 = (r6 << 1u) | (r5 >> 63u);
	r5 = (r5 << 1u) | (r4 >> 63u);
	r4 = (r4 << 1u) | (r3 >> 63u);
	r3 = (r3 << 1u) | (r2 >> 63u);
	r2 = (r2 << 1u) | (r1 >> 63u);
	r1 = r1 << 1u;

	{
		crypto_wide_limb dc{static_cast<crypto_wide_limb>(a0) * a0};
		r0 = static_cast<crypto_limb>(dc);
		dc = (dc >> 64u) + r1;
		r1 = static_cast<crypto_limb>(dc);
		dc >>= 64u;

		auto const sq1{static_cast<crypto_wide_limb>(a1) * a1};
		dc += static_cast<crypto_limb>(sq1) + static_cast<crypto_wide_limb>(r2);
		r2 = static_cast<crypto_limb>(dc);
		dc = (dc >> 64u) + (sq1 >> 64u) + r3;
		r3 = static_cast<crypto_limb>(dc);
		dc >>= 64u;

		auto const sq2{static_cast<crypto_wide_limb>(a2) * a2};
		dc += static_cast<crypto_limb>(sq2) + static_cast<crypto_wide_limb>(r4);
		r4 = static_cast<crypto_limb>(dc);
		dc = (dc >> 64u) + (sq2 >> 64u) + r5;
		r5 = static_cast<crypto_limb>(dc);
		dc >>= 64u;

		auto const sq3{static_cast<crypto_wide_limb>(a3) * a3};
		dc += static_cast<crypto_limb>(sq3) + static_cast<crypto_wide_limb>(r6);
		r6 = static_cast<crypto_limb>(dc);
		dc = (dc >> 64u) + (sq3 >> 64u) + r7;
		r7 = static_cast<crypto_limb>(dc);
	}

	crypto_limb const m0{m.limb[0]}, m1{m.limb[1]}, m2{m.limb[2]}, m3{m.limb[3]};
	crypto_limb t0{r0}, t1{r1}, t2{r2}, t3{r3}, t4{};
	auto redc_one = [&](crypto_limb next_r) noexcept {
		crypto_limb const q{t0 * ninv};
		crypto_limb dummy, carry{};
		arm64_madd_limb(dummy, carry, m0, q, t0);
		arm64_madd_limb(t0, carry, m1, q, t1);
		arm64_madd_limb(t1, carry, m2, q, t2);
		arm64_madd_limb(t2, carry, m3, q, t3);
		crypto_wide_limb const top{static_cast<crypto_wide_limb>(next_r) + carry + t4};
		t3 = static_cast<crypto_limb>(top);
		t4 = static_cast<crypto_limb>(top >> 64u);
	};
	redc_one(r4);
	redc_one(r5);
	redc_one(r6);
	redc_one(r7);
	return montgomery_reduce_arm64_4(t0, t1, t2, t3, t4, m);
}

/** @brief 100% register-resident 384-bit CIOS Montgomery multiplication on AArch64. */
FAST_IO_GNU_ALWAYS_INLINE inline fixed_nat<6> montgomery_mul_arm64_6(
	fixed_nat<6> const &a, fixed_nat<6> const &b, fixed_nat<6> const &m, crypto_limb ninv) noexcept
{
	crypto_limb const a0{a.limb[0]}, a1{a.limb[1]}, a2{a.limb[2]}, a3{a.limb[3]}, a4{a.limb[4]}, a5{a.limb[5]};
	crypto_limb const m0{m.limb[0]}, m1{m.limb[1]}, m2{m.limb[2]}, m3{m.limb[3]}, m4{m.limb[4]}, m5{m.limb[5]};
	crypto_limb t0{}, t1{}, t2{}, t3{}, t4{}, t5{}, t6{};

	for (unsigned i{}; i != 6u; ++i)
	{
		crypto_limb const bi{b.limb[i]};
		crypto_limb carry{};
		arm64_madd_limb(t0, carry, a0, bi, t0);
		arm64_madd_limb(t1, carry, a1, bi, t1);
		arm64_madd_limb(t2, carry, a2, bi, t2);
		arm64_madd_limb(t3, carry, a3, bi, t3);
		arm64_madd_limb(t4, carry, a4, bi, t4);
		arm64_madd_limb(t5, carry, a5, bi, t5);
		crypto_limb top_lo, top_hi;
		__asm__("adds %0, %2, %3\n\tadc %1, xzr, xzr" : "=&r"(top_lo), "=r"(top_hi) : "r"(t6), "r"(carry) : "cc");

		crypto_limb const q{t0 * ninv};
		crypto_limb dummy;
		carry = 0;
		arm64_madd_limb(dummy, carry, m0, q, t0);
		arm64_madd_limb(t0, carry, m1, q, t1);
		arm64_madd_limb(t1, carry, m2, q, t2);
		arm64_madd_limb(t2, carry, m3, q, t3);
		arm64_madd_limb(t3, carry, m4, q, t4);
		arm64_madd_limb(t4, carry, m5, q, t5);
		__asm__("adds %0, %2, %3\n\tadc %1, %4, xzr" : "=&r"(t5), "=r"(t6) : "r"(top_lo), "r"(carry), "r"(top_hi) : "cc");
	}

	crypto_limb s0, s1, s2, s3, s4, s5, borrow_hi;
	__asm__(
		"subs %[s0], %[t0], %[m0]\n\t"
		"sbcs %[s1], %[t1], %[m1]\n\t"
		"sbcs %[s2], %[t2], %[m2]\n\t"
		"sbcs %[s3], %[t3], %[m3]\n\t"
		"sbcs %[s4], %[t4], %[m4]\n\t"
		"sbcs %[s5], %[t5], %[m5]\n\t"
		"sbcs %[bh], %[t6], xzr\n\t"
		"csel %[t0], %[s0], %[t0], hs\n\t"
		"csel %[t1], %[s1], %[t1], hs\n\t"
		"csel %[t2], %[s2], %[t2], hs\n\t"
		"csel %[t3], %[s3], %[t3], hs\n\t"
		"csel %[t4], %[s4], %[t4], hs\n\t"
		"csel %[t5], %[s5], %[t5], hs"
		: [t0] "+&r"(t0), [t1] "+&r"(t1), [t2] "+&r"(t2), [t3] "+&r"(t3), [t4] "+&r"(t4), [t5] "+&r"(t5),
		  [s0] "=&r"(s0), [s1] "=&r"(s1), [s2] "=&r"(s2), [s3] "=&r"(s3), [s4] "=&r"(s4), [s5] "=&r"(s5), [bh] "=&r"(borrow_hi)
		: [t6] "r"(t6), [m0] "r"(m0), [m1] "r"(m1), [m2] "r"(m2), [m3] "r"(m3), [m4] "r"(m4), [m5] "r"(m5)
		: "cc");
	return {{t0, t1, t2, t3, t4, t5}};
}

/** @brief 100% register-resident 384-bit symmetric Montgomery squaring on AArch64 (57 muls vs 72 in CIOS mul). */
FAST_IO_GNU_ALWAYS_INLINE inline fixed_nat<6> montgomery_sqr_arm64_6(
	fixed_nat<6> const &a, fixed_nat<6> const &m, crypto_limb ninv) noexcept
{
	crypto_limb const a0{a.limb[0]}, a1{a.limb[1]}, a2{a.limb[2]}, a3{a.limb[3]}, a4{a.limb[4]}, a5{a.limb[5]};
	crypto_limb r0{}, r1{}, r2{}, r3{}, r4{}, r5{}, r6{}, r7{}, r8{}, r9{}, r10{}, r11{};

	{
		crypto_limb carry{};
		arm64_madd_limb(r1, carry, a1, a0, 0u);
		arm64_madd_limb(r2, carry, a2, a0, 0u);
		arm64_madd_limb(r3, carry, a3, a0, 0u);
		arm64_madd_limb(r4, carry, a4, a0, 0u);
		arm64_madd_limb(r5, carry, a5, a0, 0u);
		r6 = carry;
	}
	{
		crypto_limb carry{};
		arm64_madd_limb(r3, carry, a2, a1, r3);
		arm64_madd_limb(r4, carry, a3, a1, r4);
		arm64_madd_limb(r5, carry, a4, a1, r5);
		arm64_madd_limb(r6, carry, a5, a1, r6);
		r7 = carry;
	}
	{
		crypto_limb carry{};
		arm64_madd_limb(r5, carry, a3, a2, r5);
		arm64_madd_limb(r6, carry, a4, a2, r6);
		arm64_madd_limb(r7, carry, a5, a2, r7);
		r8 = carry;
	}
	{
		crypto_limb carry{};
		arm64_madd_limb(r7, carry, a4, a3, r7);
		arm64_madd_limb(r8, carry, a5, a3, r8);
		r9 = carry;
	}
	{
		crypto_limb carry{};
		arm64_madd_limb(r9, carry, a5, a4, r9);
		r10 = carry;
	}

	r11 = r10 >> 63u;
	r10 = (r10 << 1u) | (r9 >> 63u);
	r9 = (r9 << 1u) | (r8 >> 63u);
	r8 = (r8 << 1u) | (r7 >> 63u);
	r7 = (r7 << 1u) | (r6 >> 63u);
	r6 = (r6 << 1u) | (r5 >> 63u);
	r5 = (r5 << 1u) | (r4 >> 63u);
	r4 = (r4 << 1u) | (r3 >> 63u);
	r3 = (r3 << 1u) | (r2 >> 63u);
	r2 = (r2 << 1u) | (r1 >> 63u);
	r1 = r1 << 1u;

	{
		crypto_wide_limb dc{};
		auto add_diag = [&](crypto_limb ai, crypto_limb &lo_r, crypto_limb &hi_r) noexcept {
			auto const sq{static_cast<crypto_wide_limb>(ai) * ai};
			dc += static_cast<crypto_limb>(sq) + static_cast<crypto_wide_limb>(lo_r);
			lo_r = static_cast<crypto_limb>(dc);
			dc = (dc >> 64u) + (sq >> 64u) + hi_r;
			hi_r = static_cast<crypto_limb>(dc);
			dc >>= 64u;
		};
		add_diag(a0, r0, r1);
		add_diag(a1, r2, r3);
		add_diag(a2, r4, r5);
		add_diag(a3, r6, r7);
		add_diag(a4, r8, r9);
		add_diag(a5, r10, r11);
	}

	crypto_limb const m0{m.limb[0]}, m1{m.limb[1]}, m2{m.limb[2]}, m3{m.limb[3]}, m4{m.limb[4]}, m5{m.limb[5]};
	crypto_limb t0{r0}, t1{r1}, t2{r2}, t3{r3}, t4{r4}, t5{r5}, t6{};
	auto redc_one = [&](crypto_limb next_r) noexcept {
		crypto_limb const q{t0 * ninv};
		crypto_limb dummy, carry{};
		arm64_madd_limb(dummy, carry, m0, q, t0);
		arm64_madd_limb(t0, carry, m1, q, t1);
		arm64_madd_limb(t1, carry, m2, q, t2);
		arm64_madd_limb(t2, carry, m3, q, t3);
		arm64_madd_limb(t3, carry, m4, q, t4);
		arm64_madd_limb(t4, carry, m5, q, t5);
		crypto_wide_limb const top{static_cast<crypto_wide_limb>(next_r) + carry + t6};
		t5 = static_cast<crypto_limb>(top);
		t6 = static_cast<crypto_limb>(top >> 64u);
	};
	redc_one(r6);
	redc_one(r7);
	redc_one(r8);
	redc_one(r9);
	redc_one(r10);
	redc_one(r11);

	crypto_limb s0, s1, s2, s3, s4, s5, borrow_hi;
	__asm__(
		"subs %[s0], %[t0], %[m0]\n\t"
		"sbcs %[s1], %[t1], %[m1]\n\t"
		"sbcs %[s2], %[t2], %[m2]\n\t"
		"sbcs %[s3], %[t3], %[m3]\n\t"
		"sbcs %[s4], %[t4], %[m4]\n\t"
		"sbcs %[s5], %[t5], %[m5]\n\t"
		"sbcs %[bh], %[t6], xzr\n\t"
		"csel %[t0], %[s0], %[t0], hs\n\t"
		"csel %[t1], %[s1], %[t1], hs\n\t"
		"csel %[t2], %[s2], %[t2], hs\n\t"
		"csel %[t3], %[s3], %[t3], hs\n\t"
		"csel %[t4], %[s4], %[t4], hs\n\t"
		"csel %[t5], %[s5], %[t5], hs"
		: [t0] "+&r"(t0), [t1] "+&r"(t1), [t2] "+&r"(t2), [t3] "+&r"(t3), [t4] "+&r"(t4), [t5] "+&r"(t5),
		  [s0] "=&r"(s0), [s1] "=&r"(s1), [s2] "=&r"(s2), [s3] "=&r"(s3), [s4] "=&r"(s4), [s5] "=&r"(s5), [bh] "=&r"(borrow_hi)
		: [t6] "r"(t6), [m0] "r"(m0), [m1] "r"(m1), [m2] "r"(m2), [m3] "r"(m3), [m4] "r"(m4), [m5] "r"(m5)
		: "cc");
	return {{t0, t1, t2, t3, t4, t5}};
}

/** @brief Executes 60 constant-time Bernstein-Yang divsteps in AArch64 GPRs using branchless CCMP/CNEG/CSEL. */
FAST_IO_GNU_ALWAYS_INLINE inline void divsteps_60_arm64(
	crypto_limb &f0, crypto_limb &g0, ::std::int64_t &delta,
	::std::int64_t &u, ::std::int64_t &v, ::std::int64_t &q, ::std::int64_t &r) noexcept
{
	crypto_limb t0, t1;
	unsigned cnt{60u};
	__asm__(
		"1:\n\t"
		"and %[t0], %[g0], #1\n\t"
		"cmp %[delta], #0\n\t"
		"ccmp %[t0], #0, #4, gt\n\t"
		"cneg %[delta], %[delta], ne\n\t"
		"neg %[t1], %[f0]\n\t"
		"csel %[f0], %[g0], %[f0], ne\n\t"
		"csel %[g0], %[t1], %[g0], ne\n\t"
		"neg %[t1], %[u]\n\t"
		"csel %[u], %[q], %[u], ne\n\t"
		"csel %[q], %[t1], %[q], ne\n\t"
		"neg %[t1], %[v]\n\t"
		"csel %[v], %[r], %[v], ne\n\t"
		"csel %[r], %[t1], %[r], ne\n\t"
		"add %[delta], %[delta], #1\n\t"
		"tst %[g0], #1\n\t"
		"csel %[t1], %[f0], xzr, ne\n\t"
		"add %[g0], %[g0], %[t1]\n\t"
		"lsr %[g0], %[g0], #1\n\t"
		"csel %[t1], %[u], xzr, ne\n\t"
		"add %[q], %[q], %[t1]\n\t"
		"csel %[t1], %[v], xzr, ne\n\t"
		"add %[r], %[r], %[t1]\n\t"
		"lsl %[u], %[u], #1\n\t"
		"lsl %[v], %[v], #1\n\t"
		"subs %w[cnt], %w[cnt], #1\n\t"
		"b.ne 1b"
		: [f0] "+&r"(f0), [g0] "+&r"(g0), [delta] "+&r"(delta),
		  [u] "+&r"(u), [v] "+&r"(v), [q] "+&r"(q), [r] "+&r"(r),
		  [t0] "=&r"(t0), [t1] "=&r"(t1), [cnt] "+&r"(cnt)
		:
		: "cc");
}

#endif
