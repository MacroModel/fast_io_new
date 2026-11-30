/** @file @brief Compares Linux x86 binary80 and binary128 scientific output with the system formatters. */
#include <fast_io_format.h>
#include "window.h"
#include <array>
#include <bit>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string_view>
#include <type_traits>

extern "C" int quadmath_snprintf(char *, std::size_t, char const *, ...);

using u128 = __uint128_t;
static_assert(sizeof(long double) == 16 && __LDBL_MANT_DIG__ == 64 && sizeof(__float128) == 16);
static_assert(std::endian::native == std::endian::little);
constexpr unsigned count = 4096;
struct output_record
{
	char data[48];
	unsigned length;
};

/// @brief Writes twenty fractional digits into a caller-owned record and returns its length.
template <typename T>
[[gnu::noinline]] unsigned convert(char *destination, T value, bool use_library)
{
	if (use_library)
	{
		if constexpr (std::is_same_v<T, long double>)
		{
			return unsigned(std::snprintf(destination, 48, "%.20Le", value));
		}
		else
		{
			return unsigned(quadmath_snprintf(destination, 48, "%.20Qe", value));
		}
	}
	fast_io::obuffer_view out{destination, destination + 48};
	fast_io::fmt::print<"{:.20e}">(out, value);
	return unsigned(out.curr_ptr - destination);
}
/// @brief Verifies both implementations before timing and checks every output byte afterwards.
template <typename T>
int run(int distribution_index, bool use_library, unsigned passes)
{
	std::array<T, count> inputs;
	std::array<output_record, count> actual{}, reference{};
	std::uint64_t state = 10234120249ull;
	for (unsigned i = 0; i < count; ++i)
	{
		auto next = [&] {
			state ^= state << 13;
			state ^= state >> 7;
			state ^= state << 17;
			return state;
		};
		auto a = next(), b = next();
		auto sample = next();
		unsigned raw_exponent{};
		switch (distribution_index)
		{
		case 0:
			raw_exponent = 1 + unsigned(sample % 32766);
			break;
		case 1:
			raw_exponent = 16353 + unsigned(sample % 61);
			break;
		case 2:
			raw_exponent = 30 + unsigned(sample % 14000);
			break;
		default:
			raw_exponent = 17000 + unsigned(sample % 15000);
			break;
		}
		if constexpr (std::is_same_v<T, long double>)
		{
			unsigned char bytes[16]{};
			a |= 1ull << 63;
			auto const e{static_cast<std::uint16_t>(raw_exponent)};
			std::memcpy(bytes, &a, 8);
			std::memcpy(bytes + 8, &e, 2);
			inputs[i] = std::bit_cast<T>(bytes);
		}
		else
		{
			inputs[i] = std::bit_cast<T>((u128(raw_exponent) << 112) | (u128(a & 0xffffffffffffull) << 64) | b);
		}
		reference[i].length = convert(reference[i].data, inputs[i], true);
		actual[i].length = convert(actual[i].data, inputs[i], false);
		if (reference[i].length >= sizeof(output_record::data) || actual[i].length >= sizeof(output_record::data))
		{
			return 2;
		}
		if (actual[i].length != reference[i].length || std::memcmp(reference[i].data, actual[i].data, actual[i].length))
		{
			std::fprintf(stderr, "mismatch: fast=%.*s expected=%.*s\n", int(actual[i].length), actual[i].data, int(reference[i].length), reference[i].data);
			return 2;
		}
	}
	measured_window win;
	win.begin();
	for (unsigned k = 0; k < passes; k++)
	{
		for (unsigned i = 0; i < count; ++i)
		{
			actual[i].length = convert(actual[i].data, inputs[i], use_library);
		}
		// Keep all stored results observable at the end of each pass.
		asm volatile("" ::"g"(actual.data()) : "memory");
	}
	auto ns = win.finish();
	std::uint64_t hash{};
	for (unsigned i = 0; i < count; ++i)
	{
		if (actual[i].length != reference[i].length || std::memcmp(actual[i].data, reference[i].data, actual[i].length))
		{
			return 3;
		}
		for (unsigned j = 0; j < actual[i].length; ++j)
		{
			hash = (hash * 31u) ^ static_cast<unsigned char>(actual[i].data[j]);
		}
	}
	std::printf("%llu %llu %u %u\n", (unsigned long long)ns, (unsigned long long)hash, count, passes);
	return 0;
}
/// @brief Selects the format width, exponent distribution, implementation and number of full passes.
int main(int argc, char **argv)
{
	if (argc != 5)
	{
		return 1;
	}
	std::string_view width{argv[1]}, distribution{argv[2]}, library{argv[3]};
	if ((width != "80" && width != "128") || distribution.size() != 1 || distribution[0] < '0' || distribution[0] > '3' || (library != "0" && library != "1"))
	{
		return 1;
	}
	char *end{};
	auto passes = std::strtoul(argv[4], &end, 10);
	if (*end || !passes || passes > 1000000u)
	{
		return 1;
	}
	auto distribution_index = distribution[0] - '0';
	bool use_library = library == "1";
	return width == "80" ? run<long double>(distribution_index, use_library, static_cast<unsigned>(passes)) : run<__float128>(distribution_index, use_library, static_cast<unsigned>(passes));
}
