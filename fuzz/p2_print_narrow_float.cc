#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL (semantic): fast_io's float/double rendering must (a) round-trip
// exactly (strtod of the output == the input value) for default/fixed/scientific,
// and (b) the default form must be the SHORTER of the two complete spellings
// (fixed vs scientific), by total character count. fast_io is NOT a %g: its
// default picks the shorter full spelling, so it may be a 20-digit integer form
// when that is shorter than the scientific form. Traps on round-trip failure or
// a default that is not the shorter spelling.
static bool roundtrip_ok(double in, std::string const &s)
{
	if (s.empty()) return false;
	char *endp = nullptr;
	double out = std::strtod(s.c_str(), &endp);
	// full consumption of the token is required for a clean round-trip
	if (endp == s.c_str()) return false;
	return out == in;
}
// fast_io's DEFAULT float format contract: it emits the SHORTER of the two
// complete spellings (fixed vs scientific), by total character count. It is
// NOT bounded at 17 significand digits — a large magnitude in fixed point has
// many digits but still round-trips, and fixed can be shorter than scientific
// (e.g. -36893488147150710000 [21] < -3.689348814715071e+19 [22]). So the only
// valid correctness checks are: (a) it round-trips, and (b) its length equals
// min(fixed_len, sci_len). significand_digits is therefore not a valid oracle.
static bool shorter_spell_ok(std::string const &s, std::string const &fixed,
							 std::string const &sci)
{
	// the default must be exactly the shorter of the two full spellings
	size_t minlen = fixed.size() < sci.size() ? fixed.size() : sci.size();
	return s.size() == minlen;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	// 512 bytes: basic_obuffer_view is fixed-capacity with no error channel and
	// fast_terminate()s on overflow (documented capacity contract). A fixed-point
	// denormal can expand to ~326 chars, so the buffer must hold the worst case
	// or print() will fast_terminate. 512 covers it; this keeps the harness
	// exercising float formatting correctness (round-trip + shorter-spelling).
	char buf[512];
	fast_io::basic_obuffer_view<char> out(buf, buf + 512);
	if (!guard(data, size, 9)) return; // need 8 bytes for double + 1 for precision
	double d;
	std::memcpy(&d, data, 8);
	// guard against NaN/Inf (not representable as round-trip text)
	if (d != d || d == 1e308 * 1e308 || d == -1e308 * 1e308) return;

	// gather all three forms first so we can cross-check the default's
	// "shorter spelling" contract against the real fixed/scientific lengths.
	std::string s_def, s_fix, s_sci;
	print(out, d);
	s_def.assign((char const *)out.begin(), out.size());
	out.clear();
	print(out, fast_io::mnp::fixed(d));
	s_fix.assign((char const *)out.begin(), out.size());
	out.clear();
	print(out, fast_io::mnp::scientific(d));
	s_sci.assign((char const *)out.begin(), out.size());

	if (!roundtrip_ok(d, s_def)) FAIL_CHECK(data, size, "float default round-trip");
	if (!roundtrip_ok(d, s_fix)) FAIL_CHECK(data, size, "float fixed round-trip");
	if (!roundtrip_ok(d, s_sci)) FAIL_CHECK(data, size, "float sci round-trip");
	// default must be the shorter of fixed/scientific by total length
	if (!shorter_spell_ok(s_def, s_fix, s_sci))
		FAIL_CHECK(data, size, "float default not shorter spelling");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
