#include "../scan_outcome.h"
#include <string_view>
#include <fast_io.h>

using namespace fast_io::io;

int main()
{
	std::string_view str;
	fast_io::ibuffer_view ibv(str);
	std::size_t a;
	if (::fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS { scan(ibv, a); }))
	{
		println("not eof:", a);
	}
	else
	{
		print("EOF\n");
	}
}
