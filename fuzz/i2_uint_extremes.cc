#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io print/scan of UNSIGNED integers near UINT64_MAX /
// per-width overflow boundaries vs std::to_string and a manual overflow-aware
// reference. Exercises the unsigned writer at max values and the overflow
// detection on scan (value too large for the target width). Traps on mismatch.
static std::string hex_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v) { int d = v & 15; s.insert(s.begin(), d < 10 ? '0' + d : 'a' + d - 10); v >>= 4; }
	return s;
}
static void check_print(fast_io::basic_obuffer_view<char> const &out,
						std::string const &ref, unsigned char const *d, size_t sz)
{
	std::string got(reinterpret_cast<char const *>(out.begin()),
					static_cast<size_t>(out.end() - out.begin()));
	if (got != ref) FAIL_CHECK(d, sz, "unsigned print mismatch");
}
// manual overflow check: returns true if the decimal token overflows maxval
static bool dec_overflows(char const *s, uint64_t maxval)
{
	uint64_t v = 0;
	for (char const *p = s; *p; ++p)
	{
		int d = *p - '0';
		if (d < 0 || d > 9) break;
		if (v > (maxval - d) / 10) return true;
		v = v * 10 + d;
	}
	return false;
}
static uint64_t dec_value(char const *s)
{
	uint64_t v = 0;
	for (char const *p = s; *p >= '0' && *p <= '9'; ++p) v = v * 10 + (*p - '0');
	return v;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 8)) return; // u64 below reads 8 bytes
	uint8_t u8 = data[0];
	uint16_t u16 = static_cast<uint16_t>(data[0] | (data[1] << 8));
	uint32_t u32 = static_cast<uint32_t>(data[0] | (data[1] << 8) | (data[2] << 16) | (data[3] << 24));
	uint64_t u64 = 0;
	for (int i = 0; i < 8; ++i) u64 = (u64 << 8) | data[i];

	char buf[512];
	fast_io::basic_obuffer_view<char> out(buf, buf + 512);
	// per-width max values (hardest unsigned writer cases)
	print(out, static_cast<uint8_t>(255));
	check_print(out, "255", data, size);
	out.clear();
	print(out, static_cast<uint16_t>(65535));
	check_print(out, "65535", data, size);
	out.clear();
	print(out, static_cast<uint32_t>(4294967295u));
	check_print(out, "4294967295", data, size);
	out.clear();
	print(out, UINT64_MAX);
	check_print(out, "18446744073709551615", data, size);
	out.clear();
	// random widths
	print(out, u8);
	check_print(out, std::to_string(u8), data, size);
	out.clear();
	print(out, u16);
	check_print(out, std::to_string(u16), data, size);
	out.clear();
	print(out, u32);
	check_print(out, std::to_string(u32), data, size);
	out.clear();
	print(out, u64);
	check_print(out, std::to_string(u64), data, size);
	out.clear();
	// hex at max
	print(out, hex(UINT64_MAX));
	check_print(out, hex_ref(UINT64_MAX), data, size);
	out.clear();

	// overflow-aware scan: decimal token -> each width, compare overflow flag
	size_t n = size < 24 ? size : 24;
	char tok[32];
	size_t m = 0;
	for (size_t i = 0; i < n && m < 28; ++i)
		tok[m++] = static_cast<char>('0' + (data[i] % 10));
	tok[m] = 0;

	// fast_io's dec_get (skipzero=false) rejects a leading '0' followed by
	// another digit as parse_code::invalid (documented contract) BEFORE any
	// overflow check — such tokens are a valid rejection, not a value check.
	bool leading_zero_invalid = (m >= 2 && tok[0] == '0' && tok[1] >= '0' && tok[1] <= '9');
	if (leading_zero_invalid)
	{
		uint64_t g = 0;
		auto rlz = parse_by_scan(tok, tok + m, dec_get(g));
		if (rlz.code != fast_io::parse_code::invalid)
			FAIL_CHECK(data, size, "leading-zero token should be invalid");
		return;
	}

	uint64_t v64 = dec_value(tok);
	bool ov64 = dec_overflows(tok, UINT64_MAX);
	uint64_t got64 = 0;
	auto r64 = parse_by_scan(tok, tok + m, dec_get(got64));
	if ((r64.code == fast_io::parse_code::overflow) != ov64) FAIL_CHECK(data, size, "u64 overflow flag");
	if (r64.code == fast_io::parse_code::ok && got64 != v64) FAIL_CHECK(data, size, "u64 value");

	uint16_t got16 = 0;
	auto r16 = parse_by_scan(tok, tok + m, dec_get(got16));
	bool ov16 = dec_overflows(tok, UINT16_MAX);
	if ((r16.code == fast_io::parse_code::overflow) != ov16) FAIL_CHECK(data, size, "u16 overflow flag");
	if (r16.code == fast_io::parse_code::ok && got16 != (uint16_t)v64) FAIL_CHECK(data, size, "u16 value");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
