#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io hexfloat printing (chars_format::hexfloat / hexfloat0x)
// vs a byte-identical reference built from the same 64-bit pattern. fast_io's
// hexfloat is the IEEE-754 binary->hex shortest form: "1.<frac>p<exp>" with the
// trailing zero hex digits stripped (and the "." dropped when no fractional
// digits remain); +0.0/-0.0 render as "0p+0" / "-0p+0". Traps on any byte
// mismatch in the hexfloat or hexfloat0x output.
static std::string hexdigits(uint64_t v, int n)
{
	std::string s;
	for (int i = 0; i < n; ++i)
	{
		int d = (int)((v >> ((n - 1 - i) * 4)) & 0xf);
		s.push_back(static_cast<char>(d < 10 ? '0' + d : 'a' + d - 10));
	}
	return s;
}
static std::string hexfloat_ref(double d, bool with0x)
{
	uint64_t bits;
	std::memcpy(&bits, &d, 8);
	int sign = (int)((bits >> 63) & 1);
	std::string s;
	if (sign) s.push_back('-');
	if (with0x) s += "0x";
	uint64_t mant = bits & 0xfffffffffffffull;
	uint32_t efield = (uint32_t)((bits >> 52) & 0x7ff);
	// +0.0 and -0.0 (sign-only bits: mantissa=0 and exponent field=0) both
	// render as "0p+0" (with a leading '-' for -0.0); the subnormal branch
	// must NOT fire for these.
	if (efield == 0 && mant == 0)
	{
		s += "0p+0";
		return s;
	}
	std::string frac = hexdigits(mant, 13);
	while (!frac.empty() && frac.back() == '0') frac.pop_back();
	if (efield == 0)
	{
		// subnormal: "0.<13 hex digits with trailing zeros stripped>p-1022".
		// Leading zeros are significant (the low bit sits at the 13th place),
		// so we keep the full 13-digit field but strip only trailing zeros,
		// matching fast_io (e.g. 0x8 -> "0.0000000000008p-1022",
		// 0x10 -> "0.000000000001p-1022").
		std::string sf = hexdigits(mant, 13);
		while (!sf.empty() && sf.back() == '0') sf.pop_back();
		if (sf.empty()) sf = "0"; // never empty for a nonzero subnormal
		s += "0." + sf;
		s.push_back('p');
		s += "-1022";
		return s;
	}
	if (frac.empty()) s += "1";
	else s += "1." + frac;
	int exp = (int)efield - 1023;
	s.push_back('p');
	s.push_back(exp >= 0 ? '+' : '-');
	s += std::to_string(exp >= 0 ? exp : -exp);
	return s;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	char buf[256];
	fast_io::basic_obuffer_view<char> out(buf, buf + 256);
	if (!guard(data, size, 8)) return;
	double d;
	std::memcpy(&d, data, 8);
	// NaN/Inf have no finite hex-float text in this path; skip them.
	if (d != d || d == 1e308 * 1e308 || d == -1e308 * 1e308) return;

	print(out, hexfloat(d));
	std::string got1((char const *)out.begin(), out.size());
	out.clear();
	std::string ref1 = hexfloat_ref(d, false);
	if (got1 != ref1) FAIL_CHECK(data, size, "hexfloat vs ref");

	print(out, hexfloat0x(d));
	std::string got2((char const *)out.begin(), out.size());
	out.clear();
	std::string ref2 = hexfloat_ref(d, true);
	if (got2 != ref2) FAIL_CHECK(data, size, "hexfloat0x vs ref");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
