#pragma once

#include "../fast_io_core.h"
#include "number_theory.h"
#include <span>

namespace fast_io::secure::details
{

using x448_word = crypto_limb;
using x448_wide = crypto_wide_limb;
inline constexpr unsigned x448_width{crypto_limb_bits == 64u ? 56u : 28u};
inline constexpr unsigned x448_limbs{448u / x448_width};
inline constexpr unsigned x448_half{x448_limbs / 2u};
inline constexpr x448_word x448_mask{(x448_word{1} << x448_width) - 1u};

/** @brief Represents an X448 field value in little-endian radix 2^56 or 2^28. */
struct x448_field
{
	x448_word words[x448_limbs]{};
};

/**
 * @brief Folds coefficients through p = 2^448 - 2^224 - 1.
 * @details Let B = 2^width and N = 448/width. Each top carry C is added
 * to limbs 0 and N/2 because B^N = 1 + B^(N/2) in the field. A radix-56
 * product accepts input limbs below 3B, and a radix-28 product accepts
 * normalized limbs. The top coefficient contains at most N+N/2 original
 * products. Indeed, the only positions that reduce into N-1 are N-1 and
 * N-1+N/2. For radix 56, the top carry is below 109B, which fits a 64-bit
 * accumulator together with a normalized limb. Radix 28 also fits this
 * accumulator. Propagation from either addition site is at most one after
 * the following limb. Consequently a top carry in the second pass implies
 * a zero top residue, and the third pass cannot carry out of the top.
 */
inline x448_field x448_carry(x448_wide const *coefficient) noexcept
{
	x448_field out;
	x448_wide high{};
	for (unsigned i{}; i != x448_limbs; ++i)
	{
		auto const value{coefficient[i] + high};
		out.words[i] = static_cast<x448_word>(value) & x448_mask;
		high = value >> x448_width;
	}
	auto fold{static_cast<::std::uint64_t>(high)};
	for (unsigned pass{}; pass != 2u; ++pass)
	{
		auto carry{fold};
		for (unsigned i{}; i != x448_limbs; ++i)
		{
			auto const value{out.words[i] + carry + (i == x448_half ? fold : 0u)};
			out.words[i] = static_cast<x448_word>(value) & x448_mask;
			carry = value >> x448_width;
		}
		fold = carry;
	}
	return out;
}

/** @brief Adds two normalized field elements, using available headroom in radix 56. */
inline x448_field x448_add(x448_field const &a, x448_field const &b) noexcept
{
	if constexpr (x448_width == 56)
	{
		x448_field sum;
		for (unsigned i{}; i != x448_limbs; ++i) { sum.words[i] = a.words[i] + b.words[i]; }
		return sum;
	}
	else
	{
		x448_wide coefficient[x448_limbs];
		for (unsigned i{}; i != x448_limbs; ++i) { coefficient[i] = static_cast<x448_wide>(a.words[i]) + b.words[i]; }
		return x448_carry(coefficient);
	}
}

/** @brief Subtracts normalized operands after adding two moduli. Radix-56 results are below 3B per limb. */
inline x448_field x448_sub(x448_field const &a, x448_field const &b) noexcept
{
	if constexpr (x448_width == 56)
	{
		x448_field difference;
		for (unsigned i{}; i != x448_limbs; ++i)
		{
			auto const p{static_cast<x448_word>(x448_mask - (i == x448_half))};
			difference.words[i] = a.words[i] + 2u * p - b.words[i];
		}
		return difference;
	}
	else
	{
		x448_wide coefficient[x448_limbs];
		for (unsigned i{}; i != x448_limbs; ++i)
		{
			auto const p{static_cast<x448_word>(x448_mask - (i == x448_half))};
			coefficient[i] = static_cast<x448_wide>(a.words[i]) + 2u * p - b.words[i];
		}
		return x448_carry(coefficient);
	}
}

/** @brief Computes one fixed diagonal of a four-limb product or square. */
template <unsigned Degree, bool Square>
inline x448_wide x448_half_diagonal(x448_word const *a, x448_word const *b) noexcept
{
	constexpr unsigned first{Degree > 3u ? Degree - 3u : 0u};
	constexpr unsigned last{Degree < 3u ? Degree : 3u};
	x448_wide sum{};
	for (unsigned i{first}; i <= last; ++i)
	{
		auto const j{Degree - i};
		if constexpr (Square)
		{
			if (i < j) { sum += static_cast<x448_wide>(a[i]) * (a[j] * 2u); }
			if (i == j) { sum += static_cast<x448_wide>(a[i]) * a[i]; }
		}
		else { sum += static_cast<x448_wide>(a[i]) * b[j]; }
	}
	return sum;
}

/**
 * @brief Recombines three half-width products directly into the reduced diagonals.
 * @details Write a=a0+Ra1 and b=b0+Rb1 with R=B^4 and R^2 congruent to R+1.
 * If W=a0b0, T=a1b1 and U=(a0+a1)(b0+b1), the product is W+T+R(U-W).
 * The final subtraction is coefficient-wise nonnegative, since U contains
 * W and three other nonnegative products. A square uses only distinct
 * pairs and diagonal squares. All positions are known at compile time.
 */
template <bool Square, ::std::size_t... I>
inline void x448_karatsuba(x448_field const &a, x448_field const &b,
	x448_wide *work, ::std::index_sequence<I...>) noexcept
{
	x448_word sums[Square ? 4u : 8u];
	::fast_io::secure_clear_guard erase{sums, Square ? 4u : 8u};
	for (unsigned i{}; i != 4u; ++i)
	{
		sums[i] = a.words[i] + a.words[i + 4u];
		if constexpr (!Square) { sums[i + 4u] = b.words[i] + b.words[i + 4u]; }
	}
	for (unsigned i{}; i != 8u; ++i) { work[i] = 0; }
	([&]() noexcept
	{
		auto const low{x448_half_diagonal<I, Square>(a.words, b.words)};
		auto const high{x448_half_diagonal<I, Square>(a.words + 4u, b.words + 4u)};
		auto const sum{x448_half_diagonal<I, Square>(sums, sums + (Square ? 0u : 4u))};
		auto const cross{sum - low};
		work[I] += low + high;
		if constexpr (I < 4u) { work[I + 4u] += cross; }
		else { work[I - 4u] += cross; work[I] += cross; }
	}(), ...);
}

/**
 * @brief Forms the field product or square in the supplied, addressable workspace.
 * @details A high diagonal at k is folded into positions k-N and k-N/2.
 * Descending order terminates because both indices are smaller. At most
 * four copies of each original diagonal reach any low position. Radix 56
 * bounds each coefficient by 4N(3B-1)^2 in 128 bits. Radix 28 bounds it by
 * 4N(B-1)^2 in 64 bits. The three half products also fit these bounds.
 */
template <bool Square = false>
#if __has_cpp_attribute(gnu::noinline)
[[gnu::noinline]]
#endif
inline x448_field x448_product(x448_field const &a, x448_field const &b, x448_wide *work) noexcept
{
	if constexpr (x448_width == 56)
	{
		x448_karatsuba<Square>(a, b, work, ::std::make_index_sequence<7>{});
		return x448_carry(work);
	}
	for (unsigned i{}; i != 2u * x448_limbs - 1u; ++i) { work[i] = 0; }
	for (unsigned i{}; i != x448_limbs; ++i)
	{
		auto const first{static_cast<x448_wide>(a.words[i])};
		if constexpr (Square)
		{
			work[i + i] += first * first;
			for (unsigned j{i + 1u}; j != x448_limbs; ++j) { work[i + j] += 2u * first * a.words[j]; }
		}
		else
		{
			for (unsigned j{}; j != x448_limbs; ++j) { work[i + j] += first * b.words[j]; }
		}
	}
	for (unsigned i{2u * x448_limbs - 1u}; i-- != x448_limbs;)
	{
		work[i - x448_limbs] += work[i];
		work[i - x448_half] += work[i];
	}
	return x448_carry(work);
}

/** @brief Multiplies by a public small Montgomery ladder constant before normalizing. */
template <x448_word Constant>
inline x448_field x448_mul_small(x448_field const &a, x448_wide *work) noexcept
{
	for (unsigned i{}; i != x448_limbs; ++i) { work[i] = static_cast<x448_wide>(a.words[i]) * Constant; }
	return x448_carry(work);
}

/** @brief Exchanges both operands using an opaque, all-ones secret mask. */
inline void x448_swap(x448_field &a, x448_field &b, x448_word bit) noexcept
{
	auto const mask{opaque_crypto_mask(x448_word{} - bit)};
	for (unsigned i{}; i != x448_limbs; ++i)
	{
		auto const difference{(a.words[i] ^ b.words[i]) & mask};
		a.words[i] ^= difference;
		b.words[i] ^= difference;
	}
}

/** @brief Computes the fixed exponent p-2, including the zero-to-zero ladder case. */
inline x448_field x448_inverse(x448_field const &base, x448_wide *work) noexcept
{
	x448_field powers[8];
	::fast_io::secure_clear_guard erase{powers, 8u};
	powers[0] = base;
	auto square = [&](x448_field value, unsigned count) noexcept
	{
		for (unsigned i{}; i != count; ++i) { value = x448_product<true>(value, value, work); }
		return value;
	};
	for (unsigned i{1}; i != 8u; ++i)
	{
		powers[i] = x448_product(square(powers[i - 1u], 1u << (i - 1u)), powers[i - 1u], work);
	}
	// p-2 has 223 ones, a zero, 222 ones, then the two bits 01.
	auto run{powers[7]};
	for (auto i : {6u, 4u, 3u, 2u, 1u}) { run = x448_product(square(run, 1u << i), powers[i], work); }
	auto prefix{x448_product(square(run, 1), base, work)};
	prefix = x448_product(square(prefix, 223), run, work);
	auto result{x448_product(square(prefix, 2), base, work)};
	::fast_io::secure_clear(&run, sizeof(run));
	::fast_io::secure_clear(&prefix, sizeof(prefix));
	return result;
}

/** @brief Reads all 448 input bits, including an RFC 7748 noncanonical u-coordinate. */
inline x448_field x448_decode(::std::byte const *in) noexcept
{
	x448_field value;
	for (unsigned i{}; i != 56u; ++i)
	{
		auto const bit{i * 8u}, word{bit / x448_width}, shift{bit % x448_width};
		auto const byte{::std::to_integer<x448_word>(in[i])};
		value.words[word] |= (byte << shift) & x448_mask;
		if (shift + 8u > x448_width) { value.words[word + 1u] |= byte >> (x448_width - shift); }
	}
	return value;
}

/** @brief Writes a canonical little-endian u-coordinate using one masked field subtraction. */
inline void x448_encode(x448_field const &value, ::std::byte *out) noexcept
{
	x448_field reduced;
	x448_word borrow{};
	for (unsigned i{}; i != x448_limbs; ++i)
	{
		auto const delta{value.words[i] - (x448_mask - (i == x448_half)) - borrow};
		borrow = delta >> (crypto_limb_bits - 1u);
		reduced.words[i] = delta & x448_mask;
	}
	auto const mask{opaque_crypto_mask(x448_word{} - (borrow ^ 1u))};
	for (unsigned i{}; i != x448_limbs; ++i)
	{
		reduced.words[i] = (reduced.words[i] & mask) | (value.words[i] & ~mask);
	}
	for (unsigned i{}; i != 56u; ++i)
	{
		auto const bit{i * 8u}, word{bit / x448_width}, shift{bit % x448_width};
		auto byte{reduced.words[word] >> shift};
		if (shift + 8u > x448_width) { byte |= reduced.words[word + 1u] << (x448_width - shift); }
		out[i] = static_cast<::std::byte>(byte & 255u);
	}
	::fast_io::secure_clear(&reduced, sizeof(reduced));
}

/**
 * @brief Executes all 448 RFC 7748 ladder steps.
 * @details The projective pairs track adjacent multiples of the input point.
 * A masked exchange puts them in the order required for each differential
 * addition and doubling. Scalar bits change only the exchanged values.
 * The ladder and inversion use no secret branches or table indices. The
 * addressable scalar and shared arithmetic workspace are wiped on return.
 */
template <bool BasePoint = false>
inline void x448_multiply(::std::span<::std::byte, 56> out,
	::std::span<::std::byte const, 56> secret, ::std::span<::std::byte const, 56> peer) noexcept
{
	struct workspace
	{
		x448_field x2, z2, x3, z3, a, b, aa, bb, e, c, d, da, cb;
		x448_wide product[2u * x448_limbs - 1u];
		::std::byte scalar[56];
	} state;
	::fast_io::secure_clear_guard erase{&state, 1u};
	::fast_io::freestanding::my_memcpy(state.scalar, secret.data(), 56u);
	state.scalar[0] &= ::std::byte{252};
	state.scalar[55] |= ::std::byte{128};

	auto const x1{BasePoint ? x448_field{{5u}} : x448_decode(peer.data())};
	state.x2.words[0] = 1;
	state.x3 = x1;
	state.z3.words[0] = 1;
	auto mul = [&](x448_field const &a, x448_field const &b) noexcept { return x448_product(a, b, state.product); };
	auto sq = [&](x448_field const &a) noexcept { return x448_product<true>(a, a, state.product); };

	x448_word swap{};
	for (unsigned position{448u}; position-- != 0;)
	{
		auto const bit{(::std::to_integer<x448_word>(state.scalar[position / 8u]) >> (position % 8u)) & 1u};
		x448_swap(state.x2, state.x3, swap ^ bit);
		x448_swap(state.z2, state.z3, swap ^ bit);
		swap = bit;
		state.a = x448_add(state.x2, state.z2);
		state.b = x448_sub(state.x2, state.z2);
		state.aa = sq(state.a);
		state.bb = sq(state.b);
		state.e = x448_sub(state.aa, state.bb);
		state.c = x448_add(state.x3, state.z3);
		state.d = x448_sub(state.x3, state.z3);
		state.da = mul(state.d, state.a);
		state.cb = mul(state.c, state.b);
		state.x3 = sq(x448_add(state.da, state.cb));
		state.b = sq(x448_sub(state.da, state.cb));
		if constexpr (BasePoint) { state.z3 = x448_mul_small<5u>(state.b, state.product); }
		else { state.z3 = mul(x1, state.b); }
		state.x2 = mul(state.aa, state.bb);
		state.z2 = mul(state.e, x448_add(state.aa, x448_mul_small<39081u>(state.e, state.product)));
	}
	x448_swap(state.x2, state.x3, swap);
	x448_swap(state.z2, state.z3, swap);
	state.a = x448_inverse(state.z2, state.product);
	state.b = mul(state.x2, state.a);
	x448_encode(state.b, out.data());
}

} // namespace fast_io::secure::details
