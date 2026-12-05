/** @file @brief Exercises an aligned, non-elidable formatter cursor under complete joins and genuine start subscriptions. */
#include "value.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace bench
{
template <std::size_t N>
struct aligned_digit
{
	unsigned value;
};
template <std::size_t N>
struct alignas(128) digit_cursor
{
	unsigned char bytes[N];
};

/** @brief Takes an independent snapshot of the leading digit before issue returns. */
template <std::size_t N>
constexpr auto async_print_capture_define(fast_io::io_reserve_type_t<char, aligned_digit<N>>, aligned_digit<N> d) noexcept
{
	return d;
}

/** @brief Selects the physical cursor size independently of the spelling's size. */
template <std::size_t N>
constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, aligned_digit<N>>) noexcept
{
	return fast_io::io_type<digit_cursor<N>>;
}

/** @brief Exposes the single provider start in both the small and oversized cases. */
template <std::size_t N>
constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, aligned_digit<N>>) noexcept
{
	return ax::ordered_start_points<stage, 1, ax::point_kind::argument>{};
}

/** @brief Makes the cursor's alignment and full storage extent visible across the two activations. */
template <std::size_t N>
[[gnu::noinline]] ax::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, aligned_digit<N>>,
																	   digit_cursor<N> &cursor, aligned_digit<N> d, char *first, char *) noexcept
{
	if (reinterpret_cast<std::uintptr_t>(&cursor) % 128u)
	{
		std::abort();
	}
	if (!cursor.bytes[0])
	{
		cursor.bytes[0] = 1;
		cursor.bytes[N - 1] = static_cast<unsigned char>(d.value);
		return {first, false, ax::value_checkpoint::start(stage::enter)};
	}
	*first = static_cast<char>('0' + cursor.bytes[N - 1]);
	return {first + 1, true, {}};
}

/** @brief Runs an actual early wait when requested and checks that the producer has not finished at its start. */
template <std::size_t N, bool Park>
ax::task<std::uint64_t> storage_batch(unsigned count)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	unsigned seed{31337};
	std::uint64_t sum{};
	for (unsigned i{}; i != count; ++i)
	{
		seed = 1664525u * seed + 1013904223u;
		auto job{fast_io::to<unsigned>(::fast_io::mnp::async(aligned_digit<N>{1u + (seed >> 16) % 9u}), seed % 10000u)};
		if constexpr (Park)
		{
			constexpr auto point{ax::argument_subpoint<0, 0>};
			auto status{co_await job.template when_started<point>()};
			if (status.state(point) != ax::point_state::started || status.done())
			{
				std::abort();
			}
		}
		sum += co_await job;
	}
	co_return sum;
}
} // namespace bench

/** @brief Prints a checksum and elapsed interval using the same record sequence as the ordinary conversion benchmark. */
int main(int argc, char **argv)
{
	if (argc != 3)
	{
		return 2;
	}
	unsigned count{static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10))};
	bool park{std::strstr(argv[1], "park") != nullptr};
	auto started{std::chrono::steady_clock::now()};
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		std::uint64_t checksum{};
		if (std::strncmp(argv[1], "large", 5) == 0)
		{
			checksum = park ? bench::storage_batch<8192, true>(count).get() : bench::storage_batch<8192, false>(count).get();
		}
		else if (std::strncmp(argv[1], "medium", 6) == 0)
		{
			checksum = park ? bench::storage_batch<1024, true>(count).get() : bench::storage_batch<1024, false>(count).get();
		}
		else
		{
			checksum = park ? bench::storage_batch<8, true>(count).get() : bench::storage_batch<8, false>(count).get();
		}
		auto ns{std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - started).count()};
		std::printf("%u,%llu,%lld\n", count, static_cast<unsigned long long>(checksum), static_cast<long long>(ns));
#if defined(__HERBCEPTIONS__)
	}
	catch throws(std::error)
	{
		return 1;
	}
#endif
}
