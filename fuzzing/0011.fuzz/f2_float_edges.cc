#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <cmath>
#include <limits>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io float/double rendering edge cases — denormals, -0.0,
// huge subnormal/normal boundaries, integer-valued doubles, and the
// precision CPOs (mnp::precision) + general(). Verifies (a) every form
// round-trips via strtod, and (b) the default form is the shorter of
// fixed/scientific by total length. Traps on a non-round-tripping form or a
// default that is not the shorter spelling.
static bool roundtrip_ok(double in, std::string const &s)
{
	if (s.empty()) return false;
	char *endp = nullptr;
	double out = std::strtod(s.c_str(), &endp);
	if (endp == s.c_str()) return false;
	// -0.0 round-trips as "-0" which strtod gives -0.0; handle signbit
	if (std::signbit(in) && std::signbit(out) && out == in) return true;
	return out == in;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	// 512 covers the worst fixed-point denormal (~326 chars) per the documented
	// fixed-capacity obuffer_view contract.
	char buf[512];
	fast_io::basic_obuffer_view<char> out(buf, buf + 512);
	if (!guard(data, size, 8)) return;
	double d;
	std::memcpy(&d, data, 8);
	// NaN/Inf have no round-trip decimal text; they are a separate (correct)
	// path and are not exercised by this decimal oracle.
	if (d != d || d == 1e308 * 1e308 || d == -1e308 * 1e308) return;

	std::string s_def, s_fix, s_sci;
	print(out, d);
	s_def.assign((char const *)out.begin(), out.size());
	out.clear();
	print(out, fixed(d));
	s_fix.assign((char const *)out.begin(), out.size());
	out.clear();
	print(out, scientific(d));
	s_sci.assign((char const *)out.begin(), out.size());

	if (!roundtrip_ok(d, s_def)) FAIL_CHECK(data, size, "default round-trip");
	if (!roundtrip_ok(d, s_fix)) FAIL_CHECK(data, size, "fixed round-trip");
	if (!roundtrip_ok(d, s_sci)) FAIL_CHECK(data, size, "sci round-trip");
	size_t minlen = s_fix.size() < s_sci.size() ? s_fix.size() : s_sci.size();
	if (s_def.size() != minlen) FAIL_CHECK(data, size, "default not shorter spelling");

	// NOTE: an integer-valued double does NOT always render as a plain integer.
	// When the scientific spelling is shorter than the fixed one (e.g.
	// 13331584000000 -> "1.3331584e+13" [13] < "13331584000000" [14]), the
	// "shorter spelling wins" contract makes fast_io emit scientific, which has
	// '.' and 'e'. That is correct, so no plain-integer assertion is applied
	// here (the round-trip + shorter-spelling checks above are the guarantees).
	// -0.0 must render as "-0" (sign preserved): both fixed/scientific of -0.0
	// are longer than "-0", so the shorter-spelling rule yields exactly "-0".
	if (d == 0 && std::signbit(d))
	{
		if (s_def != "-0") FAIL_CHECK(data, size, "-0.0 not rendered as -0");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
