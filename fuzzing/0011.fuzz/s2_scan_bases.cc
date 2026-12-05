#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL (broad): fast_io parse_by_scan across dec/hex/oct/bin, all
// widths vs an independent reference accumulator built from the SAME transformed
// buffer that fast_io parses. Traps on any mismatch in value or overflow verdict.
struct Ref { uint64_t v{}; bool over{}; bool invalid{}; int digits{}; };
// fast_io dec/hex/oct/bin default contract: skipzero=false. A leading '0'
// followed by another valid digit is INVALID (only a lone '0' or '0' followed
// by a non-digit is ok). Mirrors unsigned_decimal_specialized_edges.cc oracle.
// maxval = the target width's maximum (e.g. 255 for u8, 65535 for u16,
// UINT32_MAX, UINT64_MAX). Overflow is detected against THIS bound, matching
// what fast_io's dec_get(width) does for that width.
static Ref ref_parse(char8_t const *buf, size_t n, int base, uint64_t maxval)
{
	Ref r{};
	if (n >= 1 && buf[0] == '0' && n >= 2)
	{
		char8_t c1 = buf[1];
		bool c1digit;
		if (base == 16) c1digit = (c1 >= '0' && c1 <= '9') || (c1 >= 'a' && c1 <= 'f');
		else if (base == 8) c1digit = (c1 >= '0' && c1 <= '7');
		else if (base == 2) c1digit = (c1 == '0' || c1 == '1');
		else c1digit = (c1 >= '0' && c1 <= '9');
		if (c1digit) { r.invalid = true; return r; }
	}
	for (size_t i = 0; i < n; ++i)
	{
		char8_t c = buf[i];
		int v;
		if (c >= '0' && c <= '9') v = c - '0';
		else if (base == 16 && c >= 'a' && c <= 'f') v = c - 'a' + 10;
		else break;
		if (base == 2 && v > 1) break;
		if (base == 8 && v > 7) break;
		if (r.v > (maxval - (uint64_t)v) / (uint64_t)base) { r.over = true; break; }
		r.v = r.v * (uint64_t)base + (uint64_t)v;
		r.digits++;
	}
	return r;
}
static void check(unsigned char const *raw, size_t n, int base, uint64_t maxval,
				  char8_t const *buf,
				  fast_io::parse_result<char8_t const *> const &r, uint64_t fi,
				  const char *what)
{
	Ref ref = ref_parse(buf, n, base, maxval);
	if (ref.invalid)
	{
		if (r.code != fast_io::parse_code::invalid) FAIL_CHECK(raw, n, what);
		return;
	}
	if (ref.digits == 0) return;
	if ((r.code == fast_io::parse_code::overflow) != ref.over) FAIL_CHECK(raw, n, what);
	if (r.code == fast_io::parse_code::ok && fi != ref.v) FAIL_CHECK(raw, n, what);
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::manipulators;
	if (!guard(data, size, 1)) return;

	// decimal
	{
		char8_t b[64];
		size_t n = size < 64 ? size : 64;
		for (size_t i = 0; i < n; ++i) b[i] = static_cast<char8_t>('0' + (data[i] % 10));
		uint64_t u64{}; uint32_t u32{}; uint16_t u16{}; uint8_t u8{}; int64_t i64{};
		check(data, n, 10, UINT64_MAX, b, parse_by_scan(b, b + n, dec_get(u64)), u64, "dec64");
		check(data, n, 10, UINT32_MAX, b, parse_by_scan(b, b + n, dec_get(u32)), u32, "dec32");
		check(data, n, 10, UINT16_MAX, b, parse_by_scan(b, b + n, dec_get(u16)), u16, "dec16");
		check(data, n, 10, UINT8_MAX, b, parse_by_scan(b, b + n, dec_get(u8)), u8, "dec8");
		auto rs = parse_by_scan(b, b + n, dec_get(i64));
		Ref ref = ref_parse(b, n, 10, INT64_MAX);
		if (ref.digits && rs.code == fast_io::parse_code::ok && !ref.over && (uint64_t)i64 != ref.v)
			FAIL_CHECK(data, n, "dec signed64");
	}
	// hex
	{
		char8_t b[64];
		size_t n = size < 64 ? size : 64;
		for (size_t i = 0; i < n; ++i)
		{
			int v = data[i] % 16;
			b[i] = static_cast<char8_t>(v < 10 ? '0' + v : 'a' + v - 10);
		}
		uint64_t u64{}; uint32_t u32{};
		check(data, n, 16, UINT64_MAX, b, parse_by_scan(b, b + n, hex_get(u64)), u64, "hex64");
		check(data, n, 16, UINT32_MAX, b, parse_by_scan(b, b + n, hex_get(u32)), u32, "hex32");
	}
	// octal
	{
		char8_t b[64];
		size_t n = size < 64 ? size : 64;
		for (size_t i = 0; i < n; ++i) b[i] = static_cast<char8_t>('0' + (data[i] % 8));
		uint64_t u64{};
		check(data, n, 8, UINT64_MAX, b, parse_by_scan(b, b + n, oct_get(u64)), u64, "oct64");
	}
	// binary
	{
		char8_t b[64];
		size_t n = size < 64 ? size : 64;
		for (size_t i = 0; i < n; ++i) b[i] = static_cast<char8_t>('0' + (data[i] % 2));
		uint64_t u64{};
		check(data, n, 2, UINT64_MAX, b, parse_by_scan(b, b + n, bin_get(u64)), u64, "bin64");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
