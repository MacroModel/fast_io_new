/** @file @brief Verifies and times single-field scans of externally generated wide decimals. */
#include <fast_io.h>
#include <fast_io_device.h>

#include "../counter_window.h"

#include <bit>
#include <cfloat>
#include <charconv>
#include <climits>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <fstream>
#include <iterator>
#include <string>
#include <vector>

#if STUDY_BITS == 80
using target_type = long double;
static_assert(LDBL_MANT_DIG == 64 && LDBL_MAX_EXP == 16384 && sizeof(target_type) == 16);
#elif STUDY_BITS == 128
using target_type = __float128;
static_assert(sizeof(target_type) == 16 && fast_io::details::iec559_traits<target_type>::mbits == 112);
#else
#error "Define STUDY_BITS as 80 or 128"
#endif
static_assert(std::endian::native == std::endian::little);

struct result_bits
{
	std::uint64_t low, high;

	bool operator==(result_bits const &) const = default;
};
static_assert(sizeof(result_bits) == 16);

void require(bool success, char const *message)
{
	if (!success)
	{
		std::fprintf(stderr, "%s\n", message);
		std::exit(1);
	}
}

std::string file_contents(char const *path)
{
	std::ifstream file(path, std::ios::binary);
	require(static_cast<bool>(file), path);
	std::string data(std::istreambuf_iterator<char>{file}, {});
	require(!file.bad() && !data.empty(), path);
	return data;
}

std::uint64_t digest(std::string const &text)
{
	std::uint64_t hash{14695981039346656037ull};
	for (char byte : text)
	{
		hash = (hash ^ static_cast<unsigned char>(byte)) * 1099511628211ull;
	}
	return hash;
}

std::uint64_t now()
{
	::timespec time;
	require(::clock_gettime(CLOCK_MONOTONIC_RAW, &time) == 0, "read monotonic clock");
	return static_cast<std::uint64_t>(time.tv_sec) * 1000000000u +
		   static_cast<std::uint64_t>(time.tv_nsec);
}

void check_records(std::vector<target_type> const &output, std::string const &expected)
{
	require(output.size() * sizeof(result_bits) == expected.size(), "oracle record count");
	for (std::size_t index{}; index != output.size(); ++index)
	{
		result_bits actual{}, reference;
		constexpr auto value_bytes{STUDY_BITS / CHAR_BIT};
		std::memcpy(&actual, &output[index], value_bytes);
		std::memcpy(&reference, expected.data() + index * sizeof(reference), sizeof(reference));
		if (actual != reference)
		{
			std::fprintf(stderr, "record %zu: actual %016llx%016llx expected %016llx%016llx\n",
						 index, static_cast<unsigned long long>(actual.high),
						 static_cast<unsigned long long>(actual.low),
						 static_cast<unsigned long long>(reference.high),
						 static_cast<unsigned long long>(reference.low));
			std::exit(1);
		}
	}
}

extern "C" [[gnu::noinline]] char const *scan_records(
	char const *first, char const *last, target_type *out, std::size_t count)
{
	fast_io::ibuffer_view input{first, last};
	for (std::size_t index{}; index != count; ++index)
	{
		fast_io::io::scan(input, out[index]);
	}
	return input.curr_ptr;
}

int main(int argc, char **argv)
{
	require(argc == 4, "usage: wide-scan fixture.txt oracle.bin passes");
	unsigned passes{};
	std::string const argument{argv[3]};
	auto const number{std::from_chars(argument.data(), argument.data() + argument.size(), passes)};
	require(number.ec == std::errc{} && number.ptr == argument.data() + argument.size() && passes > 0,
			"invalid pass count");
	auto const text{file_contents(argv[1])};
	auto const expected{file_contents(argv[2])};
	require(text.size() > 2 && text.ends_with("\n@") && expected.size() % sizeof(result_bits) == 0,
			"invalid fixture");
	auto const count{expected.size() / sizeof(result_bits)};
	std::vector<target_type> output(count);
	std::vector<char const *> cursors(passes);
	auto const first{text.data()};
	auto const last{first + text.size()};
	auto const final_delimiter{last - 2};
	require(scan_records(first, last, output.data(), count) == final_delimiter, "warm-up cursor");
	check_records(output, expected);

	fast_io_bench::counter_window counter;
	counter.change("enable\n");
	auto const start{now()};
	for (auto &cursor : cursors)
	{
		cursor = scan_records(first, last, output.data(), count);
	}
	auto const elapsed{now() - start};
	counter.change("disable\n");

	for (auto cursor : cursors)
	{
		require(cursor == final_delimiter, "measured parse cursor");
	}
	check_records(output, expected);
	std::printf("verified,%zu,%u,%llu,%llu,%llu,%llu\n", count, passes,
				static_cast<unsigned long long>(start), static_cast<unsigned long long>(elapsed),
				static_cast<unsigned long long>(digest(text)),
				static_cast<unsigned long long>(digest(expected)));
}
