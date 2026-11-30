/** @file @brief Measures construction and consumption of checked small or allocating std::string results. */
#include <string>
#include <fast_io.h>
#include "window.h"
#include <charconv>
#include <cstdio>
#include <vector>
#include <cstring>
#include <string_view>

namespace
{
struct row
{
	unsigned n;
	char data[48];
};
/** @brief Materializes the owning string and copies its entire payload for later verification. */
template <bool Long>
[[gnu::noinline]] void spell(std::vector<row> &rows)
{
	for (auto &r : rows)
	{
		auto s = [&] {
			if constexpr (Long)
			{
				return fast_io::concat_std("record[", r.n, "] bytes transferred");
			}
			else
			{
				return fast_io::concat_std("v=", r.n);
			}
		}();
		auto const len{s.size()};
		if (len >= sizeof(r.data))
		{
			std::abort();
		}
		std::memcpy(r.data, s.data(), len);
		r.data[len] = '\0';
	}
}
} // namespace
/** @brief Verifies every returned string using an independent decimal conversion outside the timed window. */
int main(int argc, char **argv)
{
	if (argc != 4)
	{
		return 2;
	}
	std::string_view mode{argv[1]};
	if (mode != "short" && mode != "long")
	{
		return 2;
	}
	bool wide{mode == "long"};
	auto n{std::stoul(argv[2])}, passes{std::stoul(argv[3])};
	if (!n || !passes || n > 2000000)
	{
		return 2;
	}
	std::vector<row> rows(n);
	unsigned random{748291u};
	for (auto &r : rows)
	{
		random = random * 1664525u + 1013904223u;
		r.n = 100000u + random % 900000u;
	}
	auto once = [&] {
		if (wide)
		{
			spell<true>(rows);
		}
		else
		{
			spell<false>(rows);
		}
		asm volatile("" : : "g"(rows.data()) : "memory");
	};
	once();
	measured_window w{};
	w.begin();
	for (unsigned i{}; i != passes; ++i)
	{
		once();
	}
	auto ns{w.finish()};
	for (auto const &r : rows)
	{
		char text[10];
		auto last{std::to_chars(text, text + 10, r.n)};
		if (last.ec != std::errc{})
		{
			std::abort();
		}
		std::string expected = wide ? "record[" : "v=";
		expected.append(text, last.ptr);
		if (wide)
		{
			expected += "] bytes transferred";
		}
		if (expected != r.data)
		{
			std::abort();
		}
	}
	std::printf("%llu,%llu\n", static_cast<unsigned long long>(n * passes), static_cast<unsigned long long>(ns));
}
