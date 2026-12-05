/** @file @brief Verifies user-defined checkpoints inside individual print and scan values, including zero-byte stages. */
#include <fast_io.h>
#include "../scan_outcome.h"
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include <cstdlib>

namespace local_points
{
namespace ax = fast_io::async;
struct field
{
	char c;
	bool branch;
};
struct encoder
{
	unsigned phase{};
};
/** @brief Copies all mutable input before submission. */
constexpr field async_print_capture_define(fast_io::io_reserve_type_t<char, field>, field v) noexcept
{
	return v;
}
constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, field>) noexcept
{
	return fast_io::io_type<encoder>;
}
/** @brief The join depends only on its two inputs. Point 2 identifies an optional branch. */
constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, field>) noexcept
{
	return ax::value_points<4, ax::value_dependency{1, 3}, ax::value_dependency{0, 3}>{};
}
constexpr ax::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, field>,
															   encoder &state, field const &value, char *p, char *) noexcept
{
	switch (state.phase++)
	{
	case 0:
		return {p, false, ax::value_checkpoint::reached(1)};
	case 1:
		*p = value.c;
		return {p + 1, false, ax::value_checkpoint::reached(0)};
	case 2:
		if (value.branch)
		{
			return {p, false, ax::value_checkpoint::reached(2)};
		}
		[[fallthrough]];
	default:
		return {p, true, ax::value_checkpoint::reached(3)};
	}
}
/** @brief Still owns a snapshot and can yield, but requests no independently observable argument boundary. */
struct quiet
{
	char c;
	unsigned *steps{};
};
constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, quiet>) noexcept
{
	return 1;
}
/** @brief The synchronous spelling counts evaluations so both the marked file and zero-point value can be checked. */
constexpr char *print_reserve_define(fast_io::io_reserve_type_t<char, quiet>, char *p, quiet value) noexcept
{
	if (value.steps)
	{
		++*value.steps;
	}
	*p = value.c;
	return p + 1;
}
constexpr auto async_print_capture_define(fast_io::io_reserve_type_t<char, quiet>, quiet value) noexcept
{
	return value;
}
constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, quiet>) noexcept
{
	return fast_io::io_type<encoder>;
}
constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, quiet>) noexcept
{
	return ax::value_points<0>{};
}
constexpr fast_io::context_print_result<char *> async_print_step_define(fast_io::io_reserve_type_t<char, quiet>, encoder &, quiet q, char *p, char *) noexcept
{
	if (q.steps)
	{
		++*q.steps;
	}
	*p = q.c;
	return {p + 1, true};
}
struct target
{
	unsigned *out;
};
struct parser
{
	unsigned digit{}, phase{};
};
constexpr auto async_scan_bind_define(fast_io::io_reserve_type_t<char, target>, target t) noexcept
{
	return t;
}
constexpr auto async_scan_cursor_type(fast_io::io_reserve_type_t<char, target>) noexcept
{
	return fast_io::io_type<parser>;
}
constexpr auto async_scan_points_define(fast_io::io_reserve_type_t<char, target>) noexcept
{
	return ax::value_points<3, ax::value_dependency{0, 1}>{};
}
/** @brief Releases private parsing stages without releasing or assigning the user's destination. */
constexpr ax::value_scan_step<char const *> async_scan_step_define(fast_io::io_reserve_type_t<char, target>,
																   parser &s, target const &, char const *p, char const *) noexcept
{
	if (s.phase++ == 0)
	{
		return {p, fast_io::parse_code::partial, ax::value_checkpoint::reached(0)};
	}
	if (*p < '0' || '9' < *p)
	{
		return {p, fast_io::parse_code::invalid};
	}
	s.digit = static_cast<unsigned>(*p - '0');
	return {p + 1, fast_io::parse_code::ok, ax::value_checkpoint::reached(1)};
}
constexpr ax::value_eof_step async_scan_eof_define(fast_io::io_reserve_type_t<char, target>, parser &s, target const &) noexcept
{
	if (s.phase++ == 0)
	{
		return {fast_io::parse_code::partial, ax::value_checkpoint::reached(2)};
	}
	return {fast_io::parse_code::end_of_file};
}
constexpr void async_scan_commit_define(fast_io::io_reserve_type_t<char, target>, parser &s, target const &v) noexcept
{
	*v.out = s.digit;
}
inline void check(bool valid)
{
	if (!valid)
	{
		std::abort();
	}
}
template <auto Point, typename Operation>
ax::task<void> observe(Operation &op)
{
	auto status{co_await op.template when<Point>()};
	check(status.state(Point) == ax::point_state::complete);
}
template <typename Operation>
concept undeclared_point = requires(Operation &op) { op.template when<ax::argument_subpoint<0, 4>>(); };

/** @brief Checks all value and file receipts after the joined operation moves.
 * @details The local publication slots follow the ordinary field slots. Two four-point fields
 * fit in one 64-bit history word. With three fields the last local slot starts a second word.
 * Alternating the optional branch makes an incorrectly copied or overlapping slot observable.
 */
template <::std::size_t... I>
void check_retired_fields(::std::index_sequence<I...>)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	char bytes[sizeof...(I)]{};
	fast_io::obuffer_view out{bytes, bytes + sizeof...(I)};
	auto job{fast_io::io::print(::fast_io::mnp::async(out), ::fast_io::mnp::async(field{static_cast<char>('a' + I), I % 2 == 0})...)};
	job.get();
	auto moved{static_cast<decltype(job) &&>(job)};
	auto status{moved.status()};
	check(status.done() && !status.error && out.size() == sizeof...(I));
	check(status.state(ax::output_point<0>) == ax::point_state::complete);
	auto verify = [&]<::std::size_t N>() {
		auto const branch{N % 2 == 0 ? ax::point_state::complete : ax::point_state::unused};
		check(bytes[N] == static_cast<char>('a' + N));
		check(moved.state(ax::argument_point<N>) == ax::point_state::complete);
		check(status.state(ax::argument_subpoint<N, 0>) == ax::point_state::complete);
		check(status.state(ax::argument_subpoint<N, 1>) == ax::point_state::complete);
		check(status.state(ax::argument_subpoint<N, 2>) == branch);
		check(moved.state(ax::argument_subpoint<N, 3>) == ax::point_state::complete);
	};
	(verify.template operator()<I>(), ...);
}

/** @brief Checks identical local indices in two fields, intermediate waits, implicit branch closure and checked EOF. */
void exercise(unsigned n, unsigned seed)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	check_retired_fields(::std::make_index_sequence<1>{});
	check_retired_fields(::std::make_index_sequence<2>{});
	check_retired_fields(::std::make_index_sequence<3>{});

	char one[1];
	fast_io::obuffer_view quiet_sink{one, one + 1};
	auto silent = fast_io::io::print(::fast_io::mnp::async(quiet_sink), quiet{'Q'});
	using silent_graph = typename decltype(silent)::observable_points;
	static_assert(silent_graph::count == 1 && silent_graph::index(ax::argument_point<0>) == silent_graph::count);
	silent.get();
	check(one[0] == 'Q' && silent.state(ax::output_point<0>) == ax::point_state::complete);
#if defined(__unix__)
	// A zero-point formatter still finishes on the issuing thread under the kernel-only policy.
	int fds[2];
	check(::pipe(fds) == 0);
	fast_io::posix_file reader{fds[0]}, writer{fds[1]};
	unsigned steps{};
	auto raw = fast_io::fmt::print<"[{}]">(::fast_io::mnp::async<0>(writer), quiet{'K', &steps});
	using raw_graph = typename decltype(raw)::observable_points;
	static_assert(raw_graph::count == 1 && raw_graph::kind(ax::output_point<0>) == ax::point_kind::transport);
	check(steps == 1 && raw.state(ax::output_point<0>) == ax::point_state::pending);
	raw.get();
	char bytes[3];
	check(::read(fds[0], bytes, sizeof(bytes)) == 3 && bytes[0] == '[' && bytes[1] == 'K' && bytes[2] == ']' && steps == 1);
#endif
	for (unsigned i{}; i < n; ++i)
	{
		seed = seed * 1664525u + 1013904223u;
		auto const c{static_cast<char>('0' + seed % 10u)};
		bool const taken{(seed & 256u) != 0};
		char data[16]{};
		fast_io::obuffer_view out{data, data + 16};
		auto job{fast_io::fmt::print<"[{}{}]">(::fast_io::mnp::async(out), ::fast_io::mnp::async(field{c, taken}), ::fast_io::mnp::async(field{'Z', !taken}))};
		using graph = typename decltype(job)::observable_points;
		static_assert(ax::point_precedes<graph>(ax::argument_subpoint<0, 0>, ax::argument_subpoint<0, 3>));
		static_assert(!ax::point_precedes<graph>(ax::argument_subpoint<0, 0>, ax::argument_subpoint<0, 1>));
		static_assert(!ax::point_precedes<graph>(ax::argument_subpoint<0, 1>, ax::argument_subpoint<1, 1>));
		static_assert(!undeclared_point<decltype(job)>);
		observe<ax::argument_subpoint<0, 1>>(job).get();
		check(job.state(ax::argument_subpoint<0, 0>) == ax::point_state::pending);
		check(job.state(ax::argument_point<0>) == ax::point_state::pending);
		static_assert(graph::count == 11 && !ax::point_precedes<graph>(ax::argument_point<1>, ax::output_point<0>));
		observe<ax::argument_point<1>>(job).get();
		check(out.size() == 0 && !job.status().done());
		job.get();
		check(out.size() == 4 && data[0] == '[' && data[1] == c && data[2] == 'Z' && data[3] == ']');
		check(job.state(ax::argument_subpoint<0, 2>) == (taken ? ax::point_state::complete : ax::point_state::unused));
		check(job.state(ax::argument_subpoint<1, 2>) == (taken ? ax::point_state::unused : ax::point_state::complete));
		fast_io::ibuffer_view in{data + 1, data + 2};
		unsigned destination{99};
		auto scan{fast_io::io::scan(::fast_io::mnp::async(in), ::fast_io::mnp::async(target{&destination}))};
		using input_graph = typename decltype(scan)::observable_points;
		static_assert(input_graph::output::count == 0 && input_graph::index(ax::output_point<0>) == input_graph::count);
		observe<ax::argument_subpoint<0, 1>>(scan).get();
		check(destination == 99 && scan.state(ax::argument_point<0>) == ax::point_state::pending);
		scan.get();
		check(destination == seed % 10u && scan.state(ax::argument_subpoint<0, 2>) == ax::point_state::unused);
		auto eof{fast_io::io::scan(::fast_io::mnp::async(in), ::fast_io::mnp::async(target{&destination}))};
		observe<ax::argument_subpoint<0, 2>>(eof).get();
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		check(!fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS { eof.get(); }));
#else
		ax::details::run(eof);
#endif
		auto eof_status{eof.status()};
		check(eof_status.done() && eof_status.error && destination == seed % 10u &&
			  eof_status.state(ax::argument_subpoint<0, 0>) == ax::point_state::unused);
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
		// An erased task can discard the completed frame without delivering its EOF error.
		ax::task<void> discarded{static_cast<decltype(eof) &&>(eof)};
#endif
	}
}
} // namespace local_points
int main(int argc, char **argv)
{
	auto n{argc > 1 ? static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10)) : 1024u};
	auto seed{argc > 2 ? static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10)) : 133731u};
#if defined(__HERBCEPTIONS__)
	try
	{
		local_points::exercise(n, seed);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	local_points::exercise(n, seed);
#endif
}
