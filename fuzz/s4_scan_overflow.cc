#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <fast_io.h>
#include <limits>
#include "verify.h"
// DIFFERENTIAL: fast_io SIGNED integer SCAN overflow/underflow detection into
// every signed width (int8/16/32/64) vs an independent overflow-aware reference
// (strtoll + per-width bounds). Covers the hard edges: INT_MIN exact vs one
// below, INT_MAX exact vs one above, and per-width underflow (-129 into int8).
// Traps on a wrong overflow verdict or a wrong value.
// Reference decimal magnitude with an explicit "exceeds int64" flag.
// Returns the value when it fits in int64; otherwise sets *exceeds=true and
// the value is the signed magnitude that overflowed (not a usable number).
static int64_t dec_value_with_exceeds(char const *s, bool &exceeds)
{
	exceeds = false;
	int64_t v = 0;
	bool neg = false;
	char const *p = s;
	if (*p == '-') { neg = true; ++p; }
	else if (*p == '+') { ++p; }
	// max abs value that fits in int64 (INT64_MAX magnitude)
	const int64_t maxmag = INT64_MAX;
	for (; *p >= '0' && *p <= '9'; ++p)
	{
		int d = *p - '0';
		if (v > (maxmag - d) / 10) { exceeds = true; return 0; }
		v = v * 10 + d;
	}
	return neg ? -v : v;
}
template <typename T>
static void check_width_t(unsigned char const *data, size_t size, char const *tok,
						  size_t m)
{
	// fast_io's dec_get (skipzero=false) rejects a leading '0' followed by
	// another digit as parse_code::invalid (documented contract, sign-agnostic:
	// 00, 01, 0123, 0210, -00, -01, -0210 are all invalid; a lone 0 / -0 is
	// valid = 0). So such tokens are a valid rejection, not a value check.
	size_t first_digit = (m >= 1 && (tok[0] == '-' || tok[0] == '+')) ? 1 : 0;
	bool leading_zero_invalid =
		(m > first_digit + 1 && tok[first_digit] == '0');

	// reference: parse the exact magnitude; if it exceeds int64 it is
	// out-of-range for every width (overflow expected at all widths).
	bool exceeds = false;
	int64_t v = dec_value_with_exceeds(tok, exceeds);
	bool ref_in = !exceeds &&
				  (v >= static_cast<int64_t>(std::numeric_limits<T>::min())) &&
				  (v <= static_cast<int64_t>(std::numeric_limits<T>::max()));

	// fast_io scan into the ACTUAL matching-width type
	T got = 0;
	auto r = fast_io::parse_by_scan(tok, tok + m,
								   fast_io::manipulators::dec_get(got));
	if (leading_zero_invalid)
	{
		if (r.code != fast_io::parse_code::invalid)
			FAIL_CHECK(data, size, "leading-zero should be invalid");
		return;
	}
	if (ref_in)
	{
		if (r.code == fast_io::parse_code::ok)
		{
			if (static_cast<int64_t>(got) != v)
				FAIL_CHECK(data, size, "signed in-range value");
		}
		else if (r.code != fast_io::parse_code::invalid &&
				 r.code != fast_io::parse_code::end_of_file)
		{
			FAIL_CHECK(data, size, "signed in-range code");
		}
	}
	else
	{
		if (r.code != fast_io::parse_code::overflow)
			FAIL_CHECK(data, size, "signed overflow verdict");
	}
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::manipulators;
	if (!guard(data, size, 1)) return;
	// build a signed decimal token. fast_io's dec_get rejects a leading '+'
	// (allow_leading_plus defaults false), so only emit '-' or no sign.
	char tok[32];
	size_t m = 0;
	if ((data[0] & 1) != 0)
		tok[m++] = '-';
	for (size_t i = 1; i < size && m < 20; ++i)
		tok[m++] = static_cast<char>('0' + (data[i] % 10));
	tok[m] = 0;
	// a bare sign with no digit is invalid; skip that degenerate case
	if (m == 1) return;
	// exercise all four widths on the same token (scan into the actual type)
	check_width_t<int8_t>(data, size, tok, m);
	check_width_t<int16_t>(data, size, tok, m);
	check_width_t<int32_t>(data, size, tok, m);
	check_width_t<int64_t>(data, size, tok, m);
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
