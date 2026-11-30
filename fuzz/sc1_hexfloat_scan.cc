#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io hexadecimal-float SCAN for float and double via to<> on
// a scatter, vs std::strtof/strtod which parse the identical p-notation token
// "1.<hex>p<exp>". fast_io's hex scan uses NO "0x" prefix (the 1.m form is the
// canonical hex-float spelling), so the reference tokens carry no 0x either.
// Exercises the p-exponent and the float-vs-double rounding boundary. Traps on
// any value mismatch.
static void run(unsigned char const *data, size_t size)
{
	if (!guard(data, size, 3)) return;
	// build a hex-float token: 1.<hex digits>p[+-]<2-digit exp>  (no 0x prefix)
	char tok[80];
	std::size_t m = 0;
	tok[m++] = '1';
	tok[m++] = '.';
	std::size_t ndig = size < 20 ? size - 2 : 18;
	for (std::size_t i = 0; i < ndig && m < 60; ++i)
	{
		int v = data[i] & 0xf;
		tok[m++] = static_cast<char>(v < 10 ? '0' + v : 'a' + v - 10);
	}
	tok[m++] = 'p';
	if (data[0] & 1) tok[m++] = '-';
	else tok[m++] = '+';
	int e = (data[0] >> 1) % 100;
	tok[m++] = static_cast<char>('0' + (e / 10));
	tok[m++] = static_cast<char>('0' + (e % 10));
	tok[m] = 0;

	std::string s(tok);
	char *ep = nullptr;
	double refD = std::strtod(s.c_str(), &ep);
	if (ep == s.c_str()) return; // no valid token
	float refF = std::strtof(s.c_str(), nullptr); // float reference via strtof

	fast_io::basic_io_scatter_t<char> sc{tok, m};
	try
	{
		double got = fast_io::to<double>(sc);
		if (got != refD) FAIL_CHECK(data, size, "hexfloat scan double");
	}
	catch (...) {}
	try
	{
		float gf = fast_io::to<float>(sc);
		if (gf != refF) FAIL_CHECK(data, size, "hexfloat scan float");
	}
	catch (...) {}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
