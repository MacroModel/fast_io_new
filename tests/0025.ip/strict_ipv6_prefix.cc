#include <fast_io.h>
#include <cstdlib>
#include <string_view>

namespace
{
namespace fio = fast_io;
constexpr fio::mnp::ip_scan_flags full{.allowv6shorten = false, .requirev6full = true};
constexpr fio::mnp::ip_scan_flags uncompressed{.allowv6shorten = false};

template <fio::mnp::ip_scan_flags Flags>
void check_prefix(std::string_view input, std::size_t size)
{
	using target = fio::mnp::ip_scan_manip_t<Flags, fio::posix_in6_addr *>;
	constexpr auto tag{fio::io_reserve_type<char, target>};
	auto const first{input.data()};
	auto const last{first + input.size()};
	fio::posix_in6_addr expected{};
	auto result{scan_contiguous_define(tag, first, last, target{&expected})};
	if (result.code != fio::parse_code::ok || result.iter != first + size)
	{
		std::abort();
	}
	for (std::size_t split{}; split <= size; ++split)
	{
		typename decltype(scan_context_type(tag))::type state{};
		fio::posix_in6_addr actual{};
		auto one{scan_context_define(tag, state, first, first + split, target{&actual})};
		if (one.code == fio::parse_code::partial)
		{
			one = scan_context_define(tag, state, first + split, last, target{&actual});
		}
		if (one.code != fio::parse_code::ok || one.iter != first + size)
		{
			std::abort();
		}
		for (unsigned i{}; i != 8; ++i)
		{
			if (actual.address[i] != expected.address[i])
			{
				std::abort();
			}
		}
	}
}
} // namespace

int main()
{
	check_prefix<full>("0001:0002:0003:0004:0005:0006:0007:0008;next:field", 39);
	check_prefix<full>("[0001:0002:0003:0004:0005:0006:0007:0008];", 41);
	check_prefix<uncompressed>("1:2:3:4:5:6:7:8 ;", 15);
	check_prefix<uncompressed>("0:0:0:0:0:ffff:192.0.2.1;", 24);
	check_prefix<fio::mnp::ip_scan_default_inaddr_flags>("2001:db8::3 42", 11);
	check_prefix<fio::mnp::ip_scan_default_inaddr_flags>(":: 42", 2);
	check_prefix<fio::mnp::ip_scan_default_inaddr_flags>("2001:db8:: 42", 10);
	check_prefix<fio::mnp::ip_scan_default_inaddr_flags>("::ffff:192.0.2.2 42", 16);
	for (std::string_view text : {":: 42", "2001:db8::3 42", "2001:db8:: 42", "::ffff:192.0.2.2 42"})
	{
		fio::ibuffer_view in{text.data(), text.data() + text.size()};
		fio::posix_in6_addr address{};
		unsigned number{};
		fio::io::scan(in, address, number);
		if (number != 42u)
		{
			std::abort();
		}
	}
	using target = fio::mnp::ip_scan_manip_t<fio::mnp::ip_scan_default_inaddr_flags, fio::posix_in6_addr *>;
	for (std::string_view text : {"::3suffix", "2001:db8::3: 42", "::1::", "::ffff:192.0.2.2.3", "[::1 ignored]"})
	{
		fio::posix_in6_addr address{};
		if (scan_contiguous_define(fio::io_reserve_type<char, target>, text.data(), text.data() + text.size(),
								   target{&address})
				.code == fio::parse_code::ok)
		{
			std::abort();
		}
	}
}
