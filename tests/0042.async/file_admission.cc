/** @file @brief Distinguishes real submission and completion of one transport point on a full Linux pipe. */
#include <fast_io.h>
#if defined(__linux__)
#include <fcntl.h>
#include <unistd.h>
#include <cerrno>
#include <cstdlib>
namespace
{
namespace ax = fast_io::async;
void check(bool v)
{
	if (!v)
	{
		std::abort();
	}
}

/** @brief Starts the observation on the calling thread, as a coroutine from another runtime would. */
struct inline_observer
{
	struct promise_type
	{
		inline_observer get_return_object() const noexcept
		{
			return {};
		}
		std::suspend_never initial_suspend() const noexcept
		{
			return {};
		}
		std::suspend_never final_suspend() const noexcept
		{
			return {};
		}
		void return_void() const noexcept
		{}
		[[noreturn]] void unhandled_exception() const noexcept
		{
			std::abort();
		}
	};
};

/** @brief Observes a writable descriptor using only the public operation and the language await protocol. */
template <typename Job>
inline_observer observe_from_foreign_coroutine(Job &job, unsigned &wakes)
{
	auto status = co_await job.template when_submitted<ax::output_point<0>>();
	auto state = status.state(ax::output_point<0>);
	check(state == ax::point_state::submitted || state == ax::point_state::complete);
	++wakes;
}

/** @brief A backpressured writer cannot finish until this independently submitted observer drains the old bytes. */
template <typename Job>
ax::task<void> release_space(Job &job, int reader)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto admitted = co_await job.template when_submitted<ax::output_point<0>>();
	check(admitted.state(ax::output_point<0>) == ax::point_state::submitted && !admitted.done());
	char bytes[4096];
	check(::read(reader, bytes, sizeof(bytes)) == static_cast<ssize_t>(sizeof(bytes)));
}
} // namespace
#endif
void exercise()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
#if defined(__linux__)
	int ends[2];
	check(fast_io::details::linux_private_pipe(ends, true) == 0);
	fast_io::posix_file in{ends[0]}, out{ends[1]};
	char space[4096]{};
	{
		unsigned wakes{};
		auto job = fast_io::io::print(::fast_io::mnp::async(out), "x");
		observe_from_foreign_coroutine(job, wakes);
		job.get();
		check(wakes == 1 && ::read(ends[0], space, 1) == 1 && space[0] == 'x');
	}
	while (::write(ends[1], space, sizeof(space)) == static_cast<ssize_t>(sizeof(space)))
	{
	}
	check(errno == EAGAIN || errno == EWOULDBLOCK);
	auto job = fast_io::io::print(::fast_io::mnp::async(out), "n=", 42);
	using layout = decltype(job)::observable_points;
	static_assert(layout::count == 1 && layout::point(0) == ax::output_point<0>);
	static_assert(layout::kind(ax::output_point<0>) == ax::point_kind::transport);
	check(job.state(ax::output_point<0>) == ax::point_state::pending);
	auto reader = release_space(job, ends[0]);
	ax::details::run(reader, job);
	reader.get();
	job.get();
	check(job.state(ax::output_point<0>) == ax::point_state::complete);
	ssize_t n;
	do
	{
		n = ::read(ends[0], space, sizeof(space));
	} while (n == static_cast<ssize_t>(sizeof(space)));
	check(n == 4 && space[0] == 'n' && space[1] == '=' && space[2] == '4' && space[3] == '2');
#endif
}

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		exercise();
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	exercise();
#endif
}
