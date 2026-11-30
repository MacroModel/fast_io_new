#include <fast_io_crypto/primitives.h>

namespace
{

/** @brief Independent bit-serial reflected CRC used to check all word and fold boundaries. */
template <::std::uint_least32_t polynomial>
constexpr ::std::uint_least32_t reference(::std::byte const *first, ::std::byte const *last) noexcept
{
	::std::uint_least32_t crc{0xffffffffu};
	for (; first != last; ++first)
	{
		crc ^= ::std::to_integer<::std::uint_least32_t>(*first);
		for (unsigned bit{}; bit != 8; ++bit)
		{
			crc = (crc >> 1) ^ ((crc & 1u) == 0 ? 0u : polynomial);
		}
	}
	return ~crc;
}

/** @brief Checks one-shot and fragmented updates, including empty updates and big-endian digest output. */
template <typename Context, ::std::uint_least32_t polynomial>
constexpr bool check(::std::byte const *first, ::std::size_t size, ::std::size_t stride) noexcept
{
	auto const expected{reference<polynomial>(first, first + size)};
	Context whole, split;
	whole.update(first, first + size);
	for (::std::size_t consumed{}; consumed != size;)
	{
		auto const left{size - consumed};
		auto const amount{left < stride ? left : stride};
		split.update(first + consumed, first + consumed);
		split.update(first + consumed, first + consumed + amount);
		consumed += amount;
	}
	::std::byte digest[4]{};
	split.digest_to_byte_ptr(digest);
	return whole.digest_value() == expected && split.digest_value() == expected &&
		::std::to_integer<::std::uint_least32_t>(digest[0]) == (expected >> 24) &&
		::std::to_integer<::std::uint_least32_t>(digest[1]) == ((expected >> 16) & 255u) &&
		::std::to_integer<::std::uint_least32_t>(digest[2]) == ((expected >> 8) & 255u) &&
		::std::to_integer<::std::uint_least32_t>(digest[3]) == (expected & 255u);
}

/** @brief Exercises both published check values and the constant-evaluation update path. */
consteval bool known_answer() noexcept
{
	constexpr ::std::byte input[]{::std::byte{0x31}, ::std::byte{0x32}, ::std::byte{0x33},
		::std::byte{0x34}, ::std::byte{0x35}, ::std::byte{0x36}, ::std::byte{0x37},
		::std::byte{0x38}, ::std::byte{0x39}};
	return reference<0xedb88320u>(input, input + 9) == 0xcbf43926u &&
		reference<0x82f63b78u>(input, input + 9) == 0xe3069283u &&
		check<::fast_io::crc32_context, 0xedb88320u>(input, 9, 5) &&
		check<::fast_io::crc32c_context, 0x82f63b78u>(input, 9, 3);
}
static_assert(known_answer());

} // namespace

/** @brief Exercises each tail length through multiple folds and independent stream fragments. */
int main()
{
	volatile ::std::uint_least32_t initial{2301061};
	auto seed{initial};
	::std::byte data[1088]{};
	for (auto &value : data)
	{
		seed ^= seed << 13;
		seed ^= seed >> 17;
		seed ^= seed << 5;
		value = static_cast<::std::byte>(seed & 255u);
	}
	for (::std::size_t size{}; size != 1025; ++size)
	{
		auto const offset{(size * 29u) % 64u};
		auto const stride{(size * 37u) % 257u + 1u};
		if (!check<::fast_io::crc32_context, 0xedb88320u>(data + offset, size, stride) ||
			!check<::fast_io::crc32c_context, 0x82f63b78u>(data + offset, size, stride))
		{
			return 1;
		}
	}
	return 0;
}
