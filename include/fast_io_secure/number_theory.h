#pragma once

#include "../fast_io_core.h"
#include "../fast_io_crypto/details/target.h"

namespace fast_io::secure::details
{

#if defined(__SIZEOF_INT128__) && SIZE_MAX > UINT32_MAX
using crypto_limb = ::std::uint64_t;
using crypto_wide_limb = __uint128_t;
#else
using crypto_limb = ::std::uint32_t;
using crypto_wide_limb = ::std::uint64_t;
#endif

inline constexpr unsigned crypto_limb_bits{::std::numeric_limits<crypto_limb>::digits};
inline constexpr unsigned crypto_limb_bytes{crypto_limb_bits / 8u};

/** @brief Fixed-capacity unsigned integer in little-endian limb order. */
template <::std::size_t Limbs>
struct fixed_nat
{
	static inline constexpr ::std::size_t capacity{Limbs * crypto_limb_bits};
	crypto_limb limb[Limbs]{};
};

template <::std::size_t Bits>
using crypto_uint = fixed_nat<(Bits + crypto_limb_bits - 1u) / crypto_limb_bits>;

/** @brief Returns an all-ones mask exactly when a word is zero. */
inline constexpr crypto_limb ct_zero_mask(crypto_limb value) noexcept
{
	auto const bit{(value | (crypto_limb{} - value)) >> (crypto_limb_bits - 1u)};
	return bit - 1u;
}

/**
 * @brief Hides a secret selection mask from compiler control-flow specialization.
 * @details The mask enters only bitwise selection. GNU front ends see an opaque
 * register value. Other front ends read it through volatile storage.
 */
inline constexpr crypto_limb opaque_crypto_mask(crypto_limb mask) noexcept
{
	if (!::std::is_constant_evaluated())
	{
#if defined(__GNUC__) || defined(__clang__)
		__asm__("" : "+r"(mask));
#else
		crypto_limb volatile stored{mask};
		return stored;
#endif
	}
	return mask;
}

/** @brief Decodes at most the capacity in big-endian octets. */
template <::std::size_t N>
inline constexpr fixed_nat<N> nat_from_be(::std::byte const *in, ::std::size_t bytes) noexcept
{
	fixed_nat<N> value;
	for (::std::size_t i{}; i != bytes; ++i)
	{
		value.limb[i / crypto_limb_bytes] |=
			::std::to_integer<crypto_limb>(in[bytes - 1u - i]) << (8u * (i % crypto_limb_bytes));
	}
	return value;
}

/** @brief Writes the requested low bytes in big-endian order. */
template <::std::size_t N>
inline constexpr void nat_to_be(fixed_nat<N> const &value, ::std::byte *out, ::std::size_t bytes) noexcept
{
	for (::std::size_t i{}; i != bytes; ++i)
	{
		out[bytes - 1u - i] = static_cast<::std::byte>(
			(value.limb[i / crypto_limb_bytes] >> (8u * (i % crypto_limb_bytes))) & 255u);
	}
}

/** @brief Parses a compile-time hexadecimal constant into fixed-capacity limbs. */
template <::std::size_t Bits, ::std::size_t N>
inline consteval crypto_uint<Bits> nat_hex(char8_t const (&hex)[N]) noexcept
{
	static_assert((N - 1u) * 4u <= crypto_uint<Bits>::capacity);
	crypto_uint<Bits> result;
	for (::std::size_t i{}; i != N - 1u; ++i)
	{
		auto const ch{hex[N - 2u - i]};
		auto const value{static_cast<crypto_limb>(ch <= u8'9' ? ch - u8'0' : ch - u8'a' + 10)};
		result.limb[(4u * i) / crypto_limb_bits] |= value << ((4u * i) % crypto_limb_bits);
	}
	return result;
}

/** @brief Returns one public-position bit from a fixed-size value. */
template <::std::size_t N>
inline constexpr crypto_limb nat_bit(fixed_nat<N> const &v, ::std::size_t bit) noexcept
{
	return (v.limb[bit / crypto_limb_bits] >> (bit % crypto_limb_bits)) & 1u;
}

/** @brief Returns the mask for a zero integer without early exit. */
template <::std::size_t N>
inline constexpr crypto_limb nat_zero(fixed_nat<N> const &a) noexcept
{
	crypto_limb bits{};
	for (auto word : a.limb) { bits |= word; }
	return ct_zero_mask(bits);
}

/** @brief Returns the mask for equality without exiting on a mismatching limb. */
template <::std::size_t N>
inline constexpr crypto_limb nat_equal(fixed_nat<N> const &a, fixed_nat<N> const &b) noexcept
{
	crypto_limb bits{};
	for (::std::size_t i{}; i != N; ++i) { bits |= a.limb[i] ^ b.limb[i]; }
	return ct_zero_mask(bits);
}

/** @brief Copies the source value only when the mask is all ones. */
template <::std::size_t N>
inline constexpr void nat_select(fixed_nat<N> &dst, fixed_nat<N> const &src, crypto_limb mask) noexcept
{
	mask = opaque_crypto_mask(mask);
	for (::std::size_t i{}; i != N; ++i)
	{
		dst.limb[i] ^= (dst.limb[i] ^ src.limb[i]) & mask;
	}
}

/** @brief Exchanges fixed-width values with XOR masking. */
template <::std::size_t N>
inline void nat_swap(fixed_nat<N> &a, fixed_nat<N> &b, crypto_limb mask) noexcept
{
	mask = opaque_crypto_mask(mask);
	for (::std::size_t i{}; i != N; ++i)
	{
		auto const difference{(a.limb[i] ^ b.limb[i]) & mask};
		a.limb[i] ^= difference;
		b.limb[i] ^= difference;
	}
}

/** @brief Adds two values and returns the carry beyond the fixed capacity. */
template <::std::size_t N>
inline constexpr crypto_limb nat_add(fixed_nat<N> const &a, fixed_nat<N> const &b, fixed_nat<N> &out) noexcept
{
	crypto_wide_limb carry{};
	for (::std::size_t i{}; i != N; ++i)
	{
		carry += static_cast<crypto_wide_limb>(a.limb[i]) + b.limb[i];
		out.limb[i] = static_cast<crypto_limb>(carry);
		carry >>= crypto_limb_bits;
	}
	return static_cast<crypto_limb>(carry);
}

/** @brief Subtracts two values and returns the borrow beyond the fixed capacity. */
template <::std::size_t N>
inline constexpr crypto_limb nat_sub(fixed_nat<N> const &a, fixed_nat<N> const &b, fixed_nat<N> &out) noexcept
{
	crypto_wide_limb carry{1};
	for (::std::size_t i{}; i != N; ++i)
	{
		carry += static_cast<crypto_wide_limb>(a.limb[i]) + static_cast<crypto_limb>(~b.limb[i]);
		out.limb[i] = static_cast<crypto_limb>(carry);
		carry >>= crypto_limb_bits;
	}
	return static_cast<crypto_limb>(1u - carry);
}

/** @brief Returns a mask for an unsigned less-than comparison over the whole value. */
template <::std::size_t N>
inline constexpr crypto_limb nat_less(fixed_nat<N> const &a, fixed_nat<N> const &b) noexcept
{
	fixed_nat<N> discarded;
	return crypto_limb{} - nat_sub(a, b, discarded);
}

/** @brief Multiplies fixed-capacity values without a variable-length carry propagation. */
template <::std::size_t A, ::std::size_t B>
inline constexpr fixed_nat<A + B> nat_product(fixed_nat<A> const &a, fixed_nat<B> const &b) noexcept
{
	fixed_nat<A + B> out;
	for (::std::size_t i{}; i != A; ++i)
	{
		crypto_wide_limb carry{};
		for (::std::size_t j{}; j != B; ++j)
		{
			carry += static_cast<crypto_wide_limb>(a.limb[i]) * b.limb[j] + out.limb[i + j];
			out.limb[i + j] = static_cast<crypto_limb>(carry);
			carry >>= crypto_limb_bits;
		}
		out.limb[i + B] = static_cast<crypto_limb>(carry);
	}
	return out;
}

#include "number_theory_x86.h"

/**
 * @brief Fixed-limb modular arithmetic for an odd modulus of at least three.
 * @details Inputs to modular operations are reduced. The modulus and exponent
 * may be secret. Loop bounds and addresses depend on the fixed capacity and
 * public offsets. Each Montgomery step cancels the low limb using -n[0]^-1
 * and shifts by one limb. For reduced inputs the final candidate is below 2n,
 * so one masked subtraction suffices.
 */
template <::std::size_t N>
class montgomery_modulus
{
	using value = fixed_nat<N>;
	crypto_limb negative_inverse{};
	value rr{};

	/** @brief Subtracts the modulus when the (optionally extended) candidate is at least the modulus. */
	inline constexpr value reduce_candidate(value a, crypto_limb high) const noexcept
	{
		value reduced;
		auto const borrow{nat_sub(a, modulus, reduced)};
		nat_select(a, reduced, crypto_limb{} - (high | (borrow ^ 1u)));
		return a;
	}

#ifdef FAST_IO_MONTGOMERY_X86_ADX
	/** @brief Runs the fixed-width multiplication with two hardware carry chains on supported x86 targets. */
	inline value mul_x86(value const &a, value const &b) const noexcept requires (N >= 16u && N % 4u == 0)
	{
		value accumulator;
		crypto_limb high{};
		for (auto word : b.limb)
		{
			auto const top{static_cast<crypto_wide_limb>(montgomery_addmul_x86<N>(accumulator.limb, a.limb, word)) + high};
			auto const cancel{accumulator.limb[0] * negative_inverse};
			auto const upper{top + montgomery_addmul_x86<N, true>(accumulator.limb, modulus.limb, cancel)};
			accumulator.limb[N - 1u] = static_cast<crypto_limb>(upper);
			high = static_cast<crypto_limb>(upper >> crypto_limb_bits);
		}
		return reduce_candidate(accumulator, high);
	}
#endif

public:
	value modulus;
	value one;

	/** @brief Constructs the Montgomery constants with a fixed number of modular doublings. */
	explicit constexpr montgomery_modulus(value const &n) noexcept : modulus(n)
	{
		crypto_limb inverse{1};
		for (unsigned bits{1}; bits < crypto_limb_bits; bits *= 2u)
		{
			inverse *= 2u - modulus.limb[0] * inverse;
		}
		negative_inverse = crypto_limb{} - inverse;
		one.limb[0] = 1;
		for (::std::size_t i{}; i != value::capacity; ++i) { one = add(one, one); }
		rr = one;
		for (::std::size_t i{}; i != value::capacity; ++i) { rr = add(rr, rr); }
	}

	/** @brief Adds two reduced residues in either their normal or Montgomery representation. */
	inline constexpr value add(value const &a, value const &b) const noexcept
	{
		value sum;
		auto const carry{nat_add(a, b, sum)};
		return reduce_candidate(sum, carry);
	}

	/** @brief Subtracts two reduced residues and masks in the modulus on borrow. */
	inline constexpr value sub(value const &a, value const &b) const noexcept
	{
		value diff;
		auto const borrow{nat_sub(a, b, diff)};
		auto const mask{opaque_crypto_mask(crypto_limb{} - borrow)};
		crypto_wide_limb carry{};
		for (::std::size_t i{}; i != N; ++i)
		{
			carry += static_cast<crypto_wide_limb>(diff.limb[i]) + (modulus.limb[i] & mask);
			diff.limb[i] = static_cast<crypto_limb>(carry);
			carry >>= crypto_limb_bits;
		}
		return diff;
	}

	/** @brief Subtracts an odd full-width modulus from a candidate already known to be below 2n. */
	inline constexpr value reduce_once(value const &a) const noexcept { return reduce_candidate(a, 0); }

	/** @brief Multiplies reduced residues by coarsely integrated operand scanning. */
	inline constexpr value mul(value const &a, value const &b) const noexcept
	{
#ifdef FAST_IO_MONTGOMERY_X86_ADX
		if constexpr (N >= 16u && N % 4u == 0)
		{
			if (!::std::is_constant_evaluated()) { return mul_x86(a, b); }
		}
#endif
		value accumulator;
		crypto_limb high{};
		for (::std::size_t i{}; i != N; ++i)
		{
			crypto_wide_limb carry{};
			for (::std::size_t j{}; j != N; ++j)
			{
				carry += static_cast<crypto_wide_limb>(a.limb[j]) * b.limb[i] + accumulator.limb[j];
				accumulator.limb[j] = static_cast<crypto_limb>(carry);
				carry >>= crypto_limb_bits;
			}
			auto const top{carry + high};
			auto const cancel{accumulator.limb[0] * negative_inverse};
			// The first lower limb is zero by construction and can be dropped.
			carry = (static_cast<crypto_wide_limb>(cancel) * modulus.limb[0] + accumulator.limb[0]) >> crypto_limb_bits;
			for (::std::size_t j{1}; j != N; ++j)
			{
				carry += static_cast<crypto_wide_limb>(cancel) * modulus.limb[j] + accumulator.limb[j];
				accumulator.limb[j - 1u] = static_cast<crypto_limb>(carry);
				carry >>= crypto_limb_bits;
			}
			carry += static_cast<crypto_limb>(top);
			accumulator.limb[N - 1u] = static_cast<crypto_limb>(carry);
			high = static_cast<crypto_limb>((top >> crypto_limb_bits) + (carry >> crypto_limb_bits));
		}
		return reduce_candidate(accumulator, high);
	}

	/** @brief Converts a reduced normal residue into Montgomery representation. */
	inline constexpr value encode(value const &normal) const noexcept { return mul(normal, rr); }

	/** @brief Decodes a Montgomery residue into its canonical normal representation. */
	inline constexpr value decode(value const &encoded) const noexcept
	{
		value raw_one;
		raw_one.limb[0] = 1;
		return mul(encoded, raw_one);
	}

	/** @brief Reduces a wider public or secret source with a fixed number of masked doublings. */
	template <::std::size_t M>
	inline constexpr value reduce(fixed_nat<M> const &input) const noexcept
	{
		value out;
		for (::std::size_t j{input.capacity}; j-- != 0;)
		{
			out = add(out, out);
			value bit;
			bit.limb[0] = nat_bit(input, j);
			out = add(out, bit);
		}
		return out;
	}

	/** @brief Raises a Montgomery residue to the public exponent 65,537. */
	inline constexpr value exponent65537(value const &base) const noexcept
	{
		auto out{base};
		for (unsigned i{}; i != 16; ++i) { out = mul(out, out); }
		return mul(out, base);
	}

	/**
	 * @brief Raises a Montgomery residue to a fixed-capacity exponent.
	 * @details A secret exponent uses the same four squarings and one multiplication
	 * per nibble, and walks the entire table using masked selection. PublicExponent
	 * permits a direct lookup only for an exponent already public in the calling protocol.
	 */
	template <bool PublicExponent, ::std::size_t M>
	inline constexpr value exponent(value const &base, fixed_nat<M> const &exponent_value) const noexcept
	{
		value table[16];
		[[maybe_unused]] value chosen;
		table[0] = one;
		table[1] = base;
		for (unsigned i{2}; i != 16; ++i) { table[i] = mul(table[i - 1u], base); }
		auto out{one};
		for (::std::size_t nibbles{exponent_value.capacity / 4u}; nibbles-- != 0;)
		{
			auto const bit{nibbles * 4u};
			auto const index{(exponent_value.limb[bit / crypto_limb_bits] >> (bit % crypto_limb_bits)) & 15u};
			for (unsigned i{}; i != 4; ++i) { out = mul(out, out); }
			if constexpr (PublicExponent)
			{
				out = mul(out, table[index]);
			}
			else
			{
				chosen = {};
				for (unsigned t{}; t != 16; ++t) { nat_select(chosen, table[t], ct_zero_mask(index ^ t)); }
				out = mul(out, chosen);
			}
		}
		if (!::std::is_constant_evaluated())
		{
			::fast_io::secure_clear(table, sizeof(table));
			if constexpr (!PublicExponent) { ::fast_io::secure_clear(&chosen, sizeof(chosen)); }
		}
		return out;
	}

	/**
	 * @brief Inverts an invertible normal residue, returning a Montgomery residue.
	 * @details The two positive binary GCD arguments start at (n, a). The
	 * corresponding Montgomery coefficients represent a*decode(r) = u and
	 * a*decode(s) = v modulo n. An even argument is halved, or the larger
	 * odd argument is replaced by half its difference from the smaller.
	 * Each step decreases the sum of the two bit lengths by at least one
	 * until u is zero. The remaining v is one because a was invertible.
	 * Further rounds keep that coefficient unchanged. The iteration count
	 * and addresses are independent of the residue and modulus.
	 */
	inline value invert_odd(value const &normal) const noexcept
	{
		value u{modulus}, v{normal}, r{}, s{one}, scratch, difference;
		::fast_io::secure_clear_guard erase_u{&u, 1};
		::fast_io::secure_clear_guard erase_v{&v, 1};
		::fast_io::secure_clear_guard erase_r{&r, 1};
		::fast_io::secure_clear_guard erase_s{&s, 1};
		::fast_io::secure_clear_guard erase_scratch{&scratch, 1};
		::fast_io::secure_clear_guard erase_difference{&difference, 1};
		for (::std::size_t round{}; round != 2u * value::capacity; ++round)
		{
			auto const u_odd{u.limb[0] & 1u}, v_odd{v.limb[0] & 1u};
			auto const borrow{nat_sub(u, v, difference)};
			auto const exchange{crypto_limb{} - (u_odd & ((v_odd ^ 1u) | borrow))};
			auto const both_odd{crypto_limb{} - (u_odd & v_odd)};
			nat_swap(u, v, exchange);
			nat_swap(r, s, exchange);
			// u was selected to be halved. If both were odd, subtract the other argument first.
			nat_sub(u, v, difference);
			nat_select(u, difference, both_odd);
			scratch = sub(r, s);
			nat_select(r, scratch, both_odd);
			// Add n exactly when the coefficient is odd, so division by two preserves the residue.
			auto const odd{opaque_crypto_mask(crypto_limb{} - (r.limb[0] & 1u))};
			crypto_wide_limb carry{};
			for (::std::size_t i{}; i != N; ++i)
			{
				carry += static_cast<crypto_wide_limb>(r.limb[i]) + (modulus.limb[i] & odd);
				r.limb[i] = static_cast<crypto_limb>(carry);
				carry >>= crypto_limb_bits;
			}
			for (::std::size_t i{}; i + 1u != N; ++i)
			{
				u.limb[i] = (u.limb[i] >> 1u) | (u.limb[i + 1u] << (crypto_limb_bits - 1u));
				r.limb[i] = (r.limb[i] >> 1u) | (r.limb[i + 1u] << (crypto_limb_bits - 1u));
			}
			u.limb[N - 1u] >>= 1u;
			r.limb[N - 1u] = (r.limb[N - 1u] >> 1u) | (static_cast<crypto_limb>(carry) << (crypto_limb_bits - 1u));
		}
		return value{s};
	}

	/** @brief Inverts a Montgomery residue over a known prime, using the fixed exponent p minus two. */
	template <bool PublicModulus>
	inline constexpr value invert_prime(value const &a) const noexcept
	{
		value two, power;
		two.limb[0] = 2;
		nat_sub(modulus, two, power);
		auto const inverse{exponent<PublicModulus>(a, power)};
		if constexpr (!PublicModulus)
		{
			if (!::std::is_constant_evaluated()) { ::fast_io::secure_clear(&power, sizeof(power)); }
		}
		return inverse;
	}
};

} // namespace fast_io::secure::details

#undef FAST_IO_MONTGOMERY_X86_ADX
