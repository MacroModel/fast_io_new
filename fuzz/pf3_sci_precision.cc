#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <cmath>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io scientific(d, n) — scientific notation with an explicit
// precision. Like fixed(d,n), fast_io strips trailing fractional zeros:
// scientific(1e6, 6) == "1e+06" (not "1.000000e+06"). The reference formats
// with %.*e, strips trailing zeros from the fractional part (keeping the
// exponent), then compares. Traps on any byte mismatch.
static std::string shortest_sci_ref(double d, int n)
{
	char buf[512];
	std::snprintf(buf, sizeof(buf), "%.*e", n, d);
	std::string s(buf);
	std::size_t p = s.find('e');
	std::string frac = s.substr(0, p);
	std::string exp = s.substr(p);
	if (frac.find('.') != std::string::npos)
	{
		while (frac.size() > 2 && frac.back() == '0') frac.pop_back();
		if (!frac.empty() && frac.back() == '.') frac.pop_back();
	}
	return frac + exp;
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
	print(out, scientific(d, (std::size_t)n));
	std::string got((char const *)out.begin(), out.size());
	std::string ref = shortest_sci_ref(d, n);
	if (got != ref) FAIL_CHECK(data, size, "scientific(d,n) shortest");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
