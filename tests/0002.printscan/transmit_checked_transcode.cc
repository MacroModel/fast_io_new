/** @file @brief Exercise exact transfers through both strict UTF engine error channels. */
#include <fast_io_unit/utf.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_TEST_THROWS throws
#else
#define FAST_IO_TEST_THROWS
#endif

namespace
{
namespace fio = ::fast_io;
namespace ops = fio::operations;
enum class transfer_extent { all, some, until_eof };

/** @brief Supplies an ordinary staged source with no borrowed get-area capability. */
struct staged_input
{
	using input_char_type = char;

	char const *curr;
	char const *end;
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	bool fail{};
#endif

	friend staged_input &input_stream_ref_define(staged_input &self) noexcept
	{
		return self;
	}

	/** @brief Copies a bounded prefix, retaining partial progress for the next request. */
	friend char *read_some_underflow_define(staged_input &self, char *first, char *last)
	{
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
		if (self.fail)
			throw fio::error{47u, 11u};
#endif
		auto const available{self.end - self.curr};
		auto const requested{last - first};
		auto const count{available < requested ? available : requested};
		fio::freestanding::my_memcpy(first, self.curr, static_cast<::std::size_t>(count));
		self.curr += count;
		return first + count;
	}
};

/** @brief Transfers a three-element test payload through the selected public operation. */
template <bool Bytes, typename Char, transfer_extent Extent, typename Output, typename Input>
bool transfer(Output &&output, Input &input) FAST_IO_TEST_THROWS
{
	constexpr ::std::size_t count{Bytes ? 3u * sizeof(Char) : 3u};
	if constexpr (Extent == transfer_extent::all)
	{
		if constexpr (Bytes)
			ops::transmit_bytes_all(::std::forward<Output>(output), input, count);
		else
			ops::transmit_all(::std::forward<Output>(output), input, count);
		return true;
	}
	else if constexpr (Extent == transfer_extent::some)
	{
		if constexpr (Bytes)
			return ops::transmit_bytes_some(::std::forward<Output>(output), input, count) == count;
		else
			return ops::transmit_some(::std::forward<Output>(output), input, count) == count;
	}
	else if constexpr (Bytes)
		return ops::transmit_bytes_until_eof(::std::forward<Output>(output), input).transmitted == count;
	else
		return ops::transmit_until_eof(::std::forward<Output>(output), input).transmitted == count;
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Observes the expected parsing error in the build's preferred exception ABI. */
template <fio::parse_code Code, typename Operation>
bool reports(Operation operation)
{
	try
	{
		operation();
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error error)
	{
		return error == static_cast<::std::parse_errc>(Code);
	}
#else
	catch (fio::error error)
	{
		return error == Code;
	}
#endif
	return false;
}
#endif

/** @brief Checks a decoded prefix followed by valid completion, bad input, or incomplete terminal input.
 * @details A wide public character type must preserve byte offsets through a staged read to a byte sink.
 * A narrow decoder may lend a short public prefix before staging the incomplete exact request.
 */
template <bool Bytes, typename Char, transfer_extent Extent>
bool check_decoder(char suffix) FAST_IO_TEST_THROWS
{
	using Engine = fio::transcoders::utf_wire<char8_t, Char>;
	using Unit = ::std::conditional_t<Bytes, unsigned char, Char>;
	constexpr ::std::size_t count{Bytes ? 3u * sizeof(Char) : 3u};
	char wire[]{'A', 'B', suffix};
	Unit result[count + 1u];
	for (Unit &value : result)
		value = static_cast<Unit>('!');
	fio::ibuffer_view input{wire, wire + 3u};
	fio::basic_obuffer_view<Unit> output{result, result + count + 1u};
	auto decoded{fio::make_itranscoder<Char>(input, Engine{})};
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	if (suffix != 'C')
	{
		return reports<fio::parse_code::invalid>([&]() FAST_IO_TEST_THROWS {
			(void)transfer<Bytes, Char, Extent>(output, decoded);
		}) &&
			decoded.state == fio::itranscoder_state::failed &&
			(Extent != transfer_extent::all || (output.empty() && result[0] == static_cast<Unit>('!'))) &&
			result[count] == static_cast<Unit>('!');
	}
#endif
	if (!transfer<Bytes, Char, Extent>(output, decoded))
		return false;
	Char decoded_units[3];
	fio::freestanding::my_memcpy(decoded_units, result, sizeof(decoded_units));
	return input.curr_ptr == input.end_ptr && output.size() == count &&
		decoded_units[0] == static_cast<Char>('A') && decoded_units[1] == static_cast<Char>('B') &&
		decoded_units[2] == static_cast<Char>('C') && result[count] == static_cast<Unit>('!');
}

/** @brief Checks errors from processing and finishing a temporary encoder over an ordinary staged source. */
template <bool Bytes, transfer_extent Extent>
bool check_encoder(char suffix) FAST_IO_TEST_THROWS
{
	using Engine = fio::transcoders::utf_wire<char8_t, char8_t>;
	char source[]{'A', 'B', suffix};
	char destination[4]{'!', '!', '!', '!'};
	staged_input input{source, source + 3u};
	fio::obuffer_view output{destination, destination + 4u};
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	if (suffix != 'C')
	{
		// A terminal validation error can occur after complete earlier scalars were emitted.
		return reports<fio::parse_code::invalid>([&]() FAST_IO_TEST_THROWS {
			(void)transfer<Bytes, char, Extent>(fio::make_otranscoder(output, Engine{}), input);
		}) && input.curr == input.end && output.size() <= 2u && destination[3] == '!';
	}
#endif
	if (!transfer<Bytes, char, Extent>(fio::make_otranscoder(output, Engine{}), input))
		return false;
	return input.curr == input.end && output.size() == 3u &&
		destination[0] == 'A' && destination[1] == 'B' &&
		destination[2] == 'C' && destination[3] == '!';
}

/** @brief Exercises available success and failure cases in both transfer domains. */
template <transfer_extent Extent>
bool check(char suffix) FAST_IO_TEST_THROWS
{
	return check_decoder<false, char, Extent>(suffix) && check_decoder<true, char, Extent>(suffix) &&
		check_decoder<false, char16_t, Extent>(suffix) && check_decoder<true, char16_t, Extent>(suffix) &&
		check_encoder<false, Extent>(suffix) && check_encoder<true, Extent>(suffix);
}

/** @brief Retains the half-consumed wide object across a bounded byte transfer. */
bool check_byte_boundary() FAST_IO_TEST_THROWS
{
	using Engine = fio::transcoders::utf_wire<char8_t, char16_t>;
	char source[]{'A', 'B'};
	unsigned char destination[sizeof(char16_t) * 2u];
	fio::ibuffer_view input{source, source + 2u};
	fio::basic_obuffer_view<unsigned char> output{destination, destination + sizeof(destination)};
	auto decoded{fio::make_itranscoder<char16_t>(input, Engine{})};
	if (ops::transmit_bytes_some(output, decoded, sizeof(destination) - 1u) != sizeof(destination) - 1u)
		return false;
	ops::transmit_bytes_all(output, decoded, 1u);
	char16_t result[2];
	fio::freestanding::my_memcpy(result, destination, sizeof(result));
	return output.size() == sizeof(destination) && result[0] == u'A' && result[1] == u'B';
}

/** @brief Checks exact, bounded and EOF routing against the same input. */
bool check_extents(char suffix) FAST_IO_TEST_THROWS
{
	return check<transfer_extent::all>(suffix) && check<transfer_extent::some>(suffix) &&
		check<transfer_extent::until_eof>(suffix);
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Reports an exact staged short read before invoking the checked output engine. */
template <bool Bytes>
bool check_encoder_short_read()
{
	using Engine = fio::transcoders::utf_wire<char8_t, char8_t>;
	char source[]{'A', 'B'};
	char destination[4]{'!', '!', '!', '!'};
	staged_input input{source, source + 2u};
	fio::obuffer_view output{destination, destination + 4u};
	auto const eof{reports<fio::parse_code::end_of_file>([&]() FAST_IO_TEST_THROWS {
		(void)transfer<Bytes, char, transfer_extent::all>(fio::make_otranscoder(output, Engine{}), input);
	})};
	return eof && input.curr == input.end && output.empty() && destination[0] == '!';
}
#endif

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Leaves a legacy decoder refill in the C++ unwind ABI even in a dual-enabled build.
 * @details Each case fixes its expected error before unwinding through the decoder.
 */
template <bool Fails>
bool check_legacy_unwind()
{
	char source[]{'A', 'B', 'C'};
	char destination[4]{'!', '!', '!', '!'};
	staged_input input{source, Fails ? source + 3u : source, Fails};
	fio::obuffer_view output{destination, destination + 4u};
	auto decoded{fio::make_itranscoder(input, fio::transcoders::crlf_to_lf{})};
	try
	{
		ops::transmit_all(output, decoded, 3u);
	}
	catch (fio::error error)
	{
		if constexpr (Fails)
			return output.empty() && error == fio::error{47u, 11u};
		else
			return output.empty() && error == fio::parse_code::end_of_file;
	}
	return false;
}

/** @brief Preserves a C++ callback's payload when paired with a checked encoder.
 * @details A dual-enabled checked boundary may carry the original C++ exception
 * through its legacy error domain. Re-raising it must recover the original type and code.
 */
bool check_mixed_legacy()
{
	using Engine = fio::transcoders::utf_wire<char8_t, char8_t>;
	char source[]{'A', 'B', 'C'};
	char destination[4]{'!', '!', '!', '!'};
	staged_input input{source, source + 3u, true};
	fio::obuffer_view output{destination, destination + 4u};
	try
	{
		ops::transmit_all(fio::make_otranscoder(output, Engine{}), input, 3u);
	}
	catch (fio::error error)
	{
		return output.empty() && error == fio::error{47u, 11u};
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error legacy)
	{
		try
		{
			legacy.throw_legacy_exception();
		}
		catch (fio::error error)
		{
			return output.empty() && error == fio::error{47u, 11u};
		}
	}
#endif
	return false;
}
#endif
}

int main()
{
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		if (!check_extents('C') || !check_byte_boundary())
			return 1;
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		if (!check_extents(static_cast<char>(0xffu)) || !check_extents(static_cast<char>(0xe2u)) ||
			!check_encoder_short_read<false>() || !check_encoder_short_read<true>())
			return 1;
#endif
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
		if (!check_legacy_unwind<true>() || !check_legacy_unwind<false>() || !check_mixed_legacy())
			return 1;
#endif
		return 0;
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error)
	{
		return 1;
	}
#endif
}
