/** @file @brief Verifies precise scan errors, prefix commits and the two coroutine delivery boundaries. */
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include "../scan_outcome.h"
#include <type_traits>

namespace
{
namespace ax = fast_io::async;
using fast_io::parse_code;

/** @brief Explicit Boolean template arguments used to request an incompatible return contract. */
template <bool Report, typename Source>
concept accepts_report = requires(Source &source, unsigned &target) {
	fast_io::io::scan<Report>(source, target);
};
using marked_source = decltype(::fast_io::mnp::async(::std::declval<fast_io::ibuffer_view &>()));
static_assert(!accepts_report<true, fast_io::ibuffer_view> && !accepts_report<false, marked_source>);
static_assert(::std::is_void_v<decltype(fast_io::io::scan(::std::declval<fast_io::ibuffer_view &>(),
														  ::std::declval<unsigned &>()))>);

/** @brief Exercises the old range parser during constant evaluation, including its unconsumed delimiter. */
constexpr bool range_parser()
{
	constexpr char text[]{"42!"};
	unsigned value{};
	auto result = fast_io::parse_by_scan(text, text + 3, value);
	return result.code == parse_code::ok && result.iter == text + 2 && value == 42;
}
static_assert(range_parser());

/** @brief A coroutine join observes the same error as blocking consumption. */
template <typename Job>
ax::task<void> join(Job &job) FAST_IO_TEST_THROWS
{
	co_await job;
}

/** @brief Checks the exact error domain at the public boundary, including in a dual-enabled build. */
template <typename F>
bool delivers(parse_code expected, F &&operation)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		operation();
	}
	catch throws(::std::error error)
	{
		return error == static_cast<::std::parse_errc>(expected);
	}
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try
	{
		operation();
	}
	catch (fast_io::error error)
	{
		return error == expected;
	}
#else
	operation();
#endif
	return expected == parse_code::ok;
}

/** @brief Checks whether the second target's failure leaves the first target committed through each entry. */
template <typename Char, ::std::size_t N>
bool record(char const (&text)[N], parse_code expected)
{
	Char storage[N]{};
	for (::std::size_t i{}; i != N; ++i)
	{
		storage[i] = static_cast<Char>(text[i]);
	}
	for (unsigned mode{}; mode != 3; ++mode)
	{
		fast_io::basic_ibuffer_view<Char> in{storage, storage + N - 1};
		unsigned first{81}, second{82};
		auto scan = [&]() FAST_IO_TEST_THROWS {
			if (mode == 0)
			{
				fast_io::io::scan(in, first, second);
			}
			else
			{
				auto job = fast_io::io::scan(::fast_io::mnp::async(in), first, second);
				static_assert(::std::is_void_v<decltype(job.get())>);
				if (mode == 1)
				{
					job.get();
				}
				else
				{
					join(job).get();
				}
			}
		};
		if (!delivers(expected, scan) || first != 12 || second != (expected == parse_code::ok ? 34u : 82u))
		{
			return false;
		}
	}
	return true;
}

/** @brief Exposes two successive windows and records target values when the scanner asks for more input. */
struct split_input
{
	using input_char_type = char;
	char const *begin;
	char const *current;
	char const *end;
	char const *limit;
	unsigned *first;
	unsigned *second;
	unsigned refills{};
	unsigned first_at_refill{}, second_at_refill{};
};

constexpr split_input &input_stream_ref_define(split_input &in) noexcept
{
	return in;
}
constexpr auto async_input_levels_define(fast_io::io_type_t<split_input>) noexcept
{
	return ax::file_points<ax::point_kind::buffer>{};
}
constexpr char const *ibuffer_begin(split_input &in) noexcept
{
	return in.begin;
}
constexpr char const *ibuffer_curr(split_input &in) noexcept
{
	return in.current;
}
constexpr char const *ibuffer_end(split_input &in) noexcept
{
	return in.end;
}
constexpr void ibuffer_set_curr(split_input &in, char const *p) noexcept
{
	in.current = p;
}

bool ibuffer_underflow(split_input &in) noexcept
{
	if (!in.refills++)
	{
		in.first_at_refill = *in.first;
		in.second_at_refill = *in.second;
	}
	if (in.end == in.limit)
	{
		return false;
	}
	in.begin = in.current = in.end;
	in.end = in.limit;
	return true;
}

/** @brief Routes this instrumented endpoint through the production integer tuple probe. */
bool input_stream_try_scan_define(split_input &in, unsigned &a, unsigned &b) noexcept
{
	return fast_io::details::io_buffer::try_scan_integer_window(in, a, b);
}

/** @brief Compares a grouped call with two ordinary calls at every split, including values visible to refill. */
template <::std::size_t N>
bool compare_splits(char const (&text)[N], parse_code expected)
{
	for (::std::size_t split{}; split != N; ++split)
	{
		for (bool marked : {false, true})
		{
			for (bool repeated : {false, true})
			{
				unsigned a{81}, b{82}, x{81}, y{82};
				split_input grouped{text, text, text + split, text + N - 1, &a, repeated ? &a : &b};
				split_input ordinary{text, text, text + split, text + N - 1, &x, repeated ? &x : &y};
				if (!delivers(expected, [&]() FAST_IO_TEST_THROWS {
						if (marked)
						{
							fast_io::io::scan(::fast_io::mnp::async(grouped), a, *grouped.second).get();
						}
						else
						{
							fast_io::io::scan(grouped, a, *grouped.second);
						}
					}) ||
					!delivers(expected, [&]() FAST_IO_TEST_THROWS {
						fast_io::io::scan(ordinary, x);
						fast_io::io::scan(ordinary, *ordinary.second);
					}))
				{
					return false;
				}
				if (a != x || b != y || grouped.current != ordinary.current || grouped.refills != ordinary.refills ||
					grouped.first_at_refill != ordinary.first_at_refill || grouped.second_at_refill != ordinary.second_at_refill)
				{
					return false;
				}
			}
		}
	}
	return true;
}

/** @brief Checks the committed prefix at the refill occurring between the digits of the second target. */
bool second_field_continues()
{
	constexpr char text[]{"12 34 "};
	unsigned a{81}, b{82};
	split_input in{text, text, text + 4, text + 6, &a, &b};
	if (input_stream_try_scan_define(in, a, b) || in.current != text || a != 81 || b != 82)
	{
		return false;
	}
	return delivers(parse_code::ok, [&]() FAST_IO_TEST_THROWS { fast_io::io::scan(in, a, b); }) &&
		   in.refills == 1 && in.first_at_refill == 12 && in.second_at_refill == 82 &&
		   a == 12 && b == 34 && in.current == text + 5;
}
} // namespace

int main()
{
	if (!record<char>("12 34", parse_code::ok) || !record<char16_t>("12 34", parse_code::ok))
	{
		return 1;
	}
	if (!second_field_continues() || !compare_splits("12 34 ", parse_code::ok) || !compare_splits("12 34", parse_code::ok) ||
		!compare_splits("12345678 87654321    ", parse_code::ok))
	{
		return 5;
	}
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	if (!compare_splits("12 ", parse_code::end_of_file) || !compare_splits("12 !", parse_code::invalid) ||
		!compare_splits("12 99999999999999999999999999 ", parse_code::overflow))
	{
		return 6;
	}
	if (!record<char>("12 ", parse_code::end_of_file) || !record<char8_t>("12 !", parse_code::invalid) ||
		!record<char32_t>("12 99999999999999999999999999999", parse_code::overflow))
	{
		return 2;
	}
	if (!delivers(parse_code::invalid, []() FAST_IO_TEST_THROWS { (void)fast_io::to<unsigned>("?"); }))
	{
		return 3;
	}
	unsigned n{};
	if (!delivers(parse_code::overflow, [&]() FAST_IO_TEST_THROWS { fast_io::inplace_to(n, "999999999999999999999"); }))
	{
		return 4;
	}
#endif
}
