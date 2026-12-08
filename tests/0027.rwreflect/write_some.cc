#include <fast_io.h>
#include <fast_io_dsal/array.h>
#include <fast_io_dsal/string_view.h>
#include <fast_io_dsal/span.h>
#include <fast_io_device.h>

static void run_test()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	::fast_io::obuf_file nf(u8"wsme.txt");

	constexpr ::fast_io::string_view view1("Hello World\n");
	constexpr ::fast_io::string_view view2("Do something\n");

	::fast_io::array scat{::fast_io::io_scatter_t{view1.data(), view1.size()}, ::fast_io::io_scatter_t{view2.data(), view2.size()}};

	::fast_io::span<::fast_io::io_scatter_t const> scatters(scat.data(), scat.size());
	::fast_io::operations::scatter_write_all_bytes_span(nf, scatters);
	constexpr ::fast_io::string_view view("Goodby, Cruel World\n");
	::fast_io::operations::write_all_span(nf, ::fast_io::span<char const>(view.data(), view.size()));

	::fast_io::operations::pwrite_all_span(nf, ::fast_io::mnp::beg(10), ::fast_io::span<char const>(view1.data(), view1.size()));
	::fast_io::operations::scatter_pwrite_all_bytes_span(nf, ::fast_io::mnp::beg(30), scatters);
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
