#include <bit>
#include <chrono>
#include <type_traits>
#include <vector>

#include <llvm/ADT/APFloat.h>
#include <llvm/ADT/SmallVector.h>
#include <llvm/Support/Error.h>

#include "counter_window.h"
#include "ofp8_oracle.h"

namespace
{
using namespace ofp8_test;
using llvm::APFloat;

template <typename Float>
llvm::fltSemantics const &semantics() noexcept
{
	if constexpr (std::is_same_v<Float, e4m3>)
	{
		return APFloat::Float8E4M3FN();
	}
	else
	{
		return APFloat::Float8E5M2();
	}
}

template <rounding Policy>
inline constexpr auto flags = [] {
	auto flags{fast_io::manipulators::floating_point_default_scalar_flags};
	flags.rounding = Policy;
	return flags;
}();

template <typename Float>
char *fast_print(char *output, Float value) noexcept
{
	auto const printable{print_alias_define(fast_io::io_alias, value)};
	return print_reserve_define(fast_io::io_reserve_type<char, std::remove_cv_t<decltype(printable)>>, output, printable);
}

template <typename Float, rounding Policy = rounding::nearest_to_even>
fast_io::parse_code fast_parse(std::string_view input, Float &value) noexcept
{
	using manipulator = fast_io::manipulators::scalar_manip_t<flags<Policy>, Float &>;
	constexpr auto tag{fast_io::io_reserve_type<char, manipulator>};
	using state_type = typename decltype(scan_context_type(tag))::type;
	state_type state{};
	manipulator dest{value};
	auto const result{scan_context_define(tag, state, input.data(), input.data() + input.size(), dest)};
	if (result.iter != input.data() + input.size())
	{
		fail("fast_io consumed prefix", input, value.bits, Policy);
	}
	return result.code == fast_io::parse_code::partial ? scan_context_eof_define(tag, state, dest) : result.code;
}

unsigned llvm_parse(llvm::fltSemantics const &format, std::string_view input, APFloat::roundingMode mode)
{
	APFloat value{format};
	auto result{value.convertFromString(llvm::StringRef(input.data(), input.size()), mode)};
	if (!result)
	{
		llvm::consumeError(result.takeError());
		fail("APFloat rejected decimal", input, 0);
	}
	return static_cast<unsigned>(value.bitcastToAPInt().getZExtValue());
}

template <typename Float, rounding Policy, APFloat::roundingMode Mode>
unsigned check_midpoints()
{
	constexpr auto last{ocp_layout<Float>::last_finite};
	unsigned tested{};
	for (auto const sign : {0u, 128u})
	{
		for (unsigned lower{}; lower <= last; ++lower)
		{
			auto const midpoint{(magnitude<Float>(lower) + magnitude<Float>(lower + 1u)) / 2u};
			for (int side{-1}; side <= 1; ++side)
			{
				auto text{perturb(decimal(midpoint), side)};
				if (sign)
				{
					text.insert(text.begin(), '-');
				}
				auto const expected{lower + static_cast<unsigned>(grows(Policy, sign != 0, lower % 2u, side))};
				Float value{};
				auto const raw{llvm_parse(semantics<Float>(), text, Mode)};
				auto const code{fast_parse<Float, Policy>(text, value)};
				if (expected > last)
				{
					// APFloat represents overflow in the encoding. The fast_io text API reports range.
					if ((raw & 127u) != last + 1u || code != fast_io::parse_code::overflow)
					{
						fail("overflow differential", text, raw, Policy);
					}
				}
				else if (!expected)
				{
					if (raw != sign || code != fast_io::parse_code::overflow)
					{
						fail("underflow differential", text, raw, Policy);
					}
				}
				else if (raw != (sign | expected) || code != fast_io::parse_code::ok || value.bits != raw)
				{
					fail("midpoint differential", text, raw, Policy);
				}
				++tested;
			}
		}
	}
	return tested;
}

template <typename Float>
unsigned verify()
{
	unsigned checked{};
	constexpr auto last{ocp_layout<Float>::last_finite};
	for (unsigned raw{}; raw != 256u; ++raw)
	{
		auto const fast{Float::from_bits(static_cast<std::uint_least8_t>(raw))};
		APFloat value{semantics<Float>(), llvm::APInt(8, raw)};
		auto const bits{std::bit_cast<std::uint32_t>(static_cast<float>(fast))};
		auto const numeric{bits & 0x7fffffffu};
		if (value.isNegative() != (raw >= 128u) || value.isNaN() != (numeric > 0x7f800000u) ||
			value.isInfinity() != (numeric == 0x7f800000u))
		{
			fail("APFloat classification", "", raw);
		}
		if ((raw & 127u) <= last)
		{
			bool loses{};
			if (value.convert(APFloat::IEEEsingle(), APFloat::rmNearestTiesToEven, &loses) != APFloat::opOK ||
				loses || value.bitcastToAPInt().getZExtValue() != bits)
			{
				fail("APFloat widening", "", raw);
			}
		}
		++checked;
	}
	checked += check_midpoints<Float, rounding::nearest_to_even, APFloat::rmNearestTiesToEven>();
	checked += check_midpoints<Float, rounding::nearest_away_from_zero, APFloat::rmNearestTiesToAway>();
	checked += check_midpoints<Float, rounding::toward_zero, APFloat::rmTowardZero>();
	checked += check_midpoints<Float, rounding::toward_plus_infinity, APFloat::rmTowardPositive>();
	checked += check_midpoints<Float, rounding::toward_minus_infinity, APFloat::rmTowardNegative>();
	return checked;
}

template <typename Float>
struct sample
{
	Float value;
	std::string decimal;
};

std::uint64_t written_bytes(char const *first, char const *last) noexcept
{
#if defined(__GNUC__) || defined(__clang__)
	// Make the complete output observable without computing a second conversion.
	__asm__ __volatile__("" : : "r"(first), "r"(last) : "memory");
#endif
	return static_cast<std::uint64_t>(last - first) + static_cast<unsigned char>(*first);
}

template <typename Float>
std::vector<sample<Float>> fixtures()
{
	std::vector<sample<Float>> result;
	for (unsigned raw{}; raw != 256u; ++raw)
	{
		if ((raw & 127u) > ocp_layout<Float>::last_finite)
		{
			continue;
		}
		auto const value{Float::from_bits(static_cast<std::uint_least8_t>(raw))};
		char storage[64]{};
		auto const end{fast_print(storage, value)};
		std::string decimal{storage, end};
		if (llvm_parse(semantics<Float>(), decimal, APFloat::rmNearestTiesToEven) != raw)
		{
			fail("fast_io formatting round trip through APFloat", decimal, raw);
		}
		llvm::SmallVector<char, 64> printed;
		APFloat(semantics<Float>(), llvm::APInt(8, raw)).toString(printed);
		auto const spelling{std::string_view(printed.data(), printed.size())};
		Float loaded{};
		if (fast_parse(spelling, loaded) != fast_io::parse_code::ok || loaded.bits != raw)
		{
			fail("APFloat formatting round trip through fast_io", spelling, raw);
		}
		result.push_back({value, decimal});
	}
	return result;
}

template <typename Float>
int run(std::string_view adapter, std::string_view operation, std::size_t repeats)
{
	auto const corpus{fixtures<Float>()};
	auto const &format{semantics<Float>()};
	auto const fast{adapter == "fast_io"};
	auto const print{operation == "print"};
	if ((!fast && adapter != "llvm") || (!print && operation != "parse") || !repeats)
	{
		return 2;
	}
	auto run_loop = [&](auto invoke) {
		std::uint64_t checksum{};
		fast_io_bench::counter_window counter;
		counter.change("enable\n");
		auto const begin{std::chrono::steady_clock::now()};
		for (std::size_t repeat{}; repeat != repeats; ++repeat)
		{
			for (auto const &item : corpus)
			{
				checksum += invoke(item);
			}
		}
		auto const end{std::chrono::steady_clock::now()};
		counter.change("disable\n");
		auto const elapsed{std::chrono::duration_cast<std::chrono::nanoseconds>(end - begin).count()};
		std::printf("%zu,%lld,%llu\n", repeats * corpus.size(), static_cast<long long>(elapsed),
					static_cast<unsigned long long>(checksum));
	};
	if (print && fast)
	{
		run_loop([](auto const &item) {
			char output[64];
			auto const end{fast_print(output, item.value)};
			return written_bytes(output, end);
		});
	}
	else if (print)
	{
		run_loop([&](auto const &item) {
			llvm::SmallVector<char, 64> output;
			APFloat(format, llvm::APInt(8, item.value.bits)).toString(output);
			return written_bytes(output.begin(), output.end());
		});
	}
	else if (fast)
	{
		run_loop([](auto const &item) {
			Float value{};
			if (fast_parse(item.decimal, value) != fast_io::parse_code::ok)
			{
				fail("benchmark parse", item.decimal, value.bits);
			}
			return value.bits;
		});
	}
	else
	{
		run_loop([&](auto const &item) {
			return llvm_parse(format, item.decimal, APFloat::rmNearestTiesToEven);
		});
	}
	return 0;
}

} // namespace

int main(int argc, char **argv)
{
	if (argc == 2 && std::string_view(argv[1]) == "verify")
	{
		auto const count{verify<e4m3>() + verify<e5m2>()};
		auto const spellings{fixtures<e4m3>().size() + fixtures<e5m2>().size()};
		std::printf("APFloat verified %u bit-pattern and rounding observations, %zu spellings per implementation\n",
					count, spellings);
		return 0;
	}
	if (argc == 5)
	{
		std::string_view const layout{argv[1]}, adapter{argv[2]}, operation{argv[3]};
		auto const repeats{static_cast<std::size_t>(std::strtoull(argv[4], nullptr, 10))};
		if (layout == "e4m3")
		{
			return run<e4m3>(adapter, operation, repeats);
		}
		if (layout == "e5m2")
		{
			return run<e5m2>(adapter, operation, repeats);
		}
	}
	std::fputs("usage: apfloat verify | e4m3|e5m2 fast_io|llvm print|parse repeats\n", stderr);
	return 2;
}
