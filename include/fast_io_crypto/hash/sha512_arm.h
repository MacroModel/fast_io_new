#pragma once

/** @brief Joins the last word of one pair and the first word of the next pair. */
[[gnu::always_inline]] inline arm_sha_u64 arm_sha512_join(arm_sha_u64 left, arm_sha_u64 right) noexcept
{
	return __builtin_shufflevector(left, right, 1, 2);
}

/** @brief Pre-swapped SHA-512 round constant pairs `{K512[2*i+1], K512[2*i]}` avoiding per-pair constant shuffles. */
inline constexpr auto arm_k512_swapped{[]() constexpr noexcept {
	::fast_io::freestanding::array<::std::uint_least64_t, 80> out{};
	for (::std::size_t i{}; i != 80u; i += 2u)
	{
		out[i] = K512[i + 1u];
		out[i + 1u] = K512[i];
	}
	return out;
}()};

/**
 * @brief Applies two SHA-512 rounds using a pre-swapped `wk_swapped` pair and interleaves message expansion.
 */
template <bool Expand, ::std::size_t Group>
[[gnu::always_inline]] inline void arm_sha512_rounds_opt(
	arm_sha_u64 (&state)[4], arm_sha_u64 (&schedule)[8],
	arm_sha_u64 wk_swapped) noexcept
{
	constexpr auto offset{4u - Group % 4u};
	auto const ab{state[offset % 4u]};
	auto &cd{state[(offset + 1u) % 4u]};
	auto const ef{state[(offset + 2u) % 4u]};
	auto &gh{state[(offset + 3u) % 4u]};

	auto t{gh + wk_swapped};
	auto const fg{arm_sha512_join(ef, gh)};
	auto const de{arm_sha512_join(cd, ef)};
	if constexpr (Expand)
	{
		auto &words{schedule[Group]};
		auto const w9_w10{arm_sha512_join(schedule[(Group + 4u) % 8u], schedule[(Group + 5u) % 8u])};
		__asm__("sha512h %q0, %q2, %3.2d\n\tsha512su0 %1.2d, %4.2d"
				: "+&w"(t), "+&w"(words)
				: "w"(fg), "w"(de), "w"(schedule[(Group + 1u) % 8u]));
		gh = t;
		__asm__("sha512h2 %q0, %q2, %3.2d\n\tsha512su1 %1.2d, %4.2d, %5.2d"
				: "+&w"(gh), "+&w"(words)
				: "w"(cd), "w"(ab), "w"(schedule[(Group + 7u) % 8u]), "w"(w9_w10));
		cd += t;
	}
	else
	{
		__asm__("sha512h %q0, %q1, %2.2d" : "+w"(t) : "w"(fg), "w"(de));
		gh = t;
		__asm__("sha512h2 %q0, %q1, %2.2d" : "+w"(gh) : "w"(cd), "w"(ab));
		cd += t;
	}
}

/** @brief Applies sixteen fully unrolled rounds across all eight schedule pairs with precomputed `wk_swapped`. */
template <bool Expand>
[[gnu::always_inline]] inline void arm_sha512_group16(
	arm_sha_u64 (&state)[4], arm_sha_u64 (&schedule)[8],
	::std::uint_least64_t const *k_swapped) noexcept
{
	auto wk0{arm_sha512_join(schedule[0], schedule[0]) + arm_sha_load<arm_sha_u64>(k_swapped + 0u)};
	auto wk1{arm_sha512_join(schedule[1], schedule[1]) + arm_sha_load<arm_sha_u64>(k_swapped + 2u)};
	arm_sha512_rounds_opt<Expand, 0u>(state, schedule, wk0);
	auto wk2{arm_sha512_join(schedule[2], schedule[2]) + arm_sha_load<arm_sha_u64>(k_swapped + 4u)};
	arm_sha512_rounds_opt<Expand, 1u>(state, schedule, wk1);
	auto wk3{arm_sha512_join(schedule[3], schedule[3]) + arm_sha_load<arm_sha_u64>(k_swapped + 6u)};
	arm_sha512_rounds_opt<Expand, 2u>(state, schedule, wk2);
	auto wk4{arm_sha512_join(schedule[4], schedule[4]) + arm_sha_load<arm_sha_u64>(k_swapped + 8u)};
	arm_sha512_rounds_opt<Expand, 3u>(state, schedule, wk3);
	auto wk5{arm_sha512_join(schedule[5], schedule[5]) + arm_sha_load<arm_sha_u64>(k_swapped + 10u)};
	arm_sha512_rounds_opt<Expand, 4u>(state, schedule, wk4);
	auto wk6{arm_sha512_join(schedule[6], schedule[6]) + arm_sha_load<arm_sha_u64>(k_swapped + 12u)};
	arm_sha512_rounds_opt<Expand, 5u>(state, schedule, wk5);
	auto wk7{arm_sha512_join(schedule[7], schedule[7]) + arm_sha_load<arm_sha_u64>(k_swapped + 14u)};
	arm_sha512_rounds_opt<Expand, 6u>(state, schedule, wk6);
	arm_sha512_rounds_opt<Expand, 7u>(state, schedule, wk7);
}

/**
 * @brief Compresses complete SHA-512 family blocks with fully unrolled AArch64 SHA512 instructions.
 */
inline void sha512_runtime_routine(::std::uint_least64_t *__restrict state,
	::std::byte const *__restrict first, ::std::byte const *__restrict last) noexcept
{
	if (first == last)
	{
		return;
	}
	arm_sha_u64 saved[4];
	::fast_io::freestanding::my_memcpy(saved, state, sizeof(saved));
	auto const *const ks{arm_k512_swapped.data()};
	for (; first != last; first += 128u)
	{
		arm_sha_u64 values[]{saved[0], saved[1], saved[2], saved[3]};
		arm_sha_u64 schedule[8]{
			arm_sha_load_be64(first + 0u), arm_sha_load_be64(first + 16u),
			arm_sha_load_be64(first + 32u), arm_sha_load_be64(first + 48u),
			arm_sha_load_be64(first + 64u), arm_sha_load_be64(first + 80u),
			arm_sha_load_be64(first + 96u), arm_sha_load_be64(first + 112u)};
		arm_sha512_group16<true>(values, schedule, ks + 0u);
		arm_sha512_group16<true>(values, schedule, ks + 16u);
		arm_sha512_group16<true>(values, schedule, ks + 32u);
		arm_sha512_group16<true>(values, schedule, ks + 48u);
		arm_sha512_group16<false>(values, schedule, ks + 64u);
		saved[0] += values[0];
		saved[1] += values[1];
		saved[2] += values[2];
		saved[3] += values[3];
	}
	::fast_io::freestanding::my_memcpy(state, saved, sizeof(saved));
}
