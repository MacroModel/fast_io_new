#include <cstdint>
#include <cstring>
#include <string>
#include <string_view>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io print of text/scatter/char args into a narrow view —
// verify the output bytes equal the concatenated reference. Traps on mismatch.
static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	// 512 bytes: basic_obuffer_view is fixed-capacity with no error channel and
	// fast_terminate()s on overflow (documented capacity contract). The "mixed"
	// case writes n + 1 + n = up to 257 bytes (n<=128), so the buffer must hold
	// the worst case or print() will fast_terminate. 512 covers it.
	char buf[512];
	fast_io::basic_obuffer_view<char> out(buf, buf + 512);
	if (!guard(data, size, 1)) return;
	size_t n = size < 128 ? size : 128;
	std::memcpy(buf, data, n);
	std::string sv{reinterpret_cast<char const *>(data), n};
	fast_io::basic_io_scatter_t<char> sc{reinterpret_cast<char const *>(data), n};
	char ch = static_cast<char>(data[0]);

	// scatter only
	print(out, sc);
	{
		std::string got((char const *)out.begin(), out.size());
		if (got != sv) FAIL_CHECK(data, size, "scatter");
	}
	out.clear();
	// string_view only
	print(out, std::string_view(sv));
	{
		std::string got((char const *)out.begin(), out.size());
		if (got != sv) FAIL_CHECK(data, size, "string_view");
	}
	out.clear();
	// char via chvw
	print(out, chvw(ch));
	{
		std::string got((char const *)out.begin(), out.size());
		if (got != std::string(1, ch)) FAIL_CHECK(data, size, "chvw");
	}
	out.clear();
	// mixed: sv + char + sc
	print(out, std::string_view(sv), chvw(ch), sc);
	{
		std::string got((char const *)out.begin(), out.size());
		std::string ref = sv + std::string(1, ch) + sv;
		if (got != ref) FAIL_CHECK(data, size, "mixed text");
	}
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
