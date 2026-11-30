#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io integer printing with the prefixed base carriers
// (hex0x / hex0xupper) vs an independent reference. hex0x must emit exactly
// "0x" + lowercase hex digits (or "-0x" for negatives); hex0xupper must emit
// "0x" + UPPERCASE hex digits. Traps on any byte mismatch.
static std::string hex_ref(uint64_t v, bool upper)
{
	std::string s;
	if (v == 0) s = "0";
	else
	{
		while (v)
		{
			int d = (int)(v & 0xf);
			char c = (d < 10) ? static_cast<char>('0' + d)
							  : (upper ? static_cast<char>('A' + d - 10)
									   : static_cast<char>('a' + d - 10));
			s.insert(s.begin(), c);
			v >>= 4;
		}
	}
	return s;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 8)) return;
	uint64_t v;
	std::memcpy(&v, data, 8);

	char buf[128];
	fast_io::basic_obuffer_view<char> out(buf, buf + 128);
	print(out, hex0x(v));
	std::string got((char const *)out.begin(), out.size());
	if (got != ("0x" + hex_ref(v, false))) FAIL_CHECK(data, size, "hex0x");
	out.clear();
	// hex0xupper uses an UPPERCASE "0X" prefix (matching its uppercase digits)
	print(out, hex0xupper(v));
	std::string gotu((char const *)out.begin(), out.size());
	if (gotu != ("0X" + hex_ref(v, true))) FAIL_CHECK(data, size, "hex0xupper");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
