#include <cassert>
#include <cstddef>
#include <string>
#include <utility>

#include <fast_io_core.h>

/*
 * Stateful output-adapter tests. Coverage includes put-area aggregation,
 * process retry, nonterminal sync flush, terminal finish, direct obuffer
 * bridging, protocol-stall rejection, and failed-state poisoning.
 */

namespace
{

/** @brief Captures unbuffered output, ref normalization, flush, and failure state. */
struct capture_sink
{
	::std::string output;
	::std::size_t ref_calls{};
	::std::size_t flush_calls{};
	bool fail_writes{};
};

/** @brief Borrows the capture sink through the output protocol. */
struct capture_ref
{
	using output_char_type = char;

	capture_sink *ptr{};
};

/** @brief Normalizes and counts capture-sink observer creation. */
inline capture_ref output_stream_ref_define(capture_sink &sink) noexcept
{
	++sink.ref_calls;
	return {__builtin_addressof(sink)};
}

/** @brief Appends output or injects the configured underlying write failure. */
inline void write_all_overflow_define(capture_ref ref, char const *first,
									  char const *last)
{
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	if (ref.ptr->fail_writes)
	{
		// Inject failure before mutation to verify adapter failed-state poisoning.
		throw ::fast_io::error{47u, 11u};
	}
#endif
	ref.ptr->output.append(first, last);
}

/** @brief Counts underlying buffer-flush dispatch. */
inline void output_stream_buffer_flush_define(capture_ref ref) noexcept
{
	++ref.ptr->flush_calls;
}

/** @brief Counts every observable framing-engine protocol call. */
struct framing_stats
{
	::std::size_t ref_calls{};
	::std::size_t process_calls{};
	::std::size_t sync_flush_calls{};
	::std::size_t finish_calls{};
};

/** @brief Owns the test engine's externally visible counters. */
struct framing_engine
{
	framing_stats *stats{};
};

/** @brief Custom engine observer proving ref normalization occurs once per loop. */
struct framing_ref
{
	using from_value_type = char;
	using to_value_type = char;

	framing_stats *stats{};
};

/** @brief Normalizes the framing engine while recording the operation boundary. */
inline framing_ref transcode_ref_define(framing_engine &engine) noexcept
{
	++engine.stats->ref_calls;
	return {engine.stats};
}

/** @brief Uppercases at most two source units per bounded process call. */
inline ::fast_io::basic_transcode_process_result<char, char>
transcode_process_define(framing_ref ref, char const *from_first,
						 char const *from_last, char *to_first,
						 char *to_last) noexcept
{
	++ref.stats->process_calls;
	::std::size_t produced{};
	while (from_first != from_last && to_first != to_last && produced != 2u)
	{
		// Limit each call to two units to force adapter retry behavior.
		char ch{*from_first};
		if (ch >= 'a' && ch <= 'z')
		{
			// Convert lowercase ASCII solely to make transformed output visible.
			ch = static_cast<char>(ch - ('a' - 'A'));
		}
		*to_first = ch;
		++from_first;
		++to_first;
		++produced;
	}
	return {from_first, to_first,
			from_first == from_last
				? ::fast_io::transcode_step_status::need_input
				: ::fast_io::transcode_step_status::need_output};
}

/** @brief Emits a nonterminal visibility marker and records sync-flush. */
inline ::fast_io::basic_transcode_drain_result<char>
transcode_sync_flush_define(framing_ref ref, char *to_first,
							char *to_last) noexcept
{
	if (to_first == to_last)
	{
		// Retain sync state until one destination unit is available.
		return {to_first, ::fast_io::transcode_drain_status::need_output};
	}
	++ref.stats->sync_flush_calls;
	*to_first = '~';
	return {to_first + 1, ::fast_io::transcode_drain_status::complete};
}

/** @brief Emits a terminal marker and records checked finish. */
inline ::fast_io::basic_transcode_drain_result<char>
transcode_finish_define(framing_ref ref, char *to_first,
						char *to_last) noexcept
{
	if (to_first == to_last)
	{
		// Retain finish state until one destination unit is available.
		return {to_first, ::fast_io::transcode_drain_status::need_output};
	}
	++ref.stats->finish_calls;
	*to_first = '#';
	return {to_first + 1, ::fast_io::transcode_drain_status::complete};
}

/** @brief Guarantees one destination unit for every framing phase. */
inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<framing_ref>,
	::fast_io::transcode_phase) noexcept
{
	return 1u;
}

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
/** @brief Deliberately violates progress rules for adapter rejection tests. */
struct stalled_engine
{
	using from_value_type = char;
	using to_value_type = char;
};

/** @brief Requests output without consuming or producing to simulate a stall. */
inline constexpr ::fast_io::basic_transcode_process_result<char, char>
transcode_process_define(stalled_engine &, char const *from_first,
						 char const *, char *to_first, char *) noexcept
{
	return {from_first, to_first,
			::fast_io::transcode_step_status::need_output};
}

/** @brief Completes terminal drain for the stalled-engine fixture. */
inline constexpr ::fast_io::basic_transcode_drain_result<char>
transcode_finish_define(stalled_engine &, char *to_first, char *) noexcept
{
	return {to_first, ::fast_io::transcode_drain_status::complete};
}

/** @brief Proves the stalled engine received sufficient capacity. */
inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<stalled_engine>,
	::fast_io::transcode_phase) noexcept
{
	return 1u;
}
#endif

/** @brief Exposes a direct writable put area for zero-copy bridge tests. */
struct cursor_sink
{
	char buffer[32]{};
	char *current{buffer};
	::std::size_t flush_calls{};
};

/** @brief Borrows the direct-buffer cursor sink. */
struct cursor_ref
{
	using output_char_type = char;

	cursor_sink *ptr{};
};

/** @brief Normalizes the cursor sink to its borrowed observer. */
inline constexpr cursor_ref output_stream_ref_define(cursor_sink &sink) noexcept
{
	return {__builtin_addressof(sink)};
}

/** @brief Returns the direct sink allocation beginning. */
[[maybe_unused]] inline constexpr char *obuffer_begin(cursor_ref ref) noexcept
{
	return ref.ptr->buffer;
}

/** @brief Returns the direct sink committed cursor. */
inline constexpr char *obuffer_curr(cursor_ref ref) noexcept
{
	return ref.ptr->current;
}

/** @brief Returns the direct sink allocation end. */
inline constexpr char *obuffer_end(cursor_ref ref) noexcept
{
	return ref.ptr->buffer + sizeof(ref.ptr->buffer);
}

/** @brief Commits transformed output directly to the sink cursor. */
inline constexpr void obuffer_set_curr(cursor_ref ref, char *current) noexcept
{
	ref.ptr->current = current;
}

/** @brief Supplies the unreachable overflow CPO required by writable concepts. */
inline constexpr void write_all_overflow_define(cursor_ref, char const *,
												char const *) noexcept
{}

/** @brief Counts visibility flushes after direct cursor commits. */
inline constexpr void output_stream_buffer_flush_define(cursor_ref ref) noexcept
{
	++ref.ptr->flush_calls;
}

/** @brief Writes a string literal without its null terminator. */
template <::std::size_t size, typename output>
inline void write_text(output &stream, char const (&text)[size])
{
	::fast_io::operations::write_all(stream, text, text + size - 1u);
}

} // namespace

/** @brief Exercises output retry, drain, move, direct-buffer, and failure rules. */
int main()
{
	static_assert(::fast_io::transcoder<framing_engine>);
	static_assert(!::fast_io::operations::decay::defines::writable<framing_ref>);

	{
		capture_sink sink;
		framing_stats stats;
		auto output{::fast_io::make_otranscoder(sink, framing_engine{&stats})};

		write_text(output, "ab");
		write_text(output, "cd");
		assert(sink.output.empty());
		assert(stats.ref_calls == 0u);
		assert(sink.ref_calls == 0u);

		::fast_io::operations::output_stream_buffer_flush(output);
		assert(sink.output == "ABCD~");
		assert(stats.ref_calls == 1u);
		assert(sink.ref_calls == 1u);
		assert(stats.sync_flush_calls == 1u);
		assert(stats.finish_calls == 0u);
		assert(stats.process_calls == 2u);
		assert(sink.flush_calls == 1u);

		write_text(output, "ef");
		::fast_io::output_stream_finish(output);
		assert(sink.output == "ABCD~EF#");
		assert(stats.ref_calls == 2u);
		assert(sink.ref_calls == 2u);
		assert(stats.finish_calls == 1u);
		assert(stats.process_calls == 3u);
		assert(sink.flush_calls == 2u);

		::fast_io::output_stream_finish(output);
		assert(sink.output == "ABCD~EF#");
		assert(stats.ref_calls == 2u);
		assert(sink.ref_calls == 2u);
		assert(stats.finish_calls == 1u);

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
		bool rejected{};
		try
		{
			write_text(output, "x");
		}
		catch (::fast_io::error error_value)
		{
			// Confirm that operations after successful finish report invalid state.
			rejected = error_value ==
					   ::fast_io::transcode_stream_errc::invalid_state;
		}
		assert(rejected);
#endif
	}

	{
		capture_sink sink;
		framing_stats stats;
		{
			auto abandoned{
				::fast_io::make_otranscoder(sink, framing_engine{&stats})};
			write_text(abandoned, "not-finished");
		}
		assert(sink.output.empty());
		assert(stats.finish_calls == 0u);
	}

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	{
		capture_sink sink;
		sink.fail_writes = true;
		framing_stats stats;
		auto output{::fast_io::make_otranscoder(sink, framing_engine{&stats})};
		write_text(output, "failure");
		bool failed_once{};
		try
		{
			::fast_io::output_stream_finish(output);
		}
		catch (::fast_io::error error_value)
		{
			// Preserve the original underlying write error from checked finish.
			failed_once = error_value == ::fast_io::error{47u, 11u};
		}
		assert(failed_once);

		bool rejected{};
		try
		{
			::fast_io::output_stream_finish(output);
		}
		catch (::fast_io::error error_value)
		{
			// A failed adapter must reject every subsequent finish attempt.
			rejected = error_value ==
					   ::fast_io::transcode_stream_errc::invalid_state;
		}
		assert(rejected);
	}
#endif

	{
		cursor_sink sink;
		framing_stats stats;
		auto output{::fast_io::make_otranscoder(sink, framing_engine{&stats})};
		write_text(output, "xy");
		::fast_io::operations::output_stream_buffer_flush(output);
		assert(sink.current == sink.buffer + 3);
		assert(::std::string(sink.buffer, sink.current) == "XY~");
		assert(sink.flush_calls == 1u);
	}

	{
		framing_stats stats;
		auto output{::fast_io::make_otranscoder(
			capture_sink{}, framing_engine{&stats})};
		write_text(output, "owned");
		auto moved{::std::move(output)};
		::fast_io::output_stream_finish(moved);
		assert(moved.handle.get().output == "OWNED#");
		assert(stats.process_calls == 3u);
		assert(stats.finish_calls == 1u);
	}

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	{
		capture_sink sink;
		auto output{::fast_io::make_otranscoder(sink, stalled_engine{})};
		write_text(output, "x");
		bool rejected{};
		try
		{
			::fast_io::operations::output_stream_buffer_flush(output);
		}
		catch (::fast_io::error error_value)
		{
			// Detect the no-progress engine as a bounded protocol violation.
			rejected = error_value ==
					   ::fast_io::transcode_stream_errc::protocol_violation;
		}
		assert(rejected);
		assert(output.state == ::fast_io::otranscoder_state::failed);
	}
#endif
}
