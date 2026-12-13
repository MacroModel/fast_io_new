#pragma once

/**
 * @brief Executes a BLAKE3 round without a diagonal shuffle on the second state row.
 */
template <unsigned Round, typename V>
[[gnu::always_inline]] inline void blake3_packed_round(V &a, V &b, V &c, V &d, V const (&packs)[4]) noexcept
{
	constexpr auto const &s{blake3_schedule[Round]};
	blake_vector_mix<32, 16, 12, 8, 7>(a, b, c, d,
		blake3_gather_row<s[0], s[2], s[4], s[6]>(packs),
		blake3_gather_row<s[1], s[3], s[5], s[7]>(packs));
	a = blake3_shift_row<3>(a);
	c = blake3_shift_row<1>(c);
	d = blake3_shift_row<2>(d);
	blake_vector_mix<32, 16, 12, 8, 7>(a, b, c, d,
		blake3_gather_row<s[14], s[8], s[10], s[12]>(packs),
		blake3_gather_row<s[15], s[9], s[11], s[13]>(packs));
	a = blake3_shift_row<1>(a);
	c = blake3_shift_row<3>(c);
	d = blake3_shift_row<2>(d);
}
