/** @file @brief Measures decimal conversion into a caller-owned integer, with optional start subscriptions. */
#include "value.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>

namespace bench
{
constexpr unsigned untouched{std::numeric_limits<unsigned>::max()};
enum class reading : unsigned
{
	enter
};
struct destination
{
	unsigned *out;
};
struct destination_cursor
{
	unsigned value{};
	bool entered{}, saw_digit{};
};

constexpr auto async_scan_bind_define(fast_io::io_reserve_type_t<char, destination>, destination d) noexcept
{
	return d;
}

constexpr auto async_scan_cursor_type(fast_io::io_reserve_type_t<char, destination>) noexcept
{
	return fast_io::io_type<destination_cursor>;
}

constexpr auto async_scan_points_define(fast_io::io_reserve_type_t<char, destination>) noexcept
{
	return ax::ordered_start_points<reading, 1, ax::point_kind::argument>{};
}

/** @brief Publishes entry before reading any digits and validates privately until the final commit. */
constexpr ax::value_scan_step<char const *> async_scan_step_define(fast_io::io_reserve_type_t<char, destination>,
																   destination_cursor &s, destination const &, char const *p, char const *end) noexcept
{
	if (!s.entered)
	{
		s.entered = true;
		return {p, fast_io::parse_code::partial, ax::value_checkpoint::start(reading::enter)};
	}
	for (; p != end; ++p)
	{
		unsigned digit{static_cast<unsigned>(*p - '0')};
		if (digit > 9u)
		{
			return {p, fast_io::parse_code::invalid, {}};
		}
		if (s.value > (untouched - digit) / 10u)
		{
			return {p, fast_io::parse_code::overflow, {}};
		}
		s.value = 10u * s.value + digit;
		s.saw_digit = true;
	}
	return {p, fast_io::parse_code::partial, {}};
}

constexpr fast_io::parse_code async_scan_eof_define(fast_io::io_reserve_type_t<char, destination>,
													destination_cursor &s, destination const &) noexcept
{
	return s.saw_digit ? fast_io::parse_code::ok : fast_io::parse_code::end_of_file;
}

constexpr void async_scan_commit_define(fast_io::io_reserve_type_t<char, destination>, destination_cursor &s,
										destination const &d) noexcept
{
	*d.out = s.value;
}

template <bool Source, bool Target>
auto issue(unsigned &out, unsigned a, unsigned b)
{
	if constexpr (Source && Target)
	{
		return fast_io::inplace_to(::fast_io::mnp::async(destination{&out}), ::fast_io::mnp::async(digit{a}), b);
	}
	else if constexpr (Source)
	{
		return fast_io::inplace_to(out, ::fast_io::mnp::async(digit{a}), b);
	}
	else
	{
		return fast_io::inplace_to(::fast_io::mnp::async(destination{&out}), a, b);
	}
}

template <bool Source, bool Target, bool Watch>
ax::task<std::uint64_t> batch(unsigned records)
{
	std::uint64_t checksum{};
	unsigned seed{31337u};
	for (unsigned i{}; i != records; ++i)
	{
		seed = 1664525u * seed + 1013904223u;
		unsigned const a{1u + (seed >> 16u) % 9u}, b{seed % 10000u};
		unsigned out{untouched};
		if constexpr (Source || Target)
		{
			constexpr auto source{ax::argument_subpoint<1, 0>}, target{ax::argument_subpoint<0, 0>};
			auto op{issue<Source, Target>(out, a, b)};
			if constexpr (Source && Watch)
			{
				auto receipt{co_await op.template when_started<source>()};
				if (receipt.state(source) != ax::point_state::started || receipt.done() || out != untouched)
				{
					std::abort();
				}
			}
			if constexpr (Target && Watch)
			{
				auto receipt{co_await op.template when_started<target>()};
				if (receipt.state(target) != ax::point_state::started || receipt.done() || out != untouched)
				{
					std::abort();
				}
				if constexpr (Source)
				{
					if (receipt.state(source) != ax::point_state::started)
					{
						std::abort();
					}
				}
			}
			co_await op;
		}
		else
		{
			fast_io::inplace_to(out, a, b);
		}
		checksum += out;
	}
	co_return checksum;
}
} // namespace bench

int main(int argc, char **argv)
{
	if (argc != 3)
	{
		return 2;
	}
	unsigned n{static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10))};
	auto s{std::chrono::steady_clock::now()};
	using bench::batch;
	std::uint64_t sum{};
	if (!std::strcmp(argv[1], "plain"))
	{
		sum = batch<false, false, false>(n).get();
	}
	else if (!std::strcmp(argv[1], "source"))
	{
		sum = batch<true, false, false>(n).get();
	}
	else if (!std::strcmp(argv[1], "target"))
	{
		sum = batch<false, true, false>(n).get();
	}
	else if (!std::strcmp(argv[1], "both"))
	{
		sum = batch<true, true, false>(n).get();
	}
	else if (!std::strcmp(argv[1], "source-started"))
	{
		sum = batch<true, false, true>(n).get();
	}
	else if (!std::strcmp(argv[1], "target-started"))
	{
		sum = batch<false, true, true>(n).get();
	}
	else if (!std::strcmp(argv[1], "both-started"))
	{
		sum = batch<true, true, true>(n).get();
	}
	else
	{
		return 2;
	}
	auto ns{std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - s).count()};
	std::printf("%u,%llu,%lld\n", n, static_cast<unsigned long long>(sum), static_cast<long long>(ns));
}
