#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io print of integer args into a WIDE view (char16_t) —
// verifies each output code unit equals the expected ASCII digit. Traps on any
// wrong code unit (catches transcode/width bugs in the print machinery).
static bool expect_ascii(char16_t c, char want)
{
	return c == static_cast<char16_t>(want) || c == 0; // 0 = padding/unused
}
static void check_digits(fast_io::basic_obuffer_view<char16_t> const &o,
						 std::string const &ref, unsigned char const *d, size_t sz)
{
	size_t n = o.size();
	if (n != ref.size()) FAIL_CHECK(d, sz, "wide int length");
	for (size_t i = 0; i < n; ++i)
		if (o.begin()[i] != static_cast<char16_t>(ref[i]))
			FAIL_CHECK(d, sz, "wide int digit");
}
static std::string dec_ref(int64_t v) { return std::to_string(v); }
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	char16_t wb[256];
	fast_io::basic_obuffer_view<char16_t> out(wb, wb + 256);
	if (!guard(data, size, 2)) return;
	int64_t a = static_cast<int64_t>(data[0]);
	uint64_t b = static_cast<uint64_t>(data[1]);

	print(out, a);
	check_digits(out, dec_ref(a), data, size);
	out.clear();
	print(out, b);
	check_digits(out, std::to_string(b), data, size);
	out.clear();
	print(out, -a);
	check_digits(out, dec_ref(-a), data, size);
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
