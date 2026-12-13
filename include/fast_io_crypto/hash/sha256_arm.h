#pragma once

/** @brief Executes four FIPS 180-4 SHA-256 rounds from a pre-summed `w + K` vector. */
[[gnu::always_inline]] inline void arm_sha256_rounds_preadded(arm_sha_u32 &a, arm_sha_u32 &e, arm_sha_u32 wk) noexcept
{
	auto const before{a};
	__asm__("sha256h %q0, %q1, %2.4s\n\tsha256h2 %q1, %q3, %2.4s"
			: "+&w"(a), "+&w"(e)
			: "w"(wk), "w"(before));
}

/** @brief Expands 4 SHA-256 message words while pre-adding `w_next + K_next` off the `sha256h` critical path. */
[[gnu::always_inline]] inline arm_sha_u32 arm_sha256_step_preadded(
	arm_sha_u32 &a, arm_sha_u32 &e, arm_sha_u32 wk_cur,
	arm_sha_u32 &w0, arm_sha_u32 w1, arm_sha_u32 w2, arm_sha_u32 w3,
	::std::uint_least32_t const *next_constants) noexcept
{
	auto const wk_next{w1 + arm_sha_load<arm_sha_u32>(next_constants)};
	arm_sha256_rounds_preadded(a, e, wk_cur);
	__asm__("sha256su0 %0.4s, %1.4s\n\tsha256su1 %0.4s, %2.4s, %3.4s"
			: "+&w"(w0)
			: "w"(w1), "w"(w2), "w"(w3));
	return wk_next;
}

/**
 * @brief Compresses complete SHA-224 or SHA-256 blocks with the AArch64 SHA2 extension.
 * @details Pre-adds `w + K` one step ahead of `sha256h` and overlaps next-block loads + `rev32`
 * with the final 16 rounds of the current block.
 */
inline void sha256_runtime_routine(::std::uint_least32_t *__restrict state,
	::std::byte const *__restrict first, ::std::byte const *__restrict last) noexcept
{
	if (first == last)
	{
		return;
	}
	auto abcd{arm_sha_load<arm_sha_u32>(state)};
	auto efgh{arm_sha_load<arm_sha_u32>(state + 4u)};
	auto const k0{arm_sha_load<arm_sha_u32>(K256)};
	auto w0{arm_sha_load_be32(first)};
	auto w1{arm_sha_load_be32(first + 16u)};
	auto w2{arm_sha_load_be32(first + 32u)};
	auto w3{arm_sha_load_be32(first + 48u)};
	auto wk{w0 + k0};

	for (;;)
	{
		auto a{abcd}, e{efgh};
		wk = arm_sha256_step_preadded(a, e, wk, w0, w1, w2, w3, K256 + 4u);
		wk = arm_sha256_step_preadded(a, e, wk, w1, w2, w3, w0, K256 + 8u);
		wk = arm_sha256_step_preadded(a, e, wk, w2, w3, w0, w1, K256 + 12u);
		wk = arm_sha256_step_preadded(a, e, wk, w3, w0, w1, w2, K256 + 16u);

		wk = arm_sha256_step_preadded(a, e, wk, w0, w1, w2, w3, K256 + 20u);
		wk = arm_sha256_step_preadded(a, e, wk, w1, w2, w3, w0, K256 + 24u);
		wk = arm_sha256_step_preadded(a, e, wk, w2, w3, w0, w1, K256 + 28u);
		wk = arm_sha256_step_preadded(a, e, wk, w3, w0, w1, w2, K256 + 32u);

		wk = arm_sha256_step_preadded(a, e, wk, w0, w1, w2, w3, K256 + 36u);
		wk = arm_sha256_step_preadded(a, e, wk, w1, w2, w3, w0, K256 + 40u);
		wk = arm_sha256_step_preadded(a, e, wk, w2, w3, w0, w1, K256 + 44u);
		wk = arm_sha256_step_preadded(a, e, wk, w3, w0, w1, w2, K256 + 48u);

		auto const wk13{w1 + arm_sha_load<arm_sha_u32>(K256 + 52u)};
		auto const wk14{w2 + arm_sha_load<arm_sha_u32>(K256 + 56u)};
		auto const wk15{w3 + arm_sha_load<arm_sha_u32>(K256 + 60u)};

		first += 64u;
		if (first == last)
		{
			arm_sha256_rounds_preadded(a, e, wk);
			arm_sha256_rounds_preadded(a, e, wk13);
			arm_sha256_rounds_preadded(a, e, wk14);
			arm_sha256_rounds_preadded(a, e, wk15);
			abcd += a;
			efgh += e;
			break;
		}

		arm_sha256_rounds_preadded(a, e, wk);
		w0 = arm_sha_load_be32(first);
		arm_sha256_rounds_preadded(a, e, wk13);
		w1 = arm_sha_load_be32(first + 16u);
		arm_sha256_rounds_preadded(a, e, wk14);
		w2 = arm_sha_load_be32(first + 32u);
		w3 = arm_sha_load_be32(first + 48u);
		wk = w0 + k0;
		arm_sha256_rounds_preadded(a, e, wk15);
		abcd += a;
		efgh += e;
	}
	::fast_io::freestanding::my_memcpy(state, &abcd, sizeof(abcd));
	::fast_io::freestanding::my_memcpy(state + 4u, &efgh, sizeof(efgh));
}
