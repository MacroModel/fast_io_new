#include "../scan_outcome.h"

#include <fast_io_device.h>

#if defined(__linux__) && !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
#include "../posix_termination.h"
#endif

using namespace fast_io::io;

namespace
{
void scan_number(fast_io::u8ibuf_file &input) FAST_IO_TEST_THROWS
{
	std::size_t value{};
	scan(input, value);
	println(fast_io::native_stdout(), value);
}
} // namespace

int main()
{
	fast_io::u8ibuf_file input(u8"invalid.txt");
	bool invalid{};

#if defined(__HERBCEPTIONS__)
	try
	{
		scan_number(input);
	}
	catch throws (::std::error error)
	{
		if (!error.is_code_of<::std::parse_errc>() || error != ::std::parse_errc::invalid)
			return 2;
		invalid = true;
	}
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try
	{
		scan_number(input);
	}
	catch (fast_io::error error)
	{
		if (error != fast_io::parse_code::invalid)
			throw;
		invalid = true;
	}
#elif defined(__linux__)
	auto const status{fast_io_test::child_status([&] { scan_number(input); })};
	invalid = fast_io_test::terminated_as_configured(status);
#else
	scan_number(input);
#endif

	if (!invalid)
		return 0;
	perrln(fast_io::parse_code::invalid);
	return 1;
}
