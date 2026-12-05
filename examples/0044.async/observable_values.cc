/** @file @brief Observe two starts inside a captured field while the destination and literal use synchronous formatting. */
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>

namespace example
{
struct message
{
	std::string text;
};
/** @brief Names the work that starts at each point in the message's own order. */
enum class message_point : unsigned
{
	text,
	terminator
};
struct offset
{
	::std::size_t n{};
	bool entered{}, text_done{};
};

/** @brief Deep-copies an lvalue or takes the storage of an rvalue before the initiating call returns. */
inline message async_print_capture_define(fast_io::io_reserve_type_t<char, message>, message source)
{
	return source;
}
/** @brief Constructs the cursor only after the snapshot reaches its final frame. */
inline constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, message>) noexcept
{
	return fast_io::io_type<offset>;
}
/** @brief Text generation starts before the terminator. The issuer observes the first entry into each. */
inline constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, message>) noexcept
{
	return fast_io::async::ordered_start_points<message_point, 2, fast_io::async::point_kind::argument>{};
}
/** @brief Generates at most seven payload bytes at a time and appends an exclamation mark in the final stage. */
inline fast_io::async::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, message>, offset &cursor,
																		message const &value, char *p, char *end) noexcept
{
	using fast_io::async::value_checkpoint;
	if (!cursor.entered)
	{
		cursor.entered = true;
		return {p, false, value_checkpoint::start(message_point::text)};
	}
	if (cursor.text_done)
	{
		if (p == end)
		{
			return {p, false};
		}
		*p++ = '!';
		return {p, true};
	}
	auto stop{value.text.size() - cursor.n};
	if (stop > 7)
	{
		stop = 7;
	}
	while (stop && p != end)
	{
		*p++ = value.text[cursor.n++];
		--stop;
	}
	if (cursor.n == value.text.size())
	{
		cursor.text_done = true;
		return {p, false, value_checkpoint::start(message_point::terminator)};
	}
	return {p, false};
}

/** @brief Waits for both entries, then joins the record to obtain its final result. */
template <typename Operation>
fast_io::async::task<void> consume(Operation &op)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	namespace ax = fast_io::async;
	constexpr auto text{ax::argument_subpoint<1, 0>}, terminator{ax::argument_subpoint<1, 1>};
	static_assert(ax::point_precedes<typename Operation::observable_points>(text, terminator));
	auto entered = co_await op.template when_started<text>();
	if (entered.state(text) != ax::point_state::started)
	{
		::fast_io::fast_terminate();
	}
	auto closing = co_await op.template when_started<terminator>();
	if (closing.state(terminator) != ax::point_state::started)
	{
		::fast_io::fast_terminate();
	}
	co_await op;
}
} // namespace example

int main()
{
	namespace ax = fast_io::async;
	char storage[80]{};
	fast_io::obuffer_view out{storage, storage + sizeof storage};
	example::message value{"original content"};
	using stage = example::message_point;
	auto op = fast_io::io::println(out, "value=", ::fast_io::mnp::async<stage::text, stage::terminator>(value));
	// The same value can publish a start during an in-memory conversion or whole-string concatenation.
	auto word = fast_io::to<std::string>(::fast_io::mnp::async<stage::text>(value));
	auto complete = fast_io::concat_std("value=", ::fast_io::mnp::async<stage::terminator>(value));
	std::string destination{"old value"}, appended{"prefix: "};
	// The parser borrows destination. The output reference separately borrows the existing append target.
	auto update = fast_io::inplace_to(destination, ::fast_io::mnp::async(value));
	auto append = fast_io::io::print(fast_io::ostring_ref_std{&appended}, ::fast_io::mnp::async(value));
	char digits[]{"42 "};
	fast_io::ibuffer_view input{digits, digits + 3};
	unsigned scanned{};
	auto read = fast_io::io::scan(::fast_io::mnp::async(input), scanned);
	value.text.assign(200, 'x');
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		example::consume(op).get();
		// All four operations use the original capture. Access each borrowed string only after its own join.
		auto token = word.get();
		auto all = complete.get();
		update.get();
		append.get();
		// A memory-backed scan can finish immediately. Joining also handles a suspending input and its errors.
		read.get();
		return ::std::string_view(storage, out.size()) == "value=original content!\n" &&
					   token == "original" && all == "value=original content!" &&
					   destination == "original" && appended == "prefix: original content!" && scanned == 42u
				   ? 0
				   : 1;
#if defined(__HERBCEPTIONS__)
	}
	catch throws(std::error)
	{
		return 1;
	}
#endif
}
