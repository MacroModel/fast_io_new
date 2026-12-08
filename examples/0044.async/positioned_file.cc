#include <fast_io.h>
#include <fast_io_device.h>
#include <string_view>

int main()
{
	namespace io = fast_io::io;
	namespace mnp = fast_io::mnp;
	using fast_io::mnp::async;

	fast_io::native_file file{fast_io::io_temp};
	io::pprint(async(file), mnp::beg(0), "left", "right").get();

	char first[4], second[5];
	fast_io::async::wait_all(::fast_io::operations::pread_all(async(file), mnp::beg(0), first, sizeof first),
							 ::fast_io::operations::pread_all(async(file), mnp::beg(4), second, sizeof second));
	return std::string_view(first, sizeof first) != "left" || std::string_view(second, sizeof second) != "right";
}
