/** @file @brief Check the terminal counted transfer and its allocation-free staging fallback. */
#include <fast_io_core.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_TEST_THROWS throws
#else
#define FAST_IO_TEST_THROWS
#endif

namespace
{
namespace fio = ::fast_io;
namespace ops = fio::operations;

/** @brief Model the existing read-before-write behavior at one right-overlapping batch boundary. */
template <bool Bytes, bool Exact>
bool check_overlap() FAST_IO_TEST_THROWS
{
	using Input = fio::basic_ibuffer_view_ref<char>;
	using Output = fio::basic_obuffer_view_ref<char>;
	constexpr auto block{fio::details::transmit_batch_size<char, Output, Input>};
	constexpr auto count{block + 9u};
	char storage[count + 2u];
	auto pattern = [](std::size_t position) { return static_cast<char>(position % 113u); };
	for (std::size_t i{}; i != sizeof(storage); ++i) storage[i] = pattern(i);
	fio::ibuffer_view in{storage, storage + count};
	fio::obuffer_view out{storage + 1, storage + sizeof(storage)};
	if constexpr (Exact && Bytes)
	{
		ops::transmit_bytes_all(out, in, count);
	}
	else if constexpr (Exact)
	{
		ops::transmit_all(out, in, count);
	}
	else if constexpr (Bytes)
	{
		if (ops::transmit_bytes_some(out, in, count + 1u) != count) return false;
	}
	else
	{
		if (ops::transmit_some(out, in, count + 1u) != count) return false;
	}
	if (in.curr_ptr != in.end_ptr || out.curr_ptr != storage + count + 1u ||
		storage[0] != pattern(0) || storage[count + 1u] != pattern(count + 1u)) return false;
	for (std::size_t i{1}; i <= count; ++i)
	{
		// The previous batch already overwrote the first unit of the second read.
		auto const expected{pattern(i == block + 1u ? block - 1u : i - 1u)};
		if (storage[i] != expected) return false;
	}
	return true;
}

/** @brief Exercise generic progress, which always has a staged EOF implementation. */
bool check_eof()
{
	char source[521]{};
	char output[521]{};
	for (std::size_t i{}; i != sizeof(source); ++i) source[i] = static_cast<char>(i % 113u);
	fio::ibuffer_view in{source, source + sizeof(source)};
	fio::obuffer_view out{output, output + sizeof(output)};
	fio::uintfpos_t count{};
	ops::transmit_until_eof_generic(out, in, fio::uintfpos_transmit_reference_wrapper{&count});
	if (count != sizeof(source) || in.curr_ptr != in.end_ptr || out.curr_ptr != out.end_ptr) return false;
	for (std::size_t i{}; i != sizeof(source); ++i)
	{
		if (source[i] != output[i]) return false;
	}
	return true;
}

/** @brief Check that an element limit leaves the remainder available in a wide input view. */
bool check_prefix() FAST_IO_TEST_THROWS
{
	char16_t source[]{u'A', u'\u03a9', u'Z'};
	char16_t output[]{u'!', u'!', u'!'};
	fio::basic_ibuffer_view<char16_t> in{source, source + 3};
	fio::basic_obuffer_view<char16_t> out{output, output + 3};
	ops::transmit_all(out, in, 1u);
	if (ops::transmit_some(out, in, 0u) != 0u || in.curr_ptr != source + 1 || out.curr_ptr != output + 1)
	{
		return false;
	}
	if (ops::transmit_some(out, in, 1u) != 1u || in.curr_ptr != source + 2 || out.curr_ptr != output + 2)
	{
		return false;
	}
	return output[0] == source[0] && output[1] == source[1] && output[2] == u'!';
}

/** @brief A null empty view has no payload or cursor effects in any transfer mode. */
constexpr bool check_empty() FAST_IO_TEST_THROWS
{
	fio::ibuffer_view in;
	fio::obuffer_view out;
	ops::transmit_all(out, in, 0u);
	ops::transmit_bytes_all(out, in, 0u);
	return ops::transmit_some(out, in, 9u) == 0u &&
		ops::transmit_bytes_some(out, in, 9u) == 0u &&
		ops::transmit_until_eof(out, in).transmitted == 0u &&
		ops::transmit_bytes_until_eof(out, in).transmitted == 0u &&
		in.curr_ptr == nullptr && out.curr_ptr == nullptr;
}

/** @brief A reversed same-array get area has no readable prefix, as in ordinary cursor reads. */
bool check_reversed_input()
{
	char source[]{'a', 'b', 'c'};
	char output[]{'!', '!'};
	fio::ibuffer_view in{source + 2, source + 1};
	fio::obuffer_view out{output, output + 2};
	return ops::transmit_some(out, in, 1u) == 0u &&
		ops::transmit_bytes_some(out, in, 1u) == 0u &&
		in.curr_ptr == source + 2 && out.curr_ptr == output && output[0] == '!';
}

/** @brief A converter borrows no characters from an empty or reversed terminal window. */
template <bool Bytes>
bool check_borrowed_empty_input() FAST_IO_TEST_THROWS
{
	char source[]{'a', 'b', 'c'};
	char destination[]{'!', '!'};
	fio::obuffer_view sink{destination, destination + 2u};
	auto encoded{fio::make_otranscoder(sink, fio::transcoders::lf_to_crlf{})};
	using Input = fio::basic_ibuffer_view_ref<char>;
	using Output = decltype(ops::output_stream_ref(encoded));
	static_assert(fio::details::transmit_borrowable_window<Bytes, Output, Input>);
	for (auto end : {source + 1u, source + 2u})
	{
		fio::ibuffer_view in{source + 2u, end};
		if constexpr (Bytes)
		{
			if (ops::transmit_bytes_some(encoded, in, 1u) != 0u ||
				ops::transmit_bytes_until_eof(encoded, in).transmitted != 0u)
				return false;
		}
		else
		{
			if (ops::transmit_some(encoded, in, 1u) != 0u ||
				ops::transmit_until_eof(encoded, in).transmitted != 0u)
				return false;
		}
		if (in.curr_ptr != source + 2u)
			return false;
	}
	ops::output_stream_finish(encoded);
	return sink.empty() && destination[0] == '!' && destination[1] == '!';
}

/** @brief A byte-domain window can use different one-byte input and output types. */
bool check_mixed_byte_window() FAST_IO_TEST_THROWS
{
	char8_t source[37]{};
	unsigned char output[41]{};
	for (std::size_t i{}; i != 37u; ++i)
		source[i] = static_cast<char8_t>(i + 91u);
	fio::u8ibuffer_view in{source, source + 37};
	fio::basic_obuffer_view<unsigned char> out{output, output + 41};
	ops::transmit_bytes_all(out, in, 21u);
	if (in.curr_ptr != source + 21 || out.curr_ptr != output + 21 ||
		ops::transmit_bytes_some(out, in, 100u) != 16u ||
		in.curr_ptr != in.end_ptr || out.curr_ptr != output + 37 || output[37] != 0u)
		return false;
	for (std::size_t i{}; i != 37u; ++i)
	{
		if (output[i] != static_cast<unsigned char>(source[i]))
			return false;
	}
	return true;
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Checks the exception channel with the expected cursors outside the unwind frame. */
template <bool Bytes, typename Output, typename Input>
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#endif
bool reports_exact_eof(Output &out, Input &in, std::size_t count)
{
	try
	{
		if constexpr (Bytes)
			ops::transmit_bytes_all(out, in, count);
		else
			ops::transmit_all(out, in, count);
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error error)
	{
		return error == ::std::parse_errc::end_of_file;
	}
#else
	catch (fio::error error)
	{
		return error == fio::parse_code::end_of_file;
	}
#endif
	return false;
}

/** @brief EOF consumes the short final input block while publishing only earlier complete output blocks. */
template <bool Bytes>
bool check_exact_eof()
{
	using Input = fio::basic_ibuffer_view_ref<char>;
	using Output = fio::basic_obuffer_view_ref<char>;
	constexpr auto block{fio::details::transmit_batch_size<char, Output, Input>};
	char source[block + 3u];
	char destination[block + 5u];
	for (char &ch : source)
		ch = 'a';
	for (char &ch : destination)
		ch = '!';
	for (std::size_t prior : {std::size_t{}, block})
	{
		fio::ibuffer_view in{source, source + prior + 3u};
		fio::obuffer_view out{destination, destination + sizeof(destination)};
		if (!reports_exact_eof<Bytes>(out, in, prior + 5u) ||
			in.curr_ptr != in.end_ptr || out.curr_ptr != destination + prior)
			return false;
		for (std::size_t i{}; i != sizeof(destination); ++i)
		{
			if (destination[i] != (i < prior ? 'a' : '!'))
				return false;
		}
	}
	return true;
}

/** @brief Models two overlapping staged writes followed by a short, unpublished read. */
template <bool Bytes>
bool check_overlapping_exact_eof()
{
	using Input = fio::basic_padded_ibuffer_view_ref<char>;
	using Output = fio::basic_obuffer_view_ref<char>;
	constexpr auto block{fio::details::transmit_batch_size<char, Output, Input>};
	constexpr auto full{2u * block}, readable{full + 3u}, requested{full + 5u};
	char storage[readable + 2u], reference[readable + 2u], stage[block];
	for (std::size_t i{}; i != sizeof(storage); ++i)
		storage[i] = reference[i] = static_cast<char>((i * 19u + i / 23u) % 113u);
	for (std::size_t offset : {std::size_t{}, block})
	{
		for (std::size_t i{}; i != block; ++i)
			stage[i] = reference[offset + i];
		for (std::size_t i{}; i != block; ++i)
			reference[offset + i + 1u] = stage[i];
	}
	fio::padded_ibuffer_view in{storage, storage + readable, 2u};
	fio::obuffer_view out{storage + 1u, storage + sizeof(storage)};
	if (!reports_exact_eof<Bytes>(out, in, requested) || in.curr_ptr != in.end_ptr ||
		out.curr_ptr != storage + full + 1u)
		return false;
	for (std::size_t i{}; i != sizeof(storage); ++i)
		if (storage[i] != reference[i])
			return false;
	return true;
}

/** @brief A short final batch never reaches the encoder, even when the input window lends earlier batches. */
template <bool Bytes>
bool check_borrowed_exact_eof()
{
	using Input = fio::basic_ibuffer_view_ref<char>;
	using Sink = fio::obuffer_view;
	using Encoder = decltype(fio::make_otranscoder(std::declval<Sink &>(), fio::transcoders::lf_to_crlf{}));
	using Output = decltype(ops::output_stream_ref(std::declval<Encoder &>()));
	constexpr auto block{fio::details::transmit_batch_size<char, Output, Input>};
	char source[block + 3u];
	char destination[block + 6u];
	for (char &value : source)
		value = 'a';
	source[block - 1u] = '\n';
	for (char &value : destination)
		value = '!';
	fio::ibuffer_view in{source, source + sizeof(source)};
	Sink sink{destination, destination + sizeof(destination)};
	auto encoded{fio::make_otranscoder(sink, fio::transcoders::lf_to_crlf{})};
	if (!reports_exact_eof<Bytes>(encoded, in, block + 5u) || in.curr_ptr != in.end_ptr)
		return false;
	ops::output_stream_finish(encoded);
	return sink.size() == block + 1u && destination[block - 1u] == '\r' &&
		destination[block] == '\n' && destination[block + 1u] == '!';
}
#endif
}

int main()
{
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		if (!check_empty() || !check_reversed_input() || !check_mixed_byte_window() ||
			!check_borrowed_empty_input<false>() || !check_borrowed_empty_input<true>())
			return 1;
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		if (!check_exact_eof<false>() || !check_exact_eof<true>() ||
			!check_overlapping_exact_eof<false>() || !check_overlapping_exact_eof<true>() ||
			!check_borrowed_exact_eof<false>() || !check_borrowed_exact_eof<true>())
			return 1;
#endif
		return !(check_overlap<false, false>() && check_overlap<true, false>() &&
			check_overlap<false, true>() && check_overlap<true, true>() && check_eof() && check_prefix());
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error)
	{
		return 1;
	}
#endif
}

#undef FAST_IO_TEST_THROWS
