#include <cstdint>
#include <cstring>
#include <string>
#include <fast_io.h>
#include "verify.h"
// DIFFERENTIAL: fast_io print of integer args into a basic_obuffer_view<char>
// vs an independent reference (std::to_string for decimal; manual hex/oct/bin
// for bases). Traps on any byte-level mismatch in the rendered text.
static std::string dec_ref(int64_t v) { return std::to_string(v); }
static std::string hex_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v)
	{
		int d = v & 0xf;
		s.insert(s.begin(), static_cast<char>(d < 10 ? '0' + d : 'a' + d - 10));
		v >>= 4;
	}
	return s;
}
static std::string oct_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v) { s.insert(s.begin(), static_cast<char>('0' + (v & 7))); v >>= 3; }
	return s;
}
static std::string bin_ref(uint64_t v)
{
	std::string s;
	if (v == 0) return "0";
	while (v) { s.insert(s.begin(), static_cast<char>('0' + (v & 1))); v >>= 1; }
	return s;
}

static void check_print(fast_io::basic_obuffer_view<char> const &out, std::string const &ref,
						unsigned char const *d, size_t sz)
{
	// read what was written into the view
	std::string got(reinterpret_cast<char const *>(out.begin()),
					static_cast<size_t>(out.end() - out.begin()));
	if (got != ref) FAIL_CHECK(d, sz, "print text mismatch");
}

static void run(unsigned char const *data, size_t size)
{
	using namespace fast_io::io;
	using namespace fast_io::mnp;
	char buf[512];
	fast_io::basic_obuffer_view<char> out(buf, buf + 512);

	if (!guard(data, size, 4)) return;
	int64_t a = static_cast<int64_t>(data[0]);
	uint64_t b = static_cast<uint64_t>(data[1]);
	int32_t c = static_cast<int32_t>(data[2]);
	uint32_t d = static_cast<uint32_t>(data[3]);

	// decimal
	print(out, a);
	check_print(out, dec_ref(a), data, size);
	// unsigned decimal (fresh view: print appends to the cursor)
	out.clear();
	print(out, b);
	check_print(out, std::to_string(b), data, size);
	// hex (lowercase, no prefix)
	out.clear();
	print(out, hex(b));
	check_print(out, hex_ref(b), data, size);
	// octal
	out.clear();
	print(out, oct(d));
	check_print(out, oct_ref(d), data, size);
	// binary
	out.clear();
	print(out, bin(d));
	check_print(out, bin_ref(d), data, size);
	// negative decimal
	out.clear();
	print(out, -c);
	check_print(out, dec_ref(static_cast<int64_t>(-c)), data, size);
}
extern "C" int LLVMFuzzerTestOneInput(unsigned char const *data, size_t size)
{
	try { run(data, size); } catch (...) {}
	return 0;
}
