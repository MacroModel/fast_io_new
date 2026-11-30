/** @file @brief Exact transmit owns EOF even when an unbuffered read_some has no throws suffix. */
#include <fast_io_core.h>

namespace
{
namespace fio = fast_io;
namespace ops = fio::operations;

/** @brief Provides a short exact-read fixture through one legacy scalar domain. */
template <typename Char, bool Bytes>
struct reader
{
	using input_char_type = Char;
	std::size_t limit;
	std::size_t progress{};
	std::size_t calls{};
	friend reader &input_stream_ref_define(reader &self) noexcept { return self; }

	/** @brief Returns one code unit per call behind an ordinary, opaque provider boundary. */
	template <typename Unit>
#if __has_cpp_attribute(__gnu__::__noinline__)
	[[__gnu__::__noinline__]]
#endif
	Unit *some(Unit *first, Unit *last) noexcept
	{
		++calls;
		if (first == last || progress == limit)
			return first;
		*first = static_cast<Unit>('A' + progress);
		++progress;
		return first + 1;
	}

	friend Char *read_some_underflow_define(reader &self, Char *first, Char *last) noexcept
		requires (!Bytes)
	{
		return self.some(first, last);
	}
	friend std::byte *read_some_bytes_underflow_define(reader &self, std::byte *first, std::byte *last) noexcept
		requires Bytes
	{
		return self.some(first, last);
	}
};

/** @brief Verifies exact completion, zero-count behavior, and the EOF channel. */
template <bool Bytes, bool ByteProvider, typename Char = char>
bool check()
{
	constexpr auto progress_per_character{ByteProvider ? sizeof(Char) : 1u};
	reader<Char, ByteProvider> input{2 * progress_per_character};
	Char destination[4]{'!', '!', '!', '!'};
	fio::basic_obuffer_view<Char> output{destination, destination + 4};
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
	if constexpr (Bytes)
	{
		ops::transmit_bytes_all(output, input, 0);
		if (input.calls != 0 || output.curr_ptr != destination)
			return false;
		ops::transmit_bytes_all(output, input, 2);
	}
	else
	{
		ops::transmit_all(output, input, 0);
		if (input.calls != 0 || output.curr_ptr != destination)
			return false;
		ops::transmit_all(output, input, 2);
	}
#if defined(__HERBCEPTIONS__)
	}
	catch throws (::std::error)
	{
		return false;
	}
#endif
	if (input.progress != input.limit || input.calls != input.limit ||
		output.curr_ptr != destination + 2 || destination[2] != '!')
		return false;
	if constexpr (ByteProvider)
	{
		auto const *representation{reinterpret_cast<unsigned char const *>(destination)};
		for (std::size_t i{}; i != input.limit; ++i)
			if (representation[i] != 'A' + i)
				return false;
	}
	else if (destination[0] != 'A' || destination[1] != 'B')
		return false;

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
	// A byte-only reader may end inside the final requested code unit.
	reader<Char, ByteProvider> short_input{2 * progress_per_character - 1};
	for (auto &character : destination)
		character = '!';
	output.curr_ptr = destination;
	auto payload_unpublished = [&] {
		return short_input.progress == short_input.limit && short_input.calls == short_input.limit + 1 &&
			output.curr_ptr == destination && destination[0] == '!' && destination[1] == '!';
	};
	try
	{
		if constexpr (Bytes)
			ops::transmit_bytes_all(output, short_input, 2);
		else
			ops::transmit_all(output, short_input, 2);
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error error)
	{
		return error == ::std::parse_errc::end_of_file && payload_unpublished();
	}
#if defined(__cpp_exceptions)
	catch (fio::error)
	{
		return false;
	}
#endif
#else
	catch (fio::error error)
	{
		return error == fio::parse_code::end_of_file && payload_unpublished();
	}
#endif
	return false;
#else
	return true;
#endif
}

#if defined(__cpp_exceptions)
struct legacy_failure
{
	unsigned code;
};

/** @brief Supplies one code unit and then raises an endpoint-owned C++ exception. */
struct legacy_reader
{
	using input_char_type = char;
	unsigned calls{};

	friend legacy_reader &input_stream_ref_define(legacy_reader &self) noexcept { return self; }

	friend char *read_some_underflow_define(legacy_reader &self, char *first, char *)
	{
		if (self.calls++ != 0u)
			throw legacy_failure{17u};
		*first = 'A';
		return first + 1;
	}
};

/** @brief Checks that the EOF policy preserves exceptions owned by legacy endpoints. */
bool check_legacy_exception()
{
	legacy_reader input;
	char destination[]{'!', '!'};
	fio::obuffer_view output{destination, destination + 2};
	auto unpublished = [&] {
		return input.calls == 2u && output.curr_ptr == destination &&
			destination[0] == '!' && destination[1] == '!';
	};
	try
	{
		ops::transmit_all(output, input, 2);
	}
#if defined(__HERBCEPTIONS__)
	catch throws (::std::error error)
	{
		// A checked boundary retains the original object in the exception-pointer domain.
		auto const *failure{::std::exception_cast_std_error<legacy_failure const *>(error)};
		return failure != nullptr && failure->code == 17u && unpublished();
	}
#endif
	catch (legacy_failure const &failure)
	{
		return failure.code == 17u && unpublished();
	}
	return false;
}
#endif
}

int main()
{
#if defined(__cpp_exceptions)
	if (!check_legacy_exception())
		return 1;
#endif
	return check<false, false>() && check<false, true>() && check<true, false>() &&
		check<true, true>() && check<false, true, char16_t>() ? 0 : 1;
}
