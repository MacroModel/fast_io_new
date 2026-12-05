#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: wide-domain concat (wconcat_std/u16/u32/u8concat_std) — verify
// the wide string result matches a reference built by appending the same
// decimal components. Uses a robust per-code-unit build (no uninitialized
// buffers) so the oracle itself is trustworthy.
template <typename WStr>
static WStr build_ws(long long v)
{
	std::string narrow = std::to_string(v);
	WStr out;
	out.reserve(narrow.size());
	for (char c : narrow) out.push_back(static_cast<typename WStr::value_type>(c));
	return out;
}
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io;
	if (!guard(data, size, 2)) return;
	int32_t a = static_cast<int32_t>(data[0]);
	uint64_t b = static_cast<uint64_t>(data[1]);

	{
		std::wstring wref = build_ws<std::wstring>(a);
		wref += L' ';
		wref += build_ws<std::wstring>(static_cast<long long>(b));
		std::wstring wgot = wconcat_std(a, L" ", b);
		if (wgot != wref) FAIL_CHECK(data, size, "wconcat");
	}
	{
		std::u16string s16ref = build_ws<std::u16string>(a);
		s16ref += u' ';
		s16ref += build_ws<std::u16string>(static_cast<long long>(b));
		std::u16string s16got = u16concat_std(a, u" ", b);
		if (s16got != s16ref) FAIL_CHECK(data, size, "u16concat");
	}
	{
		std::u32string s32ref = build_ws<std::u32string>(a);
		s32ref += U' ';
		s32ref += build_ws<std::u32string>(static_cast<long long>(b));
		std::u32string s32got = u32concat_std(a, U" ", b);
		if (s32got != s32ref) FAIL_CHECK(data, size, "u32concat");
	}
	{
		std::u8string s8ref = build_ws<std::u8string>(a);
		s8ref += u8' ';
		s8ref += build_ws<std::u8string>(static_cast<long long>(b));
		std::u8string s8got = u8concat_std(a, u8" ", b);
		if (s8got != s8ref) FAIL_CHECK(data, size, "u8concat");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
