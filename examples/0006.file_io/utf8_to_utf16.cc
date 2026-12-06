#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/utf.h>

using namespace fast_io::io;

int main(int argc, char **argv)
#ifdef __cpp_exceptions
try
#endif
{
	using namespace fast_io::mnp;
	if (argc != 3)
	{
		if (argc == 0)
		{
			return 1;
		}
		perr("Usage: ", os_c_str(*argv), " <input UTF8 file> <output UTF-32 file>\n");
		return 1;
	}
	auto t0{fast_io::posix_clock_gettime(fast_io::posix_clock_id::realtime)};
	fast_io::ibuf_file raw_file(os_c_str(argv[1]));
	auto file{fast_io::make_itranscoder<char16_t>(raw_file, fast_io::transcoders::utf_wire<char8_t, char16_t>{})};
	fast_io::u16obuf_file obf(os_c_str(argv[2]), fast_io::open_mode::excl);
	auto transmitted{transmit(file, obf).transmitted};
	println(os_c_str(argv[1]), " => ", os_c_str(argv[2]), "\nTransmitted:", transmitted,
			" utf-16 characters\tElapsed Time:", fast_io::posix_clock_gettime(fast_io::posix_clock_id::realtime) - t0);
}
#ifdef __cpp_exceptions
catch (fast_io::error e)
{
	perrln(e);
}
catch (std::exception const &e)
{
	perrln(fast_io::mnp::ehvw(e));
}
catch (...)
{
	perr("unknown EH\n");
}
#endif
