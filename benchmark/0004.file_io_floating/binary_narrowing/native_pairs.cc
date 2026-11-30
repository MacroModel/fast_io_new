// Hardware-cycle probe over the same ordered type inventory as the reference tests.
#include "counter_window.h"
#include "matrix.h"

#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <random>
#include <string_view>

int main(int argc, char **argv)
{
	using namespace cast_matrix;
	if (argc == 2 && std::string_view{argv[1]} == "inventory")
	{
		inventory(supported_types{});
		return 0;
	}
	if (argc != 5 || std::string_view{argv[3]} != "cast")
	{
		return 2;
	}
	unsigned long const source{std::strtoul(argv[1], nullptr, 10)};
	unsigned long const destination{std::strtoul(argv[2], nullptr, 10)};
	unsigned long const repeats{std::strtoul(argv[4], nullptr, 10)};
	if (source >= dispatch.size() || destination >= dispatch.size() || !dispatch[source][destination] || !repeats)
	{
		return 2;
	}
	constexpr auto binary64_index{[]<typename... E>(types<E...>) consteval {
		constexpr std::array matches{std::is_same_v<typename E::type, double>...};
		return static_cast<std::size_t>(std::find(matches.begin(), matches.end(), true) - matches.begin());
	}(supported_types{})};
	static_assert(binary64_index < dispatch.size());
	// The prep cast stays outside the window. Positive inputs in [0, 63]
	// have a defined conversion to every integral destination in this inventory.
	std::array<words, 256> operands;
	std::mt19937_64 random{79331};
	for (auto &operand : operands)
	{
		double const value{static_cast<double>(random() % 16129u) / 256.0};
		operand = dispatch[binary64_index][source]({std::bit_cast<std::uint64_t>(value), 0});
	}
	auto const convert{dispatch[source][destination]};
	fast_io_bench::counter_window window;
	std::uint64_t hash{14695981039346656037ULL};
	auto const start{std::chrono::steady_clock::now()};
	window.change("enable\n");
	for (unsigned long n{}; n < repeats; ++n)
	{
		for (auto value : operands)
		{
			auto const result{convert(value)};
			hash = (hash ^ result.low ^ std::rotl(result.high, 17)) * 1099511628211ULL;
		}
	}
	window.change("disable\n");
	auto const ns{std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - start).count()};
	std::printf("%lu,%lld,%llu\n", static_cast<unsigned long>(operands.size()) * repeats,
				static_cast<long long>(ns), static_cast<unsigned long long>(hash));
}
