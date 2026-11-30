/** @file @brief Compares the public converting operations on identical segmented decimal fields. */
#include <fast_io_freestanding.h>
#include <string>
#include <string_view>
#include "window.h"
#include <array>
#include <charconv>
#include <cstdio>
#include <vector>
#include <cstdlib>
#if defined(__HERBCEPTIONS__)
#define SOURCE_THROWS throws
#else
#define SOURCE_THROWS
#endif
namespace
{
struct record
{
	std::array<char, 9> digits;
	unsigned value;
	unsigned split;
};

/** @brief Keeps both source fragments external to the conversion and the destination visible to verification. */
template <bool Inplace>
[[gnu::noinline]] void convert(std::vector<record> const &input, std::vector<unsigned> &output) SOURCE_THROWS
{
	for (std::size_t i{}; i != input.size(); ++i)
	{
		auto const &row{input[i]};
		auto p{row.digits.data()};
		fast_io::basic_io_scatter_t<char> first{p, row.split}, second{p + row.split, 9u - row.split};
		if constexpr (Inplace)
		{
			fast_io::inplace_to(output[i], first, second);
		}
		else
		{
			output[i] = fast_io::to<unsigned>(first, second);
		}
	}
}

/** @brief Checks each output against its original value after the hardware-counter window has closed. */
int run(int argc, char **argv) SOURCE_THROWS
{
	if (argc != 4)
	{
		return 2;
	}
	std::string_view op{argv[1]};
	if (op != "to" && op != "inplace")
	{
		return 2;
	}
	auto n{std::stoul(argv[2])}, passes{std::stoul(argv[3])};
	if (!n || n > 2000000 || !passes)
	{
		return 2;
	}
	std::vector<record> inputs(n);
	std::vector<unsigned> out(n);
	unsigned random{748291u};
	for (auto &row : inputs)
	{
		random = random * 1664525u + 1013904223u;
		row.value = 100000000u + random % 900000000u;
		row.split = 1u + ((random >> 16u) & 7u);
		auto result{std::to_chars(row.digits.data(), row.digits.data() + 9, row.value)};
		if (result.ec != std::errc{} || result.ptr != row.digits.data() + 9)
		{
			std::abort();
		}
	}
	auto execute = [&]() SOURCE_THROWS {
		if (op == "to")
		{
			convert<false>(inputs, out);
		}
		else
		{
			convert<true>(inputs, out);
		}
		asm volatile("" : : "g"(out.data()) : "memory");
	};
	execute();
	measured_window w{};
	w.begin();
	for (unsigned i{}; i != passes; ++i)
	{
		execute();
	}
	auto ns{w.finish()};
	for (std::size_t i{}; i != n; ++i)
	{
		if (inputs[i].value != out[i])
		{
			std::abort();
		}
	}
	std::printf("%llu,%llu\n", static_cast<unsigned long long>(n * passes), static_cast<unsigned long long>(ns));
	return 0;
}
} // namespace
/** @brief Returns a failing status for a conversion error outside the valid-input benchmark. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return run(argc, argv);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	return run(argc, argv);
#endif
}
