/** @file @brief Compares the same Boost.JSON traversal with ordinary output and an owning incremental print. */
#include <fast_io.h>
#include <boost/json.hpp>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <ctime>
#include <fstream>
#include <iterator>
#if defined(FAST_IO_BENCH_VTUNE)
#include <ittnotify.h>
#endif
#include <memory>
#include <string>

namespace json_bench
{
namespace json = boost::json;
using watch = std::chrono::steady_clock;
struct document
{
	json::value tree;
};
/** @brief The allocated document is actually const, including the tree that owns all descendants. */
struct frozen_document
{
	std::shared_ptr<document const> owner;
};
struct cursor
{
	json::serializer serializer;
	bool started{};
	/** @brief The serializer retains a pointer to a value owned by this operation for the entire traversal. */
	fast_io::context_print_result<char *> print_context_define(document const &doc, char *begin, char *end)
	{
		if (!started)
		{
			serializer.reset(&doc.tree);
			started = true;
		}
		auto piece{serializer.read(begin, static_cast<std::size_t>(end - begin))};
		return {begin + piece.size(), serializer.done()};
	}
	/** @brief Traverses the same retained immutable DOM without transferring its destructor to the issuer. */
	fast_io::context_print_result<char *> print_context_define(frozen_document const &doc, char *begin, char *end)
	{
		return print_context_define(*doc.owner, begin, end);
	}
};
/** @brief Supplies the identical JSON serializer to the synchronous and incremental APIs. */
constexpr auto print_context_type(fast_io::io_reserve_type_t<char, document>) noexcept
{
	return fast_io::io_type<cursor>;
}
/** @brief Boost's default memory resource owns this DOM; a copy detaches all strings, arrays and objects. */
document print_async_snapshot_define(fast_io::io_reserve_type_t<char, document>, document value)
{
	return value;
}

/** @brief Enables a producer whose snapshot keeps a genuinely immutable allocation alive. */
constexpr auto print_context_type(fast_io::io_reserve_type_t<char, frozen_document>) noexcept
{
	return fast_io::io_type<cursor>;
}
inline frozen_document print_async_snapshot_define(fast_io::io_reserve_type_t<char, frozen_document>, frozen_document v) noexcept
{
	return v;
}

/** @brief Captures the entire version before returning and gives its serializer a frame-local cursor. */
inline document async_print_capture_define(fast_io::io_reserve_type_t<char, document>, document v)
{
	return v;
}
inline constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, document>) noexcept
{
	return fast_io::io_type<cursor>;
}
inline auto async_print_step_define(fast_io::io_reserve_type_t<char, document>, cursor &state, document const &v, char *p, char *end)
{
	return state.print_context_define(v, p, end);
}
/** @brief Captures the entire version before returning and gives its serializer a frame-local cursor. */
inline frozen_document async_print_capture_define(fast_io::io_reserve_type_t<char, frozen_document>, frozen_document v)
{
	return v;
}
inline constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, frozen_document>) noexcept
{
	return fast_io::io_type<cursor>;
}
inline auto async_print_step_define(fast_io::io_reserve_type_t<char, frozen_document>, cursor &state, frozen_document const &v, char *p, char *end)
{
	return state.print_context_define(v, p, end);
}
/** @brief Uses the same immutable DOM and Boost serializer while exposing the first encoded chunk and logical EOF. */
struct observed_document
{
	frozen_document retained;
};
struct observed_cursor
{
	cursor encoder;
	bool terminal{};
};
inline observed_document async_print_capture_define(fast_io::io_reserve_type_t<char, observed_document>, observed_document v) noexcept
{
	return v;
}
inline constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, observed_document>) noexcept
{
	return fast_io::io_type<observed_cursor>;
}
inline constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, observed_document>) noexcept
{
	return fast_io::async::value_points<2, fast_io::async::value_dependency{0, 1}>{};
}
inline fast_io::async::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, observed_document>,
																		observed_cursor &s, observed_document const &doc, char *p, char *end)
{
	using event = fast_io::async::value_checkpoint;
	if (s.terminal)
	{
		return {p, true, event::reached(1)};
	}
	bool const first{!s.encoder.started};
	auto piece{s.encoder.print_context_define(doc.retained, p, end)};
	s.terminal = piece.done;
	if (first)
	{
		return {piece.iter, false, event::reached(0)};
	}
	if (piece.done)
	{
		return {piece.iter, true, event::reached(1)};
	}
	return {piece.iter, false};
}
struct metrics
{
	watch::time_point created, returned;
	long long max_gap{}, observations{}, first_checkpoint_ns{};
	bool complete{};
};
/** @brief Measures the maximum delay experienced by one runnable coroutine sharing the issuer. */
fast_io::async::task<void> peer(metrics &m)
{
	auto previous{m.created};
	for (;;)
	{
		auto now{watch::now()};
		m.max_gap = std::max(m.max_gap, static_cast<long long>(std::chrono::duration_cast<std::chrono::nanoseconds>(now - previous).count()));
		++m.observations;
		if (m.complete)
		{
			co_return;
		}
		previous = now;
		co_await fast_io::async::details::yield();
	}
}
/** @brief Keeps the completion observer on the same issuer that executes all formatting state. */
template <typename Job>
fast_io::async::task<void> join(Job &job, metrics &m)
{
	co_await std::move(job);
	m.complete = true;
}
/** @brief Times one genuine intermediate wait on the same issuer before joining logical completion. */
template <typename Job>
fast_io::async::task<void> join_first(Job &job, metrics &m)
{
	auto status{co_await job.template when<fast_io::async::argument_subpoint<0, 0>>()};
	if (status.state(fast_io::async::argument_subpoint<0, 0>) != fast_io::async::point_state::complete)
	{
		std::abort();
	}
	m.first_checkpoint_ns = std::chrono::duration_cast<std::chrono::nanoseconds>(watch::now() - m.created).count();
	co_await job;
	m.complete = true;
}
/** @brief Runs an ordinary producer to completion before giving the second root its turn. */
template <typename Work>
fast_io::async::task<void> sync_root(Work &work, metrics &m)
{
	work();
	m.complete = true;
	co_return;
}
/** @brief Starts one ready competitor only in the fairness configuration. */
template <typename Job>
void drive(Job &work, metrics &m, bool compete)
{
	if (compete)
	{
		auto other{peer(m)};
		fast_io::async::details::run(work, other);
		work.get();
		other.get();
	}
	else
	{
		work.get();
	}
}
/** @brief Returns CPU time charged to the issuer or to the complete process. */
long long cpu_time(clockid_t id)
{
	timespec t{};
	if (clock_gettime(id, &t))
	{
		std::abort();
	}
	return t.tv_sec * 1000000000LL + t.tv_nsec;
}
} // namespace json_bench
/** @brief Reads a preconstructed nested DOM outside the measurement and verifies the entire result afterwards. */
int main(int argc, char **argv)
{
	if (argc < 4 || argc > 5)
	{
		return 2;
	}
	using namespace json_bench;
	std::string_view mode{argv[1]}, layout{argv[2]};
	if (layout != "solo" && layout != "peer")
	{
		return 2;
	}
	std::ifstream input{argv[3], std::ios::binary};
	std::string payload{std::istreambuf_iterator<char>{input}, std::istreambuf_iterator<char>{}};
	document value{json::parse(payload)};
	auto gold{json::serialize(value.tree)};
	std::string bytes(gold.size(), '\0');
	frozen_document frozen;
	if (mode == "shared" || mode == "published" || mode == "observed")
	{
		frozen.owner = std::make_shared<document const>(std::move(value));
	}
	metrics m;
	auto process{cpu_time(CLOCK_PROCESS_CPUTIME_ID)}, issuer{cpu_time(CLOCK_THREAD_CPUTIME_ID)};
#if defined(FAST_IO_BENCH_VTUNE)
	__itt_resume();
#endif
#if defined(FAST_IO_BENCH_JSON_PROFILE_REPEATS)
	// A single PID keeps hardware sampling active while the same immutable DOM is serialized repeatedly.
	if (mode != "observed" && mode != "published" && mode != "shared")
	{
		return 2;
	}
	for (unsigned repeat{}; repeat != FAST_IO_BENCH_JSON_PROFILE_REPEATS; ++repeat)
#endif
	{
		fast_io::obuffer_view output{bytes};
		m = {};
		m.created = watch::now();
		if (mode == "move" || mode == "copy" || mode == "shared" || mode == "published" || mode == "observed")
		{
			auto finish = [&](auto &op) {
				asm volatile("" : : "g"(&op) : "memory");
				m.returned = watch::now();
				auto work{join(op, m)};
				drive(work, m, layout == "peer");
			};
			if (mode == "move")
			{
				auto job{fast_io::io::print(::fast_io::mnp::async(output), ::fast_io::mnp::async(std::move(value)))};
				finish(job);
			}
			else if (mode == "shared")
			{
				auto job{fast_io::io::print(::fast_io::mnp::async(output), ::fast_io::mnp::async(frozen))};
				finish(job);
			}
			else if (mode == "published" || mode == "observed")
			{
				auto job{fast_io::io::print(::fast_io::mnp::async(output), ::fast_io::mnp::async(observed_document{frozen}))};
				if (mode == "published")
				{
					finish(job);
				}
				else
				{
					asm volatile("" : : "g"(&job) : "memory");
					m.returned = watch::now();
					auto waiter{join_first(job, m)};
					drive(waiter, m, layout == "peer");
				}
			}
			else
			{
				auto job{fast_io::io::print(::fast_io::mnp::async(output), ::fast_io::mnp::async(value))};
				finish(job);
			}
		}
		else
		{
			auto render = [&] {
				if (mode == "sync")
				{
					fast_io::io::print(output, value);
				}
				else if (mode == "boost")
				{
					json::serializer writer;
					writer.reset(&value.tree);
					std::size_t used{};
					while (!writer.done())
					{
						auto n{std::min<std::size_t>(4096u, bytes.size() - used)};
						char final{};
						used += writer.read(n ? bytes.data() + used : &final, n ? n : 1u).size();
					}
					if (used != gold.size())
					{
						std::abort();
					}
				}
				else
				{
					std::abort();
				}
			};
			auto work{sync_root(render, m)};
			drive(work, m, layout == "peer");
			m.returned = watch::now();
		}
	}
	auto end{watch::now()};
#if defined(FAST_IO_BENCH_VTUNE)
	__itt_pause();
#endif
	issuer = cpu_time(CLOCK_THREAD_CPUTIME_ID) - issuer;
	process = cpu_time(CLOCK_PROCESS_CPUTIME_ID) - process;
	auto release_begin{watch::now()};
	frozen.owner.reset();
	value.tree = nullptr;
	auto release_ns{std::chrono::duration_cast<std::chrono::nanoseconds>(watch::now() - release_begin).count()};
	if (bytes != gold || json::parse(bytes) != json::parse(payload))
	{
		std::abort();
	}
	if (argc == 5)
	{
		std::ofstream copy{argv[4], std::ios::binary};
		copy.write(bytes.data(), bytes.size());
	}
	auto ns = [&](auto t) { return static_cast<long long>(std::chrono::duration_cast<std::chrono::nanoseconds>(t - m.created).count()); };
	std::printf("%zu,%lld,%lld,%lld,%lld,%lld,%lld,%lld,%lld\n", bytes.size(), ns(m.returned), ns(end), issuer, process, m.max_gap, m.observations, static_cast<long long>(release_ns), m.first_checkpoint_ns);
}
