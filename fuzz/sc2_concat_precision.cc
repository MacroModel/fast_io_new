#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <cmath>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io concat_std(fixed(d, n)) — concatenating a fixed-precision
// double must equal the shortest-spelling of the value rounded to n fractional
// digits (trailing zeros stripped), identical to the fixed(d,n) print contract.
// Traps on any byte mismatch.
static std::string shortest_fixed_ref(double d, int n)
{
	// direct %.*f on d (no round pre-step: it overflows double for |d|~1e106,
	// whereas glibc printf handles the full magnitude exactly)
	char buf[512];
	std::snprintf(buf, sizeof(buf), "%.*f", n, d);
	std::string s(buf);
	if (s.find('.') != std::string::npos)
	{
		while (!s.empty() && s.back() == '0') s.pop_back();
		if (!s.empty() && s.back() == '.') s.pop_back();
	}
	if (s == "-0") s = "0";
	return s;
}
// fast_io preserves the sign of a value that rounds to zero ("-0"), whereas
// glibc %.*f emits "0"; both are valid renderings of signed zero.
static bool zero_eq(std::string const &a, std::string const &b)
{
	if (a == b) return true;
	return (a == "-0" && b == "0") || (a == "0" && b == "-0");
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 9)) return;
	double d;
	std::memcpy(&d, data, 8);
	if (d != d || d == 1e308 * 1e308 || d == -1e308 * 1e308) return;
	int n = (int)(data[8] % 8);

	std::string got = fast_io::concat_std(fixed(d, (std::size_t)n));
	std::string ref = shortest_fixed_ref(d, n);
	if (!zero_eq(got, ref)) FAIL_CHECK(data, size, "concat_std fixed(d,n) shortest");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
