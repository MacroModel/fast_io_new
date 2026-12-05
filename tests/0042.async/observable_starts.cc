/** @file @brief Distinguishes entry into asynchronous work from its subsequent result, failure or release. */
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include <cstdlib>
#include <cstdint>
#include <cstring>
#include <string_view>
#if defined(__linux__)
#include <csignal>
#include <fcntl.h>
#include <sys/wait.h>
#include <unistd.h>
#endif

namespace fixture
{
namespace ax = fast_io::async;
enum class job_stage : unsigned
{
	acquire,
	produce
};
enum class field_stage : unsigned
{
	spelling,
	suffix
};

struct sink
{
	using output_char_type = char;
	unsigned phase{}, result{};
};

struct sink_ref
{
	using output_char_type = char;
	sink *owner;
};

constexpr sink_ref output_stream_ref_define(sink &out) noexcept
{
	return {&out};
}
inline void write_all_overflow_define(sink_ref, char const *, char const *) noexcept
{
	::std::abort();
}
constexpr auto async_output_levels_define(fast_io::io_type_t<sink_ref>) noexcept
{
	return ax::ordered_start_points<job_stage, 2>{};
}

/** @brief Confirms each invariant even when assertions are compiled out. */
inline void check(bool condition) noexcept
{
	if (!condition)
	{
		::std::abort();
	}
}

/** @brief Drives two selected starts with synchronous work before, between and after them.
 * @details Bit zero skips the first stage. Bit one asks the first stage to fail after it starts.
 * The value observed at the first notification does not exist until the stage continues.
 */
template <typename Binding>
ax::task<void> async_print_work_define(::std::false_type, fast_io::io_type_t<Binding>, sink &out, unsigned behavior)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	out.phase = 1;
	if (!(behavior & 1u))
	{
		if constexpr (Binding::selected(ax::output_point<0>))
		{
			co_await ax::start_point(ax::output_point<0>);
		}
		if (behavior & 2u)
		{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
			::fast_io::details::raise_scan_error(::fast_io::parse_code::invalid);
#endif
		}
		out.result = 7;
	}
	else if constexpr (Binding::selected(ax::output_point<0>))
	{
		co_await ax::unused_point(ax::output_point<0>);
	}
	out.phase = 2;
	if constexpr (Binding::selected(ax::output_point<1>))
	{
		co_await ax::start_point(ax::output_point<1>);
	}
	out.result += 3;
	out.phase = 3;
}

template <typename T, auto... P>
concept selects_file = requires(T &out) { fast_io::io::print(::fast_io::mnp::async<P...>(out), 0u); };
static_assert(selects_file<sink, job_stage::acquire, job_stage::produce>);
static_assert(!selects_file<sink, field_stage::spelling> && !selects_file<sink, 2> && !selects_file<sink, 1, 1>);

/** @brief Exercises the private observer while the provider can still produce an error or finish its work. */
template <auto Point, typename Operation>
ax::task<void> observe(Operation &op, ax::point_state expected)
{
	auto snapshot{co_await op.template when_started<Point>()};
	check(snapshot.state(Point) == expected);
}

struct value
{
	char byte;
};
struct value_cursor
{
	unsigned step{};
};
constexpr auto async_print_capture_define(fast_io::io_reserve_type_t<char, value>, value v) noexcept
{
	return v;
}
constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, value>) noexcept
{
	return fast_io::io_type<value_cursor>;
}
constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, value>) noexcept
{
	return ax::ordered_start_points<field_stage, 2, ax::point_kind::argument>{};
}
constexpr ::std::true_type async_print_prefixes_define(fast_io::io_reserve_type_t<char, value>) noexcept
{
	return {};
}

/** @brief Enters each formatting stage before generating its characters, keeping the value stable across waits. */
constexpr ax::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, value>,
															   value_cursor &cursor, value const &v, char *p, char *) noexcept
{
	switch (cursor.step++)
	{
	case 0:
		return {p, false, ax::value_checkpoint::start(field_stage::spelling)};
	case 1:
		*p++ = v.byte;
		return {p, false, ax::value_checkpoint::start(field_stage::suffix)};
	default:
		*p++ = '!';
		return {p, true};
	}
}

struct target
{
	char *destination;
};
struct decoder
{
	unsigned step{};
	char byte{};
};
constexpr auto async_scan_bind_define(fast_io::io_reserve_type_t<char, target>, target t) noexcept
{
	return t;
}
constexpr auto async_scan_cursor_type(fast_io::io_reserve_type_t<char, target>) noexcept
{
	return fast_io::io_type<decoder>;
}
constexpr auto async_scan_points_define(fast_io::io_reserve_type_t<char, target>) noexcept
{
	return ax::ordered_start_points<field_stage, 2, ax::point_kind::argument>{};
}

/** @brief Starts a parser stage without assigning the borrowed destination. The final commit owns that write. */
constexpr ax::value_scan_step<char const *> async_scan_step_define(fast_io::io_reserve_type_t<char, target>,
																   decoder &cursor, target const &, char const *p, char const *) noexcept
{
	switch (cursor.step++)
	{
	case 0:
		return {p, fast_io::parse_code::partial, ax::value_checkpoint::start(field_stage::spelling)};
	case 1:
		cursor.byte = *p++;
		return {p, fast_io::parse_code::partial, ax::value_checkpoint::start(field_stage::suffix)};
	default:
		return {p + 1, fast_io::parse_code::ok};
	}
}
constexpr fast_io::parse_code async_scan_eof_define(fast_io::io_reserve_type_t<char, target>, decoder &, target const &) noexcept
{
	return fast_io::parse_code::end_of_file;
}
constexpr void async_scan_commit_define(fast_io::io_reserve_type_t<char, target>, decoder &c, target const &v) noexcept
{
	*v.destination = c.byte;
}

template <typename V, auto P>
concept selects_value = requires(fast_io::obuffer_view &out, V v) { fast_io::io::print(out, ::fast_io::mnp::async<P>(v)); };
static_assert(selects_value<value, field_stage::suffix> && !selects_value<value, job_stage::produce>);

using outer_points = ax::ordered_start_points<job_stage, 2>;
using inner_points = ax::ordered_start_points<field_stage, 2>;
using path = ax::composed_file_points<outer_points, inner_points>;
using graph = ax::operation_points<ax::algorithm::transmit, path, path>;
static_assert(ax::point_precedes<graph>(ax::input_point<2>, ax::input_point<3>));
static_assert(ax::point_precedes<graph>(ax::output_point<0>, ax::output_point<1>));
static_assert(!ax::point_precedes<graph>(ax::input_point<1>, ax::input_point<2>));
static_assert(!ax::point_precedes<graph>(ax::input_point<0>, ax::output_point<0>));

/** @brief Exercises provider-declared orders through the public constraint, including invalid schemas. */
template <typename Points, ax::point_dependency... Edges>
struct declared_order : Points
{
	friend consteval auto async_point_dependencies_define(fast_io::io_type_t<declared_order>) noexcept
	{
		return ax::point_dependencies<Edges...>{};
	}
};
using empty_graph = ax::operation_points<ax::algorithm::print, ax::no_file_points, ax::no_file_points>;
constexpr ax::point_dependency backward{ax::output_point<2>, ax::input_point<0>};
constexpr ax::point_dependency forward{backward.after, backward.before};
static_assert(ax::valid_observable_order<declared_order<graph, backward, backward>>);
static_assert(!ax::valid_observable_order<declared_order<graph, backward, forward>>);
static_assert(!ax::valid_observable_order<declared_order<graph, ax::point_dependency{ax::input_point<0>, ax::input_point<0>}>>);
static_assert(!ax::valid_observable_order<declared_order<graph, ax::point_dependency{ax::input_point<0>, ax::output_point<4>}>>);
static_assert(!ax::valid_observable_order<declared_order<graph, ax::point_dependency{ax::input_point<4>, ax::output_point<0>}>>);
static_assert(ax::valid_observable_order<declared_order<empty_graph>>);
static_assert(!ax::valid_observable_order<declared_order<empty_graph, backward>>);

/** @brief This converter starts its child only after producing its first block, and starts decoding only after a child block arrives. */
struct feed_forward_path : path
{};
template <ax::point_side Side>
constexpr auto async_file_dependencies_define(fast_io::io_type_t<feed_forward_path>,
											  ::std::integral_constant<ax::point_side, Side>) noexcept
{
	if constexpr (Side == ax::point_side::input)
	{
		return ax::point_dependencies<ax::point_dependency{ax::input_point<3>, ax::input_point<0>}>{};
	}
	else
	{
		return ax::point_dependencies<ax::point_dependency{ax::output_point<1>, ax::output_point<2>}>{};
	}
}
using directed_graph = ax::operation_points<ax::algorithm::transmit, feed_forward_path, feed_forward_path>;
static_assert(ax::point_precedes<directed_graph>(ax::input_point<2>, ax::input_point<1>));
static_assert(ax::point_precedes<directed_graph>(ax::output_point<0>, ax::output_point<3>));
static_assert(!ax::point_precedes<directed_graph>(ax::input_point<0>, ax::output_point<0>));

/** @brief Removing two middle starts retains each directional dependency across the converter boundary. */
struct ends
{
	static constexpr bool selected(ax::observable_point p) noexcept
	{
		return p.depth == 0 || p.depth == 3;
	}
};
using selected_path = ax::details::bound_start_graph<directed_graph, ends>;
constexpr auto published = ax::details::publication_dependencies<selected_path>();
static_assert(published.size == 2);
static_assert(published.edges[0] == ax::point_dependency{ax::input_point<3>, ax::input_point<0>});
static_assert(published.edges[1] == ax::point_dependency{ax::output_point<0>, ax::output_point<3>});

#if defined(__linux__)
/** @brief Deliberately publishes C before selected predecessor A in a three-stage output provider. */
struct invalid_sink
{};
enum class projected_stage : unsigned
{
	first,
	middle,
	last
};
struct invalid_ref
{
	using output_char_type = char;
};
constexpr invalid_ref output_stream_ref_define(invalid_sink &) noexcept
{
	return {};
}
inline void write_all_overflow_define(invalid_ref, char const *, char const *) noexcept
{
	::std::abort();
}
constexpr auto async_output_levels_define(fast_io::io_type_t<invalid_ref>) noexcept
{
	return ax::ordered_start_points<projected_stage, 3>{};
}
template <typename Binding>
ax::task<void> async_print_work_define(::std::false_type, fast_io::io_type_t<Binding>, invalid_sink &, unsigned)
{
	static_assert(!Binding::selected(ax::output_point<1>));
	co_await ax::start_point(ax::output_point<2>);
}

/** @brief Requires the checked publisher to trap before a subscriber could see an invalid start order. */
void invalid_publication()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto child{::fork()};
	check(child >= 0);
	if (!child)
	{
		auto rejected = [](int) { ::_exit(81); };
		::signal(SIGILL, rejected);
		::signal(SIGABRT, rejected);
		::signal(SIGTRAP, rejected);
		invalid_sink out;
		fast_io::io::print(::fast_io::mnp::async<projected_stage::last, projected_stage::first>(out), 0u).get();
		::_exit(0);
	}
	int status{};
	pid_t waited;
	do
	{
		waited = ::waitpid(child, &status, 0);
	} while (waited < 0 && errno == EINTR);
	check(waited == child && WIFEXITED(status) && WEXITSTATUS(status) == 81);
}
#endif

enum class transport_stage : unsigned
{
	write
};
struct prefix_sink
{
	char bytes[8216]{};
	::std::size_t used{}, writes{}, sync_writes{};
	bool stream{};
};
struct prefix_ref
{
	using output_char_type = char;
	prefix_sink *sink;
};
constexpr prefix_ref output_stream_ref_define(prefix_sink &s) noexcept
{
	return {&s};
}
constexpr auto async_output_levels_define(fast_io::io_type_t<prefix_ref>) noexcept
{
	return ax::ordered_start_points<transport_stage, 1, ax::point_kind::transport>{};
}
constexpr bool async_output_accepts_prefixes_define(prefix_ref ref) noexcept
{
	return ref.sink->stream;
}

/** @brief Copies only a short prefix and exposes how many actual I/O requests reached this destination. */
inline ::std::size_t append(prefix_sink &s, void const *p, ::std::size_t n) noexcept
{
	if (n > 317)
	{
		n = 317;
	}
	check(n <= sizeof(s.bytes) - s.used);
	::std::memcpy(s.bytes + s.used, p, n);
	s.used += n;
	return n;
}
inline char const *write_some_overflow_define(prefix_ref ref, char const *p, char const *end) noexcept
{
	++ref.sink->sync_writes;
	return p + append(*ref.sink, p, static_cast<::std::size_t>(end - p));
}
struct write_request
{
	ax::byte_completion result;
	constexpr bool await_ready() const noexcept
	{
		return true;
	}
	constexpr bool await_suspend(::std::coroutine_handle<>) const noexcept
	{
		return false;
	}
	constexpr ax::byte_completion await_resume() const noexcept
	{
		return result;
	}
};
inline write_request async_write_some_define(prefix_ref ref, ::std::byte const *p, ::std::size_t n) noexcept
{
	++ref.sink->writes;
	return {{append(*ref.sink, p, n), {}}};
}

/** @brief This byte stream needs the second field's first start before its first write.
 * @details The third field can verify that the writer has started before entering its own work.
 * The constraint concerns starts only. Short writes must still produce each byte exactly once.
 */
struct ordered_sink : prefix_sink
{};
struct ordered_ref : prefix_ref
{};
constexpr ordered_ref output_stream_ref_define(ordered_sink &s) noexcept
{
	return {{&s}};
}
constexpr auto async_output_levels_define(fast_io::io_type_t<ordered_ref>) noexcept
{
	return ax::file_capabilities<ordered_ref, false,
								 ax::ordered_start_points<transport_stage, 1, ax::point_kind::transport>>{};
}

template <typename Graph>
	requires ::std::same_as<typename Graph::output::file_type, ordered_ref> &&
			 (Graph::index(ax::argument_subpoint<2, 0>) != Graph::count)
constexpr auto async_point_dependencies_define(fast_io::io_type_t<Graph>) noexcept
{
	return ax::point_dependencies<
		ax::point_dependency{ax::argument_subpoint<1, 0>, ax::output_point<0>},
		ax::point_dependency{ax::output_point<0>, ax::argument_subpoint<2, 0>}>{};
}

/** @brief Forces a legal transport start between two formatter starts at both sides of the window boundary. */
void ordered_prefix(::std::string_view prefix, bool format)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	ordered_sink file{};
	file.stream = true;
	auto inspect = [&](auto job)
#if defined(__HERBCEPTIONS__)
					   throws
#endif
	{
		constexpr auto before{ax::argument_subpoint<1, 0>}, write{ax::output_point<0>}, after{ax::argument_subpoint<2, 0>};
		using graph_type = typename decltype(job)::observable_points;
		static_assert(ax::point_precedes<graph_type>(before, write) && ax::point_precedes<graph_type>(write, after));
		observe<before>(job, ax::point_state::started).get();
		check(file.used == 0 && job.state(write) == ax::point_state::pending);
		observe<write>(job, ax::point_state::started).get();
		check(file.writes == 0 && job.state(after) == ax::point_state::pending);
		observe<after>(job, ax::point_state::started).get();
		check(file.writes && file.used >= prefix.size());
		job.get();
		check(file.used == prefix.size() + 4 && !file.sync_writes);
		check(!::std::memcmp(file.bytes, prefix.data(), prefix.size()));
		check(!::std::memcmp(file.bytes + prefix.size(), "a!b!", 4));
	};
	if (format)
	{
		inspect(fast_io::fmt::print<"{}{}{}">(::fast_io::mnp::async(file), prefix, ::fast_io::mnp::async(value{'a'}), ::fast_io::mnp::async(value{'b'})));
	}
	else
	{
		inspect(fast_io::io::print(::fast_io::mnp::async(file), prefix, ::fast_io::mnp::async(value{'a'}), ::fast_io::mnp::async(value{'b'})));
	}
}

/** @brief Observes the first write with the second argument still pending, then checks that every short-write suffix survives. */
void prefix_order()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	char text[5000];
	::std::memset(text, 'x', sizeof(text));
	constexpr auto write{ax::output_point<0>}, spell{ax::argument_subpoint<1, 0>};
	constexpr ::std::size_t capacity{sizeof(::std::size_t) <= 2 ? 128u : 4096u};
	constexpr auto sealed{sizeof(text) / capacity * capacity};
	{
		prefix_sink file{};
		auto simple{fast_io::io::print(::fast_io::mnp::async(file), 42u)};
		static_assert(decltype(simple)::observable_points::count == 1);
		observe<write>(simple, ax::point_state::started).get();
		check(!file.writes && !simple.template when_submitted<write>().await_ready());
		simple.get();
		auto formatted{fast_io::fmt::print<"[{}]">(::fast_io::mnp::async(file), 7u)};
		observe<write>(formatted, ax::point_state::started).get();
		check(file.used == 2);
		formatted.get();
		auto empty{fast_io::io::print(::fast_io::mnp::async(file), ::std::string_view{})};
		observe<write>(empty, ax::point_state::unused).get();
		empty.get();
		check(file.used == 5 && !::std::memcmp(file.bytes, "42[7]", 5));
	}
	for (bool stream : {false, true})
	{
		prefix_sink file{};
		file.stream = stream;
		auto job{fast_io::io::print(::fast_io::mnp::async(file), ::std::string_view{text, sizeof(text)}, ::fast_io::mnp::async(value{'y'}))};
		using graph_type = typename decltype(job)::observable_points;
		static_assert(!ax::point_precedes<graph_type>(spell, write) && !ax::point_precedes<graph_type>(write, spell));
		observe<write>(job, ax::point_state::started).get();
		// This private observation parks before even the first call into the transport.
		check(file.writes == 0 && !job.template when_submitted<write>().await_ready());
		check(job.state(spell) == (stream ? ax::point_state::pending : ax::point_state::started));
		if (stream)
		{
			observe<spell>(job, ax::point_state::started).get();
			check(file.used == sealed && file.writes > 1 && !job.status().done());
		}
		job.get();
		check(file.used == sizeof(text) + 2 && file.bytes[5000] == 'y' && file.bytes[5001] == '!');
		check(!::std::memcmp(file.bytes, text, sizeof(text)) && file.sync_writes == 0);
	}
	// A value annotation alone uses the same cut, with the ordinary synchronous write primitives.
	prefix_sink file{};
	file.stream = true;
	auto value_only{fast_io::io::print(file, ::std::string_view{text, sizeof(text)}, ::fast_io::mnp::async(value{'y'}))};
	observe<spell>(value_only, ax::point_state::started).get();
	check(file.used == sealed && file.sync_writes && !file.writes && value_only.state(write) == ax::point_state::unavailable);
	value_only.get();
	check(file.used == 5002);
}

#if defined(__linux__) && defined(__x86_64__) && !defined(__ILP32__) && defined(O_DIRECT)
/** @brief Reads back a real file while the operation is parked at its later value, including append-mode staging. */
void native_prefix()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	char pathname[]{"/tmp/fastio-starts-XXXXXX"};
	int fd{::mkstemp(pathname)};
	check(fd >= 0);
	::unlink(pathname);
	fast_io::posix_file out{fd};
	char bytes[5000];
	::std::memset(bytes, 'j', sizeof(bytes));
	for (bool append_mode : {false, true})
	{
		if (append_mode)
		{
			check(::fcntl(fd, F_SETFL, O_APPEND) == 0);
		}
		auto base{::lseek(fd, 0, SEEK_CUR)};
		check(base >= 0);
		auto job{fast_io::io::print(::fast_io::mnp::async(out), ::std::string_view{bytes, sizeof(bytes)}, ::fast_io::mnp::async(value{'z'}))};
		observe<ax::argument_subpoint<1, 0>>(job, ax::point_state::started).get();
		char probe{};
		auto ref{fast_io::operations::output_stream_ref(out)};
		// Filesystems outside the native provider's supported set can legitimately stage the entire record.
		if constexpr (ax::prefix_output<decltype(ref)>)
		{
			auto allowed{async_output_accepts_prefixes_define(ref)};
			check(!append_mode || !allowed);
			if (allowed)
			{
				check(::pread(fd, &probe, 1, base + 4095) == 1 && probe == 'j');
			}
			else
			{
				check(::pread(fd, &probe, 1, base) == 0);
			}
		}
		check(::pread(fd, &probe, 1, base + 5000) == 0);
		job.get();
		check(::pread(fd, &probe, 1, base + 5000) == 1 && probe == 'z');
	}
}
#endif

/** @brief Checks a live operation and its retained history after either immediate joining or private observation. */
void exercise(unsigned bits)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	using enum ax::point_state;
	sink file{};
	auto job{fast_io::io::print(::fast_io::mnp::async(file), bits & 1u)};
	check(file.phase == 0 && job.state(ax::output_point<0>) == pending);
	if (bits & 2u)
	{
		observe<ax::output_point<0>>(job, bits & 1u ? unused : started).get();
		check(file.phase == 1 && file.result == 0);
		observe<ax::output_point<1>>(job, started).get();
		check(file.phase == 2 && file.result == (bits & 1u ? 0u : 7u));
	}
	job.get();
	check(job.status().done() && file.phase == 3 && file.result == (bits & 1u ? 3u : 10u));
	check(job.state(ax::output_point<0>) == (bits & 1u ? unused : started));
	auto moved{static_cast<decltype(job) &&>(job)};
	observe<ax::output_point<1>>(moved, started).get();

	char bytes[8]{};
	fast_io::obuffer_view out{bytes, bytes + sizeof(bytes)};
	constexpr auto first{ax::argument_subpoint<0, 0>}, second{ax::argument_subpoint<0, 1>};
	auto v{value{static_cast<char>('a' + bits % 26u)}};
	auto written{v.byte};
	auto record{fast_io::fmt::print<"({})">(out, ::fast_io::mnp::async<field_stage::suffix>(v))};
	v.byte = '?';
	check(record.state(first) == unavailable && record.state(ax::argument_point<0>) == unavailable);
	observe<second>(record, started).get();
	check(!record.status().done() && out.size() == 0);
	record.get();
	check(out.size() == 4 && bytes[0] == '(' && bytes[1] == written && bytes[2] == '!' && bytes[3] == ')');
	fast_io::ibuffer_view in{bytes + 1, bytes + 3};
	char destination{'?'};
	auto reading{fast_io::io::scan(in, ::fast_io::mnp::async(target{&destination}))};
	observe<second>(reading, started).get();
	check(reading.state(first) == started && destination == '?');
	reading.get();
	check(destination == written);
}

/** @brief Proves that failure after entry retains the start and makes the later stage unreachable. */
void failure()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
	sink out{};
	auto job{fast_io::io::print(::fast_io::mnp::async(out), 2u)};
	observe<ax::output_point<0>>(job, ax::point_state::started).get();
	observe<ax::output_point<1>>(job, ax::point_state::unreached).get();
	check(out.result == 0 && job.status().error);
	try
	{
		job.get();
		::std::abort();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error)
	{}
#else
	catch (::fast_io::error const &e)
	{
		check(e == ::fast_io::parse_code::invalid);
	}
#endif
	check(job.state(ax::output_point<0>) == ax::point_state::started);
#endif
}
} // namespace fixture

int main(int argc, char **argv)
{
	auto count{argc > 1 ? ::std::strtoul(argv[1], nullptr, 10) : 128ul};
	auto seed{argc > 2 ? static_cast<::std::uint32_t>(::std::strtoul(argv[2], nullptr, 10)) : 1337u};
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		fixture::failure();
#if defined(__linux__)
		fixture::invalid_publication();
#endif
		fixture::prefix_order();
		char prefix[8205];
		for (::std::size_t i{}; i != sizeof(prefix); ++i)
		{
			prefix[i] = static_cast<char>((i * 53u + i / 251u) & 255u);
		}
		for (auto size : {0u, 1u, 4095u, 4096u, 4097u, 8192u, 8205u})
		{
			for (bool format : {false, true})
			{
				fixture::ordered_prefix({prefix, size}, format);
			}
		}
#if defined(__linux__) && defined(__x86_64__) && !defined(__ILP32__) && defined(O_DIRECT)
		fixture::native_prefix();
#endif
		while (count--)
		{
			seed = seed * 1664525u + 1013904223u;
			fixture::exercise(seed);
			fixture::ordered_prefix({prefix, seed % (sizeof(prefix) + 1u)}, (seed >> 31u) != 0u);
		}
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error)
	{
		return 1;
	}
#endif
}
