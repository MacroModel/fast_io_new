/** @file @brief Exercises native byte-domain AES under public typed and marked stream adapters. */
#include <string>
#include <fast_io.h>
#include <fast_io_crypto.h>

namespace
{
/** @brief Checks parsed results and published wire data even in release-mode tests. */
void check(bool condition)
{
	if (!condition)
	{
		::fast_io::fast_terminate();
	}
}

/** @brief Exercises all four endpoint markings on stacks exposing each supported standard character width. */
template <typename Char>
void widths()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	::std::byte key[32]{}, iv[16]{};
	iv[15] = ::std::byte{0xfe};
	::std::basic_string<Char> plain;
	for (unsigned i{}; i != 130u; ++i)
	{
		for (char c : ::std::string_view{"17 23 "})
		{
			plain.push_back(static_cast<Char>(c));
		}
	}
	::std::basic_string<Char> encrypted(plain.size(), Char{});
	::fast_io::transcoders::aes_ctr reference{key, iv};
	reference.transform(reinterpret_cast<::std::byte const *>(plain.data()), plain.size() * sizeof(Char),
						reinterpret_cast<::std::byte *>(encrypted.data()));
	for (unsigned mark{}; mark != 4; ++mark)
	{
		::fast_io::basic_ibuffer_view<Char> input{encrypted};
		::std::basic_string<Char> wire;
		::fast_io::basic_ostring_ref_std<Char> dest{&wire};
		auto reader{::fast_io::make_itranscoder(input, ::fast_io::transcoders::aes_ctr{key, iv})};
		auto writer{::fast_io::make_otranscoder(dest, ::fast_io::transcoders::aes_ctr{key, iv})};
		::fast_io::transmit_result count{};
		if (mark == 3)
		{
			count = ::fast_io::io::transmit(::fast_io::mnp::async(reader), ::fast_io::mnp::async(writer)).get();
		}
		else if (mark == 2)
		{
			count = ::fast_io::io::transmit(reader, ::fast_io::mnp::async(writer)).get();
		}
		else if (mark == 1)
		{
			count = ::fast_io::io::transmit(::fast_io::mnp::async(reader), writer).get();
		}
		else
		{
			count = ::fast_io::io::transmit(reader, writer);
		}
		writer.finish();
		check(count.transmitted == plain.size() && wire == encrypted);
	}
	::fast_io::basic_ibuffer_view<Char> input{encrypted};
	auto reader{::fast_io::make_itranscoder(input, ::fast_io::transcoders::aes_ctr{key, iv})};
	::fast_io::basic_ibuf<decltype(reader)> buffered{::std::move(reader)};
	for (unsigned i{}; i != 130u; ++i)
	{
		unsigned a{}, b{};
		if (i & 1u)
		{
			::fast_io::io::scan(::fast_io::mnp::async(buffered), a, b).get();
		}
		else
		{
			::fast_io::io::scan(buffered, a, b);
		}
		check(a == 17u && b == 23u);
	}
}
} // namespace

/** @brief Runs identical operations for char, wchar_t and the three Unicode code-unit types. */
int main()
{
	widths<char>();
	widths<char8_t>();
	widths<char16_t>();
	widths<char32_t>();
	widths<wchar_t>();
}
