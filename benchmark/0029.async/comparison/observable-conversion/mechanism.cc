/** @file @brief Separates language await, lazy task, public observations and event-loop entry for the same conversion. */
#include "value.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace bench
{
using ticks = std::uint_least64_t;
enum class variant
{
	direct,
	ready,
	child,
	observed,
	started,
	yield,
	standalone,
	child_get
};

/** @brief Delivers a synchronously available value inside a real C++ coroutine. */
struct ready_result
{
	unsigned value;
	constexpr bool await_ready() const noexcept
	{
		return true;
	}
	constexpr void await_suspend(std::coroutine_handle<>) const noexcept
	{}
	constexpr unsigned await_resume() const noexcept
	{
		return value;
	}
};

/** @brief Uses a genuine lazy fast_io coroutine with no intermediate receipt. */
ax::task<unsigned> child(unsigned a, unsigned b)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	co_return fast_io::to<unsigned>(a, b);
}

/** @brief Uses one issuer for the entire batch except in the two explicit per-record join controls. */
template <variant Mode>
ax::task<ticks> batch(unsigned count)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	ticks sum{};
	unsigned seed{31337u};
	for (unsigned i{}; i != count; ++i)
	{
		seed = 1664525u * seed + 1013904223u;
		unsigned a{1u + (seed >> 16u) % 9u}, b{seed % 10000u};
		if constexpr (Mode == variant::direct)
		{
			sum += fast_io::to<unsigned>(a, b);
		}
		else if constexpr (Mode == variant::ready)
		{
			sum += co_await ready_result{fast_io::to<unsigned>(a, b)};
		}
		else if constexpr (Mode == variant::child)
		{
			sum += co_await child(a, b);
		}
		else if constexpr (Mode == variant::child_get)
		{
			sum += child(a, b).get();
		}
		else if constexpr (Mode == variant::standalone)
		{
			sum += fast_io::to<unsigned>(::fast_io::mnp::async(digit{a}), b).get();
		}
		else if constexpr (Mode == variant::yield)
		{
			co_await ax::details::yield();
			sum += fast_io::to<unsigned>(a, b);
		}
		else
		{
			auto op{fast_io::to<unsigned>(::fast_io::mnp::async(digit{a}), b)};
			if constexpr (Mode == variant::started)
			{
				constexpr auto point{ax::argument_subpoint<0, 0>};
				auto receipt{co_await op.template when_started<point>()};
				if (receipt.state(point) != ax::point_state::started || receipt.done())
				{
					std::abort();
				}
			}
			sum += co_await op;
		}
	}
	co_return sum;
}

/** @brief Dispatches before entering the measured loop. All variants consume the identical sequence. */
ticks run(char const *mode, unsigned count)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	using namespace std;
	if (!strcmp(mode, "sync"))
	{
		return batch<variant::direct>(count).get();
	}
	if (!strcmp(mode, "ready"))
	{
		return batch<variant::ready>(count).get();
	}
	if (!strcmp(mode, "child"))
	{
		return batch<variant::child>(count).get();
	}
	if (!strcmp(mode, "child-get"))
	{
		return batch<variant::child_get>(count).get();
	}
	if (!strcmp(mode, "nested-get"))
	{
		return batch<variant::standalone>(count).get();
	}
	if (!strcmp(mode, "observed"))
	{
		return batch<variant::observed>(count).get();
	}
	if (!strcmp(mode, "started"))
	{
		return batch<variant::started>(count).get();
	}
	if (!strcmp(mode, "yield"))
	{
		return batch<variant::yield>(count).get();
	}
	std::abort();
}
} // namespace bench

/** @brief Prints the same checksum and elapsed interval as the Go, Rust and MoonBit fixtures. */
int main(int argc, char **argv)
{
	if (argc != 3)
	{
		return 2;
	}
	unsigned count{static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10))};
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		auto start{std::chrono::steady_clock::now()};
		auto sum{bench::run(argv[1], count)};
		auto elapsed{std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - start).count()};
		std::printf("%u,%llu,%lld\n", count, static_cast<unsigned long long>(sum), static_cast<long long>(elapsed));
#if defined(__HERBCEPTIONS__)
	}
	catch throws(std::error)
	{
		return 1;
	}
#endif
}
