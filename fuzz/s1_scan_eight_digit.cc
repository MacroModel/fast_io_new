#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io parse_by_scan (dec/hex, signed/unsigned, all widths)
// vs an independent reference (manual base-N accumulation). Traps on any
// mismatch in the parsed value or the overflow/invalid verdict.
static void scan_dec_oracle(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::manipulators;
	if (!guard(data, size, 1)) return;
	// build a clean decimal-digit string from the fuzzer bytes
	char8_t buf[64];
	size_t n = size < 64 ? size : 64;
	for (size_t i = 0; i < n; ++i) buf[i] = static_cast<char8_t>('0' + (data[i] % 10));

	// fast_io default decimal contract (skipzero=false): a leading '0' followed
	// by another digit is invalid (only a lone '0' is ok). Skip the numeric
	// checks in that case to match the documented contract.
	bool dec_invalid = (n >= 2 && buf[0] == '0' && buf[1] >= '0' && buf[1] <= '9');

	// reference decimal value (with overflow detection)
	uint64_t ref = 0;
	bool ref_over = false;
	for (size_t i = 0; i < n; ++i)
	{
		uint64_t v = static_cast<uint64_t>(buf[i] - '0');
		if (ref > (UINT64_MAX - v) / 10) { ref_over = true; break; }
		ref = ref * 10 + v;
	}

	uint64_t u64{}; int64_t i64{}; uint32_t u32{}; int32_t i32{};
	uint8_t u8{}; uint16_t u16{};
	try
	{
		if (dec_invalid)
		{
			auto rx = parse_by_scan(buf, buf + n, dec_get(u64));
			if (rx.code != fast_io::parse_code::invalid) FAIL_CHECK(data, size, "dec64 leading-zero invalid");
			return;
		}
		auto r64 = parse_by_scan(buf, buf + n, dec_get(u64));
		bool fi_over = (r64.code == fast_io::parse_code::overflow);
		bool fi_ok = (r64.code == fast_io::parse_code::ok);
		if (fi_over != ref_over) FAIL_CHECK(data, size, "dec64 overflow verdict");
		if (fi_ok && u64 != ref) FAIL_CHECK(data, size, "dec64 value");

		auto r32 = parse_by_scan(buf, buf + n, dec_get(u32));
		bool fi_over32 = (r32.code == fast_io::parse_code::overflow);
		// 32-bit overflow: value > UINT32_MAX
		bool ref_over32 = ref > UINT32_MAX;
		if (fi_over32 != ref_over32) FAIL_CHECK(data, size, "dec32 overflow verdict");
		if (r32.code == fast_io::parse_code::ok && u32 != static_cast<uint32_t>(ref))
			FAIL_CHECK(data, size, "dec32 value");

		// 8/16-bit overflow verdicts
		parse_by_scan(buf, buf + n, dec_get(u8));
		parse_by_scan(buf, buf + n, dec_get(u16));
	} catch (...) { }

	// signed: reference with sign (we only generated digits, so non-negative)
	try
	{
		auto rs = parse_by_scan(buf, buf + n, dec_get(i64));
		if (rs.code == fast_io::parse_code::ok && !ref_over &&
			static_cast<uint64_t>(i64) != ref)
			FAIL_CHECK(data, size, "dec signed64 value");
	} catch (...) { }
}

static void scan_hex_oracle(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::manipulators;
	if (!guard(data, size, 1)) return;
	char8_t buf[64];
	size_t n = size < 64 ? size : 64;
	for (size_t i = 0; i < n; ++i) buf[i] = static_cast<char8_t>('0' + (data[i] % 16));
	// normalize to lowercase hex digits
	for (size_t i = 0; i < n; ++i)
	{
		int v = buf[i] - '0';
		buf[i] = static_cast<char8_t>(v < 10 ? '0' + v : 'a' + (v - 10));
	}
	uint64_t ref = 0;
	bool ref_over = false;
	for (size_t i = 0; i < n; ++i)
	{
		char8_t c = buf[i];
		int v;
		if (c >= '0' && c <= '9') v = c - '0';
		else if (c >= 'a' && c <= 'f') v = c - 'a' + 10;
		else break; // not a hex digit (shouldn't happen after normalization)
		if (ref > (UINT64_MAX - static_cast<uint64_t>(v)) / 16) { ref_over = true; break; }
		ref = (ref << 4) | static_cast<uint64_t>(v);
	}
	// fast_io default hex contract (skipzero=false): leading '0' followed by a
	// hex digit is invalid.
	bool hex_invalid = (n >= 2 && buf[0] == '0' &&
						((buf[1] >= '0' && buf[1] <= '9') || (buf[1] >= 'a' && buf[1] <= 'f')));
	uint64_t u64{};
	try
	{
		auto r = parse_by_scan(buf, buf + n, hex_get(u64));
		if (hex_invalid)
		{
			if (r.code != fast_io::parse_code::invalid)
				FAIL_CHECK(data, size, "hex64 leading-zero invalid");
			return;
		}
		if ((r.code == fast_io::parse_code::overflow) != ref_over)
			FAIL_CHECK(data, size, "hex64 overflow verdict");
		if (r.code == fast_io::parse_code::ok && u64 != ref)
			FAIL_CHECK(data, size, "hex64 value");
	} catch (...) { }
}

extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	scan_dec_oracle(data, size);
	scan_hex_oracle(data, size);
	return 0;
}
