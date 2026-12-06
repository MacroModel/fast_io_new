#include <fast_io.h>

int main()
{
	namespace io = fast_io::io;
	namespace mnp = fast_io::mnp;
	std::size_t a, b;
	io::scan(mnp::base_get<36>(a), mnp::base_get<36>(b));
	io::println(mnp::base<36>(a + b));
}
