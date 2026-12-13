#pragma once

namespace fast_io::crypto
{

template <::std::size_t block_size>
	requires(block_size > static_cast<::std::size_t>(0u) && block_size <= static_cast<::std::size_t>(255u))
struct pkcs7_padding
{
	static inline constexpr ::std::size_t ct_opaque_mask(::std::size_t mask) noexcept
	{
#if (defined(__GNUC__) || defined(__clang__))
		if (!__builtin_is_constant_evaluated())
		{
			__asm__ __volatile__("" : "+r"(mask));
		}
#endif
		return mask;
	}

	inline constexpr auto operator()(::std::span<::std::byte const> inp, ::std::size_t remaining_length) const noexcept
	{
		if (remaining_length == 0u || remaining_length > block_size ||
			inp.size() != block_size - remaining_length) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		::std::size_t const data_len{block_size - remaining_length};
		unsigned const pad_byte{static_cast<unsigned>(remaining_length & 0xFFu)};
		::fast_io::freestanding::array<::std::byte, block_size> text{};
		for (::std::size_t i{}; i != data_len; ++i)
		{
			text[i] = inp[i];
		}
		for (::std::size_t i{}; i != block_size; ++i)
		{
			// Constant-time select: i >= data_len <=> ((i - data_len) >> (bits - 1)) == 0
			::std::size_t const borrow{(i - data_len) >> (sizeof(::std::size_t) * 8u - 1u)};
			::std::size_t const is_pad{ct_opaque_mask(::std::size_t{0u} - (borrow ^ ::std::size_t{1u}))};
			unsigned const cur{::std::to_integer<unsigned>(text[i])};
			text[i] = static_cast<::std::byte>((cur & ~static_cast<unsigned>(is_pad)) |
											   (pad_byte & static_cast<unsigned>(is_pad)));
		}
		return text;
	}

	/**
	 * @brief Constant-time RFC 5652 PKCS#7 padding validator and unpadder (immune to CBC padding-oracle timing leaks).
	 * @return `true` and sets `data_length` to `[0, block_size - 1]` on valid padding; `false` leaving `data_length` untouched otherwise.
	 */
	[[nodiscard]] static inline constexpr bool try_unpad(::std::span<::std::byte const> block,
														 ::std::size_t &data_length) noexcept
	{
		if (block.size() != block_size) [[unlikely]]
		{
			return false;
		}
		::std::size_t const pad_len{::std::to_integer<::std::size_t>(block[block_size - 1u])};
		// Valid iff 1 <= pad_len <= block_size
		::std::size_t const ge_one{(::std::size_t{0u} - pad_len) >> (sizeof(::std::size_t) * 8u - 1u)};
		::std::size_t const le_blk{((pad_len - (block_size + 1u)) >> (sizeof(::std::size_t) * 8u - 1u))};
		::std::size_t bad{ct_opaque_mask((ge_one & le_blk) ^ ::std::size_t{1u})};
		::std::size_t const start{block_size - (pad_len <= block_size ? pad_len : 0u)};
		for (::std::size_t i{}; i != block_size; ++i)
		{
			::std::size_t const borrow{(i - start) >> (sizeof(::std::size_t) * 8u - 1u)};
			::std::size_t const in_pad{ct_opaque_mask(::std::size_t{0u} - (borrow ^ ::std::size_t{1u}))};
			::std::size_t const diff{::std::to_integer<::std::size_t>(block[i]) ^ pad_len};
			bad |= diff & in_pad;
		}
		bad = ct_opaque_mask(bad);
		if (bad != 0u)
		{
			return false;
		}
		data_length = block_size - pad_len;
		return true;
	}
};

} // namespace fast_io::crypto
