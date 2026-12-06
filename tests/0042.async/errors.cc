#include <fast_io_freestanding.h>

namespace
{
/** @brief Verifies promise storage for nontrivial, move-only and non-default-constructible results. */
struct result
{
	int value;
	int *live;
	result() = delete;
	result(result const &) = delete;
	/** @brief Starts tracking one result lifetime. */
	result(int number, int &counter) noexcept : value(number), live(&counter)
	{
		++*live;
	}
	/** @brief Transfers the tracked lifetime without duplicating it. */
	result(result &&other) noexcept : value(other.value), live(other.live)
	{
		other.live = nullptr;
	}
	/** @brief Ends the tracked lifetime in whichever object owns it. */
	~result()
	{
		if (live)
		{
			--*live;
		}
	}
};

/** @brief Returns a move-only result through a completed coroutine. */
::fast_io::async::task<result> published(int &counter)
{
	co_return result{73, counter};
}

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Throws a distinguishable standard C++ exception through the coroutine promise. */
::fast_io::async::task<void> standard_failure()
{
	co_await ::fast_io::async::details::yield();
	throw 739;
}
#endif

#if defined(__HERBCEPTIONS__)
/** @brief Delivers a deterministic error escaping the body through unhandled_herbception. */
::fast_io::async::task<int> deterministic_failure() throws
{
	co_await ::fast_io::async::details::yield();
	throw throws ::std::errc::broken_pipe;
}

/** @brief Forwards the child's deterministic failure across a second coroutine boundary. */
::fast_io::async::task<int> nested_failure() throws
{
	co_return co_await deterministic_failure();
}
#endif
} // namespace

/** @brief Checks both delivery boundaries and cleanup after successful consumption or discarding a finished result. */
int main()
{
	int live{};
	{
		auto job{published(live)};
		::fast_io::async::details::run(job);
		if (live != 1 || job.get().value != 73)
		{
			return 1;
		}
		if (live != 0)
		{
			return 1;
		}
	}
	{
		auto discard{published(live)};
		::fast_io::async::details::run(discard);
	}
	if (live != 0)
	{
		return 2;
	}
	auto invoked{::fast_io::async::invoke([&live] { return result{17, live}; })};
	if (invoked.get().value != 17 || live != 1)
	{
		return 9;
	}
	if (live != 0)
	{
		return 10;
	}
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	auto legacy{standard_failure()};
	::fast_io::async::details::run(legacy);
	try
	{
#if defined(__HERBCEPTIONS__)
		try
		{
			legacy.get();
			return 3;
		}
		catch throws(::std::error failure)
		{
			failure.throw_legacy_exception();
		}
#else
		legacy.get();
		return 3;
#endif
	}
	catch (int value)
	{
		if (value != 739)
		{
			return 4;
		}
	}
#endif
#if defined(__HERBCEPTIONS__)
	// A failure while constructing an operation must survive the ordinary class return ABI.
	auto early{::fast_io::async::details::make_io_operation([]() throws -> ::fast_io::async::task<int> {
		throw throws ::std::errc::permission_denied;
	})};
	try
	{
		(void)early.get();
		return 7;
	}
	catch throws(::std::error error)
	{
		if (!(error == ::std::errc::permission_denied))
		{
			return 8;
		}
	}
	auto failure{nested_failure()};
	::fast_io::async::details::run(failure);
	try
	{
		(void)failure.get();
		return 5;
	}
	catch throws(::std::error error)
	{
		if (!(error == ::std::errc::broken_pipe))
		{
			return 6;
		}
	}
#endif
	return 0;
}
