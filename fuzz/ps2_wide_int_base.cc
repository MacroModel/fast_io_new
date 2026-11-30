#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io integer printing into a WIDE (char16_t) view across
// decimal/hex/octal/bin carriers vs the narrow reference text. Each wide code
// unit must equal the corresponding narrow ASCII digit (verifies wide transcode
// for all four bases). Traps on any code-unit mismatch or wrong length.
static std::string hex_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v)
	{
		int d = (int)(v & 0xf);
		s.insert(s.begin(), static_cast<char>(d < 10 ? '0' + d : 'a' + d - 10));
		v >>= 4;
	}
	return s;
}
static std::string oct_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v) { s.insert(s.begin(), static_cast<char>('0' + (v & 7))); v >>= 3; }
	return s;
}
static std::string bin_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v) { s.insert(s.begin(), static_cast<char>('0' + (v & 1))); v >>= 1; }
	return s;
}
static void check_wide(fast_io::basic_obuffer_view<char16_t> const &o, std::string const &ref,
					   unsigned char const *d, size_t sz, const char *what)
{
	if (o.size() != ref.size()) FAIL_CHECK(d, sz, what);
	for (std::size_t i = 0; i < o.size(); ++i)
		if (o.begin()[i] != static_cast<char16_t>(ref[i]))
			FAIL_CHECK(d, sz, what);
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 8)) return;
	uint64_t v;
	std::memcpy(&v, data, 8);
	char16_t wb[256];
	fast_io::basic_obuffer_view<char16_t> out(wb, wb + 256);
	print(out, v);
	check_wide(out, std::to_string(v), data, size, "wide dec");
	out.clear();
	print(out, hex(v));
	check_wide(out, hex_ref(v), data, size, "wide hex");
	out.clear();
	print(out, oct(v));
	check_wide(out, oct_ref(v), data, size, "wide oct");
	out.clear();
	print(out, bin(v));
	check_wide(out, bin_ref(v), data, size, "wide bin");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
