/** @file @brief Verify that UTF-EBCDIC bit operations use the Unicode scalar width. */
#include <fast_io_core.h>

static_assert(::fast_io::manipulators::static_provider_materialization_code_unit_limit ==
			  (::std::numeric_limits<::std::size_t>::max() < 65536ul
				   ? ::std::numeric_limits<::std::size_t>::max()
				   : 65536ul));

/** @brief Check the five-byte spelling of U+10FFFF without constructing a narrow char32_t. */
template <typename Byte>
constexpr bool check_tail_scalar(Byte *bytes) noexcept
{
	auto const decoded{::fast_io::details::utf_ebcdic_advance(bytes, 5u)};
	constexpr ::std::uint_least32_t expected{
		::std::numeric_limits<char32_t>::max() < 0x10FFFFu ? 0xFFFDu : 0x10FFFFu};
	return decoded.len == 5u && decoded.code == expected;
}

inline constexpr char8_t tail_scalar[]{
	::fast_io::details::bm_i8_to_ebcdic[0xF9u],
	::fast_io::details::bm_i8_to_ebcdic[0xA1u],
	::fast_io::details::bm_i8_to_ebcdic[0xBFu],
	::fast_io::details::bm_i8_to_ebcdic[0xBFu],
	::fast_io::details::bm_i8_to_ebcdic[0xBFu]};

static_assert(check_tail_scalar(tail_scalar));

#if defined(__STDC_HOSTED__) && __STDC_HOSTED__ == 0
extern "C"
#endif
int main()
{
	volatile char8_t runtime[]{
		tail_scalar[0], tail_scalar[1], tail_scalar[2], tail_scalar[3], tail_scalar[4]};
	return !check_tail_scalar(runtime);
}
