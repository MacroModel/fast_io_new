/** @file @brief Checks real typed observation paths, private cuts, concurrent observers and single consumption. */
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include <array>
#include <cstdlib>
#include <cstring>
#include <string>
#if defined(__unix__)
#include <unistd.h>
#endif

namespace fixture
{
namespace ax = fast_io::async;
using ax::observable_point;
using ax::output_point;
using ax::point_state;
using ax::point_kind;

/** @brief The test runs with exceptions disabled as well as with either exception ABI. */
void check(bool condition)
{
	if (!condition)
	{
		std::abort();
	}
}

/** @brief A custom file that knows forty distinct observable boundaries, including two out-of-order publications. */
struct sink
{
	unsigned int effect{};
};
struct observer
{
	using output_char_type = char;
	sink *owner;
};
inline observer output_stream_ref_define(sink &s) noexcept
{
	return {&s};
}
inline void write_all_overflow_define(observer, char const *, char const *) noexcept
{
	std::abort();
}
enum class stage : unsigned;
struct description
{
	using selector_type = stage;
	static constexpr std::size_t count{40};
	static constexpr bool kernel{};
	static constexpr point_kind kind(std::size_t) noexcept
	{
		return point_kind::decorator;
	}
};
inline constexpr description async_output_levels_define(fast_io::io_type_t<observer>) noexcept
{
	return {};
}

/** @brief The skipped trailer depends on two independent pieces of metadata; either one may arrive first. */
inline constexpr auto async_file_dependencies_define(fast_io::io_type_t<description>, std::integral_constant<ax::point_side, ax::point_side::output>) noexcept
{
	return ax::point_dependencies<ax::point_dependency{output_point<39>, output_point<4>},
								  ax::point_dependency{output_point<1>, output_point<4>}, ax::point_dependency{output_point<4>, output_point<5>}>{};
}
using schema = ax::operation_points<ax::algorithm::print, ax::no_file_points, description>;
static_assert(ax::valid_observable_order<schema>);
static_assert(ax::point_precedes<schema>(output_point<1>, output_point<5>));
static_assert(!ax::point_precedes<schema>(output_point<39>, output_point<1>));
static_assert(!ax::point_precedes<schema>(output_point<5>, output_point<5>));
using nested = ax::wrapped_file_points<ax::point_kind::buffer, description>;
using nested_schema = ax::operation_points<ax::algorithm::print, ax::no_file_points, nested>;
static_assert(ax::point_precedes<nested_schema>(output_point<40>, output_point<6>));

template <unsigned N>
struct invalid_description : ax::file_points<point_kind::buffer, point_kind::transport>
{};
template <unsigned N>
inline constexpr auto async_file_dependencies_define(fast_io::io_type_t<invalid_description<N>>, std::integral_constant<ax::point_side, ax::point_side::output>) noexcept
{
	if constexpr (N == 0)
	{
		return ax::point_dependencies<ax::point_dependency{output_point<0>, output_point<1>}, ax::point_dependency{output_point<1>, output_point<0>}>{};
	}
	else
	{
		return ax::point_dependencies<ax::point_dependency{output_point<2>, output_point<1>}>{};
	}
}
template <unsigned N>
struct invalid_file
{
	using output_char_type = char;
};
template <unsigned N>
inline invalid_file<N> output_stream_ref_define(invalid_file<N> v) noexcept
{
	return v;
}
template <unsigned N>
inline void write_all_overflow_define(invalid_file<N>, char const *, char const *) noexcept
{}
template <unsigned N>
inline constexpr auto async_output_levels_define(fast_io::io_type_t<invalid_file<N>>) noexcept
{
	return invalid_description<N>{};
}

enum class stage : unsigned
{
	first_metadata = 1,
	trailer = 4,
	last_metadata = 39
};
/** @brief Executes the exact file protocol and relinquishes two resources in either order, then skips an empty branch. */
template <typename B>
ax::task<void> async_print_work_define(std::false_type, fast_io::io_type_t<B>, sink &s, unsigned n)
{
	co_await ax::details::yield();
	auto first{n & 1u ? output_point<39> : output_point<1>};
	auto second{n & 1u ? output_point<1> : output_point<39>};
	co_await ax::complete_point(first);
	co_await ax::details::yield();
	co_await ax::complete_point(second);
	co_await ax::unused_point(output_point<4>);
	co_await ax::details::yield();
	s.effect = n;
}

/** @brief Registers a named non-consuming wait, allowing registration before or after a root starts. */
template <typename Op>
ax::task<void> observe(Op &op, observable_point a, observable_point b, unsigned &wakes)
{
	auto result{co_await op.when(a, b)};
	check(result.state(a) != point_state::pending && result.state(b) != point_state::pending);
	++wakes;
}

/** @brief Proves that an exclusive observer can release input before the final effect is performed. */
template <typename Op>
ax::task<void> private_steps(Op &op, sink &s, unsigned n)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto first{n & 1u ? output_point<39> : output_point<1>};
	auto second{n & 1u ? output_point<1> : output_point<39>};
	auto middle{co_await op.when(first)};
	check(!middle.done() && middle.state(first) == point_state::complete && middle.state(second) == point_state::pending);
	check(s.effect == 0);
	auto skipped{co_await op.when(output_point<4>)};
	check(skipped.state(output_point<4>) == point_state::unused && !skipped.done());
	co_await op;
	check(s.effect == n && op.status().done());
}

template <typename T, auto... Selected>
concept can_print = requires(T &out) { fast_io::io::print(::fast_io::mnp::async<Selected...>(out), 123u); };
static_assert(!can_print<invalid_file<0>> && !can_print<invalid_file<1>>);
static_assert(can_print<sink, stage::first_metadata, stage::last_metadata>);
static_assert(!can_print<sink, stage::trailer, stage::trailer>);
static_assert(!can_print<sink, -1> && !can_print<fast_io::obuffer_view, 1>);

/** @brief Varies registration order, private versus shared driving and the order of two independently released points. */
void randomized(std::uint64_t seed, unsigned count)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	for (unsigned i{}; i != count; ++i)
	{
		seed ^= seed << 13;
		seed ^= seed >> 7;
		seed ^= seed << 17;
		auto n{static_cast<unsigned>(seed) | 0x80000000u};
		sink s{};
		if ((seed & 7u) == 0)
		{
			auto job{fast_io::io::print(::fast_io::mnp::async<0, stage::last_metadata>(s), n)};
			job.get();
			check(job.state(output_point<39>) == point_state::complete && s.effect == n);
			continue;
		}
		auto job{fast_io::io::print(::fast_io::mnp::async(s), n)};
		static_assert(decltype(job)::observable_points::count == 40);
		check(job.state(ax::input_point<0>) == point_state::unavailable);
		switch ((seed >> 8) % 3)
		{
		case 0:
			private_steps(job, s, n).get();
			break;
		case 1:
		{
			unsigned wakes{};
			auto a{observe(job, output_point<1>, output_point<39>, wakes)};
			auto b{observe(job, output_point<4>, output_point<4>, wakes)};
			if (seed & 0x10000u)
			{
				ax::details::run(a, job, b);
			}
			else
			{
				ax::details::run(job, b, a);
			}
			a.get();
			b.get();
			check(wakes == 2);
			job.get();
			break;
		}
		default:
			job.get();
			break;
		}
		check(job.status().done() && !job.status().error && job.state(output_point<4>) == point_state::unused && s.effect == n);
	}
}

/** @brief Verifies the actual buffer, raw file and pure memory operation schemas and transport participation. */
void devices()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	std::array<char, 32> bytes{};
	fast_io::obuffer_view mem{bytes};
	auto m{fast_io::io::print(::fast_io::mnp::async(mem), "abc")};
	static_assert(decltype(m)::observable_points::count == 1);
	m.get();
	check(mem.size() == 3 && m.state(output_point<1>) == point_state::unavailable);
	constexpr char digits[]{"73 "};
	fast_io::ibuffer_view in{digits, digits + 3};
	int field{};
	auto scan{fast_io::io::scan(::fast_io::mnp::async<0>(in), field)};
	scan.get();
	check(scan.status().done() && field == 73);
#if defined(__unix__)
	char path[]{"/tmp/fastio-points-XXXXXX"};
	int fd{::mkstemp(path)};
	check(fd >= 0);
	::unlink(path);
	fast_io::posix_file raw{fd};
	auto native{fast_io::io::print(::fast_io::mnp::async<0>(raw), "raw=", 42)};
	static_assert(decltype(native)::observable_points::count == 1);
	check(native.state(output_point<0>) == point_state::pending && !native.status().done());
	native.get();
	// The initiating call owns the digit spelling and array contents even if both sources change before the join.
	unsigned number{37};
	char label[]{'a', '\0', 'b', '\0'};
	auto saved{fast_io::io::println(::fast_io::mnp::async<0>(raw), INT64_MIN,
									static_cast<char const(&)[4]>(label), number)};
	number = 99;
	label[0] = 'z';
	saved.get();
	constexpr char expected[]{"raw=42-9223372036854775808a\0b37\n"};
	char actual[sizeof(expected)]{};
	check(::pread(fd, actual, sizeof(actual), 0) == static_cast<ssize_t>(sizeof(expected) - 1));
	check(std::memcmp(actual, expected, sizeof(expected) - 1) == 0);
	fast_io::obuf_file buf{::dup(fd)};
	fast_io::io::print(buf, "warm");
	auto hit{fast_io::io::print(::fast_io::mnp::async(buf), 123)};
	static_assert(decltype(hit)::observable_points::count == 2);
	hit.get();
	check(hit.state(output_point<0>) == point_state::complete && hit.state(output_point<1>) == point_state::unused);
	// Kernel-only issue commits a resident record before returning. Batching it must preserve the original write.
	auto outref{fast_io::operations::output_stream_ref(buf)};
	auto *start{obuffer_curr(outref)};
	auto kernel_hit{fast_io::io::print(::fast_io::mnp::async<1>(buf), 456)};
	check(kernel_hit.state(output_point<0>) == point_state::complete);
	check(kernel_hit.status().done() && kernel_hit.state(output_point<1>) == point_state::unused);
	check(obuffer_curr(outref) == start + 3 && start[0] == '4' && start[1] == '5' && start[2] == '6');
	ax::details::run(kernel_hit);
	ax::details::run(kernel_hit);
	kernel_hit.get();
	check(obuffer_curr(outref) == start + 3 && kernel_hit.state(output_point<1>) == point_state::unused);
	// Fill the remaining put area exactly. Its next nonempty record must flush to the backing file.
	auto *cursor{obuffer_curr(outref)};
	auto *limit{obuffer_end(outref)};
	std::memset(cursor, 'z', static_cast<std::size_t>(limit - cursor));
	obuffer_set_curr(outref, limit);
	auto rollover{fast_io::io::print(::fast_io::mnp::async<1>(buf), 789)};
	check(rollover.status().done() && rollover.state(output_point<1>) == point_state::complete);
	auto moved{static_cast<decltype(rollover) &&>(rollover)};
	ax::details::run(moved);
	moved.get();
	check(moved.state(output_point<0>) == point_state::complete && moved.state(output_point<1>) == point_state::complete);
	auto stack{fast_io::make_otranscoder(buf, fast_io::transcoders::lf_to_crlf{}, fast_io::transcoders::lf_to_crlf{})};
	auto decorated{fast_io::io::print(::fast_io::mnp::async(stack), 456)};
	static_assert(decltype(decorated)::observable_points::count == 4);
	decorated.get();
	check(decorated.state(output_point<0>) == point_state::complete && decorated.state(output_point<1>) == point_state::unused &&
		  decorated.state(output_point<2>) == point_state::unused && decorated.state(output_point<3>) == point_state::unused);
	std::string large(1u << 20, 'a');
	auto miss{fast_io::io::print(::fast_io::mnp::async(stack), large)};
	miss.get();
	check(miss.state(output_point<3>) == point_state::complete);
	auto from{fast_io::make_itranscoder(raw, fast_io::transcoders::crlf_to_lf{})};
	auto to{fast_io::make_otranscoder(raw, fast_io::transcoders::lf_to_crlf{}, fast_io::transcoders::lf_to_crlf{})};
	using copy = decltype(fast_io::io::transmit(::fast_io::mnp::async(from), ::fast_io::mnp::async(to)));
	static_assert(copy::observable_points::count == 5 && copy::observable_points::input::count == 2);
#endif
}
} // namespace fixture
int main(int argc, char **argv)
{
	auto seed{argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 80177ull};
	auto n{argc > 2 ? static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10)) : 4096u};
#if defined(__HERBCEPTIONS__)
	try
	{
		fixture::devices();
		fixture::randomized(seed, n);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	fixture::devices();
	fixture::randomized(seed, n);
#endif
}
