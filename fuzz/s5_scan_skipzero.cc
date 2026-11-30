#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io decimal/hex SCAN with skipzero=true (redundant leading
// zeroes accepted) vs a manual leading-zero-stripping reference. This is the
// complement of s1/s2: with skipzero=false a leading '0'+digit is invalid, but
// with skipzero=true it parses to the value ignoring the leading zeroes.
// Traps on a value/code mismatch.
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::manipulators;
	if (!guard(data, size, 1)) return;
	size_t n = size < 24 ? size : 24;
	// decimal token, possibly with redundant leading zeroes
	char tok[32];
	size_t m = 0;
	for (size_t i = 0; i < n && m < 28; ++i)
	{
		// bias toward leading zeroes so we actually exercise the skipzero path
		int d = (i < 2 && (data[i] & 1)) ? 0 : (data[i] % 10);
		tok[m++] = static_cast<char>('0' + d);
	}
	tok[m] = 0;
	// manual reference: strip leading zeroes, parse base-10, track overflow
	uint64_t ref = 0;
	bool ov = false;
	bool any = false;
	for (char const *p = tok; *p; ++p)
	{
		int d = *p - '0';
		if (d < 0 || d > 9) break;
		any = true;
		if (ref > (UINT64_MAX - d) / 10) { ov = true; break; }
		ref = ref * 10 + d;
	}
	uint64_t got = 0;
	auto r = parse_by_scan(tok, tok + m, dec_get<false, true>(got)); // skipzero=true
	if (r.code == fast_io::parse_code::overflow)
	{
		if (!ov) FAIL_CHECK(data, size, "skipzero dec overflow mismatch");
	}
	else if (r.code == fast_io::parse_code::ok)
	{
		if (!any) FAIL_CHECK(data, size, "skipzero dec ok on empty");
		if (got != ref) FAIL_CHECK(data, size, "skipzero dec value");
	}
	// hex skipzero
	char ht[32];
	size_t hm = 0;
	for (size_t i = 0; i < n && hm < 28; ++i)
	{
		int d = (i < 2 && (data[i] & 1)) ? 0 : (data[i] % 16);
		ht[hm++] = static_cast<char>(d < 10 ? '0' + d : 'a' + d - 10);
	}
	ht[hm] = 0;
	uint64_t href = 0;
	bool hov = false;
	bool hany = false;
	for (char const *p = ht; *p; ++p)
	{
		int d = (*p >= '0' && *p <= '9') ? *p - '0' : (*p - 'a' + 10);
		if (d < 0 || d > 15) break;
		hany = true;
		if (href > (UINT64_MAX - d) / 16) { hov = true; break; }
		href = href * 16 + d;
	}
	uint64_t hgot = 0;
	auto rh = parse_by_scan(ht, ht + hm, hex_get<false, true>(hgot)); // skipzero=true
	if (rh.code == fast_io::parse_code::overflow)
	{
		if (!hov) FAIL_CHECK(data, size, "skipzero hex overflow mismatch");
	}
	else if (rh.code == fast_io::parse_code::ok)
	{
		if (!hany) FAIL_CHECK(data, size, "skipzero hex ok on empty");
		if (hgot != href) FAIL_CHECK(data, size, "skipzero hex value");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
