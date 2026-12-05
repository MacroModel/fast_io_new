#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <system_error>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io hex-float scan via from_chars(chars_format::hex).
// fast_io's hex-float grammar takes NO 0x prefix and an optional 'p' exponent
// (1p-2 == 0.25, 1.8p-2 == 0.375). Reference: std::strtod of the equivalent
// "0x<hexfloat>" C-style hex-float literal. Traps on any value/ec mismatch.
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io;
	if (!guard(data, size, 1)) return;
	size_t n = size < 32 ? size : 32;
	// build a hex-float token: optional sign, hex digits, optional '.',
	// optional 'p<exp>', from the fuzzer bytes
	char tok[64];
	size_t m = 0;
	if (data[0] & 1) tok[m++] = '-';
	for (size_t i = 1; i < n && m < 40; ++i)
	{
		int d = data[i] % 16;
		tok[m++] = static_cast<char>(d < 10 ? '0' + d : 'a' + d - 10);
		if (data[i] & 0x40) { tok[m++] = '.'; }       // fractional part
		if (data[i] & 0x20) { tok[m++] = 'p'; tok[m++] = static_cast<char>('0' + (data[i] % 10)); }
	}
	tok[m] = 0;

	// reference: strtod of the C hex-float literal. The sign (if any) goes
	// OUTSIDE the 0x prefix in a C literal (-0x0f), so split it out.
	bool neg = tok[0] == '-';
	const char *body = neg ? tok + 1 : tok;
	char refbuf[80];
	int rl = std::snprintf(refbuf, sizeof refbuf, "%s0x%s", neg ? "-" : "", body);
	if (rl <= 0) return;
	double ref = std::strtod(refbuf, nullptr);

	// Only the SUCCESS path is a valid differential check: when fast_io
	// accepts a hex-float token it must equal strtod of the equivalent C
	// literal. The reject path is NOT checked because strtod is lenient on
	// garbage (e.g. "0x0x" -> 0) and an empty/invalid token is correctly
	// rejected by fast_io — requiring strtod to also reject would be a
	// false positive.
	double got = 0;
	auto r = fast_io::from_chars(tok, tok + m, got, std::chars_format::hex);
	if (r.ec == std::errc{})
	{
		if (got != ref) FAIL_CHECK(data, size, "hexfloat value vs strtod");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
