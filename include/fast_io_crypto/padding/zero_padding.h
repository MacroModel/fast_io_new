#pragma once

namespace fast_io::crypto
{

template <::std::size_t block_size>
	requires(block_size > static_cast<::std::size_t>(0u))
struct zero_padding
{
	inline constexpr auto operator()(::std::span<::std::byte const> inp, ::std::size_t remaining_length) const noexcept
	{
		if (inp.size() > block_size || remaining_length > block_size ||
			inp.size() + remaining_length != block_size) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		::fast_io::freestanding::array<::std::byte, block_size> text{};
		details::my_copy(inp.begin(), inp.end(), text.data());
		return text;
	}
};

} // namespace fast_io::crypto
