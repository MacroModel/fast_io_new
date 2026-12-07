#include <string>
#include <cstdlib>
#include <fast_io.h>

namespace
{
/** @brief Asserts a protocol property in both debug and release builds. */
void check(bool value)
{
	if (!value)
	{
		::fast_io::fast_terminate();
	}
}

/** @brief Changes one alphabet symbol and appends a distinguishable terminal symbol in its output domain. */
template <typename From, typename To>
struct alphabet
{
	/** @brief Permits the serial async driver to suspend between bounded steps while this engine retains its state. */
	template <bool Input>
	friend constexpr ::std::true_type async_transcode_step_define(::fast_io::transcode_reserve_t<alphabet>, ::std::bool_constant<Input>) noexcept
	{
		return {};
	}

	using from_value_type = From;
	using to_value_type = To;
	unsigned multiplier, offset;
	To trailer;
	unsigned *finished;
	bool reject_finish{};
};

/** @brief Maps bounded source units using a noncommutative affine map over 26 symbols. */
template <typename F, typename T>
auto transcode_process_define(alphabet<F, T> &map, F const *src, F const *end, T *dest, T *limit) noexcept
	-> ::fast_io::basic_transcode_process_result<F, T>
{
	while (src != end && dest != limit)
	{
		unsigned const index{static_cast<unsigned>(*src++) - static_cast<unsigned>('a')};
		*dest++ = static_cast<T>('a' + (map.multiplier * index + map.offset) % 26u);
	}
	return {src, dest, src == end ? ::fast_io::transcode_step_status::need_input : ::fast_io::transcode_step_status::need_output};
}

/** @brief Announces one writable destination unit for each stage of the transformation. */
template <typename F, typename T>
constexpr ::std::size_t transcode_min_output_size_define(::fast_io::transcode_reserve_t<alphabet<F, T>>, ::fast_io::transcode_phase) noexcept
{
	return 1;
}

/** @brief Publishes the layer trailer once and records the actual engine finalization. */
template <typename F, typename T>
auto transcode_finish_define(alphabet<F, T> &map, T *dest, T *limit) -> ::fast_io::basic_transcode_drain_result<T>
{
	if (dest == limit)
	{
		return {dest, ::fast_io::transcode_drain_status::need_output};
	}
	++*map.finished;
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	if (map.reject_finish)
	{
		throw 791;
	}
#endif
	*dest++ = map.trailer;
	return {dest, ::fast_io::transcode_drain_status::complete};
}

/** @brief Supplies independent source and sink positions with short physical I/O. */
struct endpoint
{
	::std::string source, sink;
	::std::size_t cursor{};
};

/** @brief Borrows the physical duplex endpoint in either supported position. */
struct observer
{
	using input_char_type = char;
	using output_char_type = char;
	endpoint *stream;
};

/** @brief Exposes both directions without sharing a cursor between them. */
observer io_stream_ref_define(endpoint &stream) noexcept
{
	return {&stream};
}

/** @brief Forces every engine to handle a physical refill boundary. */
char *read_some_underflow_define(observer ref, char *first, char *last) noexcept
{
	auto &source{*ref.stream};
	for (unsigned n{}; first != last && n != 7 && source.cursor != source.source.size(); ++n)
	{
		*first++ = source.source[source.cursor++];
	}
	return first;
}

/** @brief Accepts at most three physical bytes to exercise retry at the bottom of a stack. */
char const *write_some_overflow_define(observer ref, char const *first, char const *last)
{
	auto const count{static_cast<::std::size_t>(last - first)};
	auto const accepted{count < 3u ? count : 3u};
	ref.stream->sink.append(first, accepted);
	return first + accepted;
}

/** @brief Computes one whole reference transformation independently of the streaming protocol. */
::std::string model(::std::string text, unsigned multiplier, unsigned offset, char trailer)
{
	for (auto &c : text)
	{
		c = static_cast<char>('a' + (multiplier * static_cast<unsigned>(c - 'a') + offset) % 26u);
	}
	text.push_back(trailer);
	return text;
}

/** @brief Copies through three decoders and three encoders, crossing character widths in both directions. */
template <bool MarkInput, bool MarkOutput>
void transfer_stack()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	endpoint io{};
	for (unsigned i{}; i != 17011u; ++i)
	{
		io.source.push_back(static_cast<char>('a' + i % 26u));
	}
	unsigned done[6]{};
	auto reader{::fast_io::make_itranscoder(io, alphabet<char, char16_t>{3, 2, u'j', done},
											alphabet<char16_t, char>{1, 3, 'k', done + 1}, alphabet<char, char32_t>{5, 1, U'l', done + 2})};
	auto writer{::fast_io::make_otranscoder(io, alphabet<char16_t, char>{3, 2, 'r', done + 3},
											alphabet<char, char16_t>{1, 3, u's', done + 4}, alphabet<char32_t, char>{5, 1, 't', done + 5})};
	auto decoded{model(model(model(io.source, 3, 2, 'j'), 1, 3, 'k'), 5, 1, 'l')};
	auto expected{model(model(model(decoded, 5, 1, 't'), 1, 3, 's'), 3, 2, 'r')};
	::fast_io::transmit_result count;
	if constexpr (MarkInput && MarkOutput)
	{
		count = ::fast_io::io::transmit(::fast_io::mnp::async(reader), ::fast_io::mnp::async(::std::move(writer))).get();
	}
	else if constexpr (MarkInput)
	{
		count = ::fast_io::io::transmit(::fast_io::mnp::async(reader), ::std::move(writer)).get();
	}
	else if constexpr (MarkOutput)
	{
		count = ::fast_io::io::transmit(reader, ::fast_io::mnp::async(::std::move(writer))).get();
	}
	else
	{
		count = ::fast_io::io::transmit(reader, ::std::move(writer));
	}
	check(count.transmitted == decoded.size() && io.sink == expected);
	for (auto n : done)
	{
		check(n == 1u);
	}
}

/** @brief Keeps a borrowed encoder open across two independently finished messages. */
void borrowed()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	endpoint io{};
	unsigned inner{}, outer{};
	auto encoder{::fast_io::make_otranscoder(io, alphabet<char, char>{3, 2, 'z', &inner})};
	for (unsigned n{}; n != 2u; ++n)
	{
		::fast_io::io::print(::fast_io::mnp::async(::fast_io::make_otranscoder(encoder, alphabet<char, char>{1, 3, 'x', &outer})), "ab").get();
		check(inner == 0 && outer == n + 1);
	}
	encoder.finish();
	encoder.finish();
	auto const message{model("ab", 1, 3, 'x')};
	check(inner == 1 && io.sink == model(message + message, 3, 2, 'z'));
}

/** @brief A marked converter may yield, while its unmarked data source and sink retain the issuer's synchronous calls. */
::fast_io::async::task<void> unmarked_wire(::std::string_view input, unsigned shift)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	namespace op = ::fast_io::async::details;
	auto previous{op::current_loop->submit_work};
	op::current_loop->submit_work = [](void *, op::work_request &) noexcept -> bool {
		::fast_io::fast_terminate();
	};
	endpoint wire{::std::string{input}, {}, 0};
	unsigned encoded{}, decoded{};
	auto decorate = [shift](unsigned &count) { return alphabet<char, char>{1, shift, 'x', &count}; };
	co_await ::fast_io::io::print(::fast_io::mnp::async(::fast_io::make_otranscoder(wire, decorate(encoded))), input);
	check(encoded == 1 && wire.sink == model(wire.source, 1, shift, 'x'));
	::std::string result(wire.sink.size(), '?');
	::fast_io::obuffer_view output{result.data(), result.data() + result.size()};
	auto count{co_await ::fast_io::io::transmit(::fast_io::mnp::async(::fast_io::make_itranscoder(wire, decorate(decoded))), output)};
	check(decoded == 1 && count.transmitted == result.size() && result == wire.sink);
	op::current_loop->submit_work = previous;
}

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Propagates a downstream finish failure to the async caller without retrying an already emitted trailer. */
void inner_failure()
{
	endpoint physical{};
	unsigned inner{}, outer{};
	auto stack{::fast_io::make_otranscoder(physical, alphabet<char, char>{3, 2, 'r', &inner, true},
										   alphabet<char, char>{1, 3, 's', &outer})};
	bool caught{};
	try
	{
#if defined(__HERBCEPTIONS__)
		try
		{
#endif
			::fast_io::io::print(::fast_io::mnp::async(::std::move(stack)), "ab").get();
#if defined(__HERBCEPTIONS__)
		}
		catch throws(::std::error failure)
		{
			failure.throw_legacy_exception();
		}
#endif
	}
	catch (int code)
	{
		caught = (code == 791);
	}
	check(caught && inner == 1 && outer == 1);
}
#endif

/** @brief Checks independent directional terminal states in a moved, nested duplex adapter. */
void duplex()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	endpoint physical{"ab", {}, 0};
	unsigned done[4]{};
	auto owner{::fast_io::make_iotranscoder(physical, alphabet<char, char16_t>{3, 2, u'j', done},
											alphabet<char16_t, char>{3, 2, 'r', done + 1}, alphabet<char16_t, char>{1, 3, 'k', done + 2},
											alphabet<char, char16_t>{1, 3, u's', done + 3})};
	auto duplex_owner{::std::move(owner)};

	::fast_io::io::print(::fast_io::mnp::async(duplex_owner), "ab").get();
	::std::string decoded;
	::fast_io::ostring_ref_std sink{&decoded};
	auto count{::fast_io::io::transmit(::fast_io::mnp::async(duplex_owner), sink).get()};
	check(decoded == model(model("ab", 3, 2, 'j'), 1, 3, 'k') && count.transmitted == decoded.size());
	check(done[0] == 1 && done[2] == 1 && done[1] == 0 && done[3] == 0);
	::fast_io::io::print(::fast_io::mnp::async(duplex_owner), "c").get();
	duplex_owner.finish_output();
	check(physical.sink == model(model("abc", 1, 3, 's'), 3, 2, 'r') && done[1] == 1 && done[3] == 1);
}
/** @brief Observes the caller-owned string's allocation requests during publication. */
template <typename T>
struct count_allocator
{
	using value_type = T;
	[[maybe_unused]] inline static ::std::size_t calls{};
	/** @brief Counts each allocation before forwarding it to this test string's allocator. */
	T *allocate(::std::size_t n)
	{
		++calls;
		return ::std::allocator<T>{}.allocate(n);
	}
	/** @brief Releases the caller's allocation with the corresponding element count. */
	void deallocate(T *p, ::std::size_t n) noexcept
	{
		::std::allocator<T>{}.deallocate(p, n);
	}
	bool operator==(count_allocator const &) const noexcept = default;
};

/** @brief Reusing a string for independent messages must not grow its allocation at a visibility boundary. */
void repeat_publication()
{
	using allocator = count_allocator<char>;
	::std::basic_string<char, ::std::char_traits<char>, allocator> text;
	text.reserve(1024u);
	auto const capacity{text.capacity()};
	auto const calls{allocator::calls};
	::fast_io::basic_ostring_ref_std<char, ::std::char_traits<char>, allocator> sink{&text};
	for (unsigned i{}; i != 128u; ++i)
	{
		text.clear();
		auto chain{::fast_io::make_otranscoder(sink, ::fast_io::transcoders::lf_to_crlf{})};
		::fast_io::io::print(chain, "one\n");
		chain.flush();
		chain.flush();
		chain.finish();
		check(text == "one\r\n" && text.capacity() == capacity && allocator::calls == calls);
	}
}

} // namespace

/** @brief Validates logical ordering, ownership, partial I/O and checked finish for stacked adapters. */
int main(int argc, char **argv)
{
	transfer_stack<false, false>();
	transfer_stack<true, false>();
	transfer_stack<false, true>();
	transfer_stack<true, true>();
	borrowed();
	auto cases{argc > 1 ? ::std::strtoull(argv[1], nullptr, 10) : 32ull};
	auto seed{static_cast<::std::uint64_t>(argc > 2 ? ::std::strtoull(argv[2], nullptr, 10) : 49891u)};
	auto next = [&] { seed = seed * 6364136223846793005ull + 1u; return static_cast<unsigned>(seed >> 32u); };
	for (unsigned long long i{}; i != cases; ++i)
	{
		::std::string input(next() % 97u, 'a');
		for (auto &c : input)
		{
			c = static_cast<char>('a' + next() % 26u);
		}
		unmarked_wire(input, next() % 26u).get();
	}
	duplex();
	repeat_publication();
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	inner_failure();
#endif
}
