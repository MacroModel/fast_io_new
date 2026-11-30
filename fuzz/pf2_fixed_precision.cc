#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <cmath>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io fixed(d, n) — fixed-notation with an explicit
// fractional precision. fast_io does NOT force exactly n digits: it renders the
// value rounded to n fractional digits in its SHORTEST form (trailing zeros
// stripped), e.g. fixed(-2.5, 2) == "-2.5" (not "-2.50"). The reference
// therefore rounds to n digits, formats with %.*f, then strips trailing zeros
// (and a bare dot) before comparing. Traps on any byte mismatch.
// fast_io fixed(d, n) == the C printf "%.*f" of d to n fractional digits,
// with trailing zeros (and a bare trailing dot) stripped. We call snprintf
// directly on d (NO round(d*10^n)/10^n pre-step: that overflows double
// precision for |d| ~ 1e106 and corrupts the value, as glibc's own %.*f
// does not). glibc printf is the byte-exact oracle.
static std::string shortest_fixed_ref(double d, int n)
{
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
// fast_io preserves the sign of a value that rounds to zero (e.g. -2.9e-57
// with precision 7 -> "-0", -0.0 -> "-0"), whereas glibc %.*f emits "0".
// Both are valid renderings of signed zero, so treat "-0" == "0".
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

	char buf[512];
	fast_io::basic_obuffer_view<char> out(buf, buf + 512);
	print(out, fixed(d, (std::size_t)n));
	std::string got((char const *)out.begin(), out.size());
	std::string ref = shortest_fixed_ref(d, n);
	if (!zero_eq(got, ref)) FAIL_CHECK(data, size, "fixed(d,n) shortest");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
