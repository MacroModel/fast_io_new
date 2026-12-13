#pragma once

#include "../details/arm_scalable.h"

#if defined(FAST_IO_CRYPTO_ARM_SVE) || defined(FAST_IO_CRYPTO_ARM_SME)

namespace fast_io::details
{

/** @brief Performs one RFC 8439 quarter-round across independent blocks. */
template <bool Fused>
[[gnu::always_inline]] inline void chacha_arm_quarter(arm_crypto_words &a, arm_crypto_words &b,
	arm_crypto_words &c, arm_crypto_words &d, arm_crypto_mask all) noexcept FAST_IO_CRYPTO_ARM_VECTOR_MODE
{
	arm_crypto_add_assign(a, b);
	d = arm_crypto_xor_ror<16u, Fused>(d, a, all);
	arm_crypto_add_assign(c, d);
	b = arm_crypto_xor_ror<20u, Fused>(b, c, all);
	arm_crypto_add_assign(a, b);
	d = arm_crypto_xor_ror<24u, Fused>(d, a, all);
	arm_crypto_add_assign(c, d);
	b = arm_crypto_xor_ror<25u, Fused>(b, c, all);
}

/** @brief Interleaves two independent quarter-rounds to fill all vector pipes in SME2 / SVE2. */
template <bool Fused>
[[gnu::always_inline]] inline void chacha_arm_quarter_dual(
	arm_crypto_words &a0, arm_crypto_words &b0, arm_crypto_words &c0, arm_crypto_words &d0,
	arm_crypto_words &a1, arm_crypto_words &b1, arm_crypto_words &c1, arm_crypto_words &d1,
	arm_crypto_mask all) noexcept FAST_IO_CRYPTO_ARM_VECTOR_MODE
{
	arm_crypto_add_assign(a0, b0);
	arm_crypto_add_assign(a1, b1);
	d0 = arm_crypto_xor_ror<16u, Fused>(d0, a0, all);
	d1 = arm_crypto_xor_ror<16u, Fused>(d1, a1, all);
	arm_crypto_add_assign(c0, d0);
	arm_crypto_add_assign(c1, d1);
	b0 = arm_crypto_xor_ror<20u, Fused>(b0, c0, all);
	b1 = arm_crypto_xor_ror<20u, Fused>(b1, c1, all);
	arm_crypto_add_assign(a0, b0);
	arm_crypto_add_assign(a1, b1);
	d0 = arm_crypto_xor_ror<24u, Fused>(d0, a0, all);
	d1 = arm_crypto_xor_ror<24u, Fused>(d1, a1, all);
	arm_crypto_add_assign(c0, d0);
	arm_crypto_add_assign(c1, d1);
	b0 = arm_crypto_xor_ror<25u, Fused>(b0, c0, all);
	b1 = arm_crypto_xor_ror<25u, Fused>(b1, c1, all);
}

/**
 * @brief Collects the four words of one ChaCha column for one quarter of the lanes.
 * @details The first ZIP interleaves pairs of rows in a half-vector. The second
 * interleaves the row pairs in that half-vector. A vector length of L words
 * yields L/4 consecutive blocks in each quarter, including non-power-of-two L.
 */
template <unsigned Quarter>
[[gnu::always_inline]] inline arm_crypto_words chacha_arm_column(arm_crypto_words a,
	arm_crypto_words b, arm_crypto_words c, arm_crypto_words d) noexcept FAST_IO_CRYPTO_ARM_VECTOR_MODE
{
	static_assert(Quarter < 4u);
	return arm_crypto_zip<(Quarter % 2u != 0), true>(
		arm_crypto_zip<(Quarter >= 2u), false>(a, b),
		arm_crypto_zip<(Quarter >= 2u), false>(c, d));
}

/** @brief XORs one contiguous vector without an auxiliary keystream buffer. */
template <unsigned Vector>
[[gnu::always_inline]] inline void chacha_arm_apply(::std::byte const *in, ::std::byte *out,
	arm_crypto_mask all, arm_crypto_words stream) noexcept FAST_IO_CRYPTO_ARM_VECTOR_MODE
{
	static_assert(Vector < 4u);
	arm_crypto_words message;
	__asm__ volatile(
		"ld1w {%0.s}, %1/z, [%2, #%c5, mul vl]\n\t"
		"eor %0.d, %0.d, %4.d\n\t"
		"st1w {%0.s}, %1, [%3, #%c5, mul vl]"
		: "=&w"(message) : "Upl"(all), "r"(in), "r"(out), "w"(stream), "i"(Vector) : "memory");
}

/**
 * @brief Interleaves the keystream and transforms a complete quarter-batch in caller storage.
 * @details Loads precede stores for every output group, so exact in-place operation has
 * the same access pattern. The offsets, vector length, predicates and schedule are
 * public. Both forms use contiguous reads and writes supported in streaming mode
 * without FA64. The multi-vector form uses the SME2 four-register ZIP.
 */
template <unsigned Quarter, bool Packed>
[[gnu::always_inline]] inline void chacha_arm_store(::std::byte const *in, ::std::byte *out, arm_crypto_mask all,
	arm_crypto_words x0, arm_crypto_words x1, arm_crypto_words x2, arm_crypto_words x3,
	arm_crypto_words x4, arm_crypto_words x5, arm_crypto_words x6, arm_crypto_words x7,
	arm_crypto_words x8, arm_crypto_words x9, arm_crypto_words x10, arm_crypto_words x11,
	arm_crypto_words x12, arm_crypto_words x13, arm_crypto_words x14, arm_crypto_words x15) noexcept
	FAST_IO_CRYPTO_ARM_VECTOR_MODE
{
	auto const a{chacha_arm_column<Quarter>(x0, x4, x8, x12)};
	auto const b{chacha_arm_column<Quarter>(x1, x5, x9, x13)};
	auto const c{chacha_arm_column<Quarter>(x2, x6, x10, x14)};
	auto const d{chacha_arm_column<Quarter>(x3, x7, x11, x15)};
	if constexpr (Packed)
	{
		// Bind the four input words before the destructive tuple interleave.
		register arm_crypto_words t0 __asm__("z24") = a, t1 __asm__("z25") = b;
		register arm_crypto_words t2 __asm__("z26") = c, t3 __asm__("z27") = d;
		__asm__ volatile(
			"zip {z24.s-z27.s}, {z24.s-z27.s}\n\t"
			"ptrue pn8.s\n\t"
			"ld1w {z28.s-z31.s}, pn8/z, [%4]\n\t"
			"eor z24.d, z24.d, z28.d\n\t"
			"eor z25.d, z25.d, z29.d\n\t"
			"eor z26.d, z26.d, z30.d\n\t"
			"eor z27.d, z27.d, z31.d\n\t"
			"st1w {z24.s-z27.s}, pn8, [%5]"
			: "+w"(t0), "+w"(t1), "+w"(t2), "+w"(t3)
			: "r"(in), "r"(out)
			: "p8", "z28", "z29", "z30", "z31", "memory");
	}
	else
	{
		auto const ab_low{arm_crypto_zip<false, false>(a, b)};
		auto const cd_low{arm_crypto_zip<false, false>(c, d)};
		chacha_arm_apply<0>(in, out, all, arm_crypto_zip<false, true>(ab_low, cd_low));
		chacha_arm_apply<1>(in, out, all, arm_crypto_zip<true, true>(ab_low, cd_low));
		auto const ab_high{arm_crypto_zip<true, false>(a, b)};
		auto const cd_high{arm_crypto_zip<true, false>(c, d)};
		chacha_arm_apply<2>(in, out, all, arm_crypto_zip<false, true>(ab_high, cd_high));
		chacha_arm_apply<3>(in, out, all, arm_crypto_zip<true, true>(ab_high, cd_high));
	}
}

/**
 * @brief Processes complete vector-length groups of IETF blocks in either vector mode.
 * @details All lanes execute the same twenty rounds. The caller has bounded the
 * counter range and guarantees that size is a positive multiple of lanes times 64.
 * No key- or message-dependent addresses or branches are needed.
 */
template <bool Fused, bool Packed>
[[gnu::always_inline]] inline void chacha_arm_batches(::std::uint32_t const *__restrict state,
	::std::byte const *in, ::std::byte *out, ::std::size_t size, ::std::size_t lanes) noexcept
	FAST_IO_CRYPTO_ARM_VECTOR_MODE
{
	auto const all{arm_crypto_all()};
	auto const batch{lanes * 64u};
	auto const group_bytes{lanes * 16u};
	auto counter{state[12]};
	if constexpr (Fused)
	{
		auto const dual_batch{2u * batch};
		while (size >= dual_batch)
		{
			auto x0{arm_crypto_broadcast_load(state + 0, all)}, y0{x0};
			auto x1{arm_crypto_broadcast_load(state + 1, all)}, y1{x1};
			auto x2{arm_crypto_broadcast_load(state + 2, all)}, y2{x2};
			auto x3{arm_crypto_broadcast_load(state + 3, all)}, y3{x3};
			auto x4{arm_crypto_broadcast_load(state + 4, all)}, y4{x4};
			auto x5{arm_crypto_broadcast_load(state + 5, all)}, y5{x5};
			auto x6{arm_crypto_broadcast_load(state + 6, all)}, y6{x6};
			auto x7{arm_crypto_broadcast_load(state + 7, all)}, y7{x7};
			auto x8{arm_crypto_broadcast_load(state + 8, all)}, y8{x8};
			auto x9{arm_crypto_broadcast_load(state + 9, all)}, y9{x9};
			auto x10{arm_crypto_broadcast_load(state + 10, all)}, y10{x10};
			auto x11{arm_crypto_broadcast_load(state + 11, all)}, y11{x11};
			auto x12{arm_crypto_index<1>(counter)};
			auto const counter_hi{static_cast<::std::uint32_t>(counter + static_cast<::std::uint32_t>(lanes))};
			auto y12{arm_crypto_index<1>(counter_hi)};
			auto x13{arm_crypto_broadcast_load(state + 13, all)}, y13{x13};
			auto x14{arm_crypto_broadcast_load(state + 14, all)}, y14{x14};
			auto x15{arm_crypto_broadcast_load(state + 15, all)}, y15{x15};

			for (unsigned round{}; round != 10u; ++round)
			{
				chacha_arm_quarter_dual<true>(x0, x4, x8, x12, y0, y4, y8, y12, all);
				chacha_arm_quarter_dual<true>(x1, x5, x9, x13, y1, y5, y9, y13, all);
				chacha_arm_quarter_dual<true>(x2, x6, x10, x14, y2, y6, y10, y14, all);
				chacha_arm_quarter_dual<true>(x3, x7, x11, x15, y3, y7, y11, y15, all);
				chacha_arm_quarter_dual<true>(x0, x5, x10, x15, y0, y5, y10, y15, all);
				chacha_arm_quarter_dual<true>(x1, x6, x11, x12, y1, y6, y11, y12, all);
				chacha_arm_quarter_dual<true>(x2, x7, x8, x13, y2, y7, y8, y13, all);
				chacha_arm_quarter_dual<true>(x3, x4, x9, x14, y3, y4, y9, y14, all);
			}

			{
				auto const s0{arm_crypto_broadcast_load(state + 0, all)}; x0 = arm_crypto_add(x0, s0); y0 = arm_crypto_add(y0, s0);
				auto const s1{arm_crypto_broadcast_load(state + 1, all)}; x1 = arm_crypto_add(x1, s1); y1 = arm_crypto_add(y1, s1);
				auto const s2{arm_crypto_broadcast_load(state + 2, all)}; x2 = arm_crypto_add(x2, s2); y2 = arm_crypto_add(y2, s2);
				auto const s3{arm_crypto_broadcast_load(state + 3, all)}; x3 = arm_crypto_add(x3, s3); y3 = arm_crypto_add(y3, s3);
				auto const s4{arm_crypto_broadcast_load(state + 4, all)}; x4 = arm_crypto_add(x4, s4); y4 = arm_crypto_add(y4, s4);
				auto const s5{arm_crypto_broadcast_load(state + 5, all)}; x5 = arm_crypto_add(x5, s5); y5 = arm_crypto_add(y5, s5);
				auto const s6{arm_crypto_broadcast_load(state + 6, all)}; x6 = arm_crypto_add(x6, s6); y6 = arm_crypto_add(y6, s6);
				auto const s7{arm_crypto_broadcast_load(state + 7, all)}; x7 = arm_crypto_add(x7, s7); y7 = arm_crypto_add(y7, s7);
				auto const s8{arm_crypto_broadcast_load(state + 8, all)}; x8 = arm_crypto_add(x8, s8); y8 = arm_crypto_add(y8, s8);
				auto const s9{arm_crypto_broadcast_load(state + 9, all)}; x9 = arm_crypto_add(x9, s9); y9 = arm_crypto_add(y9, s9);
				auto const s10{arm_crypto_broadcast_load(state + 10, all)}; x10 = arm_crypto_add(x10, s10); y10 = arm_crypto_add(y10, s10);
				auto const s11{arm_crypto_broadcast_load(state + 11, all)}; x11 = arm_crypto_add(x11, s11); y11 = arm_crypto_add(y11, s11);
				x12 = arm_crypto_add(x12, arm_crypto_index<1>(counter));
				y12 = arm_crypto_add(y12, arm_crypto_index<1>(counter_hi));
				auto const s13{arm_crypto_broadcast_load(state + 13, all)}; x13 = arm_crypto_add(x13, s13); y13 = arm_crypto_add(y13, s13);
				auto const s14{arm_crypto_broadcast_load(state + 14, all)}; x14 = arm_crypto_add(x14, s14); y14 = arm_crypto_add(y14, s14);
				auto const s15{arm_crypto_broadcast_load(state + 15, all)}; x15 = arm_crypto_add(x15, s15); y15 = arm_crypto_add(y15, s15);
			}
			chacha_arm_store<0, Packed>(in, out, all,
				x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15);
			chacha_arm_store<1, Packed>(in + group_bytes, out + group_bytes, all,
				x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15);
			chacha_arm_store<2, Packed>(in + 2u * group_bytes, out + 2u * group_bytes, all,
				x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15);
			chacha_arm_store<3, Packed>(in + 3u * group_bytes, out + 3u * group_bytes, all,
				x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15);

			auto const *const in2{in + batch};
			auto *const out2{out + batch};
			chacha_arm_store<0, Packed>(in2, out2, all,
				y0, y1, y2, y3, y4, y5, y6, y7, y8, y9, y10, y11, y12, y13, y14, y15);
			chacha_arm_store<1, Packed>(in2 + group_bytes, out2 + group_bytes, all,
				y0, y1, y2, y3, y4, y5, y6, y7, y8, y9, y10, y11, y12, y13, y14, y15);
			chacha_arm_store<2, Packed>(in2 + 2u * group_bytes, out2 + 2u * group_bytes, all,
				y0, y1, y2, y3, y4, y5, y6, y7, y8, y9, y10, y11, y12, y13, y14, y15);
			chacha_arm_store<3, Packed>(in2 + 3u * group_bytes, out2 + 3u * group_bytes, all,
				y0, y1, y2, y3, y4, y5, y6, y7, y8, y9, y10, y11, y12, y13, y14, y15);

			in += dual_batch;
			out += dual_batch;
			counter += static_cast<::std::uint32_t>(2u * lanes);
			size -= dual_batch;
		}
		if (size == 0u)
		{
			return;
		}
	}
	do
	{
		auto x0{arm_crypto_broadcast_load(state + 0, all)};
		auto x1{arm_crypto_broadcast_load(state + 1, all)};
		auto x2{arm_crypto_broadcast_load(state + 2, all)};
		auto x3{arm_crypto_broadcast_load(state + 3, all)};

		auto x4{arm_crypto_broadcast_load(state + 4, all)};
		auto x5{arm_crypto_broadcast_load(state + 5, all)};
		auto x6{arm_crypto_broadcast_load(state + 6, all)};
		auto x7{arm_crypto_broadcast_load(state + 7, all)};

		auto x8{arm_crypto_broadcast_load(state + 8, all)};
		auto x9{arm_crypto_broadcast_load(state + 9, all)};
		auto x10{arm_crypto_broadcast_load(state + 10, all)};
		auto x11{arm_crypto_broadcast_load(state + 11, all)};

		auto x12{arm_crypto_index<1>(counter)};
		auto x13{arm_crypto_broadcast_load(state + 13, all)};
		auto x14{arm_crypto_broadcast_load(state + 14, all)};
		auto x15{arm_crypto_broadcast_load(state + 15, all)};

		for (unsigned round{}; round != 10u; ++round)
		{
			chacha_arm_quarter<Fused>(x0, x4, x8, x12, all);
			chacha_arm_quarter<Fused>(x1, x5, x9, x13, all);
			chacha_arm_quarter<Fused>(x2, x6, x10, x14, all);
			chacha_arm_quarter<Fused>(x3, x7, x11, x15, all);
			chacha_arm_quarter<Fused>(x0, x5, x10, x15, all);
			chacha_arm_quarter<Fused>(x1, x6, x11, x12, all);
			chacha_arm_quarter<Fused>(x2, x7, x8, x13, all);
			chacha_arm_quarter<Fused>(x3, x4, x9, x14, all);
		}

		x0 = arm_crypto_add(x0, arm_crypto_broadcast_load(state + 0, all));
		x1 = arm_crypto_add(x1, arm_crypto_broadcast_load(state + 1, all));
		x2 = arm_crypto_add(x2, arm_crypto_broadcast_load(state + 2, all));
		x3 = arm_crypto_add(x3, arm_crypto_broadcast_load(state + 3, all));
		x4 = arm_crypto_add(x4, arm_crypto_broadcast_load(state + 4, all));
		x5 = arm_crypto_add(x5, arm_crypto_broadcast_load(state + 5, all));
		x6 = arm_crypto_add(x6, arm_crypto_broadcast_load(state + 6, all));
		x7 = arm_crypto_add(x7, arm_crypto_broadcast_load(state + 7, all));
		x8 = arm_crypto_add(x8, arm_crypto_broadcast_load(state + 8, all));
		x9 = arm_crypto_add(x9, arm_crypto_broadcast_load(state + 9, all));
		x10 = arm_crypto_add(x10, arm_crypto_broadcast_load(state + 10, all));
		x11 = arm_crypto_add(x11, arm_crypto_broadcast_load(state + 11, all));
		x12 = arm_crypto_add(x12, arm_crypto_index<1>(counter));
		x13 = arm_crypto_add(x13, arm_crypto_broadcast_load(state + 13, all));
		x14 = arm_crypto_add(x14, arm_crypto_broadcast_load(state + 14, all));
		x15 = arm_crypto_add(x15, arm_crypto_broadcast_load(state + 15, all));
		chacha_arm_store<0, Packed>(in, out, all,
			x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15);
		chacha_arm_store<1, Packed>(in + group_bytes, out + group_bytes, all,
			x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15);
		chacha_arm_store<2, Packed>(in + 2u * group_bytes, out + 2u * group_bytes, all,
			x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15);
		chacha_arm_store<3, Packed>(in + 3u * group_bytes, out + 3u * group_bytes, all,
			x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15);

		in += batch;
		out += batch;
		counter += static_cast<::std::uint32_t>(lanes);
		size -= batch;
	}
	while (size != 0);
}

#ifdef FAST_IO_CRYPTO_ARM_SVE
/** @brief Executes whole batches in the caller's non-streaming SVE mode. */
[[gnu::noinline]] inline void chacha_arm_sve(::std::uint32_t const *state,
	::std::byte const *in, ::std::byte *out, ::std::size_t size, ::std::size_t lanes) noexcept
{
#ifdef __ARM_FEATURE_SVE2
	constexpr bool fused{true};
#else
	constexpr bool fused{};
#endif
	chacha_arm_batches<fused, false>(state, in, out, size, lanes);
}
#endif

#ifdef FAST_IO_CRYPTO_ARM_SME
/** @brief Enters streaming mode once for all complete batches and returns in the caller's mode. */
[[gnu::noinline]] inline void chacha_arm_sme(::std::uint32_t const *state,
	::std::byte const *in, ::std::byte *out, ::std::size_t size, ::std::size_t lanes) noexcept __arm_streaming
{
#ifdef __ARM_FEATURE_SME2
	constexpr bool packed{true};
#else
	constexpr bool packed{};
#endif
	chacha_arm_batches<true, packed>(state, in, out, size, lanes);
}

/** @brief Keeps streaming-mode transitions and their ABI bookkeeping on the selected path. */
[[gnu::noinline]] inline void chacha_arm_enter_sme(::std::uint32_t const *state,
	::std::byte const *in, ::std::byte *out, ::std::size_t size, ::std::size_t lanes) noexcept
{
	chacha_arm_sme(state, in, out, size, lanes);
}
#endif

/**
 * @brief Chooses a scalable kernel once and returns the exact byte count written.
 * @details Short buffers use the fixed NEON path. Streaming mode must provide
 * a wider batch, or supply packed SME2 output on a target without normal SVE.
 * The current thread's SVE and SME lengths can differ and are read independently.
 * Each scalable path honors the user's width limit before entering the batch.
 */
inline ::std::size_t chacha_arm_xor_complete(::std::uint32_t const *state, ::std::byte const *in,
	::std::byte *out, ::std::size_t size) noexcept
{
	if (size < 512u) { return 0; }
#ifdef FAST_IO_CRYPTO_ARM_SVE
	auto const sve_lanes{arm_crypto_lanes()};
	auto const lanes{arm_crypto_lanes_allowed(sve_lanes) ? sve_lanes : 0u};
#else
	constexpr ::std::size_t lanes{};
#endif
#ifdef FAST_IO_CRYPTO_ARM_SME
	auto const streaming_lanes{arm_crypto_streaming_lanes()};
	auto const streaming_batch{streaming_lanes * 64u};
	auto const baseline_lanes{lanes < 4u ? 4u : lanes};
	bool const wide_enough{streaming_lanes > baseline_lanes && size >= streaming_batch};
#if defined(__ARM_FEATURE_SME2) && !defined(FAST_IO_CRYPTO_ARM_SVE)
	bool const packed_long{size >= streaming_batch};
#else
	constexpr bool packed_long{};
#endif
	if (arm_crypto_lanes_allowed(streaming_lanes) && (wide_enough || packed_long))
	{
		auto const used{size - size % streaming_batch};
		chacha_arm_enter_sme(state, in, out, used, streaming_lanes);
		return used;
	}
#endif
#ifdef FAST_IO_CRYPTO_ARM_SVE
	auto const batch{lanes * 64u};
#ifdef __ARM_FEATURE_SVE2
	constexpr ::std::size_t minimum_lanes{4};
#else
	constexpr ::std::size_t minimum_lanes{8};
#endif
	if (lanes >= minimum_lanes && size >= batch)
	{
		auto const used{size - size % batch};
		chacha_arm_sve(state, in, out, used, lanes);
		return used;
	}
#endif
	return 0;
}

} // namespace fast_io::details

#endif
