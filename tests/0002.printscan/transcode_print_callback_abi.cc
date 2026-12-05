// Direct formatters keep their declared ABI across public write operations.
#include <array>
#include <cstddef>
#include <iterator>
#include <string_view>
#include <type_traits>
#include <utility>

#include <fast_io.h>
#include <fast_io_unit/utf.h>

namespace transcode_callback_test
{
namespace fio = ::fast_io;
using namespace ::std::literals;

using narrow_encoder = fio::transcoders::utf_wire<char, char16_t, fio::encoding_scheme::utf, fio::encoding_scheme::utf_le>;
using wide_encoder = fio::transcoders::utf_wire<char16_t, char, fio::encoding_scheme::utf_le, fio::encoding_scheme::utf>;
using owner = decltype(fio::make_otranscoder<char>(::std::declval<fio::obuffer_view &>(), narrow_encoder{}));
using observer = fio::basic_otranscoder_ref<owner>;
constexpr auto utf8{"A\xe2\x82\xac\xf0\x9f\x98\x80Z"sv};
constexpr auto utf16le{"A\0\xac\x20\x3d\xd8\0\xdeZ\0"sv};

template <bool Wide>
using public_char = ::std::conditional_t<Wide, char16_t, char>;

enum class write_form
{
	characters,
	bytes,
	scatter,
	scatter_bytes
};

enum class write_api
{
	all,
	some,
	all_span,
	some_span
};

struct observations
{
	unsigned generic_calls{};
	unsigned exact_calls{};
	bool write_throws{};
	bool complete{true};
};

template <write_form Form, write_api Api, bool Checked, bool Exact, bool Wide = false>
struct write_field
{
	observations *seen;
};

#if defined(__HERBCEPTIONS__)
#define FAST_IO_CALLBACK_TEST_THROWS(checked) throws(checked)
// Dependent Herbceptions queries are evaluated through the statement form.
#define FAST_IO_CALLBACK_TEST_EFFECT(call) \
	([&] {                                 \
		if constexpr (throws((call)))      \
		{                                  \
			return true;                   \
		}                                  \
		return false;                      \
	}())
#else
#define FAST_IO_CALLBACK_TEST_THROWS(checked)
#define FAST_IO_CALLBACK_TEST_EFFECT(call) false
#endif

template <write_api Api, bool Checked, typename Output>
void write_characters(Output &out, observations &seen) FAST_IO_CALLBACK_TEST_THROWS(Checked)
{
	using namespace fio::operations;
	auto const *first{utf8.data()};
	auto const *last{first + utf8.size()};
	fio::containers::span<char const> const text{first, utf8.size()};
	if constexpr (Api == write_api::all)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(write_all(out, first, last));
		write_all(out, first, last);
	}
	else if constexpr (Api == write_api::some)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(write_some(out, first, last));
		seen.complete = write_some(out, first, last) == last;
	}
	else if constexpr (Api == write_api::all_span)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(write_all_span(out, text));
		write_all_span(out, text);
	}
	else
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(write_some_span(out, text));
		auto written{write_some_span(out, text)};
		seen.complete = written.data() == first && written.size() == text.size();
	}
}

template <write_api Api, bool Checked, typename Output>
void write_bytes(Output &out, observations &seen) FAST_IO_CALLBACK_TEST_THROWS(Checked)
{
	using namespace fio::operations;
	auto const *first{reinterpret_cast<::std::byte const *>(utf8.data())};
	auto const *last{first + utf8.size()};
	fio::containers::span<::std::byte const> const bytes{first, utf8.size()};
	if constexpr (Api == write_api::all)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(write_all_bytes(out, first, last));
		write_all_bytes(out, first, last);
	}
	else if constexpr (Api == write_api::some)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(write_some_bytes(out, first, last));
		seen.complete = write_some_bytes(out, first, last) == last;
	}
	else if constexpr (Api == write_api::all_span)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(write_all_bytes_span(out, bytes));
		write_all_bytes_span(out, bytes);
	}
	else
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(write_some_bytes_span(out, bytes));
		auto written{write_some_bytes_span(out, bytes)};
		seen.complete = written.data() == first && written.size() == bytes.size();
	}
}

constexpr bool completed_scatters(fio::io_scatter_status_t empty, fio::io_scatter_status_t written,
								  ::std::size_t count) noexcept
{
	return empty.position == 0u && empty.position_in_scatter == 0u &&
		   written.position == count && written.position_in_scatter == 0u;
}

template <write_api Api, bool Checked, typename Output>
void write_scatter(Output &out, observations &seen) FAST_IO_CALLBACK_TEST_THROWS(Checked)
{
	using namespace fio::operations;
	using scatter = fio::basic_io_scatter_t<char>;
	// Split both multibyte characters and interleave an empty descriptor.
	scatter const parts[]{{utf8.data(), 2u}, {nullptr, 0u}, {utf8.data() + 2u, 4u}, {utf8.data() + 6u, 3u}};
	fio::containers::span<scatter const> const entries{parts, ::std::size(parts)};
	fio::containers::span<scatter const> const no_entries{};
	if constexpr (Api == write_api::all)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(scatter_write_all(out, parts, entries.size()));
		scatter_write_all(out, nullptr, 0u);
		scatter_write_all(out, parts, entries.size());
	}
	else if constexpr (Api == write_api::some)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(scatter_write_some(out, parts, entries.size()));
		auto empty{scatter_write_some(out, nullptr, 0u)};
		auto written{scatter_write_some(out, parts, entries.size())};
		seen.complete = completed_scatters(empty, written, entries.size());
	}
	else if constexpr (Api == write_api::all_span)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(scatter_write_all_span(out, entries));
		scatter_write_all_span(out, no_entries);
		scatter_write_all_span(out, entries);
	}
	else
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(scatter_write_some_span(out, entries));
		auto empty{scatter_write_some_span(out, no_entries)};
		auto written{scatter_write_some_span(out, entries)};
		seen.complete = completed_scatters(empty, written, entries.size());
	}
}

template <write_api Api, bool Checked, bool Wide, typename Output>
void write_scatter_bytes(Output &out, observations &seen) FAST_IO_CALLBACK_TEST_THROWS(Checked)
{
	using namespace fio::operations;
	auto text{Wide ? utf16le : utf8};
	// Wider input splits inside two UTF-16 code units, including the high surrogate.
	constexpr ::std::size_t first{Wide ? 1u : 2u};
	constexpr ::std::size_t second_end{first + 4u};
	fio::io_scatter_t const parts[]{{text.data(), first}, {nullptr, 0u}, {text.data() + first, 4u}, {text.data() + second_end, text.size() - second_end}};
	fio::containers::span<fio::io_scatter_t const> const entries{parts, ::std::size(parts)};
	fio::containers::span<fio::io_scatter_t const> const no_entries{};
	if constexpr (Api == write_api::all)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(scatter_write_all_bytes(out, parts, entries.size()));
		scatter_write_all_bytes(out, nullptr, 0u);
		scatter_write_all_bytes(out, parts, entries.size());
	}
	else if constexpr (Api == write_api::some)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(scatter_write_some_bytes(out, parts, entries.size()));
		auto empty{scatter_write_some_bytes(out, nullptr, 0u)};
		auto written{scatter_write_some_bytes(out, parts, entries.size())};
		seen.complete = completed_scatters(empty, written, entries.size());
	}
	else if constexpr (Api == write_api::all_span)
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(scatter_write_all_bytes_span(out, entries));
		scatter_write_all_bytes_span(out, no_entries);
		scatter_write_all_bytes_span(out, entries);
	}
	else
	{
		seen.write_throws = FAST_IO_CALLBACK_TEST_EFFECT(scatter_write_some_bytes_span(out, entries));
		auto empty{scatter_write_some_bytes_span(out, no_entries)};
		auto written{scatter_write_some_bytes_span(out, entries)};
		seen.complete = completed_scatters(empty, written, entries.size());
	}
}

template <write_form Form, write_api Api, bool Checked, bool Wide, typename Output>
void write_payload(Output &out, observations &seen) FAST_IO_CALLBACK_TEST_THROWS(Checked)
{
	if constexpr (Form == write_form::characters)
	{
		write_characters<Api, Checked>(out, seen);
	}
	else if constexpr (Form == write_form::bytes)
	{
		write_bytes<Api, Checked>(out, seen);
	}
	else if constexpr (Form == write_form::scatter)
	{
		write_scatter<Api, Checked>(out, seen);
	}
	else
	{
		write_scatter_bytes<Api, Checked, Wide>(out, seen);
	}
}

template <write_form Form, write_api Api, bool Checked, bool Exact, bool Wide, typename Output>
void print_define(fio::io_reserve_type_t<public_char<Wide>, write_field<Form, Api, Checked, Exact, Wide>>, Output out,
				  write_field<Form, Api, Checked, Exact, Wide> field) FAST_IO_CALLBACK_TEST_THROWS(Checked)
{
	++field.seen->generic_calls;
	write_payload<Form, Api, Checked, Wide>(out, *field.seen);
}

template <write_form Form, write_api Api, bool Checked>
void print_define(fio::io_reserve_type_t<char, write_field<Form, Api, Checked, true>>, observer out,
				  write_field<Form, Api, Checked, true> field) FAST_IO_CALLBACK_TEST_THROWS(Checked)
{
	++field.seen->exact_calls;
	write_payload<Form, Api, Checked, false>(out, *field.seen);
}

// The marker participates in overload resolution through its declared return type.
template <write_form Form, write_api Api, bool Checked>
::std::true_type print_requires_exact_ref_define(fio::io_reserve_type_t<char, write_field<Form, Api, Checked, true>>, fio::io_type_t<observer>);

template <write_form Form, write_api Api, bool Checked, bool Exact = false, bool Wide = false>
bool check_write() FAST_IO_CALLBACK_TEST_THROWS(true)
{
	using encoder = ::std::conditional_t<Wide, wide_encoder, narrow_encoder>;
	auto const expected{Wide ? utf8 : utf16le};
	::std::array<char, 32> storage;
	storage.fill('#');
	fio::obuffer_view sink{storage};
	auto out{fio::make_otranscoder<public_char<Wide>>(sink, encoder{})};
	observations seen;
	fio::io::print(::std::move(out), write_field<Form, Api, Checked, Exact, Wide>{&seen});
#if defined(__HERBCEPTIONS__)
	if constexpr (!Exact)
	{
		if (seen.write_throws != Checked)
		{
			return false;
		}
	}
#endif
	return seen.complete && seen.generic_calls == unsigned(!Exact) && seen.exact_calls == unsigned(Exact) &&
		   out.state == fio::otranscoder_state::finished && ::std::string_view{sink.data(), sink.size()} == expected &&
		   storage[expected.size()] == '#';
}

template <write_form Form>
bool check_form() FAST_IO_CALLBACK_TEST_THROWS(true)
{
	return check_write<Form, write_api::all, false>() && check_write<Form, write_api::all, true>() &&
		   check_write<Form, write_api::some, false>() && check_write<Form, write_api::some, true>() &&
		   check_write<Form, write_api::all_span, false>() && check_write<Form, write_api::all_span, true>() &&
		   check_write<Form, write_api::some_span, false>() && check_write<Form, write_api::some_span, true>();
}

#undef FAST_IO_CALLBACK_TEST_EFFECT
#undef FAST_IO_CALLBACK_TEST_THROWS
} // namespace transcode_callback_test

namespace
{
template <unsigned Kind>
struct field
{
	char value;
	unsigned *calls;
};

template <typename Out>
void print_define(fast_io::io_reserve_type_t<char, field<0>>, Out out, field<0> value) noexcept
{
	fast_io::operations::write_all(out, &value.value, &value.value + 1);
	++*value.calls;
}

template <typename Out>
void print_define(fast_io::io_reserve_type_t<char, field<1>>, Out out, field<1> value)
{
	fast_io::operations::decay::write_all_decay_dispatch(out, &value.value, &value.value + 1);
	++*value.calls;
}

template <typename Out>
void print_define(fast_io::io_reserve_type_t<char, field<2>>, Out out, field<2> value)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	fast_io::operations::write_all(out, &value.value, &value.value + 1);
	++*value.calls;
}

int test()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	using encoder = fast_io::transcoders::utf_wire<char, char16_t,
												   fast_io::encoding_scheme::utf, fast_io::encoding_scheme::utf_le>;
	char data[32]{};
	fast_io::obuffer_view physical{data, data + sizeof(data)};
	unsigned called{};
	auto stream{fast_io::make_otranscoder<char>(physical, encoder{})};
	fast_io::io::print(stream, field<0>{'a', &called}, 1, field<1>{'b', &called},
					   fast_io::mnp::cond(false, field<2>{'x', &called}), field<2>{'c', &called});
	fast_io::io::println(stream, fast_io::mnp::cond(true, field<2>{'d', &called}));
	stream.finish();
	constexpr char expected[]{'a', 0, '1', 0, 'b', 0, 'c', 0, 'd', 0, '\n', 0};
	auto view{fast_io::operations::output_stream_ref(physical)};
	char ordinary[4]{};
	fast_io::obuffer_view plain{ordinary, ordinary + sizeof(ordinary)};
	fast_io::io::print(plain, fast_io::mnp::cond(true, field<2>{'p', &called}),
					   fast_io::mnp::cond(false, field<2>{'x', &called}), field<1>{'q', &called});
	if (ordinary[0] != 'p' || ordinary[1] != 'q' || plain.curr_ptr != ordinary + 2)
	{
		return 4;
	}
	char marked_bytes[2]{};
	fast_io::obuffer_view marked{marked_bytes, marked_bytes + sizeof(marked_bytes)};
	auto op{fast_io::io::print(fast_io::mnp::async(marked), field<2>{'p', &called}, field<1>{'q', &called})};
	fast_io::async::details::run(op);
	if (marked.curr_ptr != marked_bytes + 2 || marked_bytes[0] != 'p' || marked_bytes[1] != 'q')
	{
		return 5;
	}
	if (called != 8 || obuffer_curr(view) != data + sizeof(expected))
	{
		return 1;
	}
	for (unsigned i{}; i != sizeof(expected); ++i)
	{
		if (data[i] != expected[i])
		{
			return 2;
		}
	}
	using namespace transcode_callback_test;
	if (!check_form<write_form::characters>() || !check_form<write_form::bytes>())
	{
		return 6;
	}
	if (!check_form<write_form::scatter>())
	{
		return 7;
	}
	if (!check_form<write_form::scatter_bytes>())
	{
		return 8;
	}
	if (!check_write<write_form::bytes, write_api::all, false, true>() ||
		!check_write<write_form::bytes, write_api::all, true, true>())
	{
		return 9;
	}
	if (!check_write<write_form::scatter_bytes, write_api::all, false, false, true>() ||
		!check_write<write_form::scatter_bytes, write_api::some_span, true, false, true>())
	{
		return 10;
	}
	return 0;
}
} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return test();
	}
	catch throws(::std::error)
	{
		return 3;
	}
#else
	return test();
#endif
}
