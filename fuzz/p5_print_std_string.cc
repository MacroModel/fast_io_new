#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io dynamic-string construction via the supported
// concat_std(...) CPO (returns ::std::string by value) — verifies the rendered
// decimal text matches std::to_string. (print into a raw std::string lvalue is
// NOT a supported API and is intentionally not exercised here.)
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io;
	if (!guard(data, size, 4)) return;
	int64_t a = static_cast<int64_t>(data[0]);
	uint64_t b = static_cast<uint64_t>(data[1]);
	int32_t c = static_cast<int32_t>(data[2]);
	uint32_t d = static_cast<uint32_t>(data[3]);

	std::string s1 = concat_std(a);
	if (s1 != std::to_string(a)) FAIL_CHECK(data, size, "concat_std int64");
	std::string s2 = concat_std(b);
	if (s2 != std::to_string(b)) FAIL_CHECK(data, size, "concat_std uint64");
	std::string s3 = concat_std(c);
	if (s3 != std::to_string(c)) FAIL_CHECK(data, size, "concat_std int32");
	std::string s4 = concat_std(-c);
	if (s4 != std::to_string(-static_cast<int64_t>(c))) FAIL_CHECK(data, size, "concat_std neg");
	std::string s5 = concat_std(d);
	if (s5 != std::to_string(d)) FAIL_CHECK(data, size, "concat_std uint32");
	// mixed args, multi-value
	std::string s6 = concat_std(a, " ", b);
	std::string ref6 = std::to_string(a) + " " + std::to_string(b);
	if (s6 != ref6) FAIL_CHECK(data, size, "concat_std mixed");
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
