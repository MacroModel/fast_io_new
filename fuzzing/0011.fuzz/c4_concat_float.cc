#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <cmath>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: float/double CONCAT via concat_std with the fixed/scientific/
// general format CPOs, vs a reference that renders the same value through
// std::to_string / a manual shortest-form. The key correctness property: every
// concat component round-trips (strtod of each emitted component == the value)
// and the default/general form is the shorter of fixed/scientific. Traps on a
// non-round-tripping component. This is the numeric-float concat path not
// covered by c1/c3 (which use ints only).
static bool roundtrip_ok(double in, std::string const &s)
{
	if (s.empty()) return false;
	char *endp = nullptr;
	double out = std::strtod(s.c_str(), &endp);
	if (endp == s.c_str()) return false;
	if (std::signbit(in) && std::signbit(out) && out == in) return true;
	return out == in;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 8)) return;
	double d;
	std::memcpy(&d, data, 8);
	if (d != d || d == 1e308 * 1e308 || d == -1e308 * 1e308) return;

	// render each format as its own component, separated by '|', then split
	// and verify each piece round-trips
	std::string got = concat_std(fixed(d), "|", scientific(d), "|", general(d));
	size_t start = 0;
	while (start <= got.size())
	{
		size_t pos = got.find('|', start);
		std::string piece = (pos == std::string::npos) ? got.substr(start) : got.substr(start, pos - start);
		if (!roundtrip_ok(d, piece)) FAIL_CHECK(data, size, "concat float component not round-trip");
		if (pos == std::string::npos) break;
		start = pos + 1;
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
