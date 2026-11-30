#include <string>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

namespace
{


/** @brief Fails the test independently of NDEBUG. */
void check(bool value)
{
	if (!value)
	{
		::fast_io::fast_terminate();
	}
}

/** @brief Tests admission at the user-facing marking boundary. */
template <typename T>
concept markable = ::fast_io::async::io_device<T>;

/** @brief Tests rejection of a stream used in an unsupported direction. */
template <typename T>
concept printable_endpoint = requires(T &&value) { ::fast_io::io::print(::fast_io::async::async(static_cast<T &&>(value)), 1); };

static_assert(!markable<int> && !markable<char const (&)[4]> && !markable<::std::string &>);
static_assert(markable<::fast_io::u8obuf_file> && markable<::fast_io::native_file &>);
static_assert(!printable_endpoint<::fast_io::ibuffer_view &>);

/** @brief Verifies that the same marked duplex endpoint supplies different public direction types by position. */
struct duplex
{
	::fast_io::u16ibuffer_view input;
	::fast_io::basic_ostring_ref_std<char32_t> output;
};

/** @brief Returns the independent UTF-16 input view of the duplex test endpoint. */
auto input_stream_ref_define(duplex &value) noexcept
{
	return ::fast_io::operations::input_stream_ref(value.input);
}

/** @brief Returns the independent UTF-32 output view of the duplex test endpoint. */
auto output_stream_ref_define(duplex &value) noexcept
{
	return value.output;
}

/** @brief Runs every marked/unmarked transfer combination through input and output transcoders. */
template <bool MarkInput, bool MarkOutput, typename Char>
void decorated_pair()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	using enum ::fast_io::transcoders::eol_scheme;
	using decoder = ::fast_io::transcoders::basic_eol<Char, crlf, lf>;
	using encoder = ::fast_io::transcoders::basic_eol<Char, lf, crlf>;
	constexpr Char text[]{Char('A'), Char('\r'), Char('\n'), Char('B'), Char('\r')};
	::fast_io::basic_ibuffer_view<Char> source{text, text + 5};
	::std::basic_string<Char> result;
	::fast_io::basic_ostring_ref_std<Char> sink{&result};
	auto input{::fast_io::make_itranscoder(source, decoder{})};
	auto output{::fast_io::make_otranscoder(sink, encoder{})};
	::fast_io::transmit_result count;
	if constexpr (MarkInput && MarkOutput)
	{
		count = ::fast_io::io::transmit(::fast_io::async::async(input), ::fast_io::async::async(::std::move(output))).get();
	}
	else if constexpr (MarkInput)
	{
		count = ::fast_io::io::transmit(::fast_io::async::async(input), ::std::move(output)).get();
	}
	else if constexpr (MarkOutput)
	{
		count = ::fast_io::io::transmit(input, ::fast_io::async::async(::std::move(output))).get();
	}
	else
	{
		count = ::fast_io::io::transmit(input, ::std::move(output));
	}
	check(count.transmitted == 4 && result == ::std::basic_string<Char>(text, 5));
}

/** @brief Exercises lifetime extension of both temporary adapters and formatted payloads. */
void temporary_print()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	::std::u8string text;
	::fast_io::u8ostring_ref_std sink{&text};
	auto job{::fast_io::io::println(::fast_io::async::async(::fast_io::make_otranscoder(sink, ::fast_io::transcoders::u8lf_to_crlf{})),
									"x=", 123, ::std::u8string(u8"Ω"))};
	job.get();
	check(text == u8"x=123Ω\r\n");
	// A discarded public result is the completion boundary for an ordinary I/O statement.
	::fast_io::io::print(::fast_io::async::async(sink), "y=", 456);
	check(text == u8"x=123Ω\r\ny=456");
}

/** @brief Keeps the buffered prefix and the captured byte range ordered across cooperative execution. */
void buffered_byte_transcode()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	char storage[64]{};
	::fast_io::obuffer_view raw{storage, storage + 64};
	auto encoder{::fast_io::io::to_crlf(raw, ::fast_io::transcode_buffer_capacity<16>{})};
	::fast_io::io::print(encoder, "head\r");

	// The first LF belongs to the already buffered CR. The temporary string ends
	// its caller-side lifetime before either root runs.
	auto write{::fast_io::io::print(::fast_io::async::async(encoder),
		::std::string("\n0123456789abcdef\r"))};
	bool ran{};
	auto companion = [&]() -> ::fast_io::async::task<void> {
		ran = true;
		co_return;
	};
	auto peer{companion()};
	::fast_io::async::details::run(write, peer);
	write.get();
	peer.get();
	encoder.finish();
	check(ran && ::std::string_view(storage, raw.size()) == "head\r\n0123456789abcdef\r\n");
}

/**
 * @brief Checks bulk refills through one-unit public buffers on both sides of a transfer.
 * @details The input layer publishes CRLF and the output layer contracts it to LF.
 * A previously read character, a split CRLF pair and a terminal CR must each be
 * consumed exactly once when more encoded input is already resident.
 */
void transmit_batched_input(unsigned blocks, bool consume_prefix)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	::std::string source;
	::std::string expected;
	for (unsigned i{}; i != blocks; ++i)
	{
		source += "A\rB\r\nC\nD";
		expected += "A\nB\nC\nD";
	}
	source += '\r';
	expected += '\n';
	::fast_io::ibuffer_view raw_input{source.data(), source.data() + source.size()};
	::std::string result;
	::fast_io::basic_ostring_ref_std<char> raw_output{&result};
	constexpr ::fast_io::transcode_buffer_capacity<1> capacity{};
	auto input{::fast_io::io::to_crlf(raw_input, capacity)};
	auto output{::fast_io::io::to_lf(raw_output, capacity)};
	if (consume_prefix)
	{
		char first{};
		check(::fast_io::operations::read_some(input, &first, &first + 1) == &first + 1 && first == 'A');
		expected.erase(0, 1);
	}
	auto const count{::fast_io::io::transmit(::fast_io::async::async(input), ::fast_io::async::async(output)).get()};
	output.finish();
	check(count.transmitted == blocks * 10u + 2u - static_cast<unsigned>(consume_prefix));
	check(result == expected);
}

/** @brief Verifies symmetric transfer, borrowed output, and reporting scan. */
::fast_io::async::task<void> nested()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	constexpr char16_t input[]{u'4', u'2'};
	::std::u32string text;
	duplex stream{{input, input + 2}, {&text}};

	int value{};
	co_await ::fast_io::io::scan(::fast_io::async::async(stream), value);
	check(value == 42);
	co_await ::fast_io::io::print(::fast_io::async::async(stream), U"x=", value);
	check(text == U"x=42");
	#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try
	{
		co_await ::fast_io::io::scan(::fast_io::async::async(stream), value);
		check(false);
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error error) { check(error == ::std::parse_errc::end_of_file); }
#else
	catch (::fast_io::error error) { check(error == ::fast_io::parse_code::end_of_file); }
#endif
#endif
}

} // namespace

/** @brief Checks coroutine entry points for the library's five text character domains. */
int main()
{
	auto matrix{[]<typename Char>()
#if defined(__HERBCEPTIONS__)
					throws
#endif
				{
					decorated_pair<false, false, Char>();
					decorated_pair<true, false, Char>();
					decorated_pair<false, true, Char>();
					decorated_pair<true, true, Char>();
				}};
	matrix.template operator()<char>();
	matrix.template operator()<wchar_t>();
	matrix.template operator()<char8_t>();
	matrix.template operator()<char16_t>();
	matrix.template operator()<char32_t>();
	temporary_print();
	buffered_byte_transcode();
	transmit_batched_input(33, false);
	transmit_batched_input(783, true);
	nested().get();
}
