/** @file @brief Measures checked decimal conversions through public resident I/O and standard charconv. */
#include <fast_io.h>
#include "counter_window.h"
#include <algorithm>
#include <array>
#include <atomic>
#include <bit>
#include <charconv>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <string_view>
#include <vector>
#if defined(FAST_IO_BENCH_NUMERIC_REFERENCES)
#include <dragonbox/dragonbox_to_chars.h>
#include <fast_float/fast_float.h>
#endif

namespace
{
using clock_type = std::chrono::steady_clock;
using std::string_view;

/** @brief Preserves the fixture, sign of zero and exact binary64 result in release builds. */
template <typename T>
bool identical(T left, T right) noexcept
{
	if constexpr (std::is_same_v<T, double>)
	{
		return std::bit_cast<std::uint64_t>(left) == std::bit_cast<std::uint64_t>(right);
	}
	else
	{
		return left == right;
	}
}

/** @brief Keeps source spelling, destination bytes and parsed value disjoint across repetitions. */
template <typename T>
struct field
{
	T value{}, parsed{};
	std::array<char, 64> source{}, result{};
	unsigned length{}, written{};
};

/** @brief Generates reproducible short, signed, full-width, fractional or arbitrary finite values. */
template <typename T>
T next_value(std::mt19937_64 &rng, string_view corpus, std::size_t i)
{
	auto bits{rng()};
	if constexpr (std::is_same_v<T, double>)
	{
		if (corpus == "fraction")
		{
			return static_cast<double>(static_cast<int>(bits % 2000001) - 1000000) * 0.0625;
		}
		constexpr std::array edges{0., -0., std::numeric_limits<double>::denorm_min(), -std::numeric_limits<double>::denorm_min(),
								   std::numeric_limits<double>::min(), std::numeric_limits<double>::max()};
		if ((i & 63u) < edges.size())
		{
			return edges[i & 63u];
		}
		while (((bits >> 52u) & 2047u) == 2047u)
		{
			bits = rng();
		}
		return std::bit_cast<double>(bits);
	}
	else
	{
		if (corpus == "positive")
		{
			return static_cast<T>(bits % 999999u + 1u);
		}
		if (corpus == "signed-zero")
		{
			return (i & 7u) ? static_cast<T>(bits % 1999999u) - 999999 : 0;
		}
		if ((i & 127u) == 0)
		{
			return std::numeric_limits<T>::min();
		}
		if ((i & 127u) == 1)
		{
			return std::numeric_limits<T>::max();
		}
		return std::bit_cast<T>(bits);
	}
}

/** @brief Selects the shortest general decimal representation for floating-point controls. */
template <typename T>
auto convert(char *first, char *last, T value)
{
	if constexpr (std::is_same_v<T, double>)
	{
		return std::to_chars(first, last, value, std::chars_format::general);
	}
	else
	{
		return std::to_chars(first, last, value);
	}
}

enum class engine
{
	synchronous,
	asynchronous,
	standard,
	to,
	dragonbox,
	fast_float
};

/** @brief Formats or parses every field once with the selected public API. */
template <bool Print, engine E, typename T>
[[gnu::noinline]] void convert_fields(std::vector<field<T>> &fields)
{
	for (auto &item : fields)
	{
		if constexpr (Print)
		{
			auto *begin{item.result.data()}, *end{begin + item.result.size()};
#if defined(FAST_IO_BENCH_NUMERIC_REFERENCES)
			if constexpr (E == engine::dragonbox && std::is_same_v<T, double>)
			{
				item.written = static_cast<unsigned>(jkj::dragonbox::to_chars_n(item.value, begin) - begin);
			}
			else
#endif
				if constexpr (E == engine::standard)
			{
				auto res{convert(begin, end, item.value)};
				if (res.ec != std::errc{})
				{
					std::abort();
				}
				item.written = static_cast<unsigned>(res.ptr - begin);
			}
			else
			{
				fast_io::obuffer_view out{begin, end};
				if constexpr (E == engine::asynchronous)
				{
					fast_io::io::print(::fast_io::mnp::async(out), item.value).get();
				}
				else
				{
					fast_io::io::print(out, item.value);
				}
				item.written = static_cast<unsigned>(out.size());
			}
		}
		else
		{
			auto const *begin{item.source.data()}, *end{begin + item.length};
#if defined(FAST_IO_BENCH_NUMERIC_REFERENCES)
			if constexpr (E == engine::fast_float && std::is_same_v<T, double>)
			{
				auto res{fast_float::from_chars(begin, end, item.parsed)};
				if (res.ec != std::errc{} || res.ptr != end)
				{
					std::abort();
				}
			}
			else
#endif
				if constexpr (E == engine::standard)
			{
				auto res{std::from_chars(begin, end, item.parsed)};
				if (res.ec != std::errc{} || res.ptr != end)
				{
					std::abort();
				}
			}
			else if constexpr (E == engine::to)
			{
				item.parsed = fast_io::to<T>(fast_io::mnp::strvw(begin, end));
			}
			else
			{
				fast_io::ibuffer_view in{begin, begin + item.source.size()};
				if constexpr (E == engine::asynchronous)
				{
					fast_io::io::scan(::fast_io::mnp::async(in), item.parsed).get();
				}
				else
				{
					fast_io::io::scan(in, item.parsed);
				}
				if (in.curr_ptr != end)
				{
					std::abort();
				}
			}
		}
	}
}

/** @brief Checks every emitted spelling with a separate parser outside the timed region. */
template <bool Print, typename T>
void verify(std::vector<field<T>> const &fields, string_view corpus, string_view provider)
{
	for (auto const &item : fields)
	{
		T actual{item.parsed};
		if constexpr (Print)
		{
			auto *first{item.result.data()}, *last{first + item.written};
			auto res{std::from_chars(first, last, actual)};
			if (res.ec != std::errc{} || res.ptr != last)
			{
				std::abort();
			}
		}
		if (!identical(item.value, actual))
		{
			std::fprintf(stderr, "%.*s %.*s round-trip failure for %.*s\n", int(corpus.size()), corpus.data(),
						 int(provider.size()), provider.data(), int(item.length), item.source.data());
			std::abort();
		}
	}
}

/** @brief Builds identical input values and randomizes API order independently within each round. */
template <typename T>
void run(string_view corpus, unsigned rounds, unsigned passes, std::uint64_t seed, string_view only)
{
	std::mt19937_64 rng{seed};
	fast_io_bench::counter_window counters;
	std::vector<field<T>> fields(16384);
	for (std::size_t i{}; i != fields.size(); ++i)
	{
		auto &item{fields[i]};
		item.value = next_value<T>(rng, corpus, i);
		item.source.fill(' ');
		auto res{convert(item.source.data(), item.source.data() + item.source.size(), item.value)};
		if (res.ec != std::errc{})
		{
			std::abort();
		}
		item.length = static_cast<unsigned>(res.ptr - item.source.data());
	}
	using fn = void (*)(std::vector<field<T>> &);
	struct method
	{
		char const *name;
		bool print;
		fn invoke;
	};
	std::array methods{
		method{"sync", true, convert_fields<true, engine::synchronous, T>}, method{"async", true, convert_fields<true, engine::asynchronous, T>},
		method{"std", true, convert_fields<true, engine::standard, T>}, method{"sync", false, convert_fields<false, engine::synchronous, T>},
		method{"async", false, convert_fields<false, engine::asynchronous, T>}, method{"std", false, convert_fields<false, engine::standard, T>},
		method{"to", false, convert_fields<false, engine::to, T>}
#if defined(FAST_IO_BENCH_NUMERIC_REFERENCES)
		,
		method{"dragonbox", true, convert_fields<true, engine::dragonbox, T>},
		method{"fast_float", false, convert_fields<false, engine::fast_float, T>}
#endif
	};
	for (unsigned round{1}; round <= rounds; ++round)
	{
		std::shuffle(methods.begin(), methods.end(), rng);
		for (auto m : methods)
		{
			if constexpr (!std::is_same_v<T, double>)
			{
				if (string_view{m.name} == "dragonbox" || string_view{m.name} == "fast_float")
				{
					continue;
				}
			}
			if (!only.empty())
			{
				auto pos{only.find(':')};
				if (only.substr(0, pos) != m.name)
				{
					continue;
				}
				if (pos != string_view::npos && only.substr(pos + 1u) != (m.print ? "format" : "parse"))
				{
					continue;
				}
			}
			m.invoke(fields);
			counters.change("enable\n");
			auto before{clock_type::now()};
			for (unsigned p{}; p != passes; ++p)
			{
				m.invoke(fields);
				std::atomic_signal_fence(std::memory_order_seq_cst);
			}
			auto seconds{std::chrono::duration<double>(clock_type::now() - before).count()};
			counters.change("disable\n");
			if (m.print)
			{
				verify<true>(fields, corpus, m.name);
			}
			else
			{
				verify<false>(fields, corpus, m.name);
			}
			std::size_t bytes{};
			for (auto const &item : fields)
			{
				bytes += m.print ? item.written : item.length;
			}
			std::printf("%.*s,%s,%s,%u,%zu,%.9f,%zu\n", int(corpus.size()), corpus.data(), m.print ? "format" : "parse",
						m.name, round, fields.size() * passes, seconds, bytes * passes);
			std::fflush(stdout);
		}
	}
}
} // namespace

/** @brief Accepts a corpus, round count, passes per round, seed and optional provider filter. */
int main(int argc, char **argv)
{
	if (argc < 5 || argc > 6)
	{
		return 2;
	}
	string_view corpus{argv[1]}, only{argc == 6 ? argv[5] : ""};
	auto rounds{static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10))};
	auto passes{static_cast<unsigned>(std::strtoul(argv[3], nullptr, 10))};
	auto seed{std::strtoull(argv[4], nullptr, 10)};
	if (rounds == 0 || passes == 0)
	{
		return 2;
	}
	std::puts("corpus,operation,engine,round,values,seconds,spelling_bytes");
	if (corpus == "fraction" || corpus == "binary64")
	{
		run<double>(corpus, rounds, passes, seed, only);
	}
	else if (corpus == "positive" || corpus == "signed-zero" || corpus == "int64")
	{
		run<std::int64_t>(corpus, rounds, passes, seed, only);
	}
	else
	{
		return 2;
	}
}
