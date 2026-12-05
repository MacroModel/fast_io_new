// Mixed records exercise formatter protocols through the public print APIs.
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <source_location>
#include <string>
#include <string_view>
#include <type_traits>
#include <utility>

#include <fast_io.h>
#include <fast_io_unit/utf.h>

#include "../scan_outcome.h"

namespace print_field_matrix
{
namespace fio = ::fast_io;
namespace ax = fio::async;
using namespace ::std::literals;

void require(bool passed, char const *message, ::std::source_location location = ::std::source_location::current())
{
	if (!passed)
	{
		::std::fprintf(stderr, "%s:%u: %s\n", location.file_name(), static_cast<unsigned>(location.line()), message);
		::std::abort();
	}
}

enum class protocol : unsigned
{
	scatter,
	direct,
	static_maximum,
	dynamic_maximum,
	static_exact,
	dynamic_exact,
	context,
	static_reserve_scatters,
	dynamic_reserve_scatters
};

enum class route
{
	synchronous,
	endpoint,
	values,
	both
};

struct spelling
{
	::std::string_view text;
	unsigned emissions{}, captures{}, steps{};
};

template <protocol Protocol>
struct field
{
	static constexpr protocol kind{Protocol};
	spelling *data;
};

template <protocol Protocol>
using tag = fio::io_reserve_type_t<char, field<Protocol>>;

constexpr auto print_scatter_define(tag<protocol::scatter>, field<protocol::scatter> value) noexcept
	-> fio::basic_io_scatter_t<char>
{
	++value.data->emissions;
	return {value.data->text.data(), value.data->text.size()};
}

template <typename Output>
void print_define(tag<protocol::direct>, Output out, field<protocol::direct> value) FAST_IO_TEST_THROWS
{
	++value.data->emissions;
	auto const text{value.data->text};
	fio::operations::write_all(out, text.data(), text.data() + text.size());
}

template <protocol Protocol>
	requires(Protocol == protocol::static_maximum || Protocol == protocol::static_exact)
constexpr ::std::size_t print_reserve_size(tag<Protocol>) noexcept
{
	return Protocol == protocol::static_exact ? 2u : 11u;
}

template <protocol Protocol>
	requires(Protocol == protocol::dynamic_maximum || Protocol == protocol::dynamic_exact ||
			 Protocol == protocol::dynamic_reserve_scatters)
constexpr ::std::size_t print_reserve_size(tag<Protocol>, field<Protocol> value) noexcept
{
	return value.data->text.size() + (Protocol == protocol::dynamic_exact ? 0u : 5u);
}

template <protocol Protocol>
	requires(Protocol == protocol::static_maximum || Protocol == protocol::dynamic_maximum ||
			 Protocol == protocol::static_exact || Protocol == protocol::dynamic_exact || Protocol == protocol::dynamic_reserve_scatters)
constexpr char *print_reserve_define(tag<Protocol>, char *out, field<Protocol> value) noexcept
{
	++value.data->emissions;
	return ::std::copy(value.data->text.begin(), value.data->text.end(), out);
}

constexpr ::std::size_t print_reserve_static_precise_size(tag<protocol::static_exact>) noexcept
{
	return 2u;
}

template <protocol Protocol>
	requires(Protocol == protocol::static_exact || Protocol == protocol::dynamic_exact)
constexpr ::std::size_t print_reserve_precise_size(tag<Protocol>, field<Protocol> value) noexcept
{
	return value.data->text.size();
}

template <protocol Protocol>
	requires(Protocol == protocol::static_exact || Protocol == protocol::dynamic_exact)
char *print_reserve_precise_define(tag<Protocol> type_tag, char *out, ::std::size_t count, field<Protocol> value) noexcept
{
	require(count == value.data->text.size(), "precise formatter received an inexact extent");
	return print_reserve_define(type_tag, out, value);
}

struct context_cursor
{
	::std::size_t pos{};

	fio::context_print_result<char *> print_context_define(field<protocol::context> value, char *first, char *last)
	{
		if (pos == 0u)
		{
			++value.data->emissions;
		}
		for (; first != last && pos != value.data->text.size(); ++pos)
		{
			*first++ = value.data->text[pos];
		}
		return {first, pos == value.data->text.size()};
	}
};

constexpr auto print_context_type(tag<protocol::context>) noexcept
{
	return fio::io_type<context_cursor>;
}

constexpr auto print_reserve_scatters_size(tag<protocol::static_reserve_scatters>) noexcept
	-> fio::reserve_scatters_size_result
{
	return {2u, 11u};
}

constexpr auto print_reserve_scatters_size(tag<protocol::dynamic_reserve_scatters>,
										   field<protocol::dynamic_reserve_scatters> value) noexcept -> fio::reserve_scatters_size_result
{
	return {2u, value.data->text.size()};
}

template <protocol Protocol>
	requires(Protocol == protocol::static_reserve_scatters || Protocol == protocol::dynamic_reserve_scatters)
constexpr auto print_reserve_scatters_define(tag<Protocol>, fio::basic_io_scatter_t<char> *parts,
											 char *out, field<Protocol> value) noexcept -> fio::basic_reserve_scatters_define_result<char>
{
	++value.data->emissions;
	auto const text{value.data->text};
	*out = text.front();
	parts[0] = {out, 1u};
	parts[1] = {text.data() + 1u, text.size() - 1u};
	return {parts + 2u, out + 1u};
}

template <protocol Protocol>
	requires(Protocol == protocol::static_reserve_scatters || Protocol == protocol::dynamic_reserve_scatters)
constexpr ::std::true_type print_borrowed_reserve_scatters_source(tag<Protocol>) noexcept
{
	return {};
}

constexpr auto async_print_reuse_define(tag<protocol::dynamic_exact>) noexcept
{
	return ax::materialize_at_issue;
}

struct saved_direct
{
	::std::array<char, 8> text{};
	::std::size_t size{};
	spelling *data{};
};

constexpr saved_direct async_print_capture_define(tag<protocol::direct>, field<protocol::direct> value) noexcept
{
	++value.data->captures;
	saved_direct result{{}, value.data->text.size(), value.data};
	::std::copy(value.data->text.begin(), value.data->text.end(), result.text.begin());
	return result;
}

using saved_tag = fio::io_reserve_type_t<char, saved_direct>;

constexpr auto async_print_cursor_type(saved_tag) noexcept
{
	return fio::io_type<::std::size_t>;
}

constexpr auto async_print_points_define(tag<protocol::direct>) noexcept
{
	return ax::value_points<1>{};
}

ax::value_print_step<char *> async_print_step_define(saved_tag, ::std::size_t &position,
													 saved_direct const &value, char *first, char *last) noexcept
{
	++value.data->steps;
	if (position == 0u && first != last)
	{
		*first++ = value.text[position++];
		return {first, false, ax::value_checkpoint::reached(0)};
	}
	while (first != last && position != value.size)
	{
		*first++ = value.text[position++];
	}
	if (position == value.size)
	{
		++value.data->emissions;
	}
	return {first, position == value.size};
}

template <protocol Protocol>
constexpr bool distinct_protocol =
	(fio::scatter_printable<char, field<Protocol>> == (Protocol == protocol::scatter)) &&
	(fio::printable<char, field<Protocol>> == (Protocol == protocol::direct)) &&
	(fio::reserve_printable<char, field<Protocol>> ==
	 (Protocol == protocol::static_maximum || Protocol == protocol::static_exact)) &&
	(fio::dynamic_reserve_printable<char, field<Protocol>> ==
	 (Protocol == protocol::dynamic_maximum || Protocol == protocol::dynamic_exact || Protocol == protocol::dynamic_reserve_scatters)) &&
	(fio::static_precise_reserve_printable<char, field<Protocol>> == (Protocol == protocol::static_exact)) &&
	(fio::precise_reserve_printable<char, field<Protocol>> ==
	 (Protocol == protocol::static_exact || Protocol == protocol::dynamic_exact)) &&
	(fio::context_printable<char, field<Protocol>> == (Protocol == protocol::context)) &&
	(fio::reserve_scatters_printable<char, field<Protocol>> == (Protocol == protocol::static_reserve_scatters)) &&
	(fio::dynamic_reserve_scatters_printable<char, field<Protocol>> == (Protocol == protocol::dynamic_reserve_scatters));

static_assert(distinct_protocol<protocol::scatter> && distinct_protocol<protocol::direct>);
static_assert(distinct_protocol<protocol::static_maximum> && distinct_protocol<protocol::dynamic_maximum>);
static_assert(distinct_protocol<protocol::static_exact> && distinct_protocol<protocol::dynamic_exact>);
static_assert(distinct_protocol<protocol::context> && distinct_protocol<protocol::static_reserve_scatters> &&
			  distinct_protocol<protocol::dynamic_reserve_scatters>);
static_assert(ax::async_print_producer<char, field<protocol::direct>>);
static_assert(ax::async_print_materializable<char, field<protocol::dynamic_exact>>);

struct sink
{
	::std::array<char, 256> output{};
	::std::size_t size{};
	unsigned synchronous_writes{}, asynchronous_writes{};
};

struct sink_ref
{
	using output_char_type = char;
	sink *ptr;
};

constexpr sink_ref output_stream_ref_define(sink &value) noexcept
{
	return {&value};
}

constexpr sink_ref output_stream_ref_define(sink_ref ref) noexcept
{
	return ref;
}

::std::size_t append(sink &out, char const *data, ::std::size_t size) noexcept
{
	auto const written{::std::min(size, ::std::size_t{7u})};
	require(written <= out.output.size() - out.size, "endpoint capacity");
	::std::copy_n(data, written, out.output.data() + out.size);
	out.size += written;
	return written;
}

char const *write_some_overflow_define(sink_ref ref, char const *first, char const *last) noexcept
{
	++ref.ptr->synchronous_writes;
	return first + append(*ref.ptr, first, static_cast<::std::size_t>(last - first));
}

struct immediate_completion
{
	ax::byte_completion result;
	constexpr bool await_ready() const noexcept
	{
		return true;
	}
	constexpr bool await_suspend(::std::coroutine_handle<>) const noexcept
	{
		return false;
	}
	constexpr ax::byte_completion await_resume() const noexcept
	{
		return result;
	}
};

immediate_completion async_write_some_define(sink_ref ref, ::std::byte const *data, ::std::size_t size) noexcept
{
	++ref.ptr->asynchronous_writes;
	return {{append(*ref.ptr, reinterpret_cast<char const *>(data), size), {}}};
}

using encoder = fio::transcoders::utf_wire<char, char16_t, fio::encoding_scheme::utf, fio::encoding_scheme::utf_le>;

template <bool Mark, typename T>
decltype(auto) maybe_async(T &&value)
{
	if constexpr (Mark)
	{
		return ::fast_io::mnp::async(::std::forward<T>(value));
	}
	else
	{
		return ::std::forward<T>(value);
	}
}

template <bool ValueMarked, typename T>
auto mark_field(T value)
{
	if constexpr (ValueMarked && (T::kind == protocol::direct || T::kind == protocol::dynamic_exact))
	{
		return ::fast_io::mnp::async(::std::move(value));
	}
	else
	{
		return value;
	}
}

template <typename Job>
void check_output_point(Job &job) noexcept
{
	require(job.status().done() && !job.status().error, "operation completion");
	require(job.state(ax::output_point<0>) == ax::point_state::complete, "output point completion");
}

template <route Route, typename Output, typename... Arg>
void print_line(Output &&out, Arg &&...arg) FAST_IO_TEST_THROWS
{
	if constexpr (Route == route::synchronous)
	{
		fio::io::println(::std::forward<Output>(out), ::std::forward<Arg>(arg)...);
	}
	else
	{
		constexpr bool mark_output{Route == route::endpoint || Route == route::both};
		auto job{fio::io::println(maybe_async<mark_output>(::std::forward<Output>(out)), ::std::forward<Arg>(arg)...)};
		job.get();
		check_output_point(job);
	}
}

template <::std::size_t Position, typename Job>
ax::task<void> wait_for_field(Job &job) FAST_IO_TEST_THROWS
{
	constexpr auto point{ax::argument_subpoint<Position, 0>};
	auto checkpoint{co_await job.template when<point>()};
	require(checkpoint.state(point) == ax::point_state::complete, "incremental producer checkpoint");
	require(checkpoint.state(ax::argument_point<Position>) == ax::point_state::pending, "checkpoint precedes end of field");
}

template <::std::size_t Position, typename Job>
void join_marked_field(Job &job) FAST_IO_TEST_THROWS
{
	using graph = typename Job::observable_points;
	static_assert(graph::index(ax::argument_subpoint<Position, 0>) < graph::count);
	require(job.state(ax::argument_subpoint<Position, 0>) == ax::point_state::pending, "checkpoint before wait");
	wait_for_field<Position>(job).get();
	job.get();
	require(job.state(ax::argument_point<Position>) == ax::point_state::complete, "incremental argument completion");
	check_output_point(job);
}

template <::std::size_t Offset, route Route, typename Output, ::std::size_t... Index>
void rotations(Output &&out, ::std::array<spelling, 6> &fields, ::std::index_sequence<Index...>) FAST_IO_TEST_THROWS
{
	constexpr auto count{sizeof...(Index)};
	if constexpr (Route == route::values || Route == route::both)
	{
		constexpr auto position{(1u + count - Offset) % count};
		auto job{fio::io::println(maybe_async<Route == route::both>(::std::forward<Output>(out)),
								  mark_field<true>(field<static_cast<protocol>((Offset + Index) % count)>{&fields[(Offset + Index) % count]})...)};
		using graph = typename decltype(job)::observable_points;
		static_assert(graph::index(ax::argument_point<(5u + count - Offset) % count>) == graph::count);
		join_marked_field<position>(job);
		if constexpr (graph::index(ax::output_point<1>) < graph::count &&
					  !::std::is_lvalue_reference_v<Output> && Route == route::both)
		{
			require(job.state(ax::output_point<1>) == ax::point_state::complete, "decorator child completed");
		}
	}
	else
	{
		print_line<Route>(::std::forward<Output>(out),
						  field<static_cast<protocol>((Offset + Index) % count)>{&fields[(Offset + Index) % count]}...);
	}
}

constexpr ::std::array utf8_fields{"S\xce\xa9"sv, "D\xf0\x9f\x98\x80"sv, "mm"sv, "MMM"sv, "ee"sv, "XXX"sv};
constexpr ::std::array utf16_fields{"S\0\xa9\x03"sv, "D\0\x3d\xd8\0\xde"sv, "m\0m\0"sv, "M\0M\0M\0"sv, "e\0e\0"sv, "X\0X\0X\0"sv};

template <bool Utf, bool MarkChild, route Route, typename Emit>
void check_sink(spelling &direct, ::std::string_view expected, Emit emit) FAST_IO_TEST_THROWS
{
	sink destination;
	destination.output.fill('#');
	if constexpr (Utf)
	{
		auto out{fio::make_otranscoder<char>(maybe_async<MarkChild>(destination), encoder{})};
		if constexpr (MarkChild)
		{
			// Give the selected async child ownership of the terminal write as well.
			emit(::std::move(out));
		}
		else
		{
			emit(out);
			out.finish();
			require(out.state == fio::otranscoder_state::finished, "strict encoder finished");
		}
	}
	else
	{
		emit(destination);
	}
	require(::std::string_view{destination.output.data(), destination.size} == expected, "full record bytes and order");
	require(destination.output[destination.size] == '#', "output canary");
	// An endpoint-only request keeps the ordinary direct formatter's destination.
	// Marking the direct producer makes its bytes available to the transport.
	constexpr bool native_async{Utf ? MarkChild : Route == route::both};
	require(native_async ? (destination.asynchronous_writes > 1u && destination.synchronous_writes == 0u) : (destination.synchronous_writes > 1u && destination.asynchronous_writes == 0u), "short-write endpoint route");
	constexpr bool values_marked{Route == route::values || Route == route::both};
	require(direct.captures == unsigned(values_marked) && direct.steps == (values_marked ? 2u : 0u), "direct producer route");
}

template <::std::size_t Offset, bool Utf, bool MarkChild, route Route>
void check_rotation() FAST_IO_TEST_THROWS
{
	::std::array<spelling, 6> fields{};
	::std::string expected;
	for (::std::size_t i{}; i != fields.size(); ++i)
	{
		fields[i].text = utf8_fields[i];
		expected += (Utf ? utf16_fields : utf8_fields)[(i + Offset) % fields.size()];
	}
	expected += Utf ? "\n\0"sv : "\n"sv;
	check_sink<Utf, MarkChild, Route>(fields[1], expected, [&](auto &&out) FAST_IO_TEST_THROWS {
		rotations<Offset, Route>(::std::forward<decltype(out)>(out), fields, ::std::make_index_sequence<6>{});
	});
	for (auto const &entry : fields)
	{
		require(entry.emissions == 1u, "each leaf emits exactly once");
	}
}

template <bool Utf, route Route>
void check_nested(bool predicate) FAST_IO_TEST_THROWS
{
	::std::array<spelling, 7> fields{};
	for (::std::size_t i{}; i != utf8_fields.size(); ++i)
	{
		fields[i].text = utf8_fields[i];
	}
	fields[6].text = "hidden";
	using namespace fio::mnp;
	auto first{field<protocol::scatter>{&fields[0]}};
	auto second{field<protocol::direct>{&fields[1]}};
	auto third{field<protocol::static_maximum>{&fields[2]}};
	auto hidden{field<protocol::dynamic_maximum>{&fields[6]}};
	auto head{cond(predicate, pack(first, cond(predicate, second), third, cond(!predicate, hidden)),
				   pack(third, cond(!predicate, second), first, cond(predicate, hidden)))};
	auto tail{pack(field<protocol::dynamic_maximum>{&fields[3]}, fio::io_null,
				   width(scalar_placement::right, field<protocol::static_exact>{&fields[4]}, 4u, '.'),
				   field<protocol::dynamic_exact>{&fields[5]})};
	auto const &reference{Utf ? utf16_fields : utf8_fields};
	::std::string expected;
	expected += reference[predicate ? 0u : 2u];
	expected += reference[1];
	expected += reference[predicate ? 2u : 0u];
	expected += reference[3];
	expected += Utf ? ".\0.\0"sv : ".."sv;
	expected += reference[4];
	expected += reference[5];
	expected += Utf ? "\n\0"sv : "\n"sv;
	check_sink<Utf, false, Route>(fields[1], expected, [&](auto &out) FAST_IO_TEST_THROWS {
		print_line<Route>(out, head, tail);
	});
	for (::std::size_t i{}; i != utf8_fields.size(); ++i)
	{
		require(fields[i].emissions == 1u, "selected nested leaf emits exactly once");
	}
	require(fields[6].emissions == 0u, "unselected nested leaf is untouched");
}

void check_nested_marked_values(bool predicate) FAST_IO_TEST_THROWS
{
	::std::array<spelling, 7> fields{};
	for (::std::size_t i{}; i != utf8_fields.size(); ++i)
	{
		fields[i].text = utf8_fields[i];
	}
	fields[6].text = "hidden";
	using namespace fio::mnp;
	auto first{field<protocol::scatter>{&fields[0]}};
	auto third{field<protocol::static_maximum>{&fields[2]}};
	auto hidden{field<protocol::dynamic_maximum>{&fields[6]}};
	auto head{cond(predicate, pack(first, cond(predicate, third), cond(!predicate, hidden)),
				   pack(third, cond(!predicate, first), cond(predicate, hidden)))};
	auto tail{pack(field<protocol::dynamic_maximum>{&fields[3]}, fio::io_null,
				   width(scalar_placement::right, field<protocol::static_exact>{&fields[4]}, 4u, '.'))};
	::std::string expected;
	expected += utf16_fields[predicate ? 0u : 2u];
	expected += utf16_fields[predicate ? 2u : 0u];
	expected += utf16_fields[1];
	expected += utf16_fields[3];
	expected += ".\0.\0"sv;
	expected += utf16_fields[4];
	expected += utf16_fields[5];
	expected += "\n\0"sv;
	check_sink<true, true, route::both>(fields[1], expected, [&](auto &&out) FAST_IO_TEST_THROWS {
		auto job{fio::io::println(::fast_io::mnp::async(::std::move(out)), head, ::fast_io::mnp::async(field<protocol::direct>{&fields[1]}),
								  tail, ::fast_io::mnp::async(field<protocol::dynamic_exact>{&fields[5]}))};
		join_marked_field<1>(job);
		require(job.state(ax::output_point<1>) == ax::point_state::complete, "nested decorator child completed");
	});
	for (::std::size_t i{}; i != utf8_fields.size(); ++i)
	{
		require(fields[i].emissions == 1u, "selected nested leaf beside marked values emits once");
	}
	require(fields[6].emissions == 0u, "unselected nested leaf beside marked values is untouched");
}

void check_extended() FAST_IO_TEST_THROWS
{
	::std::array<spelling, 5> fields{{{"S"}, {"pq"}, {"D"}, {"rs"}, {"xyz"}}};
	check_sink<false, false, route::synchronous>(fields[2], "SpqDrsxyz\n", [&](auto &out) FAST_IO_TEST_THROWS {
		fio::io::println(out, field<protocol::scatter>{&fields[0]}, field<protocol::static_reserve_scatters>{&fields[1]},
						 field<protocol::direct>{&fields[2]}, field<protocol::dynamic_reserve_scatters>{&fields[3]},
						 field<protocol::context>{&fields[4]});
	});
	for (auto const &entry : fields)
	{
		require(entry.emissions == 1u, "extended leaf emits exactly once");
	}
}

void exercise() FAST_IO_TEST_THROWS
{
	check_rotation<0, false, false, route::synchronous>();
	check_rotation<2, false, false, route::synchronous>();
	check_rotation<4, false, false, route::synchronous>();
	check_rotation<0, false, false, route::endpoint>();
	check_rotation<2, false, false, route::values>();
	check_rotation<4, false, false, route::both>();
	check_rotation<0, true, false, route::synchronous>();
	check_rotation<2, true, false, route::endpoint>();
	check_rotation<4, true, false, route::values>();
	check_rotation<0, true, false, route::both>();
	check_rotation<2, true, true, route::both>();
	check_nested<false, route::synchronous>(true);
	check_nested<false, route::synchronous>(false);
	check_nested<false, route::endpoint>(true);
	check_nested<false, route::endpoint>(false);
	check_nested<true, route::synchronous>(true);
	check_nested<true, route::synchronous>(false);
	check_nested<true, route::endpoint>(true);
	check_nested<true, route::endpoint>(false);
	check_nested_marked_values(true);
	check_nested_marked_values(false);
	check_extended();
}
} // namespace print_field_matrix

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		print_field_matrix::exercise();
	}
	catch throws(::std::error)
	{
		return 1;
	}
#else
	print_field_matrix::exercise();
#endif
}
