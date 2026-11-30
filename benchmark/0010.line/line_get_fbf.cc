#include <string>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_legacy.h>
#include <fast_io_driver/timer.h>
#include <vector>
using namespace fast_io::io;

int main()
{
	std::size_t lines{};
	{
		fast_io::timer t(u8"input");
		// use std::filebuf_file to provide a fair comparison to C++ stream facilities
		fast_io::filebuf_file fbf(u8"ibuf_white_hole_engine.txt", fast_io::open_mode::in);
		try
		{
			for (std::string str;;)
			{
				scan(fbf, fast_io::mnp::line_get(str));
				++lines;
			}
		}
		catch (fast_io::error error)
		{
			if (error != fast_io::parse_code::end_of_file) throw;
		}
	}
	println(lines);
}
