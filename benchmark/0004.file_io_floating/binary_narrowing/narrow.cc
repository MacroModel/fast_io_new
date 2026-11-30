#include <fast_io_binary.h>
#include <llvm/ADT/APFloat.h>
#include <array>
#include <bit>
#include <cfenv>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <string_view>
#include "counter_window.h"

namespace
{
using namespace fast_io;
enum class strategy
{
	fast,
	llvm,
	native
};
constexpr std::size_t batch_size{2048u};

template <unsigned width>
using raw_type = std::conditional_t<width == 32, std::uint32_t, binary128_words>;

template <unsigned width>
std::array<raw_type<width>, batch_size> inputs(bool boundary)
{
	std::mt19937_64 random{0x924971753007ULL + width};
	std::array<raw_type<width>, batch_size> data{};
	for (std::size_t i{}; i != data.size(); ++i)
	{
		constexpr unsigned bias{width == 32u ? 127u : 16383u};
		constexpr unsigned max_exponent{width == 32u ? 255u : 32767u};
		auto sign{random() & 1u};
		auto low{random()};
		auto high{random()};
		auto exponent{bias + static_cast<unsigned>(random() % 25u) - 12u};
		if (boundary)
		{
			constexpr int shifts[]{-27, -26, -25, -24, -23, -16, -15, -14, -13, -1, 0, 1, 14, 15, 16, 17};
			exponent = static_cast<unsigned>(static_cast<int>(bias) + shifts[i % 16u]);
			switch (i % 13u)
			{
			case 0:
				exponent = 0u;
				low = high = 0u;
				break;
			case 1:
				exponent = 0u;
				break;
			case 2:
				exponent = max_exponent;
				low = high = 0u;
				break;
			case 3:
				exponent = max_exponent;
				break;
			case 4:
				exponent = max_exponent - 1u;
				break;
			case 5:
				low = UINT64_MAX;
				high = UINT64_MAX;
				break;
			case 6:
				low = 0;
				high = 0;
				break;
			case 7:
				if constexpr (width == 32)
				{
					low = 0x1000u + i % 3u - 1u;
				}
				else
				{
					high = (UINT64_C(1) << 37u);
					low = i % 3u == 0u ? 0u : i % 3u == 1u ? 1u
														   : UINT64_MAX;
					if (low == UINT64_MAX)
					{
						--high;
					}
				}
				break;
			default:
				break;
			}
		}
		if constexpr (width == 32)
		{
			data[i] = static_cast<std::uint32_t>((sign << 31u) | (exponent << 23u) | (low & 0x7fffffu));
		}
		else
		{
			data[i] = {low, (sign << 63u) | (static_cast<std::uint64_t>(exponent) << 48u) | (high & 0xffffffffffffu)};
		}
	}
	return data;
}

extern "C" [[gnu::noinline]] std::uint16_t fast_single(std::uint32_t bits)
{
	auto value{software_float32::from_bits(bits)};
	return static_cast<software_float16>(value).to_bits();
}
extern "C" [[gnu::noinline]] std::uint16_t fast_quad(binary128_words bits)
{
	auto value{details::binary_interchange_from_words<software_float128>(bits)};
	return static_cast<software_float16>(value).to_bits();
}
extern "C" [[gnu::noinline]] std::uint16_t native_single(std::uint32_t bits)
{
	auto value{std::bit_cast<float>(bits)};
	return std::bit_cast<std::uint16_t>(static_cast<_Float16>(value));
}
extern "C" [[gnu::noinline]] std::uint16_t native_quad(binary128_words bits)
{
	auto value{std::bit_cast<__float128>(bits)};
	return std::bit_cast<std::uint16_t>(static_cast<_Float16>(value));
}
extern "C" [[gnu::noinline]] std::uint16_t llvm_single(std::uint32_t bits)
{
	llvm::APFloat value{llvm::APFloat::IEEEsingle(), llvm::APInt(32u, bits)};
	bool loses_info{};
	value.convert(llvm::APFloat::IEEEhalf(), llvm::APFloat::rmNearestTiesToEven, &loses_info);
	return static_cast<std::uint16_t>(value.bitcastToAPInt().getZExtValue());
}
extern "C" [[gnu::noinline]] std::uint16_t llvm_quad(binary128_words bits)
{
	std::uint64_t words[]{bits.low, bits.high};
	llvm::APFloat value{llvm::APFloat::IEEEquad(), llvm::APInt(128u, llvm::ArrayRef(words))};
	bool loses_info{};
	value.convert(llvm::APFloat::IEEEhalf(), llvm::APFloat::rmNearestTiesToEven, &loses_info);
	return static_cast<std::uint16_t>(value.bitcastToAPInt().getZExtValue());
}

template <unsigned width, strategy implementation>
std::uint16_t narrow(raw_type<width> bits)
{
	if constexpr (width == 32)
	{
		if constexpr (implementation == strategy::fast)
		{
			return fast_single(bits);
		}
		if constexpr (implementation == strategy::llvm)
		{
			return llvm_single(bits);
		}
		if constexpr (implementation == strategy::native)
		{
			return native_single(bits);
		}
	}
	else
	{
		if constexpr (implementation == strategy::fast)
		{
			return fast_quad(bits);
		}
		if constexpr (implementation == strategy::llvm)
		{
			return llvm_quad(bits);
		}
		if constexpr (implementation == strategy::native)
		{
			return native_quad(bits);
		}
	}
}

template <unsigned width, strategy implementation>
int measure(bool boundary, unsigned repeats)
{
	auto data{inputs<width>(boundary)};
	for (std::size_t i{}; i != data.size(); ++i)
	{
		auto const reference{narrow<width, strategy::llvm>(data[i])};
		auto const observed{narrow<width, implementation>(data[i])};
		if (observed != reference)
		{
			std::fprintf(stderr, "width=%u implementation=%u boundary=%d input %zu produced %04x vs %04x\n",
						 width, static_cast<unsigned>(implementation), boundary, i, observed, reference);
			return 1;
		}
	}
	std::uint64_t hash{0xcbf29ce484222325ULL};
	auto const start{std::chrono::steady_clock::now()};
	{
		fast_io_bench::counter_window counters;
		counters.change("enable\n");
		for (unsigned i{}; i != repeats; ++i)
		{
			for (auto const bits : data)
			{
				hash = (hash ^ narrow<width, implementation>(bits)) * 0x100000001b3ULL;
			}
		}
		counters.change("disable\n");
	}
	auto const nanos{std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - start).count()};
	std::printf("%zu,%lld,%llu\n", repeats * data.size(), static_cast<long long>(nanos),
				static_cast<unsigned long long>(hash));
	return 0;
}

template <unsigned width>
int run(bool boundary, std::string_view implementation, unsigned repeats)
{
	if (implementation == "fast")
	{
		return measure<width, strategy::fast>(boundary, repeats);
	}
	if (implementation == "llvm")
	{
		return measure<width, strategy::llvm>(boundary, repeats);
	}
	if (implementation == "native")
	{
		return measure<width, strategy::native>(boundary, repeats);
	}
	return 2;
}
} // namespace

int main(int argc, char **argv)
{
	if (argc != 5 || std::fesetround(FE_TONEAREST) != 0)
	{
		return 2;
	}
	std::string_view width{argv[1]};
	std::string_view workload{argv[2]};
	std::string_view implementation{argv[3]};
	auto const repeats{static_cast<unsigned>(std::strtoul(argv[4], nullptr, 10))};
	if ((workload != "finite" && workload != "boundary") || repeats == 0u)
	{
		return 2;
	}
	if (width == "32")
	{
		return run<32>(workload == "boundary", implementation, repeats);
	}
	if (width == "128")
	{
		return run<128>(workload == "boundary", implementation, repeats);
	}
	return 2;
}
