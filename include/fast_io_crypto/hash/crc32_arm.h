#pragma once

#if defined(FAST_IO_DETAIL_CRYPTO_HARDWARE) && defined(__ARM_FEATURE_CRC32) && (FAST_IO_HAS_BUILTIN(__builtin_arm_crc32b) || \
	FAST_IO_HAS_BUILTIN(__builtin_aarch64_crc32b))
#define FAST_IO_CRC32_ARM

/** @brief Loads a complete little-endian integer without requiring alignment or a typed source object. */
template <typename Word>
inline Word crc32_load_arm(::std::byte const *first) noexcept
{
	Word word;
	__builtin_memcpy(__builtin_addressof(word), first, sizeof(Word));
	if constexpr (::std::endian::native == ::std::endian::big)
	{
		return ::fast_io::byte_swap(word);
	}
	return word;
}

/** @brief Updates raw IEEE or Castagnoli CRC using the widest Arm instruction supported by the target. */
template <crc32_option option>
inline ::std::uint_least32_t crc32_update_arm(::std::uint_least32_t crc,
	::std::byte const *first, ::std::byte const *last) noexcept
{
#ifdef __aarch64__
	for (; last - first >= 8; first += 8)
	{
		auto const word{crc32_load_arm<::std::uint64_t>(first)};
#if FAST_IO_HAS_BUILTIN(__builtin_aarch64_crc32x)
		if constexpr (option == crc32_option::crc32)
		{
			crc = __builtin_aarch64_crc32x(crc, word);
		}
		else
		{
			crc = __builtin_aarch64_crc32cx(crc, word);
		}
#else
		if constexpr (option == crc32_option::crc32)
		{
			crc = __builtin_arm_crc32d(crc, word);
		}
		else
		{
			crc = __builtin_arm_crc32cd(crc, word);
		}
#endif
	}
#endif
#ifdef __aarch64__
	if (last - first >= 4)
#else
	while (last - first >= 4)
#endif
	{
		auto const word{crc32_load_arm<::std::uint32_t>(first)};
#if FAST_IO_HAS_BUILTIN(__builtin_aarch64_crc32w)
		if constexpr (option == crc32_option::crc32)
		{
			crc = __builtin_aarch64_crc32w(crc, word);
		}
		else
		{
			crc = __builtin_aarch64_crc32cw(crc, word);
		}
#else
		if constexpr (option == crc32_option::crc32)
		{
			crc = __builtin_arm_crc32w(crc, word);
		}
		else
		{
			crc = __builtin_arm_crc32cw(crc, word);
		}
#endif
		first += 4;
	}
	if (last - first >= 2)
	{
		auto const word{crc32_load_arm<::std::uint16_t>(first)};
#if FAST_IO_HAS_BUILTIN(__builtin_aarch64_crc32h)
		if constexpr (option == crc32_option::crc32)
		{
			crc = __builtin_aarch64_crc32h(crc, word);
		}
		else
		{
			crc = __builtin_aarch64_crc32ch(crc, word);
		}
#else
		if constexpr (option == crc32_option::crc32)
		{
			crc = __builtin_arm_crc32h(crc, word);
		}
		else
		{
			crc = __builtin_arm_crc32ch(crc, word);
		}
#endif
		first += 2;
	}
	if (first != last)
	{
		auto const byte{static_cast<::std::uint_least8_t>(*first)};
#if FAST_IO_HAS_BUILTIN(__builtin_aarch64_crc32b)
		if constexpr (option == crc32_option::crc32)
		{
			crc = __builtin_aarch64_crc32b(crc, byte);
		}
		else
		{
			crc = __builtin_aarch64_crc32cb(crc, byte);
		}
#else
		if constexpr (option == crc32_option::crc32)
		{
			crc = __builtin_arm_crc32b(crc, byte);
		}
		else
		{
			crc = __builtin_arm_crc32cb(crc, byte);
		}
#endif
	}
	return crc;
}

#endif
