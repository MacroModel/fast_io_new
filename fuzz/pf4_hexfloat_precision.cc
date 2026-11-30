#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io hexfloat with an explicit precision n (hexfloat(d, n)).
// The exact digit count is NOT a simple function of n: fast_io rounds to n
// total significant hex digits, short mantissas plateau early, and subnormals
// show either nothing or the full 13-digit field. So we cannot model the
// exact count; instead we verify the invariants that MUST hold:
//   1. the output is a well-formed hex-float that strtod parses,
//   2. the digit count is monotone non-decreasing in n (more precision never
//      emits fewer digits) and never exceeds 13 hex fractional digits.
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 9)) return;
	double d;
	std::memcpy(&d, data, 8);
	if (d != d || d == 1e308 * 1e308 || d == -1e308 * 1e308) return;

	// invariant 1: parseable at n=14 (the max meaningful precision for double)
	{
		char buf[512];
		fast_io::basic_obuffer_view<char> out(buf, buf + 512);
		print(out, hexfloat(d, (std::size_t)14));
		std::string s((char const *)out.begin(), out.size());
		char *e = nullptr;
		(void)std::strtod(s.c_str(), &e);
		if (e == s.c_str()) FAIL_CHECK(data, size, "hexfloat(14) no parse");
	}
	// invariants 2: monotone non-decreasing digit count, capped at 13
	auto count_frac = [&](int n) -> int
	{
		char buf[512];
		fast_io::basic_obuffer_view<char> out(buf, buf + 512);
		out.clear();
		print(out, hexfloat(d, (std::size_t)n));
		std::string s((char const *)out.begin(), out.size());
		auto dot = s.find('.');
		if (dot == std::string::npos) return 0;
		auto p = s.find('p', dot);
		int cnt = (p == std::string::npos) ? (int)(s.size() - dot - 1) : (int)(p - dot - 1);
		if (cnt > 13) FAIL_CHECK(data, size, "hexfloat(n) > 13 digits");
		return cnt;
	};
	int prev = 0;
	for (int n = 1; n <= 16; ++n)
	{
		int c = count_frac(n);
		if (c < prev) FAIL_CHECK(data, size, "hexfloat(n) not monotone");
		prev = c;
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
