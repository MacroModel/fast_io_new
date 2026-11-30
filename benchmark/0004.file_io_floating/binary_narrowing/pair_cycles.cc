// Finite, signed near-unit values for every software floating source/destination pair.
#include <fast_io_binary.h>
#include <fast_io_decimal.h>
#include <fast_io_fp8.h>
#include "counter_window.h"
#include <array>
#include <bit>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <string_view>
#include <tuple>

namespace
{
using namespace fast_io;
using types = std::tuple<float8_e4m3fn, float8_e5m2, software_float16, software_bfloat16, software_float32, software_float64,
						 software_float128, decimal32_bid, decimal32_dpd, decimal64_bid, decimal64_dpd, decimal128_bid, decimal128_dpd>;
constexpr std::array names{"e4m3fn", "e5m2", "binary16", "bfloat16", "binary32", "binary64", "binary128",
						   "decimal32_bid", "decimal32_dpd", "decimal64_bid", "decimal64_dpd", "decimal128_bid", "decimal128_dpd"};

template <typename Source, typename Dest>
int measure(unsigned repeats)
{
	std::array<Source, 256> data;
	std::mt19937_64 gen{0xea2026};
	for (auto &v : data)
	{
		auto bits{gen()};
		auto const raw{(bits & UINT64_C(0x800fffffffffffff)) | (UINT64_C(1023) << 52)};
		v = static_cast<Source>(std::bit_cast<double>(raw));
	}
	std::uint64_t hash{14695981039346656037ULL};
	fast_io_bench::counter_window window;
	auto start{std::chrono::steady_clock::now()};
	window.change("enable\n");
	for (unsigned n{}; n != repeats; ++n)
	{
		for (auto const &v : data)
		{
			auto const result{static_cast<Dest>(v)};
			auto const words{details::decimal_split_words(result.to_bits())};
			hash = (hash ^ words.low ^ std::rotl(words.high, 17)) * 1099511628211ULL;
		}
	}
	window.change("disable\n");
	auto ns{std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - start).count()};
	std::printf("%zu,%lld,%llu\n", data.size() * repeats, static_cast<long long>(ns), static_cast<unsigned long long>(hash));
	return 0;
}

template <std::size_t I, std::size_t... J>
int dest(std::string_view target, unsigned repeats, std::index_sequence<J...>)
{
	int result{2};
	static_cast<void>(((target == names[J] && (result = measure<std::tuple_element_t<I, types>, std::tuple_element_t<J, types>>(repeats), true)) || ...));
	return result;
}
template <std::size_t... I>
int source(std::string_view name, std::string_view target, unsigned repeats, std::index_sequence<I...> list)
{
	int result{2};
	static_cast<void>(((name == names[I] && (result = dest<I>(target, repeats, list), true)) || ...));
	return result;
}
} // namespace
int main(int argc, char **argv)
{
	if (argc != 5 || std::string_view(argv[3]) != "cast")
	{
		return 2;
	}
	return source(argv[1], argv[2], static_cast<unsigned>(std::strtoul(argv[4], nullptr, 10)), std::make_index_sequence<names.size()>{});
}
