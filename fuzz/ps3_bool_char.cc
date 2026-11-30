#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io printing of booleans and character types (char, char32_t)
// into narrow + wide views vs the reference single-code-unit text. bool must
// render as "1"/"0"; a char prints its own byte; char32_t of an ASCII value
// renders that one code point. Traps on any wrong byte / code unit.
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	if (!guard(data, size, 4)) return;
	bool b = data[0] & 1;
	char ch = static_cast<char>(data[1]);
	char32_t c32 = static_cast<char32_t>(data[2]);
	bool b2 = (data[3] & 1);

	// bool narrow
	{
		char buf[16];
		fast_io::basic_obuffer_view<char> out(buf, buf + 16);
		print(out, b);
		std::string s((char const *)out.begin(), out.size());
		if (s != (b ? "1" : "0")) FAIL_CHECK(data, size, "bool narrow");
		out.clear();
		print(out, b2);
		std::string s2((char const *)out.begin(), out.size());
		if (s2 != (b2 ? "1" : "0")) FAIL_CHECK(data, size, "bool narrow2");
	}
	// char narrow (single byte round-trip). Raw char is ambiguous: use chvw.
	{
		char buf[16];
		fast_io::basic_obuffer_view<char> out(buf, buf + 16);
		print(out, fast_io::mnp::chvw(ch));
		if (out.size() != 1 || out.begin()[0] != ch) FAIL_CHECK(data, size, "char narrow");
	}
	// char32_t into a WIDE view -> the code point itself
	{
		char32_t wb[8];
		fast_io::basic_obuffer_view<char32_t> out(wb, wb + 8);
		print(out, fast_io::mnp::chvw(c32));
		if (out.size() != 1 || out.begin()[0] != c32) FAIL_CHECK(data, size, "char32 wide");
	}
	// bool + char into a wide view
	{
		char16_t wb[32];
		fast_io::basic_obuffer_view<char16_t> out(wb, wb + 32);
		print(out, b);
		if (out.size() != 1 || out.begin()[0] != static_cast<char16_t>(b ? '1' : '0'))
			FAIL_CHECK(data, size, "bool wide");
		out.clear();
		print(out, fast_io::mnp::chvw(ch));
		if (out.size() != 1 || out.begin()[0] != static_cast<char16_t>(ch))
			FAIL_CHECK(data, size, "char wide");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
