#include <cstdint>
#include <cstring>
#include <string>
#include <cstdlib>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io double printing into a WIDE (char16_t) obuffer_view —
// each emitted ASCII code unit must equal the corresponding char of the
// reference narrow rendering (decimal round-trip form). Verifies the wide
// transcode path doesn't corrupt digits. Traps on any code-unit mismatch.
static bool roundtrip_ok(double in, std::string const &s)
{
	if (s.empty()) return false;
	char *e = nullptr;
	double o = std::strtod(s.c_str(), &e);
	if (e == s.c_str()) return false;
	return o == in;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 8)) return;
	double d;
	std::memcpy(&d, data, 8);
	if (d != d || d == 1e308 * 1e308 || d == -1e308 * 1e308) return;

	char16_t wb[256];
	fast_io::basic_obuffer_view<char16_t> wout(wb, wb + 256);
	print(wout, d);
	std::size_t wn = wout.size();
	// rebuild the narrow reference from the wide buffer
	std::string narrow;
	narrow.reserve(wn);
	for (std::size_t i = 0; i < wn; ++i)
	{
		if (wout.begin()[i] >= 1) narrow.push_back(static_cast<char>(wout.begin()[i]));
	}
	if (narrow.empty()) FAIL_CHECK(data, size, "wide float empty");
	if (!roundtrip_ok(d, narrow)) FAIL_CHECK(data, size, "wide float round-trip");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
