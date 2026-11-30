/** @file @brief Checks the per-range issuer opt-in and the untouched blocking fallback. */
#include <fast_io.h>
#if defined(__linux__) && !defined(__SINGLE_THREAD__) && !defined(__NEWLIB__)
#include <array>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <unistd.h>

namespace test
{
enum class behavior
{
	record_only,
	accept,
	decline,
	fail
};
struct state
{
	std::array<char, 16000> bytes{};
	std::size_t size{};
	unsigned attempts{}, regular_writes{};
	bool peer_ran{};
};
template <behavior B>
struct endpoint
{
	state *s;
};
template <behavior B>
struct ref
{
	using output_char_type = char;
	state *s;
};
template <behavior B>
constexpr ref<B> output_stream_ref_define(endpoint<B> out) noexcept
{
	return {out.s};
}

/** @brief Stores an accepted prefix in bounded memory for an independent byte comparison. */
void store(state &s, char const *first, char const *last) noexcept
{
	auto n{static_cast<std::size_t>(last - first)};
	if (n > s.bytes.size() - s.size)
	{
		std::abort();
	}
	std::memcpy(s.bytes.data() + s.size, first, n);
	s.size += n;
}
/** @brief Counts fallback writes and copies each complete range once. */
template <behavior B>
void write_all_overflow_define(ref<B> out, char const *first, char const *last) noexcept
{
	++out.s->regular_writes;
	store(*out.s, first, last);
}
/** @brief Detects accidental dispatch to a record-only customization during transmit. */
template <behavior B>
bool async_write_record_on_issuer_define(ref<B>, char const *, char const *, fast_io::async::native_error &) noexcept
{
	// This CPO is allowed to treat a complete printed record specially.
	std::abort();
}

/** @brief Models a completed range, a side-effect-free decline, or a committed prefix followed by failure. */
template <behavior B>
	requires(B != behavior::record_only)
bool async_write_range_on_issuer_define(ref<B> out, char const *first, char const *last, fast_io::async::native_error &error) noexcept
{
	++out.s->attempts;
	if constexpr (B == behavior::decline)
	{
		return false;
	}
	if constexpr (B == behavior::fail)
	{
		store(*out.s, first, first + 1);
		error = {fast_io::async::details::raise_invalid_progress, 0u};
	}
	else
	{
		store(*out.s, first, last);
	}
	return true;
}
static_assert(!fast_io::async::issuer_range_output<ref<behavior::record_only>, char>);
static_assert(fast_io::async::issuer_record_output<ref<behavior::record_only>, char>);
fast_io::async::task<void> peer(state &s)
{
	s.peer_ran = true;
	co_return;
}
/** @brief Checks which customization ran, the committed bytes and the delivered error domain. */
template <behavior B>
void run(int input, std::array<char, 16000> const &expected, bool batch)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	state s;
	endpoint<B> out{&s};
	if (::lseek(input, 0, SEEK_SET) != 0)
	{
		std::abort();
	}
	fast_io::posix_io_observer in{input};
	auto op{fast_io::io::transmit(fast_io::async::async(in), out)};
	if constexpr (B != behavior::fail)
	{
		if (batch)
		{
			auto other{peer(s)};
			fast_io::async::details::run(op, other);
			other.get();
		}
		auto progress{op.get()};
		if (progress.transmitted != expected.size() || s.bytes != expected || s.peer_ran != batch)
		{
			std::abort();
		}
		bool const should_probe{B != behavior::record_only && !batch};
		bool const should_fallback{!should_probe || B == behavior::decline};
		if ((s.attempts != 0) != should_probe || (s.regular_writes != 0) != should_fallback)
		{
			std::abort();
		}
	}
	else
	{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
		try
		{
			(void)op.get();
			std::abort();
		}
#if defined(__HERBCEPTIONS__)
		catch throws(std::error failure)
		{
			if (failure != std::parse_errc::invalid)
			{
				std::abort();
			}
		}
#else
		catch (fast_io::error failure)
		{
			if (failure != fast_io::parse_code::invalid)
			{
				std::abort();
			}
		}
#endif
		if (s.attempts != 1 || s.regular_writes || s.size != 1 || s.bytes[0] != expected[0])
		{
			std::abort();
		}
#endif
	}
}

/** @brief Exercises both an isolated root and two independent roots sharing an issuer. */
void verify()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto *f{std::tmpfile()};
	std::array<char, 16000> expected{};
	for (std::size_t i{}; i != expected.size(); ++i)
	{
		expected[i] = static_cast<char>(i * 13u);
	}
	if (!f || std::fwrite(expected.data(), 1, expected.size(), f) != expected.size() || std::fflush(f))
	{
		std::abort();
	}
	int const fd{fileno(f)};
	for (bool batch : {false, true})
	{
		run<behavior::accept>(fd, expected, batch);
		run<behavior::decline>(fd, expected, batch);
		run<behavior::record_only>(fd, expected, batch);
	}
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
	run<behavior::fail>(fd, expected, false);
#endif
	if (std::fclose(f))
	{
		std::abort();
	}
}
} // namespace test
#endif

int main()
{
#if defined(__linux__) && !defined(__SINGLE_THREAD__) && !defined(__NEWLIB__)
#if defined(__HERBCEPTIONS__)
	try
	{
		test::verify();
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	test::verify();
#endif
#endif
}
