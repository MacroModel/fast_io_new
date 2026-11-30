// Differential-verification oracles for fast_io libFuzzer.
// Each fuzzer compares fast_io's result against an independent reference
// (libc / std::string) and calls FAIL_CHECK (which traps) on any mismatch,
// so libFuzzer surfaces a correctness bug as a "deadly signal" crash that the
// orchestrator reports to fast_io_new_issue.txt.
#pragma once
#include <cstdint>
#include <cstring>
#include <cstdlib>
#include <cstdio>
#include <string>
#include <string_view>
#include <fast_io.h>

inline void FAIL_CHECK(unsigned char const *data, size_t size, const char *what)
{
	static int printed=0;
	if (printed<4){printed++;
	  char b[256]; size_t n=size<32?size:32;
	  fprintf(stderr,"\n[MISMATCH] %s  (input: ", what);
	  for(size_t i=0;i<n;i++) printf("%02x", data[i]);
	  fprintf(stderr," size=%zu)\n", size);
	  fflush(stderr);
	}
	__builtin_trap();
	(void)data; (void)size; (void)what;
}

// True when the fuzzer buffer holds at least `need` bytes (guards against
// OOB reads of fixed-width fields; libFuzzer's default min length is 0).
inline bool guard(unsigned char const *data, size_t size, size_t need)
{
	(void)data;
	return size >= need;
}

// --- numeric scan oracle: fast_io parse vs std::stoul/stod ---
inline void check_scan(uint64_t fi, bool fi_overflow, bool fi_found,
					   unsigned char const *d, size_t n, int base,
					   unsigned char const *w, size_t sz, const char *what)
{
	if (!fi_found) return; // nothing parsed: nothing to check
	std::string s(reinterpret_cast<char const *>(d), n);
	// trim to the leading numeric prefix (same rule fast_io uses: stop at first non-digit)
	std::string num;
	for (char ch : s)
	{
		bool ok = (ch >= '0' && ch <= '9') ||
				  (base == 16 && (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F'));
		if (!ok) break;
		num.push_back(ch);
	}
	if (num.empty()) return;
	bool ref_overflow = false;
	uint64_t ref = 0;
	for (char ch : num)
	{
		int v = (ch >= '0' && ch <= '9') ? ch - '0' : (ch | 32) - 'a' + 10;
		if (base == 16) { if (v >= 16) break; }
		if (ref > (UINT64_MAX - v) / base) { ref_overflow = true; break; }
		ref = ref * base + v;
	}
	if (fi_overflow)
	{
		// fast_io says overflow; reference must also overflow (unless base mismatch)
		if (!ref_overflow) FAIL_CHECK(w, sz, what);
		return;
	}
	if (ref != fi) FAIL_CHECK(w, sz, what);
}

// --- decimal-float oracle: fast_io to<double> vs strtod ---
inline void check_float(double fi, bool fi_overflow, bool fi_found,
						unsigned char const *d, size_t n,
						unsigned char const *w, size_t sz, const char *what)
{
	if (!fi_found) return;
	std::string s(reinterpret_cast<char const *>(d), n);
	// keep a leading float-looking token
	std::string tok;
	for (char ch : s)
	{
		bool ok = (ch >= '0' && ch <= '9') || ch == '.' || ch == '+' ||
				  ch == '-' || ch == 'e' || ch == 'E';
		if (!ok) break;
		tok.push_back(ch);
	}
	if (tok.empty()) return;
	char buf[128];
	size_t m = tok.size() < 127 ? tok.size() : 127;
	std::memcpy(buf, tok.data(), m);
	buf[m] = 0;
	double ref = std::strtod(buf, nullptr);
	if (fi_overflow != (ref != ref /*nan*/ && false)) { /* ignore */ }
	if (fi != ref) FAIL_CHECK(w, sz, what);
}
