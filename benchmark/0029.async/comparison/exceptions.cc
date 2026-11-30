/** @file @brief Measures native completion delivery and a nested thrown error on one issuer without kernel latency. */
#include "counter_window.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <string_view>
#include <fast_io_freestanding.h>

namespace error_benchmark
{
/** @brief Raises the same parse-domain error in the active exception model. */
[[noreturn]] void raise(::std::uint_least32_t)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
#if defined(__HERBCEPTIONS__)
	throw throws ::std::parse_errc::invalid;
#else
	::fast_io::throw_parse_code(::fast_io::parse_code::invalid);
#endif
}
/** @brief Stores byte totals independently of the completion result returned to the caller. */
struct device
{
	using output_char_type = char;
	::std::size_t *total;
	bool fail;
};
/** @brief Normalizes the test endpoint without changing ownership of its byte counter. */
constexpr device output_stream_ref_define(device d) noexcept
{
	return d;
}
/** @brief Returns a synchronously available completion with the runtime-selected outcome. */
struct done
{
	::fast_io::async::byte_completion result;
	/** @brief Reports a completion already produced by this in-memory endpoint. */
	bool await_ready() const noexcept
	{
		return true;
	}
	/** @brief Requires no issuer registration for this immediate request. */
	bool await_suspend(::std::coroutine_handle<>) const noexcept
	{
		return false;
	}
	/** @brief Publishes the recorded error or byte count to the transfer loop. */
	auto await_resume() noexcept
	{
		return result;
	}
};
/** @brief Returns the selected error or commits the requested byte count without kernel I/O. */
[[gnu::noinline]] done async_write_some_define(device d, ::std::byte const *, ::std::size_t n) noexcept
{
	if (d.fail)
	{
		return {{0, {raise, 0}}};
	}
	*d.total += n;
	return {{n, {}}};
}
/** @brief Forces a thrown exception to leave a child coroutine before the root consumes it. */
[[gnu::noinline]] ::fast_io::async::task<void> child(bool fail)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	co_await ::fast_io::async::details::yield();
	if (fail)
	{
		raise(0);
	}
}
/** @brief Preserves one nested await boundary in the unwinding comparison. */
::fast_io::async::task<void> parent(bool fail)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	co_await child(fail);
}
/** @brief Exposes a data-dependent return mask across a real call with a constant success discriminant. */
extern "C" [[gnu::noinline]] unsigned carry_step(unsigned value)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	return (value * 33u + 17u) & 0xffffffu;
}

#if defined(__cpp_exceptions)
/** @brief Sends an ordinary C++ exception through the promise, including in a dual-ABI executable. */
[[gnu::noinline]] ::fast_io::async::task<void> legacy_child()
{
	co_await ::fast_io::async::details::yield();
	throw 739;
}

/** @brief Recovers the original legacy payload after any Herbception adapter at the await boundary. */
bool observe_legacy()
{
	try
	{
#if defined(__HERBCEPTIONS__)
		try
		{
			legacy_child().get();
		}
		catch throws(::std::error failure)
		{
			failure.throw_legacy_exception();
		}
#else
		legacy_child().get();
#endif
	}
	catch (int value)
	{
		return value == 739;
	}
	return false;
}
#endif

} // namespace error_benchmark
/** @brief Checks each error/value while timing repeated operations, then prints nanoseconds per call. */
int main(int argc, char **argv)
{
	using namespace error_benchmark;
	if (argc != 3)
	{
		return 2;
	}
	::std::string_view const mode{argv[1]};
	bool const direct{mode == "ok" || mode == "fail"}, nested{mode == "throw" || mode == "nested-ok" || mode == "mixed64"};
	bool const legacy{mode == "legacy"}, carry{mode == "carry"};
	if (!direct && !nested && !legacy && !carry)
	{
		return 2;
	}
#if !defined(__cpp_exceptions)
	if (legacy)
	{
		return 2;
	}
#endif
	unsigned const repetitions{static_cast<unsigned>(::std::strtoul(argv[2], nullptr, 10))};
	if (!repetitions)
	{
		return 2;
	}
	::std::size_t total{}, errors{};
	unsigned state{repetitions}, reference{state};
	device stream{&total, mode == "fail"};
	fast_io_bench::counter_window counters;
	counters.change("enable\n");
	auto const start{::std::chrono::steady_clock::now()};
	for (unsigned n{}; n != repetitions; ++n)
	{
#if defined(__cpp_exceptions) || defined(__HERBCEPTIONS__)
		try
		{
#endif
			if (carry)
			{
				state = carry_step(state);
			}
#if defined(__cpp_exceptions)
			else if (legacy)
			{
				if (!observe_legacy())
				{
					return 3;
				}
				++errors;
			}
#endif
			else if (nested)
			{
				parent(mode == "throw" || (mode == "mixed64" && (n & 63u) == 0)).get();
			}
			else
			{
#if defined(FAST_IO_BENCH_SINGLE_STAGE)
				::fast_io::io::print(::fast_io::async::async(stream), "x").get();
#else
				::fast_io::io::print(::fast_io::async::async(stream), "x").get();
#endif
			}
#if defined(__cpp_exceptions) || defined(__HERBCEPTIONS__)
		}
#if defined(__HERBCEPTIONS__)
		catch throws(::std::error e)
		{
			if (!(e == ::std::parse_errc::invalid))
			{
				return 3;
			}
#else
		catch (::fast_io::error const &e)
		{
			if (e.domain != ::fast_io::parse_domain_value || e.code != static_cast<::std::size_t>(::fast_io::parse_code::invalid))
			{
				return 3;
			}
#endif
			++errors;
		}
#endif
	}
	auto const elapsed{::std::chrono::duration<double, ::std::nano>(::std::chrono::steady_clock::now() - start).count()};
	counters.change("disable\n");
	// Validate all payload bytes, exception domains, failure times and the scalar recurrence outside the timer.
	if (carry)
	{
		for (unsigned i{}; i != repetitions; ++i)
		{
			reference = (reference * 33u + 17u) & 0xffffffu;
		}
	}
	auto expected_errors{mode == "mixed64" ? (static_cast<::std::uint64_t>(repetitions) + 63u) / 64u : (mode == "throw" || mode == "fail" || legacy ? repetitions : 0u)};
	if (state != reference || total != (mode == "ok" ? repetitions : 0u) || errors != expected_errors)
	{
		return 4;
	}
	::std::printf("%s,%u,%.2f\n", argv[1], repetitions, elapsed / repetitions);
}
