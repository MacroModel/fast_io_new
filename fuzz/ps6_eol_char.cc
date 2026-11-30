#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io printing of newline/whitespace/carriage-return and
// printable punctuation into a narrow view — each must render as exactly its
// own single byte (LF, CR, tab, space, and common punctuation). Verifies the
// EOL and raw-byte print paths emit the literal code unit, not a transcoded
// substitute. Traps on any wrong byte or length.
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	if (!guard(data, size, 2)) return;
	// first byte = a raw control/space char, second = a printable punctuation
	char8_t a = static_cast<char8_t>(data[0]);
	char8_t p = static_cast<char8_t>(0x21 + (data[1] % 0x5e)); // 0x21..0x7e
	{
		char buf[16];
		fast_io::basic_obuffer_view<char> out(buf, buf + 16);
		print(out, fast_io::mnp::chvw(a));
		// compare as unsigned bytes: char (signed) vs char8_t (unsigned) would
		// spuriously differ for values >= 0x80
		if (out.size() != 1 || static_cast<unsigned char>(out.begin()[0]) != a)
			FAIL_CHECK(data, size, "eol/ctrl char");
	}
	{
		char buf[16];
		fast_io::basic_obuffer_view<char> out(buf, buf + 16);
		print(out, fast_io::mnp::chvw(p));
		if (out.size() != 1 || static_cast<unsigned char>(out.begin()[0]) != p)
			FAIL_CHECK(data, size, "punct char");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
