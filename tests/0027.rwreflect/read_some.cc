#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/array.h>
#include <fast_io_dsal/string.h>
#include <fast_io_dsal/string_view.h>
#include <fast_io_dsal/span.h>

static void run_test()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	::fast_io::ibuf_file nf(u8"wsme.txt");
	::fast_io::array<char, 10> buffer;
	::fast_io::string str(10);

	::fast_io::array<::fast_io::io_scatter_t, 2> scat{::fast_io::io_scatter_t{buffer.data(), buffer.size()}, ::fast_io::io_scatter_t{str.data(), str.size()}};
	::fast_io::span<::fast_io::io_scatter_t const> scatters(scat.data(), scat.size());

	::fast_io::operations::scatter_pread_all_bytes_span(nf, ::fast_io::mnp::beg(2), scatters);
	::fast_io::io::println("buffer:", ::fast_io::string_view(::fast_io::freestanding::from_range, buffer),
						   "\nstr:", str);
}

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		run_test();
	}
	catch throws(::std::error)
	{
		return 99;
	}
#else
	run_test();
#endif
}
