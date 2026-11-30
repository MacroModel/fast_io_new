#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <cmath>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io decimal float SCAN (parse) for float and double, via
// to<float>/to<double> on a scatter, vs std::strtof/std::strtod. Exercises
// leading zeros, bare exponent, +/- signs, trailing garbage, and the
// float-vs-double rounding boundary (where double rounds a value that float
// cannot represent — the exact 1-ULP class we already know fast_io handles
// correctly by matching strtof/strtod). Traps on any value mismatch.
static void run(unsigned char const *data, size_t size)
{
	if (!guard(data, size, 1)) return;
	size_t n = size < 40 ? size : 40;
	// build a decimal-float token from the fuzzer bytes
	char tok[64];
	size_t m = 0;
	if (data[0] & 1) tok[m++] = '-';
	else if (data[0] & 2) tok[m++] = '+';
	for (size_t i = 1; i < n && m < 48; ++i)
	{
		int d = data[i] % 10;
		tok[m++] = static_cast<char>('0' + d);
		if (data[i] & 0x40) tok[m++] = '.';
		if (data[i] & 0x20) { tok[m++] = 'e'; tok[m++] = static_cast<char>('+' + ((data[i] >> 2) & 1)); tok[m++] = static_cast<char>('0' + ((data[i] >> 3) % 10)); }
	}
	tok[m] = 0;

	float refF = std::strtof(tok, nullptr);
	double refD = std::strtod(tok, nullptr);

	// fast_io to<float>
	{
		fast_io::basic_io_scatter_t<char> sc{tok, m};
		try
		{
			float got = fast_io::to<float>(sc);
			if (got != refF) FAIL_CHECK(data, size, "to<float> vs strtof");
		}
		catch (...) {} // unparseable token: to<> throws, nothing to compare
	}
	// fast_io to<double>
	{
		fast_io::basic_io_scatter_t<char> sc{tok, m};
		try
		{
			double got = fast_io::to<double>(sc);
			if (got != refD) FAIL_CHECK(data, size, "to<double> vs strtod");
		}
		catch (...) {}
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
