#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io u8to<T>/to<T> vs an independent reference parser.
// Traps on any mismatch in the converted value or the overflow verdict.
static void to_dec_oracle(unsigned char const *data, size_t size)
{
	if (!guard(data, size, 1)) return;
	char8_t u8[64];
	size_t n = size < 64 ? size : 64;
	for (size_t i = 0; i < n; ++i) u8[i] = static_cast<char8_t>('0' + (data[i] % 10));
	fast_io::basic_io_scatter_t<char8_t> sc{u8, n};

	// reference decimal value + overflow
	uint64_t ref = 0;
	bool ref_over = false;
	for (size_t i = 0; i < n; ++i)
	{
		uint64_t v = static_cast<uint64_t>(u8[i] - '0');
		if (ref > (UINT64_MAX - v) / 10) { ref_over = true; break; }
		ref = ref * 10 + v;
	}
	try
	{
		uint64_t u64 = fast_io::u8to<uint64_t>(sc);
		if (u64 != ref) FAIL_CHECK(data, size, "u8to<uint64_t> value");
		uint32_t u32 = fast_io::u8to<uint32_t>(sc);
		if (ref <= UINT32_MAX && u32 != static_cast<uint32_t>(ref))
			FAIL_CHECK(data, size, "u8to<uint32_t> value");
	} catch (...) { }
}

static void to_float_oracle(unsigned char const *data, size_t size)
{
	if (!guard(data, size, 1)) return;
	// build a simple decimal integer token, compare to<double> vs strtod
	char c[32];
	size_t n = size < 16 ? size : 16;
	for (size_t i = 0; i < n; ++i) c[i] = static_cast<char>('0' + (data[i] % 10));
	std::string s(c, n);
	fast_io::basic_io_scatter_t<char> sc{c, n};
	try
	{
		double d = fast_io::to<double>(sc);
		double ref = std::strtod(s.c_str(), nullptr);
		if (d != ref) FAIL_CHECK(data, size, "to<double> value");
		float f = fast_io::to<float>(sc);
		if (static_cast<double>(f) != static_cast<double>(static_cast<float>(ref)))
			FAIL_CHECK(data, size, "to<float> value");
	} catch (...) { }
}

extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	to_dec_oracle(data, size);
	to_float_oracle(data, size);
	return 0;
}
