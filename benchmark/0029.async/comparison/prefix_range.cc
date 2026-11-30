/** @file @brief Measures the public format-prefix overflow and exact-range callback with validated output. */
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <string_view>
#include <fast_io_format.h>

namespace
{

/** @brief Counts physical writes and retains every character of one complete record. */
template <std::size_t Capacity>
struct endpoint
{
	using output_char_type = char;
	char window[Capacity]{}, record[96]{};
	char *cursor{window};
	std::size_t used{}, writes{};
};

/** @brief A single pointer can normalize a benchmark endpoint without copying its buffer. */
template <std::size_t N>
struct observer
{
	using output_char_type = char;
	endpoint<N> *device;
};

/** @brief Exposes the physical sink as an ordinary borrowed output observer. */
template <std::size_t N>
constexpr observer<N> output_stream_ref_define(endpoint<N> &sink) noexcept
{
	return {&sink};
}

/** @brief Exposes the exclusive put-area lower bound. */
template <std::size_t N>
constexpr char *obuffer_begin(observer<N> sink) noexcept
{
	return sink.device->window;
}

/** @brief Returns the first character after the committed buffer prefix. */
template <std::size_t N>
constexpr char *obuffer_curr(observer<N> sink) noexcept
{
	return sink.device->cursor;
}

/** @brief Exposes exactly N writable characters in the empty put area. */
template <std::size_t N>
constexpr char *obuffer_end(observer<N> sink) noexcept
{
	return sink.device->window + N;
}

/** @brief Commits all newly written code units. */
template <std::size_t N>
constexpr void obuffer_set_curr(observer<N> sink, char *position) noexcept
{
	sink.device->cursor = position;
}

/** @brief Authorizes a character copy into the provider's exclusive put area. */
template <std::size_t N>
constexpr std::true_type print_direct_obuffer_copy_safe(fast_io::io_reserve_type_t<char, observer<N>>) noexcept
{
	return {};
}

/** @brief Allows the core to publish a completed record with one cursor update. */
template <std::size_t N>
constexpr std::true_type print_deferred_obuffer_commit_safe(fast_io::io_reserve_type_t<char, observer<N>>) noexcept
{
	return {};
}

/** @brief Records one physical write and checks it fits the independent result buffer. */
template <std::size_t N>
void append(endpoint<N> &sink, char const *first, char const *last) noexcept
{
	if (first != last)
	{
		// Empty flushes do not reach the physical device.
		auto count{static_cast<std::size_t>(last - first)};
		if (count > sizeof(sink.record) - sink.used)
		{
			std::abort();
		}
		std::memcpy(sink.record + sink.used, first, count);
		sink.used += count;
		++sink.writes;
	}
}

/** @brief Flushes the buffered prefix and completes the supplied range in order. */
template <std::size_t N>
void write_all_overflow_define(observer<N> out, char const *first, char const *last) noexcept
{
	auto &sink{*out.device};
	append(sink, sink.window, sink.cursor);
	sink.cursor = sink.window;
	append(sink, first, last);
}

/** @brief Checks the record against an independently formatted string for both constant and runtime suffixes. */
template <std::size_t N, bool Literal>
std::size_t print_records(std::size_t repeats, double seed)
{
	std::array<std::array<char, 96>, 4> expected{};
	for (std::size_t i{}; i != expected.size(); ++i)
	{
		std::snprintf(expected[i].data(), expected[i].size(), "user=xxx id=0000002a score=%.2f", Literal ? 3.14 : seed + static_cast<double>(i));
	}
	std::size_t calls{};
	for (std::size_t i{}; i != repeats; ++i)
	{
		endpoint<N> sink{};
		auto index{i % expected.size()};
		fast_io::fmt::print<"user={} id={:08x} score={:.2f}">(sink, fast_io::mnp::static_arg<"xxx">, fast_io::mnp::static_arg<42u>,
															  Literal ? 3.14 : seed + static_cast<double>(index));
		append(sink, sink.window, sink.cursor);
		if (std::string_view{sink.record, sink.used} != expected[index].data())
		{
			std::abort();
		}
		calls += sink.writes;
	}
	return calls;
}

/** @brief Verifies exact joined output while alternating two source lengths on a reusable named range. */
std::size_t join_records(std::size_t repeats)
{
	std::array<std::string_view, 3> words{"alpha", "", "omega"};
	auto range{fast_io::mnp::rgvw(words, "::")};
	std::size_t bytes{};
	for (std::size_t i{}; i != repeats; ++i)
	{
		words[1] = (i & 1u) ? "one" : "two words";
		auto result{fast_io::basic_general_concat_checked<true, char, std::string>(range)};
		std::string_view expected{(i & 1u) ? "alpha::one::omega\n" : "alpha::two words::omega\n"};
		if (result != expected)
		{
			std::abort();
		}
		bytes += result.size();
	}
	return bytes;
}

} // namespace

/** @brief Reports elapsed seconds and either physical writes or verified concatenated bytes. */
int main(int argc, char **argv)
{
	if (argc != 4)
	{
		return 2;
	}
	std::string_view mode{argv[1]};
	auto count{static_cast<std::size_t>(std::strtoull(argv[2], nullptr, 10))};
	double seed{std::strtod(argv[3], nullptr)};
	auto start{std::chrono::steady_clock::now()};
	std::size_t sum{};
	if (mode == "range")
	{
		sum = join_records(count);
	}
	else if (mode == "short-literal")
	{
		sum = print_records<8, true>(count, seed);
	}
	else if (mode == "short-runtime")
	{
		sum = print_records<8, false>(count, seed);
	}
	else if (mode == "room-literal")
	{
		sum = print_records<128, true>(count, seed);
	}
	else if (mode == "room-runtime")
	{
		sum = print_records<128, false>(count, seed);
	}
	else
	{
		return 2;
	}
	double elapsed{std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count()};
	std::printf("%.9f %zu\n", elapsed, sum);
}
