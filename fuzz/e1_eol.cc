#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: EOL transcode engine (basic_eol in eol.h) via the public transcode
// CPOs. The produced bytes are compared against an independent reference performing
// the same LF<->CRLF substitution. Output length is taken from the returned
// transcode_process_result::to_next. Verified semantics:
//   lf_to_crlf : every '\n' -> "\r\n"; '\r' passes through.
//   crlf_to_lf : every "\r\n" -> '\n'; a lone '\r' passes through EXCEPT a final
//                trailing '\r' (the last byte, not part of "\r\n") which fast_io
//                holds in engine state and drops on finish.
// Non-templated per-width helpers avoid any generic pointer/length confusion.

// Reference: LF -> CRLF
static void ref_lf_to_crlf(char const *src, size_t n, char *dst, size_t &out)
{
	out = 0;
	for (size_t i = 0; i < n; ++i)
		if (src[i] == '\n') { dst[out++] = '\r'; dst[out++] = '\n'; }
		else dst[out++] = src[i];
}
static void ref_crlf_to_lf(char const *src, size_t n, char *dst, size_t &out)
{
	out = 0;
	for (size_t i = 0; i < n; ++i)
	{
		if (i + 1 == n && src[i] == '\r') break; // final lone CR held/dropped
		if (src[i] == '\r' && i + 1 < n && src[i + 1] == '\n') { dst[out++] = '\n'; ++i; }
		else dst[out++] = src[i];
	}
}

template <typename WChar>
static void ref_w_lf_to_crlf(WChar const *src, size_t n, WChar *dst, size_t &out)
{
	out = 0;
	for (size_t i = 0; i < n; ++i)
		if (src[i] == static_cast<WChar>('\n')) { dst[out++] = static_cast<WChar>('\r'); dst[out++] = static_cast<WChar>('\n'); }
		else dst[out++] = src[i];
}
template <typename WChar>
static void ref_w_crlf_to_lf(WChar const *src, size_t n, WChar *dst, size_t &out)
{
	out = 0;
	for (size_t i = 0; i < n; ++i)
	{
		if (i + 1 == n && src[i] == static_cast<WChar>('\r')) break;
		if (src[i] == static_cast<WChar>('\r') && i + 1 < n && src[i + 1] == static_cast<WChar>('\n')) { dst[out++] = static_cast<WChar>('\n'); ++i; }
		else dst[out++] = src[i];
	}
}

static void check_char(unsigned char const *data, size_t n)
{
	char const *in = reinterpret_cast<char const *>(data);
	{
		char st[2048];
		fast_io::transcoders::lf_to_crlf e;
		auto r = fast_io::operations::transcode_process(e, in, in + n, st, st + 2048);
		size_t got = static_cast<size_t>(r.to_next - st);
		char ref[4096]; size_t refout = 0; ref_lf_to_crlf(in, n, ref, refout);
		if (got != refout) FAIL_CHECK(data, n, "eol char lf_to_crlf len");
		for (size_t i = 0; i < got && i < refout; ++i)
			if (st[i] != ref[i]) FAIL_CHECK(data, n, "eol char lf_to_crlf byte");
	}
	{
		char st[2048];
		fast_io::transcoders::crlf_to_lf e;
		auto r = fast_io::operations::transcode_process(e, in, in + n, st, st + 2048);
		size_t got = static_cast<size_t>(r.to_next - st);
		char ref[2048]; size_t refout = 0; ref_crlf_to_lf(in, n, ref, refout);
		if (got != refout) FAIL_CHECK(data, n, "eol char crlf_to_lf len");
		for (size_t i = 0; i < got && i < refout; ++i)
			if (st[i] != ref[i]) FAIL_CHECK(data, n, "eol char crlf_to_lf byte");
	}
}

template <typename WChar, typename LfEngine, typename CrlfEngine>
static void check_wide(unsigned char const *data, size_t n)
{
	WChar wb[256];
	for (size_t i = 0; i < n; ++i) wb[i] = static_cast<WChar>(data[i]);
	{
		WChar st[2048];
		LfEngine e;
		auto r = fast_io::operations::transcode_process(e, wb, wb + n, st, st + 2048);
		size_t got = static_cast<size_t>(r.to_next - st);
		WChar ref[4096]; size_t refout = 0; ref_w_lf_to_crlf<WChar>(wb, n, ref, refout);
		if (got != refout) FAIL_CHECK(data, n, "eol wide lf_to_crlf len");
		for (size_t i = 0; i < got && i < refout; ++i)
			if (st[i] != ref[i]) FAIL_CHECK(data, n, "eol wide lf_to_crlf byte");
	}
	{
		WChar st[2048];
		CrlfEngine e;
		auto r = fast_io::operations::transcode_process(e, wb, wb + n, st, st + 2048);
		size_t got = static_cast<size_t>(r.to_next - st);
		WChar ref[2048]; size_t refout = 0; ref_w_crlf_to_lf<WChar>(wb, n, ref, refout);
		if (got != refout) FAIL_CHECK(data, n, "eol wide crlf_to_lf len");
		for (size_t i = 0; i < got && i < refout; ++i)
			if (st[i] != ref[i]) FAIL_CHECK(data, n, "eol wide crlf_to_lf byte");
	}
}

extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	if (!guard(data, size, 1)) return 0;
	size_t n = size < 256 ? size : 256;
	try
	{
		check_char(data, n);
		check_wide<char16_t, fast_io::transcoders::u16lf_to_crlf, fast_io::transcoders::u16crlf_to_lf>(data, n);
		check_wide<char32_t, fast_io::transcoders::u32lf_to_crlf, fast_io::transcoders::u32crlf_to_lf>(data, n);
		check_wide<char8_t, fast_io::transcoders::u8lf_to_crlf, fast_io::transcoders::u8crlf_to_lf>(data, n);
	} catch (...) {}
	return 0;
}
