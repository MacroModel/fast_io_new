#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io print/scan of SIGNED integers of every width
// (int8/16/32/64) vs std::to_string / std::strtoll. Exercises the signed
// decimal writer incl. INT_MIN edge (INT8_MIN=-128, INT64_MIN) and the
// signed-scan path. Traps on any byte/value mismatch.
static std::string dec_ref(int64_t v) { return std::to_string(v); }
static void check_print(fast_io::basic_obuffer_view<char> const &out,
						std::string const &ref, unsigned char const *d, size_t sz)
{
	std::string got(reinterpret_cast<char const *>(out.begin()),
					static_cast<size_t>(out.end() - out.begin()));
	if (got != ref) FAIL_CHECK(d, sz, "signed print mismatch");
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	if (!guard(data, size, 4)) return;
	int8_t a8 = static_cast<int8_t>(data[0]);
	int16_t a16 = static_cast<int16_t>(static_cast<uint16_t>(data[0] | (data[1] << 8)));
	int32_t a32 = static_cast<int32_t>(data[0] | (data[1] << 8) | (data[2] << 16) | (data[3] << 24));
	char buf[512];
	fast_io::basic_obuffer_view<char> out(buf, buf + 512);

	// print each width, compare to std::to_string of the widened value
	print(out, a8);
	check_print(out, dec_ref(static_cast<int64_t>(a8)), data, size);
	out.clear();
	print(out, a16);
	check_print(out, dec_ref(static_cast<int64_t>(a16)), data, size);
	out.clear();
	print(out, a32);
	check_print(out, dec_ref(static_cast<int64_t>(a32)), data, size);
	out.clear();

	// explicit INT_MIN edges: these are the hardest signed cases
	print(out, static_cast<int8_t>(-128));
	check_print(out, "-128", data, size);
	out.clear();
	print(out, static_cast<int16_t>(-32768));
	check_print(out, "-32768", data, size);
	out.clear();
	print(out, static_cast<int32_t>(-2147483648));
	check_print(out, "-2147483648", data, size);
	out.clear();
	print(out, static_cast<int64_t>(-9223372036854775807LL - 1));
	check_print(out, "-9223372036854775808", data, size);
	out.clear();

	// signed scan: parse a decimal token back, compare to std::strtoll
	size_t n = size < 24 ? size : 24;
	// build a signed-decimal token from the fuzzer bytes
	char tok[32];
	size_t m = 0;
	bool signed_tok = (data[0] & 1) != 0;
	if (signed_tok) { tok[m++] = '-'; }
	for (size_t i = 1; i < n && m < 28; ++i)
		tok[m++] = static_cast<char>('0' + (data[i] % 10));
	tok[m] = 0;
	int64_t ref = std::strtoll(tok, nullptr, 10);
	int64_t got64 = 0;
	auto rs = parse_by_scan(tok, tok + m, dec_get(got64));
	if (rs.code == fast_io::parse_code::ok)
	{
		if (got64 != ref) FAIL_CHECK(data, size, "signed scan vs strtoll");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
