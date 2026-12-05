#include <fast_io_format/format.h>
#include <fast_io_unit/utf.h>

namespace
{
/** @brief Exercises the same explicit-device format, scan and chained wire operations on hosted and bare boards. */
bool exercise()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	using order = ::fast_io::encoding_scheme;
	using wide = ::fast_io::transcoders::utf_wire<char, char16_t, order::utf, order::utf_be>;
	using narrow = ::fast_io::transcoders::utf_wire<char16_t, char, order::utf_be, order::utf>;
	constexpr char expected[]{"id=42"};
	char formatted[24]{};
	::fast_io::obuffer_view output{formatted, formatted + sizeof(formatted)};
	unsigned volatile value{42};
	::fast_io::fmt::print<"id={}">(::fast_io::mnp::async(output), static_cast<unsigned>(value)).get();
	for (unsigned i{}; i != 5; ++i)
	{
		if (formatted[i] != expected[i])
		{
			return false;
		}
	}
	if (::fast_io::to<unsigned>(::fast_io::mnp::chvw(formatted[3]), ::fast_io::mnp::chvw(formatted[4])) != 42)
	{
		return false;
	}
	::fast_io::ibuffer_view digits{formatted + 3, formatted + 5};
	unsigned parsed{};
	::fast_io::io::scan(::fast_io::mnp::async(digits), parsed).get();
	if (parsed != 42)
	{
		return false;
	}
	for (unsigned mark{}; mark != 4; ++mark)
	{
		char roundtrip[16]{};
		::fast_io::ibuffer_view source{formatted, formatted + 5};
		::fast_io::obuffer_view dest{roundtrip, roundtrip + sizeof(roundtrip)};
		auto chain{::fast_io::make_otranscoder(dest, narrow{}, wide{})};
		::fast_io::transmit_result result{};
		if (mark == 3)
		{
			result = ::fast_io::io::transmit(::fast_io::mnp::async(source), ::fast_io::mnp::async(chain)).get();
		}
		else if (mark == 2)
		{
			result = ::fast_io::io::transmit(source, ::fast_io::mnp::async(chain)).get();
		}
		else if (mark == 1)
		{
			result = ::fast_io::io::transmit(::fast_io::mnp::async(source), chain).get();
		}
		else
		{
			result = ::fast_io::io::transmit(source, chain);
		}
		chain.finish();
		if (result.transmitted != 5 || roundtrip[5] != 0)
		{
			return false;
		}
		for (unsigned i{}; i != 5; ++i)
		{
			if (roundtrip[i] != expected[i])
			{
				return false;
			}
		}
	}
	return true;
}
} // namespace

/** @brief Returns a status to the host test runner or to a bare target startup routine. */
int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return exercise() ? 0 : 1;
	}
	catch throws(::std::error)
	{
		return 2;
	}
#else
	return exercise() ? 0 : 1;
#endif
}
