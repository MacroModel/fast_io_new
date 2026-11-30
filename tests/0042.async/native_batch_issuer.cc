#include <fast_io.h>

#if defined(__linux__) && !defined(__SINGLE_THREAD__) && !defined(__NEWLIB__) && __has_include(<pthread.h>)
#include <fast_io_hosted/async/native_batch_issuer.h>
#include <pthread.h>

namespace
{
/** @brief Completes on the event-loop thread and records which thread executed its body. */
fast_io::async::task<unsigned> identify(::pthread_t &observed, unsigned value, bool *ran = nullptr)
{
	observed = ::pthread_self();
	if (ran) *ran = true;
	co_return value;
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
/** @brief Exercises the same domain and failure delivery as a device operation. */
fast_io::async::task<unsigned> fail()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
#if defined(__HERBCEPTIONS__)
	throw throws ::std::parse_errc::invalid;
#else
	throw fast_io::parse_code::invalid;
#endif
	co_return 0;
}
#endif

/** @brief Verifies ownership of lazy frames, completed values, errors, and a discarded batch. */
void check()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	using issuer_type = fast_io::async::details::native_batch_issuer<fast_io::native_thread, unsigned, 2>;
	::pthread_t first{}, second{};
	auto const producer{::pthread_self()};
	auto previous{producer};
	bool first_drained{}, second_drained{};
	{
		issuer_type owner;
		for (unsigned i{}; i != 1024; ++i)
		{
			owner.submit({identify(first, i), identify(second, i + 1)});
			auto done{owner.take()};
			if (done[0].get() != i || done[1].get() != i + 1 || !::pthread_equal(first, second) ||
				::pthread_equal(first, producer) || (i != 0u && !::pthread_equal(first, previous)))
			{
				fast_io::fast_terminate();
			}
			previous = first;
		}
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
		owner.submit({fail(), identify(second, 42)});
		auto results{owner.take()};
		if (results[1].get() != 42) fast_io::fast_terminate();
		try
		{
			(void)results[0].get();
			fast_io::fast_terminate();
		}
#if defined(__HERBCEPTIONS__)
		catch throws (::std::error e)
		{
			if (e != ::std::parse_errc::invalid) fast_io::fast_terminate();
		}
#else
		catch (fast_io::parse_code e)
		{
			if (e != fast_io::parse_code::invalid) fast_io::fast_terminate();
		}
#endif
#endif
		// Both writes to these observations happen before the destructor joins the issuer.
		owner.submit({identify(first, 1, &first_drained), identify(second, 2, &second_drained)});
	}
	if (!first_drained || !second_drained) fast_io::fast_terminate();
}
} // namespace
#endif

int main()
{
#if defined(__linux__) && !defined(__SINGLE_THREAD__) && !defined(__NEWLIB__) && __has_include(<pthread.h>)
#if defined(__HERBCEPTIONS__)
	try { check(); }
	catch throws (::std::error) { return 1; }
#else
	check();
#endif
#endif
}
