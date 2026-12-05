/** @file @brief Tests the semantic conditions that permit snapshot output, transactional input and direct span transfer. */
#include "../0002.printscan/scan_concept_support.h"
#include "../scan_outcome.h"
#include <cstring>
#include <string>
#include <vector>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_STRATEGY_THROWS throws
#else
#define FAST_IO_STRATEGY_THROWS
#endif

namespace scan_concept_harness
{
/** @brief Tests the whole synchronous scanner under one explicitly selected blocking request. */
template <typename R>
	requires(std::same_as<R, locked_status_source_ref> || std::same_as<R, bounded_refill_source_ref>)
constexpr auto async_input_levels_define(fast_io::io_type_t<R>) noexcept
{
	return fast_io::async::file_points<fast_io::async::point_kind::opaque>{};
}

/** @brief These lvalue fixtures consist solely of their result and commit counters. Preserve the exact group scanner. */
constexpr auto async_scan_reuse_define(fast_io::io_reserve_type_t<char, status_target>) noexcept
{
	return fast_io::async::borrow_scan_target;
}
} // namespace scan_concept_harness
namespace
{
/** @brief Fails independently of release assertions. */
void check(bool ok) noexcept
{
	if (!ok)
	{
		::fast_io::fast_terminate();
	}
}

/** @brief A constexpr caller can decline speculation and still scan ordered fields with the full public grammar. */
consteval bool constant_tuple()
{
	constexpr char digits[]{"12 34!"};
	::fast_io::ibuffer_view stream{digits, digits + 6};
	auto ref{::fast_io::operations::input_stream_ref(stream)};
	int first{}, second{};
	if (input_stream_try_scan_define(ref, first, second) || ibuffer_curr(ref) != digits || first != 0 || second != 0)
	{
		return false;
	}
	::fast_io::operations::scan_explicit(stream, first, second);
	return first == 12 && second == 34;
}
static_assert(constant_tuple());

/** @brief Checks both the resident and short-window paths for ordered unsigned scan targets. */
template <bool marked>
void two_unsigned_targets() FAST_IO_STRATEGY_THROWS
{
	constexpr char text[]{"123456 7890 654321 9876!"};
	fast_io::ibuffer_view input{text, text + sizeof(text) - 1u};
	auto read = [&](unsigned &left, unsigned &right) FAST_IO_STRATEGY_THROWS {
		if constexpr (marked)
		{
			fast_io::io::scan(fast_io::mnp::async(input), left, right).get();
		}
		else
		{
			fast_io::io::scan(input, left, right);
		}
	};
	unsigned first{}, second{};
	read(first, second);
	check(first == 123456 && second == 7890 && input.curr_ptr == text + sizeof("123456 7890") - 1u);

	read(first, first);
	check(first == 9876 && input.curr_ptr == text + sizeof(text) - 2u);
}

/** @brief Declares a value-dependent bound whose entire mutable state can be copied before suspension. */
struct repeat
{
	unsigned n;
	char c;
};

/** @brief Supplies the bound for one owned repeat field in the requested character domain. */
template <std::integral Char>
constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<Char, repeat>, repeat v) noexcept
{
	return v.n;
}

/** @brief Emits the exact saved number of characters. */
template <std::integral Char>
constexpr Char *print_reserve_define(fast_io::io_reserve_type_t<Char, repeat>, Char *p, repeat v) noexcept
{
	for (unsigned i{}; i != v.n; ++i)
	{
		*p++ = static_cast<Char>(v.c);
	}
	return p;
}

/** @brief Certifies that source mutation and the point of formatting cannot affect a copied repeat. */
template <std::integral Char>
constexpr std::true_type print_async_snapshot_safe(fast_io::io_reserve_type_t<Char, repeat>) noexcept
{
	return {};
}

/** @brief A borrowed range deliberately supplies only the ordinary scatter protocol. */
struct borrow
{
	char const *p;
	std::size_t n;
};

/** @brief Returns text which may be changed by the caller after construction of a named job. */
constexpr fast_io::basic_io_scatter_t<char> print_scatter_define(fast_io::io_reserve_type_t<char, borrow>, borrow v) noexcept
{
	return {v.p, v.n};
}

/** @brief The output is destination-independent and the issued record copies all generated characters. */
constexpr auto async_print_reuse_define(::fast_io::io_reserve_type_t<char, repeat>) noexcept
{
	return ::fast_io::async::materialize_at_issue;
}
/** @brief The output is destination-independent and the issued record copies all generated characters. */
constexpr auto async_print_reuse_define(::fast_io::io_reserve_type_t<char, borrow>) noexcept
{
	return ::fast_io::async::materialize_at_issue;
}
/** @brief Verifies call-time capture, delayed cursor publication, oversized fallback and zero-length fields. */
void print_lifetimes() FAST_IO_STRATEGY_THROWS
{

	char bytes[240]{};
	fast_io::obuffer_view out{bytes, bytes + 240};
	repeat r{3, 'x'};
	auto job{fast_io::io::println(::fast_io::mnp::async(out), r, fast_io::mnp::hex(42u), fast_io::mnp::static_arg<7u>)};
	r = {125, 'Q'};
	check(out.size() == 0);
	job.get();
	check(std::string_view(bytes, out.size()) == "xxx2a7\n");
	auto large{fast_io::io::print(::fast_io::mnp::async(out), r, repeat{0, '?'})};
	r = {2, 'y'};
	large.get();
	check(out.size() == 132 && std::string_view(bytes + 7, 125) == std::string(125, 'Q'));
	char input[]{'a', 'b'};
	auto staged{fast_io::io::print(::fast_io::mnp::async(out), r, borrow{input, 2})};
	input[0] = 'z';
	r.c = 'u';
	staged.get();
	check(std::string_view(bytes + 132, 4) == "yyab");
}

/** @brief Exercises repeated targets and fallbacks at every tuple boundary for all public character types. */
template <typename Char>
void integers() FAST_IO_STRATEGY_THROWS
{
	Char data[48]{};
	constexpr char text[]{"12 34 5"
						  "6789 0 -4 19"};
	std::size_t first_size{};
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
	// A throwing scan needs all three fields when no exception channel is available.
	first_size = sizeof("12 34 5") - 1;
#endif
	std::size_t size{};
	while (text[size])
	{
		data[size] = static_cast<Char>(text[size]);
		++size;
	}
	for (std::size_t i{first_size}; i <= size; ++i)
	{
		fast_io::basic_ibuffer_view<Char> ref{data, data + i};
		fast_io::basic_padded_ibuffer_view<Char> candidate{data, data + i, 48u - i};
		int x{73}, y{73}, tail{29}, tail2{29};
		auto observer{fast_io::operations::input_stream_ref(ref)};
		auto expected{fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS { fast_io::operations::scan_explicit_ref(observer, x, x, tail); })};
		auto got{::fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS { fast_io::io::scan(::fast_io::mnp::async(candidate), y, y, tail2).get(); })};
		check(expected == got && ref.curr_ptr == candidate.curr_ptr && x == y && tail == tail2);
	}
	// An earlier write would change a subsequent digit. A failed tuple probe must leave both the field and cursor alone.
	int spelling[]{'1', ' ', '2', ' ', '3', ' ', 0};
	fast_io::basic_ibuffer_view<int> shared{spelling, spelling + 6};
	auto observer{fast_io::operations::input_stream_ref(shared)};
	int last{97};
	check(!input_stream_try_scan_define(observer, spelling[2], last));
	check(spelling[2] == '2' && shared.curr_ptr == spelling && last == 97);
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Checks committed prefixes, exception domains and checked EOF at the marked result's consuming boundary. */
template <typename Input>
void scan_failure(Input &in, fast_io::parse_code expected) FAST_IO_STRATEGY_THROWS
{
	unsigned first{91}, second{92};
	auto op{fast_io::io::scan(::fast_io::mnp::async(in), first, second)};
	check(first == 91 && second == 92);
	bool caught{};
#if defined(__HERBCEPTIONS__)
	try
	{
		op.get();
	}
	catch throws(std::error failure)
	{
		auto code{expected == fast_io::parse_code::overflow ? std::parse_errc::overflow : expected == fast_io::parse_code::end_of_file ? std::parse_errc::end_of_file
																																	   : std::parse_errc::invalid};
		caught = failure == code;
	}
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try
	{
		op.get();
	}
	catch (fast_io::error failure)
	{
		caught = failure == expected;
	}
#endif
	check(caught && first == 12);
}
#endif

/** @brief Compares terminal and refillable integer failure semantics using the same marked public call. */
void failures() FAST_IO_STRATEGY_THROWS
{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	for (auto code : {fast_io::parse_code::invalid, fast_io::parse_code::overflow, fast_io::parse_code::end_of_file})
	{
		std::string_view text{code == fast_io::parse_code::invalid ? "12 ?" : code == fast_io::parse_code::overflow ? "12 9999999999999999999999999999 "
																													: "12 "};
		fast_io::ibuffer_view in{text};
		scan_failure(in, code);
		fast_io::basic_ibuf<fast_io::ibuffer_view> buffered{fast_io::ibuffer_view{text}};
		scan_failure(buffered, code);
	}
#endif
}

/** @brief Describes one of the three independent custom scanner protocols accepted by the public matrix. */
template <unsigned I>
using target = std::conditional_t<I == 0, scan_concept_harness::fixed_record_target<2>, scan_concept_harness::literal_target<I == 2>>;

/** @brief Checks both committed characters and number of visible target assignments. */
template <unsigned I>
bool value_is(target<I> const &t, std::string_view v) noexcept
{
	if constexpr (I == 0)
	{
		return t.calls == 1 && std::equal(t.value.begin(), t.value.end(), v.begin());
	}
	else
	{
		return t.commits == 1 && scan_concept_harness::literal_equals(t, v);
	}
}

/** @brief Crosses precise, context-only and terminal-contiguous/context scanners on four input-window layouts. */
template <unsigned L, unsigned R>
void scan_pair() FAST_IO_STRATEGY_THROWS
{
	std::string data{L == 0 ? "ab" : "ab|"};
	data += R == 0 ? "cd" : "cd|";
	auto run = [&](auto &in, bool marked) FAST_IO_STRATEGY_THROWS {
		target<L> a{};
		target<R> b{};
		if (marked)
		{
			fast_io::io::scan(::fast_io::mnp::async(in), a, b).get();
		}
		else
		{
			fast_io::io::scan(in, a, b);
		}
		check(value_is<L>(a, "ab") && value_is<R>(b, "cd"));
	};
	for (bool mark : {false, true})
	{
		fast_io::ibuffer_view view{data};
		run(view, mark);
		for (auto chunk : {1u, 2u, 64u})
		{
			scan_concept_harness::bounded_refill_source in;
			in.reset(data, chunk);
			run(in, mark);
		}
	}
}

/** @brief Verifies that ordinary and marked scans keep the status provider inside its stream mutex. */
void status_scan() FAST_IO_STRATEGY_THROWS
{
	using namespace scan_concept_harness;
	for (bool mark : {false, true})
	{
		locked_status_source input;
		input.source.lock_observation = &input.lock.locked;
		status_target a{}, b{};
		if (mark)
		{
			fast_io::io::scan(::fast_io::mnp::async(input), a, b).get();
		}
		else
		{
			fast_io::io::scan(input, a, b);
		}
		check(input.source.calls == 2 && a.value && b.value && input.lock.lock_calls == 1 && input.lock.unlock_calls == 1);
	}
}

/** @brief Compares overlapping ranges against the old block-by-block read-before-write schedule. */
template <typename Char>
void overlap() FAST_IO_STRATEGY_THROWS
{
	constexpr auto block{fast_io::details::transmit_buffer_size_cache<sizeof(Char)>};
	for (int direction : {-1, 0, 1})
	{
		for (unsigned mark{}; mark != 4; ++mark)
		{
			std::size_t n{2 * block + 17};
			std::vector<Char> data(n + 7);
			for (std::size_t i{}; i != data.size(); ++i)
			{
				data[i] = static_cast<Char>((i * 73u + i / 701u) % 127u);
			}
			auto expected{data};
			auto from{direction < 0 ? 7u : 0u}, to{direction > 0 ? 7u : 0u};
			for (std::size_t i{}; i < n; i += block)
			{
				auto piece{std::min(n - i, block)};
				std::memmove(expected.data() + to + i, expected.data() + from + i, piece * sizeof(Char));
			}
			fast_io::basic_padded_ibuffer_view<Char> in{data.data() + from, data.data() + from + n, 0};
			fast_io::basic_obuffer_view<Char> out{data.data() + to, data.data() + to + n};

			auto count{mark == 0 ? fast_io::io::transmit(in, out).transmitted : mark == 1 ? fast_io::io::transmit(::fast_io::mnp::async(in), out).get().transmitted
																			: mark == 2   ? fast_io::io::transmit(in, ::fast_io::mnp::async(out)).get().transmitted
																						  : fast_io::io::transmit(::fast_io::mnp::async(in), ::fast_io::mnp::async(out)).get().transmitted};
			check(count == n && data == expected && in.curr_ptr == in.end_ptr && out.size() == n);
		}
	}
	fast_io::basic_ibuffer_view<Char> empty;
	fast_io::basic_obuffer_view<Char> dest;
	check(fast_io::io::transmit(empty, dest).transmitted == 0);
}

/** @brief Checks byte-domain EOF windows across overlap, distinct character types and an empty range. */
void byte_window_overlap()
{
	constexpr auto block{fast_io::details::transmit_buffer_size_cache<1>};
	constexpr std::size_t size{2 * block + 17};
	constexpr std::size_t gap{7};
	std::vector<char> data(size + gap);
	for (std::size_t i{}; i != data.size(); ++i)
	{
		data[i] = static_cast<char>((i * 73u + i / 701u) % 127u);
	}
	auto expected{data};
	for (std::size_t i{}; i < size; i += block)
	{
		std::memmove(expected.data() + gap + i, expected.data() + i, std::min(size - i, block));
	}
	fast_io::padded_ibuffer_view input{data.data(), data.data() + size, gap};
	fast_io::obuffer_view output{data.data() + gap, data.data() + data.size()};
	check(fast_io::operations::transmit_bytes_until_eof(output, input).transmitted == size);
	check(data == expected && input.curr_ptr == input.end_ptr && output.size() == size);
	char8_t wire[256];
	unsigned char copied[sizeof(wire)]{};
	for (std::size_t i{}; i != sizeof(wire); ++i)
	{
		wire[i] = static_cast<char8_t>(i);
	}
	fast_io::u8ibuffer_view typed_input{wire, wire + sizeof(wire)};
	fast_io::basic_obuffer_view<unsigned char> typed_output{copied, copied + sizeof(copied)};
	check(fast_io::operations::transmit_bytes_until_eof(typed_output, typed_input).transmitted == sizeof(wire));
	check(std::memcmp(wire, copied, sizeof(wire)) == 0 && typed_input.curr_ptr == typed_input.end_ptr &&
		  typed_output.size() == sizeof(copied));
	fast_io::ibuffer_view empty;
	fast_io::obuffer_view dest;
	check(fast_io::operations::transmit_bytes_until_eof(dest, empty).transmitted == 0);
}

/** @brief Runs the protocol cross-product without a generated source file. */
template <std::size_t... I>
void all(std::index_sequence<I...>) FAST_IO_STRATEGY_THROWS
{
	(scan_pair<I / 3, I % 3>(), ...);
	print_lifetimes();
	status_scan();
	failures();
	two_unsigned_targets<false>();
	two_unsigned_targets<true>();
	integers<char>();
	integers<char8_t>();
	integers<char16_t>();
	integers<char32_t>();
	integers<wchar_t>();
	overlap<char>();
	overlap<char16_t>();
	overlap<char32_t>();
	byte_window_overlap();
}
} // namespace

/** @brief Converts a failed experimental exception into the normal test failure status. */
int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		all(std::make_index_sequence<9>{});
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	all(std::make_index_sequence<9>{});
#endif
}
