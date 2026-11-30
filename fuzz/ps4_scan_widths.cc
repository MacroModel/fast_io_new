#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io decimal SCAN across every integer width (u8/u16/u32/u64,
// i8/i16/i32/i64) with the leading-zero-invalid and per-width-overflow contract,
// vs an independent reference built from the same digit buffer. Traps on any
// mismatch in the overflow verdict, invalid verdict, or value.
struct Ref { uint64_t v{}; bool over{}; bool invalid{}; int digits{}; };
static Ref ref_dec(char8_t const *b, std::size_t n, uint64_t maxval, bool signed_t, int64_t smax)
{
	Ref r{};
	std::size_t i = 0;
	bool neg = false;
	if (i < n && (b[i] == '-' || b[i] == '+'))
	{
		if (b[i] == '+') { /* dec_get rejects leading '+' -> invalid */ r.invalid = true; return r; }
		neg = true;
		++i;
	}
	if (i < n && b[i] == '0' && i + 1 < n && b[i + 1] >= '0' && b[i + 1] <= '9')
	{
		r.invalid = true;
		return r;
	}
	for (; i < n; ++i)
	{
		char8_t c = b[i];
		if (c < '0' || c > '9') break;
		int v = c - '0';
		if (r.v > (maxval - (uint64_t)v) / 10) { r.over = true; break; }
		r.v = r.v * 10 + (uint64_t)v;
		r.digits++;
	}
	if (neg && r.digits)
	{
		// signed range check against smax magnitude
		int64_t bound = smax; // caller passes the signed bound magnitude
		if (r.v > (uint64_t)bound) { r.over = true; }
	}
	return r;
}
static void check(unsigned char const *raw, std::size_t n, char8_t const *b,
				  fast_io::parse_result<char8_t const *> const &r, uint64_t fi,
				  Ref const &ref, const char *what)
{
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
	// unsigned decimal digits only (avoid sign handling in the shared buffer)
	char8_t b[48];
	std::size_t n = size < 40 ? size : 40;
	for (std::size_t i = 0; i < n; ++i) b[i] = static_cast<char8_t>('0' + (data[i] % 10));

	uint8_t u8{}; uint16_t u16{}; uint32_t u32{}; uint64_t u64{};
	int8_t i8{}; int16_t i16{}; int32_t i32{}; int64_t i64{};

	check(data, n, b, parse_by_scan(b, b + n, dec_get(u8)), u8, ref_dec(b, n, UINT8_MAX, false, 0), "dec u8");
	check(data, n, b, parse_by_scan(b, b + n, dec_get(u16)), u16, ref_dec(b, n, UINT16_MAX, false, 0), "dec u16");
	check(data, n, b, parse_by_scan(b, b + n, dec_get(u32)), u32, ref_dec(b, n, UINT32_MAX, false, 0), "dec u32");
	check(data, n, b, parse_by_scan(b, b + n, dec_get(u64)), u64, ref_dec(b, n, UINT64_MAX, false, 0), "dec u64");
	// ps4 only generates UNSIGNED digit strings (no '-' / '+'), so the signed
	// smax path in ref_dec is dead. A signed width scans an *unsigned* magnitude
	// and accepts it only up to INTn_MAX = 2^(bits-1) - 1: fast_io rejects
	// decimal "2147483648" (2^31) for i32 and "9223372036854775808" (2^63) for
	// i64 as overflow, while 2^(bits-1)-1 is the max.
	check(data, n, b, parse_by_scan(b, b + n, dec_get(i8)), (uint64_t)(uint8_t)i8,
		  ref_dec(b, n, 127, false, 0), "dec i8");
	check(data, n, b, parse_by_scan(b, b + n, dec_get(i16)), (uint64_t)(uint16_t)i16,
		  ref_dec(b, n, 32767, false, 0), "dec i16");
	check(data, n, b, parse_by_scan(b, b + n, dec_get(i32)), (uint64_t)(uint32_t)i32,
		  ref_dec(b, n, 2147483647ULL, false, 0), "dec i32");
	check(data, n, b, parse_by_scan(b, b + n, dec_get(i64)), (uint64_t)i64,
		  ref_dec(b, n, 9223372036854775807ULL, false, 0), "dec i64");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
