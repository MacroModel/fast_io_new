#pragma once

/** @brief Executes four SHA-1 rounds from pre-added `wk` while preparing the next group's `wk` and schedule. */
template <unsigned Group>
[[gnu::always_inline]] inline arm_sha_u32 arm_sha1_rounds_preadded(
	arm_sha_u32 &abcd, arm_sha_u32 &e, arm_sha_u32 wk,
	arm_sha_u32 (&schedule)[4]) noexcept
{
	constexpr ::std::uint_least32_t constants[]{0x5a827999u, 0x6ed9eba1u, 0x8f1bbcdcu, 0xca62c1d6u};
	constexpr unsigned slot{Group % 4u};
	arm_sha_u32 wk_next{};
	if constexpr (Group + 1u < 20u)
	{
		constexpr auto kn{constants[(Group + 1u) / 5u]};
		wk_next = schedule[(Group + 1u) % 4u] + arm_sha_u32{kn, kn, kn, kn};
	}
	arm_sha_u32 next_e;
	__asm__("sha1h %s0, %s1" : "=w"(next_e) : "w"(abcd));
	if constexpr (Group < 5u)
	{
		__asm__("sha1c %q0, %s1, %2.4s" : "+w"(abcd) : "w"(e), "w"(wk));
	}
	else if constexpr (10u <= Group && Group < 15u)
	{
		__asm__("sha1m %q0, %s1, %2.4s" : "+w"(abcd) : "w"(e), "w"(wk));
	}
	else
	{
		__asm__("sha1p %q0, %s1, %2.4s" : "+w"(abcd) : "w"(e), "w"(wk));
	}
	e = next_e;
	if constexpr (Group < 16u)
	{
		__asm__("sha1su0 %0.4s, %1.4s, %2.4s\n\tsha1su1 %0.4s, %3.4s"
				: "+&w"(schedule[slot])
				: "w"(schedule[(slot + 1u) % 4u]), "w"(schedule[(slot + 2u) % 4u]), "w"(schedule[(slot + 3u) % 4u]));
	}
	return wk_next;
}

template <::std::size_t... I>
[[gnu::always_inline]] inline void arm_sha1_first16_groups(
	arm_sha_u32 &work, arm_sha_u32 &tail, arm_sha_u32 &wk,
	arm_sha_u32 (&schedule)[4], ::std::index_sequence<I...>) noexcept
{
	((wk = arm_sha1_rounds_preadded<I>(work, tail, wk, schedule)), ...);
}

/** @brief Compresses complete legacy SHA-1 blocks with pre-added round keys and overlapped next-block loads. */
inline void sha1_arm_function(::std::uint_least32_t *__restrict state,
							  ::std::byte const *__restrict first, ::std::size_t size) noexcept
{
	if (size == 0u)
	{
		return;
	}
	constexpr ::std::uint_least32_t k0_val{0x5a827999u};
	constexpr arm_sha_u32 k0_vec{k0_val, k0_val, k0_val, k0_val};
	auto abcd{arm_sha_load<arm_sha_u32>(state)};
	arm_sha_u32 e{state[4], 0u, 0u, 0u};
	arm_sha_u32 schedule[]{
		arm_sha_load_be32(first), arm_sha_load_be32(first + 16u),
		arm_sha_load_be32(first + 32u), arm_sha_load_be32(first + 48u)};
	auto wk{schedule[0] + k0_vec};

	for (;;)
	{
		auto work{abcd}, tail{e};
		arm_sha1_first16_groups(work, tail, wk, schedule, ::std::make_index_sequence<16>{});

		constexpr ::std::uint_least32_t k3_val{0xca62c1d6u};
		constexpr arm_sha_u32 k3_vec{k3_val, k3_val, k3_val, k3_val};
		auto const wk17{schedule[1] + k3_vec};
		auto const wk18{schedule[2] + k3_vec};
		auto const wk19{schedule[3] + k3_vec};

		size -= 64u;
		first += 64u;
		if (size == 0u)
		{
			(void)arm_sha1_rounds_preadded<16u>(work, tail, wk, schedule);
			(void)arm_sha1_rounds_preadded<17u>(work, tail, wk17, schedule);
			(void)arm_sha1_rounds_preadded<18u>(work, tail, wk18, schedule);
			(void)arm_sha1_rounds_preadded<19u>(work, tail, wk19, schedule);
			abcd += work;
			e += tail;
			break;
		}
		(void)arm_sha1_rounds_preadded<16u>(work, tail, wk, schedule);
		schedule[0] = arm_sha_load_be32(first);
		(void)arm_sha1_rounds_preadded<17u>(work, tail, wk17, schedule);
		schedule[1] = arm_sha_load_be32(first + 16u);
		(void)arm_sha1_rounds_preadded<18u>(work, tail, wk18, schedule);
		schedule[2] = arm_sha_load_be32(first + 32u);
		schedule[3] = arm_sha_load_be32(first + 48u);
		wk = schedule[0] + k0_vec;
		(void)arm_sha1_rounds_preadded<19u>(work, tail, wk19, schedule);
		abcd += work;
		e += tail;
	}
	::fast_io::freestanding::my_memcpy(state, &abcd, sizeof(abcd));
	state[4] = e[0];
}
