#include <fast_io.h>

namespace fixture
{
struct opaque;
constexpr unsigned print_alias_define(fast_io::io_alias_t, opaque const &) noexcept
{
	return 4u;
}
struct digit
{};
using tag = fast_io::io_reserve_type_t<char, digit>;
constexpr std::size_t print_reserve_size(tag) noexcept
{
	return 1;
}
constexpr char *print_reserve_define(tag, char *out, digit) noexcept
{
	*out++ = '7';
	return out;
}
constexpr auto async_print_reuse_define(tag) noexcept
{
	return fast_io::async::materialize_at_issue;
}

unsigned convert(opaque &source)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	return fast_io::to<unsigned>(source, fast_io::async::async(digit{})).get();
}
struct opaque
{};
} // namespace fixture
int main()
{
	using namespace fixture;
	opaque source;
	return convert(source) != 47u;
}
