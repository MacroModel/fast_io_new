/** @file @brief Measures repeated single-field signed scans with runtime-selected decimal widths. */
#include <fast_io.h>
#include <fast_io_device.h>
#include "window.h"
#include <charconv>
#include <climits>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <string_view>
#include <vector>

namespace
{
#if defined(__HERBCEPTIONS__)
#define FAST_IO_SIGNED_SCAN_THROWS throws
#else
#define FAST_IO_SIGNED_SCAN_THROWS
#endif

/** @brief Scans one field per public call on the same input cursor, including every required refill. */
[[gnu::noinline]] void scan_all(auto &in, int *values, unsigned count) FAST_IO_SIGNED_SCAN_THROWS
{
	for (unsigned i{}; i != count; ++i)
	{
		fast_io::io::scan(in, values[i]);
	}
}

/** @brief Reads an exact unsigned command-line argument before constructing the corpus. */
unsigned number(std::string_view argument)
{
	unsigned value{};
	auto const end{argument.data() + argument.size()};
	auto const parsed{std::from_chars(argument.data(), end, value)};
	if (parsed.ec != std::errc{} || parsed.ptr != end)
	{
		std::abort();
	}
	return value;
}

/** @brief Generates the signed corpus, measures complete scans and verifies the results after timing. */
int run(int argc, char **argv) FAST_IO_SIGNED_SCAN_THROWS
{
	if (argc != 6)
	{
		return 2;
	}
	auto const shape{number(argv[2])}, count{number(argv[3])}, passes{number(argv[4])};
	std::string_view const endpoint{argv[1]};
	if ((endpoint != "view" && endpoint != "buffer") || shape > 13u || !count || count > 2000000u || !passes)
	{
		return 2;
	}
	static_assert(INT_MAX == 2147483647);
	std::vector<int> expected(count), observed(count);
	std::string data;
	std::uint32_t rng{0x396a73cu};
	for (unsigned i{}; i != count; ++i)
	{
		rng ^= rng << 13u;
		rng ^= rng >> 17u;
		rng ^= rng << 5u;
		unsigned const length{shape ? shape : 1u + rng % 10u};
		unsigned magnitude{rng % (INT_MAX + 1u)};
		if (length <= 10u)
		{
			unsigned lower{1};
			for (unsigned j{1}; j < length; ++j)
			{
				lower *= 10u;
			}
			if (length == 1u)
			{
				magnitude = rng % 10u;
			}
			else
			{
				unsigned const extent{length == 10u ? INT_MAX - lower + 1u : 9u * lower};
				magnitude = lower + rng % extent;
			}
		}
		if (shape == 12u)
		{
			magnitude = INT_MAX;
		}
		int const positive{static_cast<int>(magnitude)};
		expected[i] = (i & 1u) ? -positive : positive;
		char digits[12];
		auto const parsed{std::to_chars(digits, digits + sizeof(digits), expected[i])};
		if (parsed.ec != std::errc{})
		{
			std::abort();
		}
		data.append(digits, parsed.ptr);
		data += shape == 13u ? (i & 1u ? "\t  " : "\r\n") : "\n";
	}
	data += '@';
	if (endpoint == "buffer")
	{
		auto *file{std::fopen(argv[5], "wb")};
		if (!file || std::fwrite(data.data(), 1u, data.size(), file) != data.size() || std::fclose(file))
		{
			std::abort();
		}
	}
	measured_window window{};
	window.begin();
	for (unsigned pass{}; pass != passes; ++pass)
	{
		if (endpoint == "buffer")
		{
			fast_io::ibuf_file in{fast_io::mnp::os_c_str(argv[5])};
			scan_all(in, observed.data(), count);
		}
		else
		{
			fast_io::ibuffer_view in{data.data(), data.data() + data.size()};
			scan_all(in, observed.data(), count);
			if (in.curr_ptr == data.data() + data.size() || *in.curr_ptr > ' ')
			{
				std::abort();
			}
		}
	}
	auto const ns{window.finish()};
	if (expected != observed)
	{
		std::abort();
	}
	std::uint64_t hash{14695981039346656037ull};
	for (unsigned char c : data)
	{
		hash = (hash ^ c) * 1099511628211ull;
	}
	std::printf("verified,%u,%u,%llu,%llu,%llu,%llu\n", count, passes,
				static_cast<unsigned long long>(window.start), static_cast<unsigned long long>(ns),
				static_cast<unsigned long long>(hash), static_cast<unsigned long long>(observed.back()));
	return 0;
}
} // namespace

/** @brief Accepts endpoint, distribution, fields, passes and the scratch file path. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return run(argc, argv);
	}
	catch throws (std::error error)
	{
		std::fprintf(stderr, "scan error %zu\n", error.code());
		return 1;
	}
#else
	return run(argc, argv);
#endif
}
#undef FAST_IO_SIGNED_SCAN_THROWS
