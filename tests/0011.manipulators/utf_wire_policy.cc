/** @file @brief Checks UTF wire replacement at exact byte boundaries and through public stream adapters. */
#include <fast_io.h>
#include <fast_io_unit/utf.h>
#include <fast_io_dsal/string_view.h>

#include <array>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <source_location>
#include <string_view>

namespace
{
namespace io = ::fast_io;
namespace utf = io::transcoders;
using ::std::byte;
using namespace ::std::literals;
using order = io::encoding_scheme;
using status = utf::utf_status;
using policy = utf::utf_error_policy;

void check(bool condition, ::std::source_location loc = ::std::source_location::current())
{
	if (!condition)
	{
		::std::fprintf(stderr, "%s:%u: UTF wire policy check failed\n", loc.file_name(), loc.line());
		::std::abort();
	}
}

/** @brief Exercises every two-way partition and preserves canaries around the written span. */
template <typename Engine>
void split_replacement(::std::string_view input, ::std::string_view expected)
{
	::std::array<byte, 64> source;
	::std::array<byte, 128> destination;
	constexpr byte sentinel{0xa5};
	check(input.size() < source.size() && expected.size() + 1u < destination.size());
	auto p{source.data() + 1};
	auto q{destination.data() + 1};
	::std::memcpy(p, input.data(), input.size());
	for (::std::size_t split{}; split <= input.size(); ++split)
	{
		Engine engine{};
		destination.fill(sentinel);
		auto const end{q + expected.size()};
		auto const head{transcode_process_define(engine, p, p + split, q, end)};
		check(head.from_next == p + split && head.status == io::transcode_step_status::need_input);
		auto const tail{transcode_process_define(engine, p + split, p + input.size(), head.to_next, end)};
		check(tail.from_next == p + input.size() && tail.status == io::transcode_step_status::need_input);
		auto const finish{transcode_finish_define(engine, tail.to_next, end)};
		check(finish.status == io::transcode_drain_status::complete && finish.to_next == end);
		check(engine.pending_bytes() == 0 && ::std::memcmp(q, expected.data(), expected.size()) == 0);
		check(destination.front() == sentinel && *end == sentinel);
		auto const again{transcode_finish_define(engine, end, end)};
		check(again.status == io::transcode_drain_status::complete && again.to_next == end);
	}
}

constexpr auto replacement{"\xef\xbf\xbd"sv};

/** @brief Covers the malformed UTF-8 categories in Unicode 17 §3.9 Tables 3-8 through 3-11. */
void unicode_examples()
{
	using engine = utf::utf_wire<char8_t, char8_t, order::utf, order::utf, policy::replace>;
	split_replacement<engine>("\xc0\xaf\xe0\x80\xbf\xf0\x81\x82"
							  "A"sv,
							  "\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd"
							  "A"sv);
	split_replacement<engine>("\xed\xa0\x80\xed\xbf\xbf\xed\xaf"
							  "A"sv,
							  "\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd"
							  "A"sv);
	split_replacement<engine>("\xf4\x91\x92\x93\xff"
							  "A"
							  "\x80\xbf"
							  "B"sv,
							  "\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd"
							  "A"
							  "\xef\xbf\xbd\xef\xbf\xbd"
							  "B"sv);
	split_replacement<engine>("\xe1\x80\xe2\xf0\x91\x92\xf1\xbf"
							  "A"sv,
							  "\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd\xef\xbf\xbd"
							  "A"sv);
	split_replacement<engine>("\xf0\x9f\x98"sv, replacement);
}

/** @brief A finish retry preserves the entire pending suffix until one replacement fits. */
template <typename Engine>
void truncated_finish(::std::string_view input, ::std::string_view expected)
{
	Engine engine{};
	::std::array<byte, 12> output;
	constexpr byte sentinel{0xa5};
	output.fill(sentinel);
	auto const p{reinterpret_cast<byte const *>(input.data())};
	auto const out{output.data() + 1};
	auto const r{engine.try_process(p, p + input.size(), out, out)};
	check(r.input == p + input.size() && r.output == out && r.status == status::incomplete);
	check(engine.pending_bytes() == input.size());
	for (::std::size_t room{}; room != expected.size(); ++room)
	{
		auto const finish{transcode_finish_define(engine, out, out + room)};
		check(finish.to_next == out && finish.status == io::transcode_drain_status::need_output);
		check(engine.pending_bytes() == input.size() && *out == sentinel);
	}
	auto const finish{transcode_finish_define(engine, out, out + expected.size())};
	check(finish.status == io::transcode_drain_status::complete && finish.to_next == out + expected.size());
	check(::std::memcmp(out, expected.data(), expected.size()) == 0 && engine.pending_bytes() == 0);
	check(output.front() == sentinel && *finish.to_next == sentinel);
}

/** @brief The bad high surrogate consumes two accepted bytes and leaves the next unit's first byte in carry. */
template <order ByteOrder>
void surrogate_retry(::std::string_view input)
{
	using engine_type = utf::utf_wire<char16_t, char8_t, ByteOrder, order::utf, policy::replace>;
	engine_type engine{};
	auto const p{reinterpret_cast<byte const *>(input.data())};
	byte output[5]{byte{0xa5}, byte{0xa5}, byte{0xa5}, byte{0xa5}, byte{0xa5}};
	auto const head{engine.try_process(p, p + 3, output, output + 4)};
	check(head.status == status::incomplete && head.input == p + 3 && head.output == output && engine.pending_bytes() == 3);
	auto const short_buffer{engine.try_process(p + 3, p + 4, output, output + 2)};
	check(short_buffer.status == status::output_full && short_buffer.input == p + 3 && short_buffer.output == output);
	check(engine.pending_bytes() == 3 && output[0] == byte{0xa5});
	auto const replaced{engine.try_process(p + 3, p + 4, output, output + 3)};
	check(replaced.status == status::output_full && replaced.input == p + 3 && replaced.output == output + 3);
	check(engine.pending_bytes() == 1 && ::std::memcmp(output, replacement.data(), replacement.size()) == 0);
	auto const resumed{engine.try_process(p + 3, p + 4, output + 3, output + 4)};
	check(resumed.status == status::complete && resumed.input == p + 4 && resumed.output == output + 4);
	check(engine.pending_bytes() == 0 && output[3] == byte{0x41} && output[4] == byte{0xa5});
}

/** @brief Retries a surrogate pair across the 128-unit packet boundary and finishes a trailing high surrogate. */
void replacement_window_boundary()
{
	using engine = utf::utf_wire<char16_t, char8_t, order::utf, order::utf, policy::replace>;
	constexpr ::std::size_t isolated{127};
	::std::array<char16_t, isolated + 3> input;
	input.fill(0xdc00);
	input[isolated] = 0xd83d;
	input[isolated + 1] = 0xde00;
	input.back() = 0xd800;
	auto const first{reinterpret_cast<byte const *>(input.data())};
	auto const last{first + sizeof(input)};
	::std::array<byte, isolated * 3 + 4 + 3 + 1> output;
	constexpr byte sentinel{0xa5};
	output.fill(sentinel);
	auto const pair_start{output.data() + isolated * 3};
	engine decoder{};
	// Three free bytes cannot hold the four-byte UTF-8 encoding of the complete pair.
	auto const partial{decoder.try_process(first, last, output.data(), pair_start + 3)};
	check(partial.status == status::output_full && partial.output == pair_start && *pair_start == sentinel);
	for (::std::size_t i{}; i != isolated; ++i)
	{
		check(::std::memcmp(output.data() + i * 3, replacement.data(), 3) == 0);
	}
	auto const tail{decoder.try_process(partial.input, last, partial.output, pair_start + 4)};
	check(tail.status == status::incomplete && tail.input == last && tail.output == pair_start + 4);
	check(::std::memcmp(pair_start, "\xf0\x9f\x98\x80", 4) == 0 && decoder.pending_bytes() == 2);
	auto const finish{transcode_finish_define(decoder, tail.output, tail.output + 3)};
	check(finish.status == io::transcode_drain_status::complete && finish.to_next == tail.output + 3);
	check(::std::memcmp(tail.output, replacement.data(), 3) == 0 && output.back() == sentinel);
}

/** @brief Exercises every SIMD lane with a pair whose low surrogate needs both payload bits from the high surrogate. */
void mixed_surrogate_lanes()
{
	using engine = utf::utf_wire<char16_t, char8_t, order::utf, order::utf, policy::replace>;
	for (unsigned lane{}; lane != 8; ++lane)
	{
		for (unsigned payload{}; payload != 4; ++payload)
		{
			::std::array<char16_t, 64> input{};
			input.fill(u'A');
			input[0] = 0xdc00;
			input[8 + lane] = static_cast<char16_t>(0xdbfcu + payload);
			input[9 + lane] = 0xdfff;
			::std::array<byte, 3 * input.size() + 1> output{};
			output.fill(byte{0xa5});
			auto first{reinterpret_cast<byte const *>(input.data())};
			engine decoder{};
			auto const converted{decoder.try_process(first, first + sizeof(input), output.data(), output.data() + output.size() - 1)};
			check(converted.status == status::complete && converted.input == first + sizeof(input));
			check(converted.output == output.data() + 3 + 61 + 4 && *converted.output == byte{0xa5});
			check(::std::memcmp(output.data(), replacement.data(), 3) == 0);
			auto pair{output.data() + 3 + 7 + lane};
			for (auto p{output.data() + 3}; p != pair; ++p)
			{
				check(*p == byte{0x41});
			}
			check(pair[0] == byte{0xf4} && pair[1] == byte{0x8f} &&
				  pair[2] == static_cast<byte>(0x8fu | (payload << 4u)) && pair[3] == byte{0xbf});
			for (auto p{pair + 4}; p != converted.output; ++p)
			{
				check(*p == byte{0x41});
			}
		}
	}
}

/** @brief Checks strict mixed packets with a pair at a packing boundary and an error at a validation boundary. */
template <order ByteOrder>
void strict_utf16_mixed_prefix()
{
	using engine = utf::utf_wire<char16_t, char8_t, ByteOrder, order::utf>;
	constexpr auto expected{"AAAAAA\xe2\x82\xac\xf0\x9f\x99\x82"
							"AAAAAAA"sv};
	constexpr unsigned group_units{16}, groups{80};
	constexpr unsigned bad_unit{64u * group_units - 1u};
	constexpr auto bad_output{64u * expected.size() - 1u};
	constexpr auto pair_output{64u * expected.size() + 9u};
	constexpr byte sentinel{0xa5};
	::std::array<byte, 2u * group_units * groups + 1u> input{};
	::std::array<byte, 3u * group_units * groups + 2u> output;
	auto const first{input.data() + 1u};
	auto const last{input.data() + input.size()};
	auto const dest{output.data() + 1u};
	auto const put = [first](unsigned i, unsigned word) noexcept {
		first[2u * i + (ByteOrder == order::utf_be)] = static_cast<byte>(word & 255u);
		first[2u * i + (ByteOrder == order::utf_le)] = static_cast<byte>(word >> 8u);
	};
	for (unsigned i{}; i != group_units * groups; ++i)
	{
		auto const lane{i % group_units};
		put(i, lane == 6u ? 0x20acu : lane == 7u ? 0xd83du
								  : lane == 8u   ? 0xde42u
												 : 0x41u);
	}
	auto const verify = [&](std::size_t size) {
		for (std::size_t i{}; i != size; ++i)
		{
			check(dest[i] == static_cast<byte>(static_cast<unsigned char>(expected[i % expected.size()])));
		}
		check(output.front() == sentinel);
		for (auto p{dest + size}; p != output.data() + output.size(); ++p)
		{
			check(*p == sentinel);
		}
	};
	output.fill(sentinel);
	engine bounded{};
	auto const short_result{bounded.try_process(first, last, dest, dest + pair_output + 3u)};
	check(short_result.status == status::output_full && short_result.input == first + 2u * (64u * group_units + 7u));
	check(short_result.output == dest + pair_output && bounded.pending_bytes() == 0u);
	verify(pair_output);
	for (unsigned word : {0xd800u, 0xdc00u})
	{
		put(bad_unit, word);
		output.fill(sentinel);
		engine strict{};
		auto const result{strict.try_process(first, last, dest, output.data() + output.size() - 1u)};
		check(result.status == status::invalid && result.input == first + 2u * bad_unit);
		check(result.output == dest + bad_output && strict.pending_bytes() == 0u);
		verify(bad_output);
	}
}

/** @brief Leaves the malformed scalar and its valid successor for retry until replacement fits. */
void strict_and_output_cursors()
{
	using strict = utf::utf_wire<char8_t, char16_t, order::utf, order::utf_le>;
	using replace = utf::utf_wire<char8_t, char16_t, order::utf, order::utf_le, policy::replace>;
	static_assert(::std::same_as<strict, utf::utf_wire<char8_t, char16_t, order::utf, order::utf_le, policy::strict>>);
	constexpr byte input[]{byte{0x41}, byte{0xe1}, byte{0x80}, byte{0x42}};
	byte output[]{byte{0xa5}, byte{0xa5}, byte{0xa5}, byte{0xa5}, byte{0xa5}, byte{0xa5}, byte{0xa5}};
	strict first{};
	auto const invalid{first.try_process(input, input + 4, output, output + 6)};
	check(invalid.status == status::invalid && invalid.input == input + 1 && invalid.output == output + 2);
	check(first.pending_bytes() == 0 && output[2] == byte{0xa5});
	strict split{};
	auto const pending{split.try_process(input, input + 3, output, output + 6)};
	check(pending.status == status::incomplete && pending.input == input + 3 && split.pending_bytes() == 2);
	auto const bad_tail{split.try_process(input + 3, input + 4, pending.output, output + 6)};
	check(bad_tail.status == status::invalid && bad_tail.input == input + 3 && bad_tail.output == output + 2);
	check(bad_tail.input - split.pending_bytes() == input + 1 && output[2] == byte{0xa5});
	replace second{};
	auto const full{second.try_process(input, input + 4, output, output + 3)};
	check(full.status == status::output_full && full.input == input + 1 && full.output == output + 2);
	check(second.pending_bytes() == 0 && output[2] == byte{0xa5});
	auto const resumed{second.try_process(full.input, input + 4, full.output, output + 6)};
	check(resumed.status == status::complete && resumed.input == input + 4 && resumed.output == output + 6);
	check(::std::memcmp(output, "A\0\xfd\xff"
								"B\0",
						6) == 0 &&
		  output[6] == byte{0xa5});
}

/** @brief A single new byte can complete a supplementary scalar retained across a buffer boundary. */
template <policy Handling>
void utf16_size_bound()
{
	using engine = utf::utf_wire<char8_t, char16_t, order::utf, order::utf_le, Handling>;
	constexpr auto bound = [](std::size_t bytes) {
		return io::operations::transcode_max_output_size(io::transcode_reserve<engine>, bytes, io::transcode_phase::process);
	};
	constexpr auto maximum{std::numeric_limits<std::size_t>::max()};
	static_assert(bound(0) == 0 && bound(1) == 4 && bound(2) == 6);
	static_assert(bound(maximum / 2 - 1) == maximum - 1 && bound(maximum / 2) == maximum && bound(maximum) == maximum);
	constexpr byte input[]{byte{0xf0}, byte{0x9f}, byte{0x98}, byte{0x80}, byte{0x41}};
	byte output[bound(2)]{};
	engine enc{};
	auto head{enc.try_process(input, input + 3, output, output)};
	check(head.status == status::incomplete && head.input == input + 3);
	auto last{enc.try_process(head.input, input + 5, output, output + sizeof(output))};
	check(last.status == status::complete && last.output == output + sizeof(output));
}

/** @brief Provides a bounded byte sink for the public sync and async output paths. */
struct sink
{
	using output_char_type = char;
	byte *next;
	byte *end;
};

/** @brief Appends to the cursor shared by every observer of the sink. */
struct sink_ref
{
	using output_char_type = char;
	sink *output;
};

sink_ref output_stream_ref_define(sink &out) noexcept
{
	return {__builtin_addressof(out)};
}

void write_all_bytes_overflow_define(sink_ref ref, byte const *p, byte const *end) noexcept
{
	check(end - p <= ref.output->end - ref.output->next);
	::std::memcpy(ref.output->next, p, static_cast<::std::size_t>(end - p));
	ref.output->next += end - p;
}

[[maybe_unused]] void write_all_overflow_define(sink_ref ref, char const *p, char const *end) noexcept
{
	write_all_bytes_overflow_define(ref, reinterpret_cast<byte const *>(p), reinterpret_cast<byte const *>(end));
}

void public_entry_points()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	using engine = utf::utf_wire<char8_t, char16_t, order::utf, order::utf_le, policy::replace>;
	constexpr auto head{"A\xe1\x80"sv};
	constexpr auto tail{"B\xf0\x9f\x98"sv};
	constexpr auto expected{"A\0\xfd\xff"
							"B\0\xfd\xff"sv};
	byte storage[16]{};
	sink capture{storage, storage + sizeof(storage)};
	auto stream{io::make_otranscoder<char>(capture, engine{})};
	io::io::print(stream, io::string_view{head.data(), head.size()});
	io::operations::output_stream_buffer_flush(stream);
	check(capture.next == storage + 2 && ::std::memcmp(storage, expected.data(), 2) == 0);
	io::io::print(stream, io::string_view{tail.data(), tail.size()});
	io::output_stream_finish(stream);
	check(capture.next == storage + expected.size() && ::std::memcmp(storage, expected.data(), expected.size()) == 0);

	capture.next = storage;
	io::io::print(io::mnp::async(io::make_otranscoder<char>(capture, engine{})), io::string_view{head.data(), head.size()},
				  io::string_view{tail.data(), tail.size()})
		.get();
	check(capture.next == storage + expected.size() && ::std::memcmp(storage, expected.data(), expected.size()) == 0);
}
} // namespace

int main()
{
	unicode_examples();
	using utf8 = utf::utf_wire<char8_t, char8_t, order::utf, order::utf, policy::replace>;
	using utf16le = utf::utf_wire<char16_t, char8_t, order::utf_le, order::utf, policy::replace>;
	using utf16be = utf::utf_wire<char16_t, char32_t, order::utf_be, order::utf_be, policy::replace>;
	using utf32le = utf::utf_wire<char32_t, char16_t, order::utf_le, order::utf_le, policy::replace>;
	split_replacement<utf16le>("\0\xd8"
							   "A\0\0\xdc"sv,
							   "\xef\xbf\xbd"
							   "A"
							   "\xef\xbf\xbd"sv);
	split_replacement<utf32le>("\0\xd8\0\0\0\0\x11\0"
							   "A\0\0\0"sv,
							   "\xfd\xff\xfd\xff"
							   "A\0"sv);
	truncated_finish<utf8>("\xe1\x80"sv, replacement);
	truncated_finish<utf16le>("\0\xd8"
							  "A"sv,
							  replacement);
	truncated_finish<utf16be>("\xd8\0\xdc"sv, "\0\0\xff\xfd"sv);
	truncated_finish<utf32le>("A\0\0"sv, "\xfd\xff"sv);
	surrogate_retry<order::utf_le>("\0\xd8"
								   "A\0"sv);
	surrogate_retry<order::utf_be>("\xd8\0\0"
								   "A"sv);
	replacement_window_boundary();
	mixed_surrogate_lanes();
	strict_utf16_mixed_prefix<order::utf_le>();
	strict_utf16_mixed_prefix<order::utf_be>();
	strict_and_output_cursors();
	utf16_size_bound<policy::strict>();
	utf16_size_bound<policy::replace>();
#if defined(__HERBCEPTIONS__)
	try
	{
		public_entry_points();
	}
	catch throws(::std::error)
	{
		check(false);
	}
#else
	public_entry_points();
#endif
	::std::printf("UTF wire policy passed (hc=%d, cxx=%d)\n",
#if defined(__HERBCEPTIONS__)
				  1,
#else
				  0,
#endif
#if defined(__cpp_exceptions)
				  1);
#else
				  0);
#endif
}
