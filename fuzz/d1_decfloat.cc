#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io to<double>/to<float> parse of decimal text vs strtod.
// Traps on any numeric mismatch, exercising decfloat.h.
static std::string float_token(unsigned char const *d, size_t n)
{
	std::string s(reinterpret_cast<char const *>(d), n);
	std::string tok;
	for (char c : s)
	{
		if ((c >= '0' && c <= '9') || c == '.' || c == '+' || c == '-' ||
			c == 'e' || c == 'E')
			tok.push_back(c);
		else
			break;
	}
	return tok;
}
static void run(unsigned char const *data, size_t size)
{
	if (!guard(data, size, 1)) return;
	size_t n = size < 64 ? size : 64;
	std::string tok = float_token(data, n);
	if (tok.empty()) return;
	char buf[96];
	size_t m = tok.size() < 95 ? tok.size() : 95;
	std::memcpy(buf, tok.data(), m);
	buf[m] = 0;
	fast_io::basic_io_scatter_t<char> sc{buf, m};

	// The float reference MUST be strtof (direct text->float rounding).
	// (float)strtod double-rounds (text->double->float) and is WRONG at
	// near-boundary tokens: it can land 1 ULP off from the correctly-rounded
	// direct float conversion. fast_io::to<float> matches strtof exactly.
	double ref = std::strtod(buf, nullptr);
	float refF = std::strtof(buf, nullptr);
	try
	{
		double d = fast_io::to<double>(sc);
		if (d != ref) FAIL_CHECK(data, size, "to<double> vs strtod");
		float f = fast_io::to<float>(sc);
		if (f != refF) FAIL_CHECK(data, size, "to<float> vs strtof");
	} catch (...) { }
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
