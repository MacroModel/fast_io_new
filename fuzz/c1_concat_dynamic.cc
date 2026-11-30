#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io concat_std (dynamic-reserve concat, round-2 change in
// concat_general.h) vs a reference built by appending the same components to a
// std::string using std::to_string for numerics. Traps on any byte mismatch.
static std::string hex_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v) { int d = v & 15; s.insert(s.begin(), d < 10 ? '0' + d : 'a' + d - 10); v >>= 4; }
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

	// reference: append components to a std::string
	std::string ref;
	ref += std::to_string(a);
	ref += " ";
ref += std::to_string(b);
	ref += " ";
	ref += std::string(sv);

	std::string got = concat_std(a, " ", b, " ", sv);
	if (got != ref) FAIL_CHECK(data, size, "concat int+sv");

	// scatter component
	std::string ref2;
	ref2 += std::string(sv);
	ref2 += "|";
	ref2 += std::to_string(a);
	std::string got2 = concat_std(sc, "|", a);
	if (got2 != ref2) FAIL_CHECK(data, size, "concat scatter+int");

	// hex manip component
	std::string ref3;
	ref3 += hex_ref(b);
	ref3 += ",";
	ref3 += std::to_string(a);
	std::string got3 = concat_std(hex(b), ",", a);
	if (got3 != ref3) FAIL_CHECK(data, size, "concat hex+int");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
