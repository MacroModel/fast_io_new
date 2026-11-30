#include <cassert>
#include <cstddef>
#include <cstdint>
#include <type_traits>
#include <vector>

#include <fast_io_core.h>

/*
 * Typed/object-byte binding tests for basic_otranscoder. These cases verify
 * that only exact C++ unit types use typed binding, partial object bytes are
 * retained safely, and byte-native ciphertext reaches byte-capable sinks.
 */

namespace
{

/** @brief Records typed and byte output dispatch selected by an adapter. */
struct byte_sink
{
	::std::vector<::std::byte> output;
	::std::size_t typed_writes{};
	::std::size_t byte_writes{};
	::std::size_t flushes{};
};

/** @brief Borrows the byte-capable sink through the output CPO surface. */
struct byte_sink_ref
{
	using output_char_type = char;
	byte_sink *ptr{};
};

/** @brief Normalizes the byte sink to its borrowed observer. */
inline constexpr byte_sink_ref output_stream_ref_define(byte_sink &sink) noexcept
{
	return {__builtin_addressof(sink)};
}

/** @brief Records accidental typed dispatch and preserves its payload. */
[[maybe_unused]] inline void write_all_overflow_define(
	byte_sink_ref ref, char const *first, char const *last)
{
	++ref.ptr->typed_writes;
	for (; first != last; ++first)
	{
		// Preserve each typed byte solely for detecting unintended dispatch.
		ref.ptr->output.push_back(
			::std::byte{static_cast<unsigned char>(*first)});
	}
}

/** @brief Appends a complete byte range to the capture sink. */
inline void write_all_bytes_overflow_define(byte_sink_ref ref,
											::std::byte const *first,
											::std::byte const *last)
{
	++ref.ptr->byte_writes;
	ref.ptr->output.insert(ref.ptr->output.end(), first, last);
}

/** @brief Records an underlying visibility flush. */
inline void output_stream_buffer_flush_define(byte_sink_ref ref) noexcept
{
	++ref.ptr->flushes;
}

/** @brief Captures exact char16_t output for typed-binding tests. */
struct u16_sink
{
	::std::vector<char16_t> output;
	::std::size_t flushes{};
};

/** @brief Borrows the typed char16_t sink. */
struct u16_sink_ref
{
	using output_char_type = char16_t;
	u16_sink *ptr{};
};

/** @brief Normalizes the typed sink to its borrowed observer. */
inline constexpr u16_sink_ref output_stream_ref_define(u16_sink &sink) noexcept
{
	return {__builtin_addressof(sink)};
}

/** @brief Appends an exact typed range to the char16_t sink. */
inline void write_all_overflow_define(u16_sink_ref ref, char16_t const *first,
									  char16_t const *last)
{
	ref.ptr->output.insert(ref.ptr->output.end(), first, last);
}

/** @brief Records a typed sink visibility flush. */
inline void output_stream_buffer_flush_define(u16_sink_ref ref) noexcept
{
	++ref.ptr->flushes;
}

/** @brief Byte-native engine that XORs payload and emits a terminal marker. */
struct byte_xor_engine
{
	using from_value_type = ::std::byte;
	using to_value_type = ::std::byte;
};

/** @brief XOR-transforms as many bytes as the bounded destination accepts. */
inline constexpr ::fast_io::basic_transcode_process_result<
	::std::byte, ::std::byte>
transcode_process_define(byte_xor_engine &, ::std::byte const *from_first,
						 ::std::byte const *from_last, ::std::byte *to_first,
						 ::std::byte *to_last) noexcept
{
	while (from_first != from_last && to_first != to_last)
	{
		// Transform one byte while both bounded ranges retain capacity.
		auto const value{::std::to_integer<unsigned char>(*from_first)};
		*to_first = ::std::byte{static_cast<unsigned char>(value ^ 0x20u)};
		++from_first;
		++to_first;
	}
	return {from_first, to_first,
			from_first == from_last
				? ::fast_io::transcode_step_status::need_input
				: ::fast_io::transcode_step_status::need_output};
}

/** @brief Emits the byte engine's single terminal marker. */
inline constexpr ::fast_io::basic_transcode_drain_result<::std::byte>
transcode_finish_define(byte_xor_engine &, ::std::byte *to_first,
						::std::byte *to_last) noexcept
{
	if (to_first == to_last)
	{
		// Request another bounded destination before emitting the marker.
		return {to_first, ::fast_io::transcode_drain_status::need_output};
	}
	*to_first = ::std::byte{0xffu};
	return {to_first + 1, ::fast_io::transcode_drain_status::complete};
}

/** @brief Guarantees one destination byte for every engine phase. */
inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<byte_xor_engine>,
	::fast_io::transcode_phase) noexcept
{
	return 1u;
}

/** @brief Encodes each char16_t source unit as two little-endian bytes. */
struct u16_to_bytes_engine
{
	using from_value_type = char16_t;
	using to_value_type = ::std::byte;
};

/** @brief Encodes complete source units into bounded byte pairs. */
inline constexpr ::fast_io::basic_transcode_process_result<
	char16_t, ::std::byte>
transcode_process_define(u16_to_bytes_engine &, char16_t const *from_first,
						 char16_t const *from_last, ::std::byte *to_first,
						 ::std::byte *to_last) noexcept
{
	while (from_first != from_last && to_last - to_first >= 2)
	{
		// Emit one complete little-endian pair per consumed source unit.
		auto const value{static_cast<::std::uint_least16_t>(*from_first)};
		to_first[0] = ::std::byte{static_cast<unsigned char>(value & 0xffu)};
		to_first[1] =
			::std::byte{static_cast<unsigned char>((value >> 8u) & 0xffu)};
		++from_first;
		to_first += 2;
	}
	return {from_first, to_first,
			from_first == from_last
				? ::fast_io::transcode_step_status::need_input
				: ::fast_io::transcode_step_status::need_output};
}

/** @brief Completes the stateless char16_t-to-byte engine without output. */
inline constexpr ::fast_io::basic_transcode_drain_result<::std::byte>
transcode_finish_define(u16_to_bytes_engine &, ::std::byte *to_first,
						::std::byte *) noexcept
{
	return {to_first, ::fast_io::transcode_drain_status::complete};
}

/** @brief Requires a byte pair for process and one defensive drain byte. */
inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<u16_to_bytes_engine>,
	::fast_io::transcode_phase phase) noexcept
{
	return phase == ::fast_io::transcode_phase::process ? 2u : 1u;
}

/** @brief Exact-unit identity engine used to test byte/object assembly. */
struct u16_identity_engine
{
	using from_value_type = char16_t;
	using to_value_type = char16_t;
};

/** @brief Copies bounded char16_t source units without representation changes. */
inline constexpr ::fast_io::basic_transcode_process_result<char16_t, char16_t>
transcode_process_define(u16_identity_engine &, char16_t const *from_first,
						 char16_t const *from_last, char16_t *to_first,
						 char16_t *to_last) noexcept
{
	while (from_first != from_last && to_first != to_last)
	{
		// Copy one exact source unit while both ranges have capacity.
		*to_first = *from_first;
		++from_first;
		++to_first;
	}
	return {from_first, to_first,
			from_first == from_last
				? ::fast_io::transcode_step_status::need_input
				: ::fast_io::transcode_step_status::need_output};
}

/** @brief Completes the stateless identity engine without terminal output. */
inline constexpr ::fast_io::basic_transcode_drain_result<char16_t>
transcode_finish_define(u16_identity_engine &, char16_t *to_first,
						char16_t *) noexcept
{
	return {to_first, ::fast_io::transcode_drain_status::complete};
}

/** @brief Guarantees one char16_t destination unit for every phase. */
inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<u16_identity_engine>,
	::fast_io::transcode_phase) noexcept
{
	return 1u;
}

/** @brief Returns a read-only byte view of a complete test object. */
template <typename value_type>
inline ::std::byte const *object_bytes(value_type const &value) noexcept
{
	return reinterpret_cast<::std::byte const *>(__builtin_addressof(value));
}

} // namespace

/** @brief Exercises exact-unit, object-byte, partial-object, and finish behavior. */
int main()
{
	static_assert(!::fast_io::transcode_automatically_bindable<
				  ::std::uint_least16_t, char16_t>);

	{
		byte_sink sink;
		auto output{::fast_io::make_otranscoder(sink, byte_xor_engine{})};
		static_assert(::std::same_as<typename decltype(output)::output_char_type,
									 char>);
		char const input[]{'A', 'b'};
		::fast_io::operations::write_all(output, input, input + 2);
		::fast_io::output_stream_finish(output);
		assert((sink.output == ::std::vector<::std::byte>{
								   ::std::byte{0x61u}, ::std::byte{0x42u}, ::std::byte{0xffu}}));
		assert(sink.typed_writes == 0u);
		assert(sink.byte_writes != 0u);
	}

	{
		byte_sink sink;
		auto output{
			::fast_io::make_otranscoder<char16_t>(sink, byte_xor_engine{})};
		char16_t const typed_input[]{u'\u1234'};
		::std::byte const raw_input[]{::std::byte{0x10u}, ::std::byte{0x11u},
									  ::std::byte{0x12u}};
		::fast_io::operations::write_all(output, typed_input, typed_input + 1);
		::fast_io::operations::write_all_bytes(output, raw_input,
											   raw_input + 3);
		::fast_io::output_stream_finish(output);

		::std::vector<::std::byte> expected;
		for (auto current{object_bytes(typed_input[0])};
			 current != object_bytes(typed_input[0]) + sizeof(char16_t); ++current)
		{
			// Mirror the engine transform over the complete typed representation.
			expected.push_back(::std::byte{static_cast<unsigned char>(
				::std::to_integer<unsigned char>(*current) ^ 0x20u)});
		}
		for (auto value : raw_input)
		{
			// Append expected output for the directly supplied raw byte suffix.
			expected.push_back(::std::byte{static_cast<unsigned char>(
				::std::to_integer<unsigned char>(value) ^ 0x20u)});
		}
		expected.push_back(::std::byte{0xffu});
		assert(sink.output == expected);
		assert(sink.typed_writes == 0u);
	}

	{
		byte_sink sink;
		auto output{
			::fast_io::make_otranscoder(sink, u16_to_bytes_engine{})};
		char16_t const input[]{u'\u1234', u'\uabcd'};
		::fast_io::operations::write_all(output, input, input + 2);
		::fast_io::output_stream_finish(output);
		assert((sink.output == ::std::vector<::std::byte>{
								   ::std::byte{0x34u}, ::std::byte{0x12u}, ::std::byte{0xcdu},
								   ::std::byte{0xabu}}));
		assert(sink.typed_writes == 0u);
		assert(sink.byte_writes != 0u);
	}

	{
		u16_sink sink;
		auto output{
			::fast_io::make_otranscoder(sink, u16_identity_engine{})};
		char16_t expected{u'\u5a3c'};
		auto const bytes{object_bytes(expected)};
		::fast_io::operations::write_all_bytes(output, bytes, bytes + 1);
		::fast_io::operations::output_stream_buffer_flush(output);
		assert(sink.output.empty());
		assert(output.source_remainder.size == 1u);
		assert(output.state == ::fast_io::otranscoder_state::open);

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
		bool typed_rejected{};
		try
		{
			::fast_io::operations::write_all(output, &expected, &expected + 1);
		}
		catch (::fast_io::error error_value)
		{
			// Typed writes must reject an object left partial by byte-domain input.
			typed_rejected = error_value ==
							 ::fast_io::transcode_stream_errc::incomplete_unit;
		}
		assert(typed_rejected);
		assert(output.state == ::fast_io::otranscoder_state::open);
#endif

		::fast_io::operations::write_all_bytes(output, bytes + 1,
											   bytes + sizeof(expected));
		::fast_io::output_stream_finish(output);
		assert((sink.output == ::std::vector<char16_t>{expected}));
	}

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	{
		u16_sink sink;
		auto output{
			::fast_io::make_otranscoder(sink, u16_identity_engine{})};
		char16_t value{u'\u1234'};
		auto const bytes{object_bytes(value)};
		::fast_io::operations::write_all_bytes(output, bytes, bytes + 1);
		bool incomplete{};
		try
		{
			::fast_io::output_stream_finish(output);
		}
		catch (::fast_io::error error_value)
		{
			// Terminal finish must reject a final incomplete public object.
			incomplete = error_value ==
						 ::fast_io::transcode_stream_errc::incomplete_unit;
		}
		assert(incomplete);
		assert(output.state == ::fast_io::otranscoder_state::failed);
		assert(sink.output.empty());
	}
#endif
}
