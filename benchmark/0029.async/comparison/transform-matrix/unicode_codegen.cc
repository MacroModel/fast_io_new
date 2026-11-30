#include <fast_io_utf.h>

/** @brief Keeps all six strict UTF conversion instantiations visible for ISA and source-level assembly inspection. */
template <typename F, typename T>
[[gnu::noinline]] ::std::size_t convert_buffer(F const *p, ::std::size_t n, T *out, ::std::size_t room)
{
	constexpr auto native{::fast_io::encoding_scheme::utf};
	auto result{::fast_io::details::codecvt::unicode_convert<native, native, false>(p, p + n, out, room)};
	return result.status == ::fast_io::transcoders::utf_status::complete ? static_cast<::std::size_t>(result.output - out) : 0;
}
template ::std::size_t convert_buffer(char const *, ::std::size_t, char16_t *, ::std::size_t);
template ::std::size_t convert_buffer(char const *, ::std::size_t, char32_t *, ::std::size_t);
template ::std::size_t convert_buffer(char16_t const *, ::std::size_t, char *, ::std::size_t);
template ::std::size_t convert_buffer(char16_t const *, ::std::size_t, char32_t *, ::std::size_t);
template ::std::size_t convert_buffer(char32_t const *, ::std::size_t, char *, ::std::size_t);
template ::std::size_t convert_buffer(char32_t const *, ::std::size_t, char16_t *, ::std::size_t);
