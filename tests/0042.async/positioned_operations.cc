#include <fast_io.h>
#include <fast_io_device.h>
#include <string>
#include <string_view>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_HERBCEPTIONS_THROWS throws
#else
#define FAST_IO_HERBCEPTIONS_THROWS
#endif

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int run_positioned_operations_test() FAST_IO_HERBCEPTIONS_THROWS
{
	fast_io::native_file file{fast_io::io_temp};
	std::string text(8192, 'a');
	auto print{io::pprintln(mnp::async(file), mnp::beg(1), mnp::strvw(text))};
	text.assign(text.size(), 'b');
	if (print.get() != 8194)
	{
		return 1;
	}
	char zero_pad{'x'}, first{}, last{};
	fast_io::async::wait_all(::fast_io::operations::pread_all(mnp::async(file), mnp::beg(0), &zero_pad, 1u),
							 ::fast_io::operations::pread_all(mnp::async(file), mnp::beg(1), &first, 1u),
							 ::fast_io::operations::pread_all(mnp::async(file), mnp::beg(8193), &last, 1u));
	if (zero_pad != '\0' || first != 'a' || last != '\n')
	{
		return 2;
	}

	std::byte bytes[8]{};
	char result[8]{};
	fast_io::byte_oregion_view dest{bytes, sizeof bytes};
	fast_io::byte_iregion_view src{bytes, sizeof bytes};
	fast_io::io_scatter_t const parts[]{{"abc", 3}, {nullptr, 0}, {"de", 2}};
	auto scatter{::fast_io::operations::scatter_rwrite_all_bytes(mnp::async(dest), mnp::beg(1u), parts, 3u)};
	auto write{::fast_io::operations::rwrite_all(mnp::async(dest), mnp::beg(6u), "fg", 2u)};
	fast_io::async::wait_all(scatter, write);
	auto read{::fast_io::operations::rread_some(mnp::async(fast_io::byte_iregion_view{src}), mnp::beg(1u), result, 7u)};
	if (read.get() != 7u || std::string_view(result, 7) != "abcdefg")
	{
		return 3;
	}
	if (::fast_io::operations::rread_some(src, mnp::beg(0u), result, sizeof result) != sizeof result ||
		::fast_io::operations::rread_some(mnp::async(src), mnp::beg(sizeof bytes), nullptr, 0u).get() != 0u)
	{
		return 4;
	}
	char head[2]{}, tail[3]{};
	fast_io::io_scatter_t const gather[]{{head, sizeof head}, {nullptr, 0}, {tail, sizeof tail}};
	auto const gstat{::fast_io::operations::scatter_rread_some_bytes(src, mnp::beg(1u), gather, 3u)};
	if (gstat.position != 3u || gstat.position_in_scatter != 0u ||
		std::string_view(head, sizeof head) != "ab" || std::string_view(tail, sizeof tail) != "cde")
	{
		return 5;
	}

	// Joining a named operation after the owning marker has left the expression
	// must keep the move-only file open until the read completes.
	auto owned{::fast_io::operations::pread_some(mnp::async(std::move(file)), mnp::beg(1), &first, 1u)};
	return owned.get() != 1u || first != 'a';
}

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return run_positioned_operations_test();
	}
	catch throws(::std::error)
	{
		return 99;
	}
#else
	return run_positioned_operations_test();
#endif
}
