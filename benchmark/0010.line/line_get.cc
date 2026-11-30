#include <string>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_driver/timer.h>
#include <vector>
using namespace fast_io::io;

int main()
{
	std::size_t lines{};
	{
		fast_io::timer t(u8"input");
		fast_io::u8ibuf_file ibf(u8"ibuf_white_hole_engine.txt");
		try
		{
			for (std::u8string str;;)
			{
				scan(ibf, fast_io::mnp::line_get(str));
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
