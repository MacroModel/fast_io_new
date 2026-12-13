#pragma once

namespace fast_io::details
{

using poly_word = ::std::uint64_t;
#if defined(__AVX2__) || (defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__))
using poly_lanes [[gnu::vector_size(32)]] = poly_word;
#else
using poly_lanes [[gnu::vector_size(16)]] = poly_word;
#endif
inline constexpr ::std::size_t poly_lane_count{sizeof(poly_lanes) / sizeof(poly_word)};
inline constexpr poly_word poly_mask26{(poly_word{1} << 26u) - 1u};

template <typename Word>
using poly26 = ::fast_io::freestanding::array<Word, 5>;

/** @brief Maps at most 130 bits to five radix-2^26 limbs without losing the two high bits. */
inline poly26<poly_word> poly26_from_words(poly_word low, poly_word high, poly_word top) noexcept
{
	return {{low & poly_mask26, (low >> 26u) & poly_mask26,
		((low >> 52u) | (high << 12u)) & poly_mask26, (high >> 14u) & poly_mask26,
		(high >> 40u) | (top << 24u)}};
}

/** @brief Multiplies low 32-bit factors in independent 64-bit lanes. */
inline poly_lanes poly26_mul(poly_lanes a, poly_lanes b) noexcept
{
#ifdef __AVX2__
	using native_words [[gnu::vector_size(32)]] = int;
	return ::std::bit_cast<poly_lanes>(__builtin_ia32_pmuludq256(
		::std::bit_cast<native_words>(a), ::std::bit_cast<native_words>(b)));
#elif defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__)
	using u32x4 [[gnu::vector_size(16)]] = ::std::uint32_t;
	using u64x2 [[gnu::vector_size(16)]] = ::std::uint64_t;
	auto const x{__builtin_convertvector(a, u32x4)};
	auto const y{__builtin_convertvector(b, u32x4)};
	u64x2 lo, hi;
	__asm__("umull %0.2d, %2.2s, %3.2s\n\tumull2 %1.2d, %2.4s, %3.4s"
			: "=&w"(lo), "=w"(hi)
			: "w"(x), "w"(y));
	return __builtin_shufflevector(lo, hi, 0, 1, 2, 3);
#else
	using narrow [[gnu::vector_size(8)]] = ::std::uint32_t;
	auto const x{__builtin_convertvector(a, narrow)};
	auto const y{__builtin_convertvector(b, narrow)};
	return __builtin_convertvector(x, poly_lanes) * __builtin_convertvector(y, poly_lanes);
#endif
}

/** @brief Multiplies operands while preparing the four public-position powers of the secret key. */
inline poly_word poly26_mul(poly_word a, poly_word b) noexcept { return a * b; }

/** @brief Evaluates a five-term coefficient with bounded 32-bit factors and 64-bit sums. */
template <typename Word>
inline Word poly26_dot(Word a, Word ar, Word b, Word br, Word c, Word cr,
	Word d, Word dr, Word e, Word er) noexcept
{
	return poly26_mul(a, ar) + poly26_mul(b, br) + poly26_mul(c, cr) +
		poly26_mul(d, dr) + poly26_mul(e, er);
}

#if defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__)
using poly_arm_u32x4 [[gnu::vector_size(16)]] = ::std::uint32_t;
using poly_arm_u64x2 [[gnu::vector_size(16)]] = ::std::uint64_t;

/** @brief 4-lane AArch64 NEON 5-term widening dot product across 4 independent UMULL/UMLAL accumulators. */
[[gnu::always_inline]] inline poly_lanes poly26_arm_dot4(
	poly_arm_u32x4 x0, poly_arm_u32x4 y0,
	poly_arm_u32x4 x1, poly_arm_u32x4 y1,
	poly_arm_u32x4 x2, poly_arm_u32x4 y2,
	poly_arm_u32x4 x3, poly_arm_u32x4 y3,
	poly_arm_u32x4 x4, poly_arm_u32x4 y4) noexcept
{
	poly_arm_u64x2 lo0, hi0, lo1, hi1;
	__asm__(
		"umull  %0.2d, %4.2s, %5.2s\n\t"
		"umull2 %1.2d, %4.4s, %5.4s\n\t"
		"umull  %2.2d, %6.2s, %7.2s\n\t"
		"umull2 %3.2d, %6.4s, %7.4s\n\t"
		"umlal  %0.2d, %8.2s, %9.2s\n\t"
		"umlal2 %1.2d, %8.4s, %9.4s\n\t"
		"umlal  %2.2d, %10.2s, %11.2s\n\t"
		"umlal2 %3.2d, %10.4s, %11.4s\n\t"
		"umlal  %0.2d, %12.2s, %13.2s\n\t"
		"umlal2 %1.2d, %12.4s, %13.4s"
		: "=&w"(lo0), "=&w"(hi0), "=&w"(lo1), "=&w"(hi1)
		: "w"(x0), "w"(y0), "w"(x1), "w"(y1),
		  "w"(x2), "w"(y2), "w"(x3), "w"(y3),
		  "w"(x4), "w"(y4));
	auto const lo{lo0 + lo1};
	auto const hi{hi0 + hi1};
	return __builtin_shufflevector(lo, hi, 0, 1, 2, 3);
}

[[gnu::always_inline]] inline poly26<poly_lanes> poly26_arm_product4(
	poly26<poly_lanes> const &a,
	poly26<poly_arm_u32x4> const &b,
	poly26<poly_arm_u32x4> const &folded) noexcept
{
	auto const a0{__builtin_convertvector(a[0], poly_arm_u32x4)};
	auto const a1{__builtin_convertvector(a[1], poly_arm_u32x4)};
	auto const a2{__builtin_convertvector(a[2], poly_arm_u32x4)};
	auto const a3{__builtin_convertvector(a[3], poly_arm_u32x4)};
	auto const a4{__builtin_convertvector(a[4], poly_arm_u32x4)};
	poly_lanes d0{poly26_arm_dot4(a0, b[0], a1, folded[4], a2, folded[3], a3, folded[2], a4, folded[1])};
	poly_lanes d1{poly26_arm_dot4(a0, b[1], a1, b[0], a2, folded[4], a3, folded[3], a4, folded[2])};
	poly_lanes d2{poly26_arm_dot4(a0, b[2], a1, b[1], a2, b[0], a3, folded[4], a4, folded[3])};
	poly_lanes d3{poly26_arm_dot4(a0, b[3], a1, b[2], a2, b[1], a3, b[0], a4, folded[4])};
	poly_lanes d4{poly26_arm_dot4(a0, b[4], a1, b[3], a2, b[2], a3, b[1], a4, b[0])};
	d1 += d0 >> 26u;
	d2 += d1 >> 26u;
	d3 += d2 >> 26u;
	d4 += d3 >> 26u;
	d0 = (d0 & poly_mask26) + (d4 >> 26u) * poly_word{5};
	d1 = (d1 & poly_mask26) + (d0 >> 26u);
	return {{d0 & poly_mask26, d1, d2 & poly_mask26, d3 & poly_mask26, d4 & poly_mask26}};
}
#endif

/** @brief Folds each coefficient back by five on crossing the 130-bit boundary. */
template <typename Word>
inline poly26<Word> poly26_product(poly26<Word> const &a, poly26<Word> const &b,
	poly26<Word> const &folded) noexcept
{
#if defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__)
	if constexpr (::std::same_as<Word, poly_lanes>)
	{
		poly26<poly_arm_u32x4> const b32{{
			__builtin_convertvector(b[0], poly_arm_u32x4),
			__builtin_convertvector(b[1], poly_arm_u32x4),
			__builtin_convertvector(b[2], poly_arm_u32x4),
			__builtin_convertvector(b[3], poly_arm_u32x4),
			__builtin_convertvector(b[4], poly_arm_u32x4)}};
		poly26<poly_arm_u32x4> const f32{{
			__builtin_convertvector(folded[0], poly_arm_u32x4),
			__builtin_convertvector(folded[1], poly_arm_u32x4),
			__builtin_convertvector(folded[2], poly_arm_u32x4),
			__builtin_convertvector(folded[3], poly_arm_u32x4),
			__builtin_convertvector(folded[4], poly_arm_u32x4)}};
		return poly26_arm_product4(a, b32, f32);
	}
#endif
	Word d0{poly26_dot(a[0], b[0], a[1], folded[4], a[2], folded[3], a[3], folded[2], a[4], folded[1])};
	Word d1{poly26_dot(a[0], b[1], a[1], b[0], a[2], folded[4], a[3], folded[3], a[4], folded[2])};
	Word d2{poly26_dot(a[0], b[2], a[1], b[1], a[2], b[0], a[3], folded[4], a[4], folded[3])};
	Word d3{poly26_dot(a[0], b[3], a[1], b[2], a[2], b[1], a[3], b[0], a[4], folded[4])};
	Word d4{poly26_dot(a[0], b[4], a[1], b[3], a[2], b[2], a[3], b[1], a[4], b[0])};
	d1 += d0 >> 26u;
	d2 += d1 >> 26u;
	d3 += d2 >> 26u;
	d4 += d3 >> 26u;
	d0 = (d0 & poly_mask26) + (d4 >> 26u) * poly_word{5};
	d1 = (d1 & poly_mask26) + (d0 >> 26u);
	return {{d0 & poly_mask26, d1, d2 & poly_mask26, d3 & poly_mask26, d4 & poly_mask26}};
}

/** @brief Loads one vector group of complete Poly1305 blocks and inserts each full-block bit. */
inline poly26<poly_lanes> poly26_load_group(::std::byte const *data) noexcept
{
	poly_lanes a, b;
	::fast_io::freestanding::my_memcpy(&a, data, sizeof(a));
	::fast_io::freestanding::my_memcpy(&b, data + sizeof(a), sizeof(b));
#if defined(__AVX2__) || (defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__))
	auto const low{__builtin_shufflevector(a, b, 0, 2, 4, 6)};
	auto const high{__builtin_shufflevector(a, b, 1, 3, 5, 7)};
#else
	auto const low{__builtin_shufflevector(a, b, 0, 2)};
	auto const high{__builtin_shufflevector(a, b, 1, 3)};
#endif
	return {{low & poly_mask26, (low >> 26u) & poly_mask26,
		((low >> 52u) | (high << 12u)) & poly_mask26, (high >> 14u) & poly_mask26,
		(high >> 40u) | (poly_word{1} << 24u)}};
}

/**
 * @brief Absorbs complete groups of P blocks using P independent lanes.
 */
#if __has_cpp_attribute(gnu::noinline)
[[gnu::noinline]]
#endif
inline void poly1305_absorb_vector(poly26<poly_word> const &r, poly26<poly_word> &h,
	::std::byte const *first, ::std::byte const *last) noexcept
{
	struct workspace
	{
		poly26<poly_word> powers[poly_lane_count], r5;
		poly26<poly_lanes> stride, stride5, factor, factor5, acc;
#if defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__)
		poly26<poly_arm_u32x4> stride32, stride5_32, factor32, factor5_32;
#endif
	} state;
	::fast_io::secure_clear_guard erase{&state, 1u};
	state.powers[0] = r;
	for (unsigned i{}; i != 5u; ++i) { state.r5[i] = 5u * r[i]; }
	for (::std::size_t i{1}; i != poly_lane_count; ++i)
	{
		state.powers[i] = poly26_product(state.powers[i - 1u], r, state.r5);
	}
	state.acc = poly26_load_group(first);
	for (unsigned i{}; i != 5u; ++i)
	{
		state.stride[i] = poly_lanes{} + state.powers[poly_lane_count - 1u][i];
		state.stride5[i] = state.stride[i] * poly_word{5};
		state.factor[i] = [&]<::std::size_t... I>(::std::index_sequence<I...>) noexcept
		{
			return poly_lanes{state.powers[poly_lane_count - 1u - I][i]...};
		}(::std::make_index_sequence<poly_lane_count>{});
		state.factor5[i] = state.factor[i] * poly_word{5};
#if defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__)
		state.stride32[i] = __builtin_convertvector(state.stride[i], poly_arm_u32x4);
		state.stride5_32[i] = __builtin_convertvector(state.stride5[i], poly_arm_u32x4);
		state.factor32[i] = __builtin_convertvector(state.factor[i], poly_arm_u32x4);
		state.factor5_32[i] = __builtin_convertvector(state.factor5[i], poly_arm_u32x4);
#endif
		state.acc[i][0] += h[i];
	}
	constexpr auto batch{16u * poly_lane_count};
	for (first += batch; first != last; first += batch)
	{
#if defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__)
		state.acc = poly26_arm_product4(state.acc, state.stride32, state.stride5_32);
#else
		state.acc = poly26_product(state.acc, state.stride, state.stride5);
#endif
		auto const group{poly26_load_group(first)};
		for (unsigned i{}; i != 5u; ++i) { state.acc[i] += group[i]; }
	}
#if defined(__aarch64__) && defined(__ARM_NEON) && !defined(__AARCH64EB__)
	state.acc = poly26_arm_product4(state.acc, state.factor32, state.factor5_32);
#else
	state.acc = poly26_product(state.acc, state.factor, state.factor5);
#endif
	for (unsigned i{}; i != 5u; ++i)
	{
		auto const v{state.acc[i]};
		h[i] = 0;
		for (::std::size_t lane{}; lane != poly_lane_count; ++lane) { h[i] += v[lane]; }
	}
	// After one fold, only a possible carry of one remains at the low limb.
	for (unsigned pass{}; pass != 2u; ++pass)
	{
		for (unsigned i{}; i != 4u; ++i)
		{
			h[i + 1u] += h[i] >> 26u;
			h[i] &= poly_mask26;
		}
		h[0] += 5u * (h[4] >> 26u);
		h[4] &= poly_mask26;
	}
}

} // namespace fast_io::details
