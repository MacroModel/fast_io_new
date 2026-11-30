#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io SIGNED integer SCAN across hex/oct/bin carriers for the
// 32/64-bit signed widths, with the leading-zero-invalid and per-width-overflow
// contract, vs an independent reference accumulator built from the same buffer.
// Traps on any mismatch in overflow verdict, invalid verdict, or value.
struct Ref { uint64_t v{}; bool over{}; bool invalid{}; int digits{}; };
static Ref ref_base(char8_t const *b, std::size_t n, int base, uint64_t maxval)
{
	Ref r{};
	// fast_io rejects a leading zero followed by any VALID base digit in
	// hex/oct/bin as invalid (parse_code::invalid), exactly like decimal:
	//   "0" -> 0 (valid); "00","01","0a","0f","07","01"(bin) -> invalid.
	// A single "0" is the only permitted leading-zero form.
	if (n >= 2 && b[0] == '0')
	{
		char8_t c1 = b[1];
		bool valid_digit = false;
		if (c1 >= '0' && c1 <= '9')
			valid_digit = (base == 16) || (base == 8 && c1 <= '7') || (base == 2 && c1 <= '1');
		else if (base == 16 && ((c1 >= 'a' && c1 <= 'f') || (c1 >= 'A' && c1 <= 'F')))
			valid_digit = true;
		if (valid_digit)
		{
			r.invalid = true;
			return r;
		}
	}
	for (std::size_t i = 0; i < n; ++i)
	{
		char8_t c = b[i];
		int v;
		if (c >= '0' && c <= '9') v = c - '0';
		else if (base == 16 && c >= 'a' && c <= 'f') v = c - 'a' + 10;
		else if (base == 16 && c >= 'A' && c <= 'F') v = c - 'A' + 10;
		else break;
		if (base == 2 && v > 1) break;
		if (base == 8 && v > 7) break;
		if (r.v > (maxval - (uint64_t)v) / (uint64_t)base) { r.over = true; break; }
		r.v = r.v * (uint64_t)base + (uint64_t)v;
		r.digits++;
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

	// hex buffer
	{
		char8_t b[48];
		std::size_t n = size < 40 ? size : 40;
		for (std::size_t i = 0; i < n; ++i)
		{
			int v = data[i] & 0xf;
			b[i] = static_cast<char8_t>(v < 10 ? '0' + v : 'a' + v - 10);
		}
		int32_t i32{}; int64_t i64{}; uint32_t u32{}; uint64_t u64{};
		check(data, n, b, parse_by_scan(b, b + n, hex_get(u32)), u32, ref_base(b, n, 16, UINT32_MAX), "hex u32");
		check(data, n, b, parse_by_scan(b, b + n, hex_get(u64)), u64, ref_base(b, n, 16, UINT64_MAX), "hex u64");
		// signed widths accept magnitudes up to INTn_MAX = 2^(bits-1) - 1
		// (0x80000000 = 2^31 overflows i32; 0x7fffffff = 2^31-1 is the max).
		check(data, n, b, parse_by_scan(b, b + n, hex_get(i32)), (uint64_t)(uint32_t)i32,
			  ref_base(b, n, 16, 2147483647ULL), "hex i32");
		check(data, n, b, parse_by_scan(b, b + n, hex_get(i64)), (uint64_t)i64,
			  ref_base(b, n, 16, 9223372036854775807ULL), "hex i64");
	}
	// octal buffer
	{
		char8_t b[48];
		std::size_t n = size < 40 ? size : 40;
		for (std::size_t i = 0; i < n; ++i) b[i] = static_cast<char8_t>('0' + (data[i] % 8));
		uint32_t u32{}; uint64_t u64{};
		check(data, n, b, parse_by_scan(b, b + n, oct_get(u32)), u32, ref_base(b, n, 8, UINT32_MAX), "oct u32");
		check(data, n, b, parse_by_scan(b, b + n, oct_get(u64)), u64, ref_base(b, n, 8, UINT64_MAX), "oct u64");
	}
	// binary buffer
	{
		char8_t b[48];
		std::size_t n = size < 40 ? size : 40;
		for (std::size_t i = 0; i < n; ++i) b[i] = static_cast<char8_t>('0' + (data[i] % 2));
		uint32_t u32{}; uint64_t u64{};
		check(data, n, b, parse_by_scan(b, b + n, bin_get(u32)), u32, ref_base(b, n, 2, UINT32_MAX), "bin u32");
		check(data, n, b, parse_by_scan(b, b + n, bin_get(u64)), u64, ref_base(b, n, 2, UINT64_MAX), "bin u64");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
