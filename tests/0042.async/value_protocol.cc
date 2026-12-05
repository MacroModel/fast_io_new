/** @file @brief Exercises async-only and dual-protocol values, capture, field commits, EOF and partial ordering. */
#include <fast_io.h>
#include "../scan_outcome.h"
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include <cstdlib>
#include <string>

namespace value_test
{
namespace ax = fast_io::async;
/** @brief Owns mutable text. The sync formatter intentionally produces different bytes to detect wrong dispatch. */
struct text
{
	std::string bytes;
	unsigned chunk;
};
struct cursor
{
	std::size_t offset{};
};
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, text>) noexcept
{
	return 1;
}
inline char *print_reserve_define(fast_io::io_reserve_type_t<char, text>, char *p, text const &) noexcept
{
	*p = 'S';
	return p + 1;
}
/** @brief Captures a deep copy for lvalues and transfers ownership from rvalues at issue. */
inline text async_print_capture_define(fast_io::io_reserve_type_t<char, text>, text v)
{
	return v;
}
inline constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, text>) noexcept
{
	return fast_io::io_type<cursor>;
}
inline fast_io::context_print_result<char *> async_print_step_define(fast_io::io_reserve_type_t<char, text>, cursor &s, text const &data, char *p, char *last) noexcept
{
	auto n = data.bytes.size() - s.offset;
	if (data.chunk < n)
	{
		n = data.chunk;
	}
	if (static_cast<std::size_t>(last - p) < n)
	{
		n = static_cast<std::size_t>(last - p);
	}
	for (std::size_t j{}; j < n; ++j)
	{
		p[j] = data.bytes[s.offset + j];
	}
	s.offset += n;
	return {p + n, s.offset == data.bytes.size()};
}

/** @brief Binds one delimited field, owning the delimiter and borrowing only the result object. */
struct target
{
	std::string *dest;
	char delimiter;
};
struct parser
{
	std::string prefix;
};
inline target async_scan_bind_define(fast_io::io_reserve_type_t<char, target>, target t) noexcept
{
	return t;
}
inline constexpr auto async_scan_cursor_type(fast_io::io_reserve_type_t<char, target>) noexcept
{
	return fast_io::io_type<parser>;
}
inline fast_io::parse_result<char const *> async_scan_step_define(fast_io::io_reserve_type_t<char, target>,
																  parser &s, target const &t, char const *p, char const *last)
{
	for (; p != last; ++p)
	{
		if (*p == t.delimiter)
		{
			return {p + 1, fast_io::parse_code::ok};
		}
		if (*p == '!')
		{
			return {p, fast_io::parse_code::invalid};
		}
		s.prefix.push_back(*p);
	}
	return {p, fast_io::parse_code::partial};
}
inline fast_io::parse_code async_scan_eof_define(fast_io::io_reserve_type_t<char, target>, parser &s, target const &) noexcept
{
	return s.prefix.empty() ? fast_io::parse_code::end_of_file : fast_io::parse_code::ok;
}
inline void async_scan_commit_define(fast_io::io_reserve_type_t<char, target>, parser &s, target const &t) noexcept
{
	*t.dest = static_cast<std::string &&>(s.prefix);
}

/** @brief Reuses the producer and consumer while exposing their results only at the final join. */
struct silent_text
{
	text value;
};
struct silent_target
{
	target value;
};
inline text async_print_capture_define(fast_io::io_reserve_type_t<char, silent_text>, silent_text t)
{
	return std::move(t.value);
}
inline constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, silent_text>) noexcept
{
	return ax::value_points<0>{};
}
inline target async_scan_bind_define(fast_io::io_reserve_type_t<char, silent_target>, silent_target t) noexcept
{
	return t.value;
}
inline constexpr auto async_scan_points_define(fast_io::io_reserve_type_t<char, silent_target>) noexcept
{
	return ax::value_points<0>{};
}

/** @brief A synchronous-only formatter and parser must not enter either async overload. */
struct legacy
{};
inline constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, legacy>) noexcept
{
	return 1;
}
inline char *print_reserve_define(fast_io::io_reserve_type_t<char, legacy>, char *p, legacy) noexcept
{
	*p = 'x';
	return p + 1;
}
template <typename V>
concept can_print = requires(fast_io::obuffer_view &f, V &v) { fast_io::io::print(f, ::fast_io::mnp::async(v)); };
template <typename V>
concept can_scan = requires(fast_io::ibuffer_view &f, V &v) { fast_io::io::scan(f, ::fast_io::mnp::async(v)); };
static_assert(!can_print<legacy> && !can_scan<legacy> && !can_print<target> && !can_scan<text>);
static_assert(!ax::async_scannable<char, std::string const &> && !ax::async_scannable<char, std::string>);
static_assert(!ax::async_printable<char, int (&)[4]> && !can_print<int> && !can_scan<int>);
static_assert(can_print<text> && can_scan<target> && !ax::async_printable<char16_t, text>);
using owned_text = decltype(::fast_io::mnp::async(text{}));
using borrowed_text = decltype(::fast_io::mnp::async(std::declval<text &>()));
static_assert(std::same_as<decltype(ax::details::value_operand(std::declval<owned_text const &&>())), text const &&>);
static_assert(std::same_as<decltype(ax::details::value_operand(std::declval<borrowed_text const &&>())), text &>);
inline void check(bool v)
{
	if (!v)
	{
		std::abort();
	}
}

template <typename Op>
ax::task<void> wait_for_first(Op &op, std::string &destination, std::string const &expected)
{
	auto snapshot = co_await op.template when<ax::argument_point<0>>();
	check(!snapshot.done() && snapshot.state(ax::argument_point<1>) == ax::point_state::pending);
	check(destination == expected);
}

/** @brief Separately marks a value, an endpoint, or both without changing the other file's synchronous contract. */
void selections()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	char data[64]{};
	fast_io::obuffer_view out{data, data + 64};
	{
		char bytes[8]{};
		fast_io::obuffer_view sink{bytes, bytes + 8};
		auto write = fast_io::io::print(sink, ::fast_io::mnp::async(silent_text{{"v,", 1}}));
		static_assert(decltype(write)::observable_points::count == 1);
		write.get();
		std::string parsed;
		fast_io::ibuffer_view source{bytes, bytes + sink.size()};
		auto read = fast_io::io::scan(source, ::fast_io::mnp::async(silent_target{{&parsed, ','}}));
		static_assert(decltype(read)::observable_points::count == 1);
		read.get();
		check(parsed == "v" && read.state(ax::argument_point<0>) == ax::point_state::unavailable);
	}
	text t{"xy", 1};
	fast_io::io::print(out, t);
	auto plain = fast_io::io::print(::fast_io::mnp::async(out), t);
	static_assert(decltype(plain)::observable_points::count == 1);
	plain.get();
	auto both_spellings = fast_io::io::print(out, t, ::fast_io::mnp::async(t));
	both_spellings.get();
	auto one = fast_io::io::print(out, "[", ::fast_io::mnp::async(t), "]");
	t.bytes = "changed";
	one.get();
	auto two = fast_io::io::print(::fast_io::mnp::async(out), ::fast_io::mnp::async(t));
	two.get();
	check(std::string_view(data, out.size()) == "SSSxy[xy]changed");
	char formatted[48]{};
	fast_io::obuffer_view format_out{formatted, formatted + 48};
	auto formatted_op = fast_io::fmt::print<"{{{}:{}}}">(::fast_io::mnp::async(format_out), 7, ::fast_io::mnp::async(t));
	t.bytes.assign(80, 'x');
	formatted_op.get();
	check(std::string_view(formatted, format_out.size()) == "{7:changed}");
	check(formatted_op.state(ax::argument_point<1>) == ax::point_state::complete);
	std::string result;
	std::string src{"1,2;"};
	fast_io::ibuffer_view in{src};
	auto p = fast_io::io::scan(in, ::fast_io::mnp::async(target{&result, ','}), ::fast_io::mnp::async(target{&result, ';'}));
	using graph = typename decltype(p)::observable_points;
	static_assert(ax::point_precedes<graph>(ax::argument_point<0>, ax::argument_point<1>));
	p.get();
	check(result == "2");
	std::string mixed_src{"123 field;"};
	fast_io::ibuffer_view mixed_input{mixed_src};
	unsigned integer{};
	auto mixed = fast_io::io::scan(::fast_io::mnp::async(mixed_input), integer, ::fast_io::mnp::async(target{&result, ';'}));
	mixed.get();
	check(integer == 123 && result == " field");
	for (unsigned a{}; a < 4; ++a)
	{
		char copy[8]{};
		fast_io::obuffer_view sink{copy, copy + 8};
		fast_io::ibuffer_view source{src};
		if (a == 0)
		{
			(void)fast_io::io::transmit(source, sink);
		}
		else if (a == 1)
		{
			(void)fast_io::io::transmit(::fast_io::mnp::async(source), sink).get();
		}
		else if (a == 2)
		{
			(void)fast_io::io::transmit(source, ::fast_io::mnp::async(sink)).get();
		}
		else
		{
			(void)fast_io::io::transmit(::fast_io::mnp::async(source), ::fast_io::mnp::async(sink)).get();
		}
		check(std::string_view(copy, sink.size()) == src);
	}
}
void exercise(unsigned seed, unsigned count)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	for (unsigned k{}; k < count; ++k)
	{
		seed = seed * 1664525u + 1013904223u;
		std::string original((seed >> 8) % 29u, static_cast<char>('a' + seed % 26));
		text t{original, 1u + (seed % 6)};
		char storage[96]{};
		fast_io::obuffer_view out{storage, storage + sizeof storage};
		unsigned digit = seed % 10;
		auto op = fast_io::io::print(::fast_io::mnp::async(out), digit, ::fast_io::mnp::async(t), "|", ::fast_io::mnp::async(t));
		digit = 42;
		t.bytes.assign(93, 'z');
		t.chunk = 1;
		op.get();
		auto expected = static_cast<char>('0' + seed % 10) + original + "|" + original;
		check(std::string_view(storage, out.size()) == expected);
		check(op.state(ax::argument_point<1>) == ax::point_state::complete && op.state(ax::argument_point<0>) == ax::point_state::unavailable);
		std::string source = original + ",second;";
		fast_io::ibuffer_view in{source};
		std::string dest{"unchanged"};
		target first{&dest, ','}, second{&dest, ';'};
		auto scan = fast_io::io::scan(::fast_io::mnp::async(in), ::fast_io::mnp::async(first), ::fast_io::mnp::async(second));
		first.delimiter = '!';
		second.dest = nullptr;
		wait_for_first(scan, dest, original).get();
		scan.get();
		check(dest == "second");
		auto eof = fast_io::io::scan(::fast_io::mnp::async(in), ::fast_io::mnp::async(first));
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		check(!fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS { eof.get(); }));
#else
		ax::details::run(eof);
#endif
		check(eof.status().done() && eof.status().error && eof.state(ax::argument_point<0>) == ax::point_state::unused);
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
		// Retire the completed frame after checking its failure receipt.
		ax::task<void> discarded{static_cast<decltype(eof) &&>(eof)};
#endif
	}
}
} // namespace value_test
int main(int argc, char **argv)
{
	auto n = argc > 1 ? static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10)) : 1024u;
	auto seed = argc > 2 ? static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10)) : 119117u;
#if defined(__HERBCEPTIONS__)
	try
	{
		value_test::selections();
		value_test::exercise(seed, n);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	value_test::selections();
	value_test::exercise(seed, n);
#endif
}
