#include <string>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_driver/timer.h>
using namespace fast_io::io;

int main()
{
	std::size_t spaces{};
	{
		fast_io::timer t(u8"input");
		fast_io::u16iutf8_file ibf(u8"ibuf_white_hole_engine.txt");
		try
		{
			for (std::u16string u16str;;)
			{
				scan(ibf, fast_io::mnp::strlike_line_get(u16str));
				++spaces;
			}
		}
		catch (fast_io::error error)
		{
			if (error != fast_io::parse_code::end_of_file) throw;
		}
	}
	println(spaces);
}
