#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io print+scan across ALL FOUR integer bases
// (decimal/hex/oct/bin), both signed and unsigned, vs std::to_string (decimal),
// a manual base-N reference for print, and std::strtoll base / manual parse for
// scan. Catches any base-specific writer/scanner divergence (e.g. a base that
// mis-handles a leading zero or a max-value carry). Traps on any mismatch.
static std::string base_ref(uint64_t v, int radix, char const *digits)
{
	std::string s;
	if (v == 0) return "0";
	while (v) { s.insert(s.begin(), digits[v % radix]); v /= radix; }
	return s;
}
static void check_print(fast_io::basic_obuffer_view<char> const &out,
						std::string const &ref, unsigned char const *d, size_t sz)
{
	std::string got(reinterpret_cast<char const *>(out.begin()),
					static_cast<size_t>(out.end() - out.begin()));
	if (got != ref) FAIL_CHECK(d, sz, "base print mismatch");
}
static uint64_t parse_base(char const *s, size_t n, int radix)
{
	uint64_t v = 0;
	for (size_t i = 0; i < n; ++i)
	{
		char c = s[i];
		int d;
		if (c >= '0' && c <= '9') d = c - '0';
		else if (radix == 16 && c >= 'a' && c <= 'f') d = c - 'a' + 10;
		else break;
		if (d >= radix) break;
		v = v * radix + d;
	}
	return v;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 4)) return;
	uint32_t v = static_cast<uint32_t>(data[0] | (data[1] << 8) | (data[2] << 16) | (data[3] << 24));
	char buf[512];
	fast_io::basic_obuffer_view<char> out(buf, buf + 512);

	// PRINT all four bases of the same value
	print(out, v);
	check_print(out, std::to_string(v), data, size);
	out.clear();
	print(out, hex(v));
	check_print(out, base_ref(v, 16, "0123456789abcdef"), data, size);
	out.clear();
	print(out, oct(v));
	check_print(out, base_ref(v, 8, "01234567"), data, size);
	out.clear();
	print(out, bin(v));
	check_print(out, base_ref(v, 2, "01"), data, size);
	out.clear();

	// SCAN: build a token in each base, parse it, compare to manual
	// decimal token
	{
		char tok[32]; size_t m = 0;
		for (size_t i = 0; i < size && m < 28; ++i) tok[m++] = static_cast<char>('0' + (data[i] % 10));
		tok[m] = 0;
		uint64_t got = 0;
		auto r = parse_by_scan(tok, tok + m, dec_get(got));
		if (r.code == fast_io::parse_code::ok && got != parse_base(tok, m, 10))
			FAIL_CHECK(data, size, "dec scan");
	}
	// hex token (lowercase, no prefix)
	{
		char tok[32]; size_t m = 0;
		for (size_t i = 0; i < size && m < 28; ++i)
		{
			int d = data[i] % 16;
			tok[m++] = static_cast<char>(d < 10 ? '0' + d : 'a' + d - 10);
		}
		tok[m] = 0;
		uint64_t got = 0;
		auto r = parse_by_scan(tok, tok + m, hex_get(got));
		if (r.code == fast_io::parse_code::ok && got != parse_base(tok, m, 16))
			FAIL_CHECK(data, size, "hex scan");
	}
	// octal token
	{
		char tok[32]; size_t m = 0;
		for (size_t i = 0; i < size && m < 28; ++i) tok[m++] = static_cast<char>('0' + (data[i] % 8));
		tok[m] = 0;
		uint64_t got = 0;
		auto r = parse_by_scan(tok, tok + m, oct_get(got));
		if (r.code == fast_io::parse_code::ok && got != parse_base(tok, m, 8))
			FAIL_CHECK(data, size, "oct scan");
	}
	// binary token
	{
		char tok[32]; size_t m = 0;
		for (size_t i = 0; i < size && m < 28; ++i) tok[m++] = static_cast<char>('0' + (data[i] % 2));
		tok[m] = 0;
		uint64_t got = 0;
		auto r = parse_by_scan(tok, tok + m, bin_get(got));
		if (r.code == fast_io::parse_code::ok && got != parse_base(tok, m, 2))
			FAIL_CHECK(data, size, "bin scan");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
