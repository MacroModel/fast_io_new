/** @file @brief Checks ordered bytes and actual formatter progress during an outstanding prefix write. */
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string_view>
#if defined(__linux__)
#include <fcntl.h>
#include <poll.h>
#include <unistd.h>
#endif

namespace fixture
{
namespace ax = fast_io::async;
constexpr ::std::size_t window{sizeof(::std::size_t) <= 2 ? 128u : 4096u};
enum class stage : unsigned
{
	prepare,
	encode,
	suffix
};

/** @brief Keeps the checks active in optimized builds. */
void check(bool condition) noexcept
{
	if (!condition)
	{
		::std::abort();
	}
}

struct trace
{
	bool borrowed{};
	::std::size_t overlap{}, entered{};
#if defined(__linux__)
	int probe_fd{-1};
	bool readable{};
#endif
};
struct field
{
	trace *events;
	::std::size_t size;
	unsigned char seed;
};
struct cursor
{
	::std::size_t offset{};
	unsigned stage{};
};

constexpr auto async_print_capture_define(fast_io::io_reserve_type_t<char, field>, field f) noexcept
{
	return f;
}
constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, field>) noexcept
{
	return fast_io::io_type<cursor>;
}
constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, field>) noexcept
{
	return ax::ordered_start_points<stage, 3, ax::point_kind::argument>{};
}
constexpr ::std::true_type async_print_prefixes_define(fast_io::io_reserve_type_t<char, field>) noexcept
{
	return {};
}
constexpr ::std::true_type async_print_lookahead_define(fast_io::io_reserve_type_t<char, field>) noexcept
{
	return {};
}

/** @brief Generates bytes from the captured configuration. Instrumentation records overlap independently of the result. */
ax::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, field>, cursor &c,
													 field const &f, char *p, char *end) noexcept
{
	if (c.stage < 2u)
	{
#if defined(__linux__)
		if (!c.stage && f.events->probe_fd >= 0)
		{
			// Give the kernel time to run a submitted SQE without driving another issuer turn.
			::pollfd fd{f.events->probe_fd, POLLIN, 0};
			int n;
			do
			{
				n = ::poll(&fd, 1, 500);
			} while (n < 0 && errno == EINTR);
			f.events->readable = n == 1 && (fd.revents & POLLIN);
		}
#endif
		++f.events->entered;
		return {p, false, ax::value_checkpoint::start(c.stage++)};
	}
	auto n{static_cast<::std::size_t>(end - p)};
	if (n > f.size - c.offset)
	{
		n = f.size - c.offset;
	}
	for (::std::size_t i{}; i != n; ++i)
	{
		p[i] = static_cast<char>((f.seed + c.offset + i) % 251u);
	}
	if (f.events->borrowed)
	{
		f.events->overlap += n;
	}
	c.offset += n;
	if (c.offset == f.size && c.stage++ == 2u)
	{
		return {p + n, false, ax::value_checkpoint::start(stage::suffix)};
	}
	return {p + n, c.offset == f.size};
}

struct sink
{
	char *bytes;
	::std::size_t size{}, chunk{}, limit{};
	bool split{}, delay{};
	trace events{};
};
struct sink_ref
{
	using output_char_type = char;
	sink *s;
};
constexpr sink_ref output_stream_ref_define(sink &s) noexcept
{
	return {&s};
}
constexpr bool async_output_accepts_prefixes_define(sink_ref r) noexcept
{
	return r.s->split;
}
constexpr ::std::true_type async_output_prefix_on_issuer_define(fast_io::io_type_t<sink_ref>) noexcept
{
	return {};
}

/** @brief Commits a short prefix only at completion so any premature source-window reuse corrupts the oracle. */
struct request : ax::details::request_link
{
	sink *s;
	::std::byte const *p;
	::std::size_t n;
	bool await_ready() const noexcept
	{
		return !s->delay;
	}
	bool await_suspend(::std::coroutine_handle<> h) noexcept
	{
		check(!s->events.borrowed);
		s->events.borrowed = true;
		continuation = h;
		ax::details::current_loop->ready.push(*this);
		return true;
	}
	ax::byte_completion await_resume() noexcept
	{
		s->events.borrowed = false;
		if (n > s->chunk)
		{
			n = s->chunk;
		}
		if (n > s->limit - s->size)
		{
			n = s->limit - s->size;
		}
		if (!n)
		{
			return {0, {ax::details::raise_invalid_progress, 0}};
		}
		::std::memcpy(s->bytes + s->size, p, n);
		s->size += n;
		return {n, {}};
	}
};
request async_write_some_define(sink_ref r, ::std::byte const *p, ::std::size_t n) noexcept
{
	return {{}, r.s, p, n};
}
void write_all_overflow_define(sink_ref, char const *, char const *) noexcept
{
	::std::abort();
}

/** @brief Compares each committed byte against the independent concatenation in argument order. */
void verify(sink const &s, ::std::size_t first, unsigned a, unsigned b, bool line) noexcept
{
	for (::std::size_t i{}; i != s.size; ++i)
	{
		unsigned expected{static_cast<unsigned>(i < first ? (i + a) % 251u : (i - first + b) % 251u)};
		if (line && i + 1u == s.size)
		{
			expected = '\n';
		}
		check(static_cast<unsigned char>(s.bytes[i]) == expected);
	}
}

/** @brief Varies the prefix source, selectors, record boundary, suspension and short-write length. */
void exercise(::std::uint32_t bits, char const *frozen, char *dest, bool witness = false)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	::std::size_t a{witness ? window + 11u : (bits >> 8u) % (3u * window + 1u)};
	::std::size_t b{witness ? 37u : (bits >> 14u) % (2u * window + 1u)};
	sink s{dest, 0, witness ? 97u : 1u + ((bits >> 5u) % 509u), a + b + 1u, bool(bits & 1u), bool(bits & 2u)};
	field second{&s.events, b, 93};
	bool line{(bits & 4u) == 0};
	if (line)
	{
		auto job{fast_io::io::println(::fast_io::mnp::async(s), ::fast_io::mnp::async(field{&s.events, a, 13}),
									  ::fast_io::mnp::async<stage::suffix, stage::prepare>(second))};
		using graph = typename decltype(job)::observable_points;
		static_assert(ax::point_precedes<graph>(ax::argument_subpoint<1, 0>, ax::argument_subpoint<1, 2>));
		static_assert(!ax::point_precedes<graph>(ax::argument_subpoint<0, 2>, ax::argument_subpoint<1, 0>));
		job.get();
		check(job.state(ax::argument_subpoint<1, 1>) == ax::point_state::unavailable);
	}
	else
	{
		auto job{fast_io::fmt::print<"{}{}">(::fast_io::mnp::async(s), ::std::string_view{frozen, a}, ::fast_io::mnp::async(second))};
		job.get();
	}
	check(!s.events.borrowed && s.size == a + b + line);
	verify(s, a, 13, 93, line);
	if (witness)
	{
		check((s.events.overlap != 0) == (s.split && s.delay));
	}
}

/** @brief A later formatter may start before an earlier write fails, while the unsent suffix stays private. */
void failure(char const *frozen, char *dest)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	for (bool delay : {false, true})
	{
		sink s{dest, 0, 17, 53, true, delay};
		auto job{fast_io::io::print(::fast_io::mnp::async(s), ::std::string_view{frozen, window}, ::fast_io::mnp::async(field{&s.events, 29, 2}))};
		try
		{
			job.get();
			::std::abort();
		}
#if defined(__HERBCEPTIONS__)
		catch throws(::std::error e)
		{
			check(e == ::std::parse_errc::invalid);
		}
#else
		catch (fast_io::error const &e)
		{
			check(e == fast_io::parse_code::invalid);
		}
#endif
		check(job.status().error && !s.events.borrowed && s.size == 53 && !::std::memcmp(dest, frozen, 53));
		check((job.state(ax::argument_subpoint<1, 0>) == ax::point_state::started) == delay);
	}
#else
	(void)frozen;
	(void)dest;
#endif
}

#if defined(__linux__)
/** @brief This fixture owns the pipe's only writer and explicitly accepts split records. */
struct exclusive_pipe
{
	using output_char_type = char;
	int fd;
	unsigned *requests;
};
enum class pipe_stage : unsigned
{
	write
};
constexpr exclusive_pipe output_stream_ref_define(exclusive_pipe p) noexcept
{
	return p;
}
constexpr auto async_output_levels_define(fast_io::io_type_t<exclusive_pipe>) noexcept
{
	return ax::ordered_start_points<pipe_stage, 1, ax::point_kind::transport>{};
}
constexpr bool async_output_accepts_prefixes_define(exclusive_pipe) noexcept
{
	return true;
}
constexpr ::std::true_type async_output_prefix_on_issuer_define(fast_io::io_type_t<exclusive_pipe>) noexcept
{
	return {};
}
inline auto async_write_some_define(exclusive_pipe p, ::std::byte const *first, ::std::size_t n) noexcept
{
	++*p.requests;
	return fast_io::async_write_some_define(fast_io::posix_io_observer{p.fd}, first, n);
}
void write_all_overflow_define(exclusive_pipe, char const *, char const *) noexcept
{
	::std::abort();
}

/** @brief Opens the full pipe only after the issuer had a chance to format the later field.
 * @details A serial implementation also gets its pipe space and exits, but fails the progress check.
 */
template <typename Job>
ax::task<void> drain(Job &job, int fd, ::std::size_t filler, unsigned &requests, bool &overlapped,
					 char *result, ::std::size_t size)
{
	for (unsigned i{}; i != 12u; ++i)
	{
		co_await ax::details::yield();
	}
	auto admitted{co_await job.template when_submitted<ax::output_point<0>>()};
	overlapped = requests == 1 && !admitted.done() && admitted.state(ax::output_point<0>) == ax::point_state::started &&
				 job.state(ax::argument_subpoint<1, 2>) == ax::point_state::started;
	char discard[1024];
	while (filler)
	{
		auto n{::read(fd, discard, filler < sizeof(discard) ? filler : sizeof(discard))};
		check(n > 0);
		filler -= static_cast<::std::size_t>(n);
	}
	while (size)
	{
		auto n{::read(fd, result, size)};
		if (n > 0)
		{
			result += n;
			size -= static_cast<::std::size_t>(n);
		}
		else
		{
			check(n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK));
			co_await ax::details::yield();
		}
	}
}

/** @brief Proves real POSIX backpressure and a completed suffix calculation before the first write can retire. */
void linux_pipe(char const *frozen, char *dest)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	int fds[2];
	check(fast_io::details::linux_private_pipe(fds, true) == 0);
	fast_io::posix_file read_end{fds[0]}, write_end{fds[1]};
	::std::size_t filler{};
	for (;;)
	{
		auto n{::write(fds[1], frozen, window)};
		if (n < 0)
		{
			check(errno == EAGAIN || errno == EWOULDBLOCK);
			break;
		}
		check(n > 0);
		filler += static_cast<::std::size_t>(n);
	}
	check(filler >= window);
	unsigned requests{};
	exclusive_pipe out{fds[1], &requests};
	trace events{};
	bool overlapped{};
	auto job{fast_io::io::print(::fast_io::mnp::async(out), ::std::string_view{frozen, window}, ::fast_io::mnp::async(field{&events, 73, 93}))};
	auto reader{drain(job, fds[0], filler, requests, overlapped, dest, window + 73)};
	ax::details::run(reader, job);
	reader.get();
	job.get();
	check(overlapped && requests >= 2u);
	verify(sink{dest, window + 73}, window, 13, 93, false);
}

/** @brief The kernel can deliver a prefix while its sole issuer is still inside the following formatter. */
void single_issuer_pipe(char const *frozen, char *dest)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	int fds[2];
	check(fast_io::details::linux_private_pipe(fds, true) == 0);
	fast_io::posix_file read_end{fds[0]}, write_end{fds[1]};
	unsigned requests{};
	exclusive_pipe out{fds[1], &requests};
	trace events{};
	events.probe_fd = fds[0];
	auto job{fast_io::io::print(::fast_io::mnp::async(out), ::std::string_view{frozen, window}, ::fast_io::mnp::async(field{&events, 0, 0}))};
	job.get();
	check(events.readable && requests == 1u);
	check(::read(fds[0], dest, window) == static_cast<ssize_t>(window) && !::std::memcmp(dest, frozen, window));
}
#endif
} // namespace fixture

int main(int argc, char **argv)
{
	using namespace fixture;
	char frozen[3 * window + 1], dest[5 * window + 3];
	for (::std::size_t i{}; i != sizeof(frozen); ++i)
	{
		frozen[i] = static_cast<char>((i + 13u) % 251u);
	}
	auto count{argc > 1 ? ::std::strtoul(argv[1], nullptr, 10) : 64ul};
	auto seed{argc > 2 ? static_cast<::std::uint32_t>(::std::strtoul(argv[2], nullptr, 10)) : 9671u};
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		for (unsigned i{}; i != 8u; ++i)
		{
			exercise(i, frozen, dest, true);
		}
		failure(frozen, dest);
#if defined(__linux__)
		linux_pipe(frozen, dest);
		single_issuer_pipe(frozen, dest);
#endif
		while (count--)
		{
			seed = 1664525u * seed + 1013904223u;
			exercise(seed, frozen, dest);
		}
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error)
	{
		return 1;
	}
#endif
}
