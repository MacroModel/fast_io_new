#pragma once

#include "ecdsa_parameters.h"

namespace fast_io::secure::details
{

/**
 * @brief Implements prime-field operations for the NIST cofactor-one groups.
 * @details Jacobian points represent x=X/Z^2 and y=Y/Z^3, with Z=0 for infinity.
 * Secret windows visit the complete base table, and exceptional additions use masks.
 */
template <ecdsa_curve Curve>
struct ecdsa_math
{
	using params = ecdsa_parameters<Curve>;
	using number = crypto_uint<params::bits>;
	static inline constexpr montgomery_modulus field{params::prime};
	static inline constexpr montgomery_modulus order{params::order};
	static_assert([] {
		number doubled;
		auto const carry{nat_add(params::order, params::order, doubled)};
		return nat_less(params::order, params::prime) && (carry || nat_less(params::prime, doubled));
	}());

	struct point
	{
		number x, y, z;
	};

	static inline constexpr point generator{field.encode(params::gx), field.encode(params::gy), field.one};
	static inline constexpr number coefficient{field.encode(params::coefficient)};

	/** @brief Selects a point componentwise, including the infinity encoding. */
	static inline constexpr void select(point &out, point const &other, crypto_limb mask) noexcept
	{
		nat_select(out.x, other.x, mask);
		nat_select(out.y, other.y, mask);
		nat_select(out.z, other.z, mask);
	}

	/** @brief Doubles a Jacobian point using the a=-3 short-Weierstrass formula. */
	static inline constexpr point twice(point const &p) noexcept
	{
		auto const delta{field.mul(p.z, p.z)}, gamma{field.mul(p.y, p.y)};
		auto const beta{field.mul(p.x, gamma)};
		auto const a{field.mul(field.sub(p.x, delta), field.add(p.x, delta))};
		auto const alpha{field.add(a, field.add(a, a))};
		auto const beta2{field.add(beta, beta)}, beta4{field.add(beta2, beta2)};
		auto const x{field.sub(field.mul(alpha, alpha), field.add(beta4, beta4))};
		auto const sum{field.add(p.y, p.z)};
		auto const z{field.sub(field.sub(field.mul(sum, sum), gamma), delta)};
		auto const gamma2{field.mul(gamma, gamma)}, gamma4{field.add(gamma2, gamma2)};
		auto const gamma8{field.add(gamma4, gamma4)};
		auto const y{field.sub(field.mul(alpha, field.sub(beta4, x)), field.add(gamma8, gamma8))};
		return {x, y, z};
	}

	/** @brief Adds points using masked equal-point and infinity selection for secret operands. */
	template <bool Secret, bool Disjoint = false>
	static inline constexpr point add(point const &p, point const &q) noexcept
	{
		if constexpr (!Secret)
		{
			if (nat_zero(p.z)) { return q; }
			if (nat_zero(q.z)) { return p; }
		}
		auto const z1{field.mul(p.z, p.z)}, z2{field.mul(q.z, q.z)};
		auto const u1{field.mul(p.x, z2)}, u2{field.mul(q.x, z1)};
		auto const s1{field.mul(p.y, field.mul(q.z, z2))}, s2{field.mul(q.y, field.mul(p.z, z1))};
		auto const h{field.sub(u2, u1)}, r{field.sub(s2, s1)};
		if constexpr (!Secret)
		{
			if (nat_zero(h) & nat_zero(r)) { return twice(p); }
		}
		auto const hh{field.mul(h, h)}, hhh{field.mul(h, hh)}, v{field.mul(u1, hh)};
		auto const x{field.sub(field.sub(field.mul(r, r), hhh), field.add(v, v))};
		point result{x, field.sub(field.mul(r, field.sub(v, x)), field.mul(s1, hhh)),
			field.mul(field.mul(p.z, q.z), h)};
		if constexpr (Secret)
		{
			if constexpr (!Disjoint) { select(result, twice(p), nat_zero(h) & nat_zero(r)); }
			select(result, q, nat_zero(p.z));
			select(result, p, nat_zero(q.z));
		}
		return result;
	}

	static inline constexpr ::std::size_t comb_rows{(params::bits + 3u) / 4u};

	/** @brief Sums the published generator and three derived columns for the fixed-base comb. */
	static inline constexpr auto generator_table = [] {
		::std::array<point, 16> table{};
		table[1] = generator;
		for (unsigned column{1}; column != 4; ++column)
		{
			auto const offset{1u << column};
			point const basis{field.encode(params::comb_x[column - 1u]),
				field.encode(params::comb_y[column - 1u]), field.one};
			table[offset] = basis;
			for (unsigned i{1}; i != offset; ++i)
			{
				table[offset + i] = add<false>(basis, table[i]);
			}
		}
		return table;
	}();

	/**
	 * @brief Multiplies a private scalar by G in ceil(bits / 4) doublings.
	 * @details The row index is assembled from four disjoint columns. At each
	 * step the doubled accumulator and selected point occupy disjoint bit
	 * positions in the represented scalar. Their nonnegative sum is bounded
	 * by the original scalar below n, so equal nonzero operands cannot occur.
	 * Each row reads all 16 table entries and selects by mask.
	 */
	static inline point secret_base_product(number const &scalar) noexcept
	{
		point result{};
		for (::std::size_t row{comb_rows}; row-- != 0;)
		{
			result = twice(result);
			crypto_limb index{};
			for (unsigned column{}; column != 4; ++column)
			{
				index |= nat_bit(scalar, row + column * comb_rows) << column;
			}
			point chosen{};
			for (unsigned i{}; i != 16; ++i) { select(chosen, generator_table[i], ct_zero_mask(index ^ i)); }
			result = add<true, true>(result, chosen);
			::fast_io::secure_clear(&chosen, sizeof(chosen));
		}
		return result;
	}

	/** @brief Builds signed-window odd multiples of a public point. */
	static inline constexpr ::std::array<point, 8> public_odd_multiples(point const &q) noexcept
	{
		::std::array<point, 8> table{};
		table[0] = q;
		auto const step{twice(q)};
		for (unsigned i{1}; i != table.size(); ++i) { table[i] = add<false>(table[i - 1u], step); }
		return table;
	}

	/** @brief Encodes a public scalar as signed radix-2 digits in [-15, 15]. */
	static inline ::std::array<signed char, number::capacity + 1u> public_naf(number const &scalar) noexcept
	{
		::std::array<signed char, number::capacity + 1u> digits{};
		auto remaining{crypto_limb{}};
		for (::std::size_t i{}; i < params::bits + 1u; ++i)
		{
			// The carry is at most one. A nonzero digit consumes five bits.
			auto const low{i < number::capacity ? nat_bit(scalar, i) : 0u};
			if (low == remaining) { continue; }
			unsigned window{static_cast<unsigned>(remaining)};
			for (unsigned offset{}; offset != 5; ++offset)
			{
				if (i + offset < number::capacity)
				{
					window += static_cast<unsigned>(nat_bit(scalar, i + offset)) << offset;
				}
			}
			remaining = static_cast<crypto_limb>(window >= 16u);
			digits[i] = static_cast<signed char>(static_cast<int>(window) - static_cast<int>(remaining * 32u));
			i += 4;
		}
		return digits;
	}

	/** @brief Adds a signed public multiple without building a second table for negative digits. */
	static inline point add_public_digit(point const &value, ::std::array<point, 8> const &table, int digit) noexcept
	{
		if (digit < 0)
		{
			auto p{table[static_cast<unsigned>(-digit) / 2u]};
			p.y = field.sub({}, p.y);
			return add<false>(value, p);
		}
		return digit ? add<false>(value, table[static_cast<unsigned>(digit) / 2u]) : value;
	}

	/** @brief Uses a joint signed-digit walk for the two scalars exposed by verification. */
	static inline point public_product(number const &a, number const &b, point const &q) noexcept
	{
		static constexpr auto base{public_odd_multiples(generator)};
		auto const other{public_odd_multiples(q)};
		auto const da{public_naf(a)}, db{public_naf(b)};
		point result{};
		for (::std::size_t bit{params::bits + 1u}; bit-- != 0;)
		{
			result = twice(result);
			result = add_public_digit(result, base, da[bit]);
			result = add_public_digit(result, other, db[bit]);
		}
		return result;
	}

	/** @brief Recovers normal affine coordinates after the caller established finiteness. */
	static inline void affine(point const &p, number &x, number &y) noexcept
	{
		auto inverse{field.template invert_prime<true>(p.z)};
		::fast_io::secure_clear_guard erase{&inverse, 1};
		auto const square{field.mul(inverse, inverse)};
		x = field.decode(field.mul(p.x, square));
		y = field.decode(field.mul(p.y, field.mul(square, inverse)));
	}

	/** @brief Recovers only the affine x coordinate needed by an ECDSA signature. */
	static inline number affine_x(point const &p) noexcept
	{
		auto inverse{field.template invert_prime<true>(p.z)};
		::fast_io::secure_clear_guard erase{&inverse, 1};
		return field.decode(field.mul(p.x, field.mul(inverse, inverse)));
	}

	/**
	 * @brief Checks the x coordinate modulo n directly in Jacobian coordinates.
	 * @details The supported curves have n < p < 2n. An affine x in [0,p)
	 * must therefore equal r or r + n. Multiplying both candidates by Z^2
	 * lets verification compare with X, avoiding a field inversion.
	 */
	static inline bool has_x_mod_order(point const &p, number const &r) noexcept
	{
		if (nat_zero(p.z)) { return false; }
		auto const square{field.mul(p.z, p.z)};
		if (nat_equal(p.x, field.mul(field.encode(r), square))) { return true; }
		number lifted;
		return nat_add(r, params::order, lifted) == 0 && nat_less(lifted, params::prime) &&
			nat_equal(p.x, field.mul(field.encode(lifted), square));
	}

	/** @brief Checks the canonical coordinates and the curve equation for an uncompressed SEC 1 point. */
	static inline bool decode_public(::std::byte const *bytes, point &out) noexcept
	{
		if (bytes[0] != ::std::byte{4}) { return false; }
		constexpr auto limbs{number::capacity / crypto_limb_bits};
		auto const x{nat_from_be<limbs>(bytes + 1, params::bytes)};
		auto const y{nat_from_be<limbs>(bytes + 1 + params::bytes, params::bytes)};
		if (!nat_less(x, params::prime) || !nat_less(y, params::prime)) { return false; }
		auto const mx{field.encode(x)}, my{field.encode(y)};
		auto const cube{field.mul(field.mul(mx, mx), mx)};
		auto const triple{field.add(mx, field.add(mx, mx))};
		auto const expected{field.add(field.sub(cube, triple), coefficient)};
		if (!nat_equal(field.mul(my, my), expected)) { return false; }
		// Cofactor one implies a finite on-curve point belongs to the prime-order subgroup.
		out = {mx, my, field.one};
		return true;
	}

	/** @brief Checks the scalar range 1 through n-1. */
	static inline constexpr bool valid_scalar(number const &v) noexcept
	{ return (nat_less(v, params::order) & ~nat_zero(v)) != 0; }

	/** @brief Converts the leftmost group-order bits of a digest or nonce string to an integer. */
	static inline constexpr number leftmost_bits(::std::byte const *input, ::std::size_t bytes) noexcept
	{
		constexpr auto limbs{number::capacity / crypto_limb_bits};
		auto const used{bytes < params::bytes ? bytes : params::bytes};
		auto out{nat_from_be<limbs>(input, used)};
		if constexpr (params::bits % 8u != 0)
		{
			if (used == params::bytes)
			{
				constexpr auto shift{8u - params::bits % 8u};
				for (::std::size_t j{}; j + 1 != limbs; ++j)
				{
					out.limb[j] = (out.limb[j] >> shift) | (out.limb[j + 1] << (crypto_limb_bits - shift));
				}
				out.limb[limbs - 1] >>= shift;
			}
		}
		return out;
	}
};

} // namespace fast_io::secure::details
