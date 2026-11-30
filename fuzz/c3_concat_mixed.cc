#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: mixed-type concat (strings, string_view, scatter, scalars,
// manipulators in arbitrary order) vs a std::string reference. Traps on any
// byte mismatch, exercising the scatter/alias/fixed-reserve CPO combos.
static std::string hex_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v) { int d = v & 15; s.insert(s.begin(), d < 10 ? '0' + d : 'a' + d - 10); v >>= 4; }
	return s;
}
static std::string oct_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v) { s.insert(s.begin(), '0' + (v & 7)); v >>= 3; }
	return s;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 2)) return;
	int32_t a = static_cast<int32_t>(data[0]);
	uint64_t b = static_cast<uint64_t>(data[1]);
	size_t n = size < 64 ? size : 64;
	std::string_view sv{reinterpret_cast<char const *>(data), n};
	fast_io::basic_io_scatter_t<char> sc{reinterpret_cast<char const *>(data), n};
	std::string lit{"lit"};

	// order 1: sv + sc + a + b
	{
		std::string ref = std::string(sv) + std::string(sv) + std::to_string(a) + std::to_string(b);
		std::string got = concat_std(sv, sc, a, b);
		if (got != ref) FAIL_CHECK(data, size, "concat order1");
	}
	// order 2: a + sv + b + sc
	{
		std::string ref = std::to_string(a) + std::string(sv) + std::to_string(b) + std::string(sv);
		std::string got = concat_std(a, sv, b, sc);
		if (got != ref) FAIL_CHECK(data, size, "concat order2");
	}
	// manip components: hex(b) + "," + oct(a) + lit
	{
		std::string ref = hex_ref(b) + "," + oct_ref((uint64_t)a) + lit;
		std::string got = concat_std(hex(b), ",", oct((uint64_t)a), lit);
		if (got != ref) FAIL_CHECK(data, size, "concat manip");
	}
	// all-same scatter repeated
	{
		std::string ref = std::string(sv) + std::string(sv) + std::string(sv);
		std::string got = concat_std(sc, sc, sc);
		if (got != ref) FAIL_CHECK(data, size, "concat scatter x3");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
