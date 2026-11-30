#include <fast_io_format/format.h>

#include <array>
#include <limits>
#include <string_view>

template <fast_io::fmt::basic_fixed_string format, typename T>
bool equal_field(T value, std::string_view expected)
{
	std::array<char, 64> storage;
	storage.fill('@');
	char *const first{storage.data() + 1};
	char *const last{first + expected.size()};
	fast_io::obuffer_view out{first, last};
	fast_io::fmt::print<format>(out, value);
	return out.curr_ptr == last && std::string_view(first, expected.size()) == expected &&
		storage.front() == '@' && *last == '@';
}

int main()
{
	// The exponent overwrites up to three omitted nibbles. Longer runs require
	// a shorter store even when the output ends immediately after the exponent.
	if (!equal_field<"{:a}">(0x1.23456ap+0f, "0x1.23456ap+0") ||
		!equal_field<"{:a}">(0x1.2345p+0f, "0x1.2345p+0") ||
		!equal_field<"{:a}">(0x1.234p+0f, "0x1.234p+0") ||
		!equal_field<"{:a}">(0x1.23p+0f, "0x1.23p+0") ||
		!equal_field<"{:.6a}">(-0.0f, "-0x0.000000p+0") ||
		!equal_field<"{:+.13A}">(0x1.0000000000001p+0, "+0X1.0000000000001P+0") ||
		!equal_field<"{:.24a}">(std::numeric_limits<double>::denorm_min(),
			"0x0.000000000000100000000000p-1022"))
	{
		return 1;
	}
	if constexpr (std::numeric_limits<long double>::digits == 64 &&
				  std::numeric_limits<long double>::max_exponent == 16384)
	{
		return !equal_field<"{:.24a}">(1.0L + std::numeric_limits<long double>::epsilon(),
			"0x1.000000000000000200000000p+0");
	}
}
