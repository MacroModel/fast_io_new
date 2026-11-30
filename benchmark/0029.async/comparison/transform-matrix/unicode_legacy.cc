#include <fast_io_core.h>

/** @brief Calls the frozen implementation with the same strict input and explicit capacity. */
template <typename From, typename To>
static ::std::size_t convert_old(void const *in, ::std::size_t n, void *out, ::std::size_t capacity)
{
	auto p{static_cast<From const *>(in)};
	auto q{static_cast<To *>(out)};
#if __has_include(<fast_io_core_impl/codecvt/unicode.h>)
	namespace cv = ::fast_io::details::codecvt;
	constexpr auto scheme{::fast_io::encoding_scheme::utf};
	auto result{cv::unicode_convert<scheme, scheme, false>(p, p + n, q, capacity)};
	return result.status == cv::unicode_status::complete ? static_cast<::std::size_t>(result.output - q) : 0;
#else
	// Historical header trees expose only the unbounded conversion. The benchmark gives them valid input.
	(void)capacity;
	return static_cast<::std::size_t>(::fast_io::details::codecvt::general_code_cvt_full<
										  ::fast_io::encoding_scheme::utf, ::fast_io::encoding_scheme::utf>(p, p + n, q) -
									  q);
#endif
}

/** @brief Dispatches the six public width pairs from a separate binary image built against the recorded prior headers. */
extern "C" ::std::size_t fast_io_legacy_utf(unsigned pair, void const *in, ::std::size_t n, void *out, ::std::size_t capacity)
{
	using fn = ::std::size_t (*)(void const *, ::std::size_t, void *, ::std::size_t);
	constexpr fn entries[]{convert_old<char, char16_t>, convert_old<char, char32_t>, convert_old<char16_t, char>,
						   convert_old<char16_t, char32_t>, convert_old<char32_t, char>, convert_old<char32_t, char16_t>};
	return entries[pair](in, n, out, capacity);
}
