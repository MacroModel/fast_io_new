/** @file @brief Copies a file through explicitly selected input and output conversion layers. */
#include <fast_io.h>
#include <fast_io_device.h>

/** @brief The input decoder can reach EOF while an owned output encoder still has a trailer to finish. */
int main(int argc, char **argv)
{
	if (argc != 3)
	{
		return 2;
	}
	fast_io::ibuf_file source{fast_io::mnp::os_c_str(argv[1])};
	fast_io::obuf_file sink{fast_io::mnp::os_c_str(argv[2])};
	auto input{fast_io::make_itranscoder(source, fast_io::transcoders::crlf_to_lf{})};
	auto output{fast_io::make_otranscoder(sink, fast_io::transcoders::lf_to_crlf{}, fast_io::transcoders::lf_to_crlf{})};
	auto operation = fast_io::io::transmit(fast_io::mnp::async(input), fast_io::mnp::async(static_cast<decltype(output) &&>(output)));
#if defined(__HERBCEPTIONS__)
	try
	{
		(void)operation.get();
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	(void)operation.get();
#endif
}
