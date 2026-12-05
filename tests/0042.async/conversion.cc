/** @file @brief Verifies local marker admission and source/target ownership in memory-only conversions. */
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include "../scan_outcome.h"
#include <cstdlib>

namespace fixture
{
namespace ax = fast_io::async;
enum class spelling : unsigned
{
	begin,
	digit
};
enum class reading : unsigned
{
	begin
};
struct numeral
{
	unsigned value;
};
struct destination
{
	unsigned *value;
};
struct sync_only
{
	using output_char_type = char;
};

/** @brief Supplies an ordinary output without authorizing asynchronous work. */
constexpr sync_only output_stream_ref_define(sync_only v) noexcept
{
	return v;
}
/** @brief Accepts a synchronous record with no external effects. */
inline void write_all_overflow_define(sync_only, char const *, char const *) noexcept
{}

/** @brief Keeps only the numeric snapshot after issue. */
template <std::integral C>
constexpr numeral async_print_capture_define(fast_io::io_reserve_type_t<C, numeral>, numeral v) noexcept
{
	return v;
}
/** @brief Bounds the complete spelling across both observable starts and the emitting step. */
template <std::integral C>
consteval std::size_t async_print_max_size_define(fast_io::io_reserve_type_t<C, numeral>) noexcept
{
	return 1u;
}
/** @brief Uses one cursor per occurrence even when two operands refer to the same source. */
template <std::integral C>
constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<C, numeral>) noexcept
{
	return fast_io::io_type<unsigned>;
}
/** @brief Declares the two starts in the producer's typed local order. */
template <std::integral C>
constexpr auto async_print_points_define(fast_io::io_reserve_type_t<C, numeral>) noexcept
{
	return ax::ordered_start_points<spelling, 2, ax::point_kind::argument>{};
}
/** @brief Publishes both starts before emitting the saved digit. */
template <std::integral C>
constexpr ax::value_print_step<C *> async_print_step_define(fast_io::io_reserve_type_t<C, numeral>, unsigned &state,
															numeral const &value, C *p, C *) noexcept
{
	if (state < 2u)
	{
		return {p, false, ax::value_checkpoint::start(state++)};
	}
	*p = static_cast<C>('0' + value.value);
	return {p + 1, true, {}};
}

struct cursor
{
	bool began{};
	unsigned number{};
};
/** @brief Captures only the target address and stages the value privately until success. */
template <std::integral C>
constexpr destination async_scan_bind_define(fast_io::io_reserve_type_t<C, destination>, destination d) noexcept
{
	return d;
}
/** @brief Returns the private parse state for the selected domain. */
template <std::integral C>
constexpr auto async_scan_cursor_type(fast_io::io_reserve_type_t<C, destination>) noexcept
{
	return fast_io::io_type<cursor>;
}
/** @brief Identifies entry into the target scanner, independently of any producer starts. */
template <std::integral C>
constexpr auto async_scan_points_define(fast_io::io_reserve_type_t<C, destination>) noexcept
{
	return ax::ordered_start_points<reading, 1, ax::point_kind::argument>{};
}
/** @brief Parses decimal digits incrementally, announcing entry before the first character. */
template <std::integral C>
constexpr ax::value_scan_step<C const *> async_scan_step_define(fast_io::io_reserve_type_t<C, destination>, cursor &s,
																destination const &, C const *p, C const *end) noexcept
{
	if (!s.began)
	{
		s.began = true;
		return {p, fast_io::parse_code::partial, ax::value_checkpoint::start(0)};
	}
	for (; p != end; ++p)
	{
		if (*p < '0' || *p > '9')
		{
			return {p, fast_io::parse_code::invalid, {}};
		}
		s.number = s.number * 10u + static_cast<unsigned>(*p - '0');
	}
	return {p, fast_io::parse_code::partial, {}};
}
/** @brief Completes the staged number only after consuming a nonempty input. */
template <std::integral C>
constexpr fast_io::parse_code async_scan_eof_define(fast_io::io_reserve_type_t<C, destination>, cursor &s, destination const &) noexcept
{
	return s.began ? fast_io::parse_code::ok : fast_io::parse_code::end_of_file;
}
/** @brief Publishes the parsed number exactly once. */
template <std::integral C>
constexpr void async_scan_commit_define(fast_io::io_reserve_type_t<C, destination>, cursor &s, destination const &d) noexcept
{
	*d.value = s.number;
}

template <typename T, auto... P>
concept can_mark = requires(T &&v) { ::fast_io::mnp::async<P...>(static_cast<T &&>(v)); };
template <typename T>
concept can_convert = requires(T &&v) { fast_io::to<unsigned>(::fast_io::mnp::async(static_cast<T &&>(v))); };
template <typename T>
concept can_use_target = requires(T &&v) { fast_io::inplace_to(::fast_io::mnp::async(static_cast<T &&>(v)), 1u); };
static_assert(!can_mark<int> && !can_mark<sync_only> && !can_mark<sync_only, 0>);
static_assert(can_mark<fast_io::obuffer_view &, 0> && !can_mark<fast_io::obuffer_view &, 0, 1, 2>);
static_assert(!can_mark<numeral, -1> && !can_mark<numeral, ~0ull> && !can_mark<numeral, 2>);
static_assert(!can_mark<numeral, true> && !can_mark<numeral, nullptr> && !can_mark<numeral, 0, spelling::begin>);
static_assert(can_mark<numeral> && can_mark<numeral, spelling::digit, spelling::begin> && !can_mark<numeral, reading::begin>);
static_assert(!can_mark<destination, spelling::begin> && can_mark<destination, reading::begin>);
static_assert(can_convert<numeral> && !can_convert<destination> && !can_convert<fast_io::obuffer_view &>);
static_assert(can_use_target<destination> && !can_use_target<numeral>);
static_assert(std::same_as<decltype(fast_io::to<unsigned>(1u)), unsigned>);
static_assert(!can_mark<fast_io::io_type_t<unsigned>>);
using returned_number = decltype(fast_io::to<unsigned>(::fast_io::mnp::async(numeral{})));
using returned_text = decltype(fast_io::concat_std(::fast_io::mnp::async(numeral{})));
using borrowed_target = decltype(fast_io::inplace_to(::fast_io::mnp::async(destination{}), ::fast_io::mnp::async(numeral{})));
static_assert(std::same_as<decltype(std::declval<returned_number &>().get()), unsigned>);
static_assert(std::same_as<decltype(std::declval<returned_text &>().operator co_await().await_resume()), std::string>);
static_assert(std::same_as<decltype(std::declval<borrowed_target &>().get()), void>);
using marked_digit = decltype(::fast_io::mnp::async(numeral{}));
using bounded_view = decltype(fast_io::details::to_materialized_source<unsigned, 3>(fast_io::basic_io_scatter_t<char>{}));
using normalized_view = decltype(fast_io::io_print_forward<char>(fast_io::io_print_alias(std::declval<bounded_view &>())));
static_assert(ax::details::conversion_spelling_maximum<char, true, marked_digit, char const (&)[3]>() == 3);
static_assert(ax::details::conversion_spelling_maximum<char, true, marked_digit, char const (&)[1]>() == 1);
static_assert(ax::details::conversion_spelling_maximum<char, true, marked_digit, char const (&)[72]>() == 72);
static_assert(ax::details::conversion_spelling_maximum<char, true, marked_digit, fast_io::mnp::bounded_cstr_scatter_t<char, 2>>() == 3);
static_assert(ax::details::conversion_spelling_maximum<char, true, marked_digit, fast_io::basic_io_scatter_t<char>>() == SIZE_MAX);
static_assert(fast_io::details::to_scatter_maximum<char, normalized_view>() == 3);

/** @brief Fails independently of release assertion settings. */
void check(bool ok) noexcept
{
	if (!ok)
	{
		std::abort();
	}
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Takes the first of two optional starts when producing one digit. */
struct delivery_source
{
	unsigned digit;
};
constexpr delivery_source async_print_capture_define(fast_io::io_reserve_type_t<char, delivery_source>, delivery_source s) noexcept
{
	return s;
}
constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, delivery_source>) noexcept
{
	return fast_io::io_type<bool>;
}
constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, delivery_source>) noexcept
{
	return ax::ordered_start_points<spelling, 2, ax::point_kind::argument>{};
}
constexpr ax::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, delivery_source>,
															   bool &entered, delivery_source source, char *out, char *) noexcept
{
	if (!entered)
	{
		entered = true;
		return {out, false, ax::value_checkpoint::start(spelling::begin)};
	}
	*out = static_cast<char>('0' + source.digit);
	return {out + 1, true, {}};
}

/** @brief A move-only result that can fail either before or after its provider records completion. */
struct delivery_result
{
	unsigned value{};
	static inline void *operation{};
	static inline bool (*terminal)(void *) noexcept {};
	static inline bool fail_after_receipt{};

	delivery_result() = default;
	delivery_result(delivery_result const &) = delete;
	delivery_result(delivery_result &&other) FAST_IO_TEST_THROWS : value(other.value)
	{
		if (operation && terminal(operation) == fail_after_receipt)
		{
#if defined(__HERBCEPTIONS__)
			throw throws ::std::parse_errc::invalid;
#else
			throw value;
#endif
		}
	}
};

/** @brief Uses the ordinary integer scanner so only the transport of its result can fail. */
constexpr auto scan_alias_define(fast_io::io_alias_t, delivery_result &target) noexcept
{
	return fast_io::io_scan_alias(target.value);
}

/** @brief Attempts to publish the constructed result through an actual coroutine join. */
template <typename Operation>
ax::task<void> await_delivery(Operation &op, unsigned &observed) FAST_IO_TEST_THROWS
{
	auto value{co_await op};
	observed = value.value;
}
#endif

/** @brief Observes a live start before the complete result is joined. */
template <ax::observable_point P, typename Operation>
ax::task<void> watch(Operation &op)
{
	auto receipt{co_await op.template when_started<P>()};
	check(receipt.state(P) == ax::point_state::started && !receipt.done());
	// Both queries run in the same activation, before the parked producer can advance.
	using graph = typename Operation::observable_points;
	auto snapshot{op.status()};
	check(snapshot.done() == receipt.done() && snapshot.error == receipt.error);
	for (::std::size_t i{}; i != graph::count; ++i)
	{
		auto point{graph::point(i)};
		check(receipt.state(point) == snapshot.state(point) && snapshot.state(point) == op.state(point));
	}
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Checks the original exception, terminal receipt and start history for both frame lifetimes. */
void test_result_delivery(unsigned digit) FAST_IO_TEST_THROWS
{
	constexpr auto first{ax::argument_subpoint<0, 0>};
	constexpr auto second{ax::argument_subpoint<0, 1>};
	for (bool parked : {false, true})
	{
		for (bool awaiting : {false, true})
		{
			for (bool after : {false, true})
			{
				auto op{fast_io::to<delivery_result>(::fast_io::mnp::async(delivery_source{digit}))};
				if (parked)
				{
					auto start{watch<first>(op)};
					ax::details::run(start);
				}
				delivery_result::operation = &op;
				delivery_result::terminal = [](void *p) noexcept { return static_cast<decltype(op) *>(p)->status().done(); };
				delivery_result::fail_after_receipt = after;
				unsigned observed{99};
				bool caught{};
				try
				{
					if (awaiting)
					{
						await_delivery(op, observed).get();
					}
					else
					{
						observed = op.get().value;
					}
				}
#if defined(__HERBCEPTIONS__)
				catch throws(::std::error e)
				{
					caught = e == ::std::parse_errc::invalid;
				}
#else
				catch (unsigned e)
				{
					caught = e == digit;
				}
#endif
				delivery_result::operation = nullptr;
				check(caught && observed == 99 && op.status().done() && op.status().error);
				auto retired{static_cast<decltype(op) &&>(op)};
				check(retired.status().error && retired.state(first) == ax::point_state::started);
				// A failed final move cannot turn the untaken branch of an already successful provider into a failed start.
				if (after)
				{
					check(retired.state(second) == ax::point_state::unused);
				}
			}
		}
	}
}
#endif

/** @brief Lets a provider inspect its own public receipt and verifies that a parked cursor retains its address. */
struct inspector
{
	void *owner{};
	void (*read)(void *, bool) noexcept {};
	void const *cursor{};
};
template <::std::size_t N>
struct watched_digit
{
	inspector *probe;
};
template <::std::size_t N>
struct alignas(128) watched_cursor
{
	unsigned char bytes[N]{};
	bool entered{};
};

/** @brief Captures the test's stable inspection lease at issue time. */
template <::std::size_t N>
constexpr auto async_print_capture_define(fast_io::io_reserve_type_t<char, watched_digit<N>>, watched_digit<N> d) noexcept
{
	return d;
}
/** @brief Declares both small and oversized cursor shapes using the same provider protocol. */
template <::std::size_t N>
constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, watched_digit<N>>) noexcept
{
	return fast_io::io_type<watched_cursor<N>>;
}
/** @brief Publishes a genuine start that can outlive its initial observer. */
template <::std::size_t N>
constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, watched_digit<N>>) noexcept
{
	return ax::ordered_start_points<spelling, 1, ax::point_kind::argument>{};
}
/** @brief Checks the physical address through an opaque call, including the alignment of compiler spill slots. */
#if __has_cpp_attribute(gnu::noinline)
[[gnu::noinline]]
#endif
inline bool correctly_aligned(void const *p) noexcept
{
	return (reinterpret_cast<::std::uintptr_t>(p) & 127u) == 0;
}
/** @brief Records entry before emitting the digit and checks the same storage on the next activation. */
template <::std::size_t N>
ax::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, watched_digit<N>>, watched_cursor<N> &s,
													 watched_digit<N> d, char *first, char *) noexcept
{
	auto &probe{*d.probe};
	check(correctly_aligned(&s));
	probe.read(probe.owner, s.entered);
	if (!s.entered)
	{
		s.entered = true;
		s.bytes[N - 1] = 7;
		probe.cursor = &s;
		return {first, false, ax::value_checkpoint::start(0)};
	}
	check(probe.cursor == &s && s.bytes[N - 1] == 7);
	*first = '7';
	return {first + 1, true, {}};
}
/** @brief Rebinds only the receipt reader after moving the public handle. */
template <typename Operation>
void inspect_operation(inspector &probe, Operation &op) noexcept
{
	probe.owner = &op;
	probe.read = [](void *address, bool entered) noexcept {
		auto &active{*static_cast<Operation *>(address)};
		auto snapshot{active.status()};
		check(!snapshot.done() && !snapshot.error);
		check(snapshot.state(ax::argument_subpoint<0, 0>) == (entered ? ax::point_state::started : ax::point_state::pending));
	};
}
/** @brief Escapes the issuing function, optionally with a live cursor parked at a selected start. */
template <::std::size_t N>
auto return_conversion(inspector &probe, bool park)
{
	auto op{fast_io::to<unsigned>(::fast_io::mnp::async(watched_digit<N>{&probe}), 3u)};
	inspect_operation(probe, op);
	if (park)
	{
		auto observer{watch<ax::argument_subpoint<0, 0>>(op)};
		ax::details::run(observer);
	}
	// Force a move out of an expiring owner even on compilers that apply named return value elision.
	return decltype(op)(static_cast<decltype(op) &&>(op));
}
/** @brief Exercises the bounded join, size overflow and movement before and after a real suspension. */
template <::std::size_t N>
void test_storage() FAST_IO_TEST_THROWS
{
	for (bool park : {false, true})
	{
		inspector probe{};
		auto op{return_conversion<N>(probe, park)};
		inspect_operation(probe, op);
		check(op.get() == 73u && op.state(ax::argument_subpoint<0, 0>) == ax::point_state::started);
	}
}

/** @brief Crosses both result forms with independent source starts, target commits and an ordinary field. */
template <typename C>
void round(unsigned a, unsigned b) FAST_IO_TEST_THROWS
{
	numeral v{a};
	auto job{fast_io::basic_to<C, unsigned>(::fast_io::mnp::async<spelling::digit>(v), b)};
	using graph = typename decltype(job)::observable_points;
	static_assert(graph::input::count == 0 && graph::output::count == 0);
	v.value = (a + 1u) % 10u;
	auto probe{watch<ax::argument_subpoint<0, 1>>(job)};
	ax::details::run(probe);
	check(job.state(ax::argument_subpoint<0, 0>) == ax::point_state::unavailable);
	check(job.get() == a * 10u + b);

	unsigned out{777};
	auto mixed{fast_io::basic_inplace_to<C>(::fast_io::mnp::async(destination{&out}), a, ::fast_io::mnp::async(numeral{b}))};
	auto scanner{watch<ax::argument_subpoint<0, 0>>(mixed)};
	ax::details::run(scanner);
	check(out == 777 && mixed.state(ax::argument_subpoint<2, 1>) == ax::point_state::started);
	mixed.get();
	check(out == a * 10u + b);
	auto plain{fast_io::basic_inplace_to<C>(out, ::fast_io::mnp::async(numeral{b}))};
	plain.get();
	check(out == b);
}

/** @brief Verifies issue-time capture over varying widths and the original leading-zero and separator grammar. */
void test_scalar_snapshot(unsigned leading, unsigned suffix) FAST_IO_TEST_THROWS
{
	unsigned long long scale{10u};
	for (auto n{suffix}; n >= 10u; n /= 10u)
	{
		scale *= 10u;
	}
	auto want{leading * scale + suffix};
	auto job{fast_io::u8to<unsigned long long>(::fast_io::mnp::async(numeral{leading}), suffix)};
	suffix = 0;
	check(job.get() == want);
}

/** @brief Covers the full decimal grammar and growth when the next scalar's maximum exceeds the remaining window. */
void test_conversion_fallbacks() FAST_IO_TEST_THROWS
{
	// The ordinary scanner remains the reference for leading space, zeroes and a trailing separator.
	for (auto suffix : {"", "|other", "1234567", "234567891"})
	{
		auto text{fast_io::mnp::os_c_str(suffix)};
		unsigned leading{*suffix >= '0' && *suffix <= '9' ? 1u : 0u};
		auto job{fast_io::to<unsigned long long>(::fast_io::mnp::async(numeral{leading}), text)};
		check(job.get() == fast_io::to<unsigned long long>(leading, text));
	}
	auto whitespace{fast_io::to<unsigned>(" \t", ::fast_io::mnp::async(numeral{9}), 4u)};
	check(whitespace.get() == 94u);
	std::string prefix(62, 'x');
	long long minimum{(::std::numeric_limits<long long>::min)()};
	auto large{fast_io::concat_std(prefix, ::fast_io::mnp::async(numeral{3}), minimum)};
	auto expected{fast_io::concat_std(prefix, 3u, minimum)};
	minimum = 0;
	check(large.get() == expected);

	// Keep a non-inline string alive after both its source and the operation's staging storage have expired.
	std::string retained;
	{
		std::string original(96, 'q');
		auto text{fast_io::concat_std(original, ::fast_io::mnp::async(numeral{6}))};
		original.clear();
		retained = text.get();
		check(text.status().done() && !text.status().error);
	}
	check(retained == std::string(96, 'q') + "6");
}

/** @brief Retains frozen fragments and their order while one provider parks twice and its owning handle moves. */
void test_suspended_fragments() FAST_IO_TEST_THROWS
{
	std::string prefix(70, 'q');
	numeral digit{7};
	unsigned suffix{12};
	auto op{fast_io::concat_std(prefix, ::fast_io::mnp::async(digit), suffix, "!")};
	prefix.clear();
	digit.value = 8;
	suffix = 9;
	constexpr auto first{ax::argument_subpoint<1, 0>};
	constexpr auto second{ax::argument_subpoint<1, 1>};
	{
		auto start{watch<first>(op)};
		ax::details::run(start);
	}
	auto moved{static_cast<decltype(op) &&>(op)};
	check(moved.state(first) == ax::point_state::started && moved.state(second) == ax::point_state::pending);
	{
		auto start{watch<second>(moved)};
		ax::details::run(start);
	}
	check(moved.state(first) == ax::point_state::started && !moved.status().done());
	check(moved.get() == std::string(70, 'q') + "712!");
	check(moved.state(first) == ax::point_state::started && moved.state(second) == ax::point_state::started);
}

/** @brief Checks randomized values, buffer growth, snapshot lifetime and error delivery. */
void exercise(unsigned count, unsigned seed) FAST_IO_TEST_THROWS
{
	test_storage<8>();
	test_storage<8192>();
	test_conversion_fallbacks();
	test_suspended_fragments();
	for (unsigned i{}; i != count; ++i)
	{
		seed = 1664525u * seed + 1013904223u;
		unsigned a{1u + seed % 9u}, b{(seed >> 8u) % 10u};
		switch (i % 5u)
		{
		case 0:
			round<char>(a, b);
			break;
		case 1:
			round<wchar_t>(a, b);
			break;
		case 2:
			round<char8_t>(a, b);
			break;
		case 3:
			round<char16_t>(a, b);
			break;
		default:
			round<char32_t>(a, b);
			break;
		}
		test_scalar_snapshot(a, seed >> ((i % sizeof(unsigned)) * 8u));
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		// Interleave a failing handoff with normal conversions over independently generated digit captures.
		if (i % 256u == 0)
		{
			test_result_delivery(b);
		}
#endif
	}
	unsigned converted{};
	auto formatted{fast_io::fmt::to<"{}2{}", unsigned>(::fast_io::mnp::async(numeral{4}), ::fast_io::mnp::async(numeral{3}))};
	check(formatted.get() == 423 && formatted.state(ax::argument_subpoint<1, 1>) == ax::point_state::started);
	auto target{fast_io::fmt::inplace_to<"{}7">(::fast_io::mnp::async(destination{&converted}), ::fast_io::mnp::async(numeral{2}))};
	target.get();
	check(converted == 27 && target.state(ax::argument_subpoint<1, 1>) == ax::point_state::started);
	auto percent{fast_io::fmt::printf_to<unsigned, "1%s">(::fast_io::mnp::async(numeral{8}))};
	check(percent.get() == 18u);
	char const fragment[]{' ', 'a', 0, ' '};
	fast_io::basic_io_scatter_t<char> bytes{fragment, 4};
	auto entire{fast_io::concatln_std(bytes, ::fast_io::mnp::async<spelling::digit>(numeral{8}))};
	static_assert(decltype(entire)::observable_points::output::count == 0);
	auto entered{watch<ax::argument_subpoint<1, 1>>(entire)};
	ax::details::run(entered);
	check(entire.get() == std::string(" a\0 8\n", 6));
	check(fast_io::fmt::concat_std<" [{}] ">(::fast_io::mnp::async(numeral{5})).get() == " [5] ");
	auto wide{fast_io::fmt::u16concatf_fast_io<u"%s !">(::fast_io::mnp::async(numeral{3})).get()};
	check(wide.size() == 3 && wide[0] == u'3' && wide[2] == u'!');
	fast_io::fmt::inplace_to<"{:04d}">(::fast_io::mnp::async(destination{&converted}), 9u).get();
	check(converted == 9u);
	auto empty{fast_io::fmt::inplace_to<"">(::fast_io::mnp::async(destination{&converted}))};
	empty.get();
	check(converted == 9u && empty.state(ax::argument_subpoint<0, 0>) == ax::point_state::unused);
	char large[8200]{};
	for (auto &c : large)
	{
		c = 'q';
	}
	fast_io::basic_io_scatter_t<char> prefix{large, sizeof large};
	auto huge{fast_io::to<std::string>(prefix, ::fast_io::mnp::async(numeral{7}))};
	large[0] = '!';
	auto string{huge.get()};
	check(string == std::string(sizeof large, 'q') + "7");
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	unsigned untouched{45};
	auto invalid{fast_io::inplace_to(::fast_io::mnp::async(destination{&untouched}), "!", ::fast_io::mnp::async(numeral{1}))};
	bool caught{};
#if defined(__HERBCEPTIONS__)
	try
	{
		invalid.get();
	}
	catch throws(std::error e)
	{
		caught = e == std::parse_errc::invalid;
	}
#else
	try
	{
		invalid.get();
	}
	catch (fast_io::error e)
	{
		caught = e == fast_io::parse_code::invalid;
	}
#endif
	check(caught && invalid.status().done() && invalid.status().error && untouched == 45);
	// A second digit after an initial zero is invalid even when both sources publish exact unit bounds.
	auto redundant_zero{fast_io::inplace_to(untouched, ::fast_io::mnp::async(numeral{0}), "1")};
	caught = false;
#if defined(__HERBCEPTIONS__)
	try
	{
		redundant_zero.get();
	}
	catch throws(std::error e)
	{
		caught = e == std::parse_errc::invalid;
	}
#else
	try
	{
		redundant_zero.get();
	}
	catch (fast_io::error e)
	{
		caught = e == fast_io::parse_code::invalid;
	}
#endif
	check(caught && untouched == 45);
#endif
}
} // namespace fixture

/** @brief Runs the same public conversions under the active exception ABI. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		fixture::exercise(argc > 1 ? static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10)) : 100, argc > 2 ? static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10)) : 19937u);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	fixture::exercise(argc > 1 ? static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10)) : 100, argc > 2 ? static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10)) : 19937u);
#endif
}
