#include <cassert>
#include <cstddef>
#include <string>
#include <utility>

#include <fast_io_format/format.h>

/*
 * Public-operation lifetime tests for opted-in temporary output owners.
 * Print, format, pointer/span/range writes, and transmit must finish once after
 * success, keep lvalues open, and never attempt finish during error unwinding.
 */

namespace
{

/** @brief Captures output normalization and flush behavior. */
struct capture_sink
{
	::std::string output;
	::std::size_t ref_calls{};
	::std::size_t flush_calls{};
};

/** @brief Borrows the capture sink through output CPOs. */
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

/** @brief Appends a complete output range to the capture sink. */
inline void write_all_overflow_define(capture_ref ref, char const *first,
									  char const *last)
{
	ref.ptr->output.append(first, last);
}

/** @brief Counts underlying output flushes. */
inline void output_stream_buffer_flush_define(capture_ref ref) noexcept
{
	++ref.ptr->flush_calls;
}

/** @brief Distinguishes injected engine failures from adapter protocol errors. */
struct finish_test_exception
{};

/** @brief Controls and records process and finish calls. */
struct engine_stats
{
	::std::size_t ref_calls{};
	::std::size_t process_calls{};
	::std::size_t finish_calls{};
	bool throw_process{};
	bool throw_finish{};
};

/** @brief Owns external statistics for the temporary-finish identity engine. */
struct identity_engine
{
	engine_stats *stats{};
};

/** @brief Custom observer for the identity engine. */
struct identity_ref
{
	using from_value_type = char;
	using to_value_type = char;

	engine_stats *stats{};
};

/** @brief Normalizes the engine while counting observer creation. */
inline identity_ref transcode_ref_define(identity_engine &engine) noexcept
{
	++engine.stats->ref_calls;
	return {engine.stats};
}

/** @brief Copies a bounded source or throws the configured process failure. */
inline ::fast_io::basic_transcode_process_result<char, char>
transcode_process_define(identity_ref ref, char const *from_first,
						 char const *from_last, char *to_first, char *to_last)
{
	++ref.stats->process_calls;
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	if (ref.stats->throw_process)
	{
		// Inject a process failure to prove guards never finish during unwinding.
		throw finish_test_exception{};
	}
#endif
	while (from_first != from_last && to_first != to_last)
	{
		// Copy one identity unit while both bounded ranges retain capacity.
		*to_first = *from_first;
		++from_first;
		++to_first;
	}
	return {from_first, to_first,
			from_first == from_last
				? ::fast_io::transcode_step_status::need_input
				: ::fast_io::transcode_step_status::need_output};
}

/** @brief Completes optional sync-flush without additional output. */
[[maybe_unused]] inline constexpr ::fast_io::basic_transcode_drain_result<char>
transcode_sync_flush_define(identity_ref, char *to_first, char *) noexcept
{
	return {to_first, ::fast_io::transcode_drain_status::complete};
}

/** @brief Emits one terminal marker or throws the configured finish failure. */
inline ::fast_io::basic_transcode_drain_result<char>
transcode_finish_define(identity_ref ref, char *to_first, char *to_last)
{
	++ref.stats->finish_calls;
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	if (ref.stats->throw_finish)
	{
		// Inject a checked-finish failure so it remains observable to the caller.
		throw finish_test_exception{};
	}
#endif
	if (to_first == to_last)
	{
		// Preserve terminal state until the adapter supplies destination capacity.
		return {to_first, ::fast_io::transcode_drain_status::need_output};
	}
	*to_first = '#';
	return {to_first + 1, ::fast_io::transcode_drain_status::complete};
}

/** @brief Guarantees one destination unit for process and finish. */
inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<identity_ref>,
	::fast_io::transcode_phase) noexcept
{
	return 1u;
}

/** @brief Supplies finite input for transmit lifetime tests. */
struct input_source
{
	char const *current{};
	char const *last{};
	::std::size_t ref_calls{};
};

/** @brief Borrows the finite input source. */
struct input_ref
{
	using input_char_type = char;

	input_source *ptr{};
};

/** @brief Normalizes and counts finite-input observer creation. */
inline input_ref input_stream_ref_define(input_source &source) noexcept
{
	++source.ref_calls;
	return {__builtin_addressof(source)};
}

/** @brief Copies at most the available finite input into a bounded destination. */
inline char *read_some_underflow_define(input_ref ref, char *first,
										char *last) noexcept
{
	while (first != last && ref.ptr->current != ref.ptr->last)
	{
		// Advance source and destination together for each copied unit.
		*first = *ref.ptr->current;
		++first;
		++ref.ptr->current;
	}
	return first;
}

using owner_type = decltype(::fast_io::make_otranscoder(
	::std::declval<capture_sink &>(), ::std::declval<identity_engine>()));
using borrowed_ref_type = decltype(::fast_io::operations::output_stream_ref(
	::std::declval<owner_type &>()));

static_assert(::fast_io::temporary_output_finish_enabled<owner_type>);
static_assert(!::fast_io::temporary_output_finish_enabled<borrowed_ref_type>);

/** @brief Instantiates non-line panic with a temporary transcoder without running it. */
[[maybe_unused]] inline void instantiate_panic_paths(
	capture_sink &sink, engine_stats &stats, bool execute)
{
	if (execute)
	{
		// The runtime-disabled branch still forces complete template instantiation.
		::fast_io::panic(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}),
			"panic");
	}
}

/** @brief Instantiates line panic with a temporary transcoder without running it. */
[[maybe_unused]] inline void instantiate_panicln_paths(
	capture_sink &sink, engine_stats &stats, bool execute)
{
	if (execute)
	{
		// The runtime-disabled branch still forces complete template instantiation.
		::fast_io::panicln(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}),
			"panic");
	}
}

} // namespace

/** @brief Verifies checked finish across every public output lifetime boundary. */
int main()
{
	char const text[]{"abc"};

	{
		capture_sink sink;
		engine_stats stats;
		auto output{
			::fast_io::make_otranscoder(sink, identity_engine{&stats})};
		::fast_io::operations::write_all(output, text, text + 3);
		assert(sink.output.empty());
		assert(stats.finish_calls == 0u);
		assert(output.state == ::fast_io::otranscoder_state::open);
		::fast_io::output_stream_finish(output);
		assert(sink.output == "abc#");
	}

	{
		capture_sink sink;
		engine_stats stats;
		::fast_io::operations::write_all(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}),
			text, text + 3);
		assert(sink.output == "abc#");
		assert(stats.finish_calls == 1u);
		assert(sink.ref_calls == 1u);
	}

	{
		capture_sink sink;
		engine_stats stats;
		auto output{
			::fast_io::make_otranscoder(sink, identity_engine{&stats})};
		::fast_io::operations::write_all(output, text, text + 1);
		::fast_io::operations::write_all(::std::move(output), text + 1,
										 text + 3);
		assert(sink.output == "abc#");
		assert(stats.finish_calls == 1u);
		assert(output.state == ::fast_io::otranscoder_state::finished);
		::fast_io::output_stream_finish(output);
		assert(stats.finish_calls == 1u);
	}

	{
		capture_sink sink;
		engine_stats stats;
		auto output{
			::fast_io::make_otranscoder(sink, identity_engine{&stats})};
		auto borrowed{::fast_io::operations::output_stream_ref(output)};
		::fast_io::operations::write_all(::std::move(borrowed), text,
										 text + 3);
		assert(sink.output.empty());
		assert(stats.finish_calls == 0u);
		::fast_io::output_stream_finish(output);
		assert(sink.output == "abc#");
	}

	{
		capture_sink sink;
		engine_stats stats;
		::fast_io::print(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}),
			"print");
		assert(sink.output == "print#");
	}

	{
		capture_sink sink;
		engine_stats stats;
		::fast_io::println(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}),
			"print");
		assert(sink.output == "print\n#");
	}

	{
		capture_sink sink;
		engine_stats stats;
		::fast_io::perr(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}),
			"error");
		assert(sink.output == "error#");
	}

	{
		capture_sink sink;
		engine_stats stats;
		::fast_io::perrln(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}),
			"error");
		assert(sink.output == "error\n#");
	}

	{
		capture_sink sink;
		engine_stats stats;
		::fast_io::fmt::print<"format">(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}));
		assert(sink.output == "format#");
	}

#ifndef FAST_IO_DISABLE_DEBUG_PRINT
	{
		capture_sink sink;
		engine_stats stats;
		::fast_io::debug_println(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}),
			"debug");
		assert(sink.output == "debug\n#");
	}
#endif

	{
		capture_sink sink;
		engine_stats stats;
		input_source source{text, text + 3};
		auto result{::fast_io::operations::transmit_until_eof(
			::fast_io::make_otranscoder(sink, identity_engine{&stats}),
			source)};
		assert(result.transmitted == 3u);
		assert(source.ref_calls == 1u);
		assert(sink.output == "abc#");
		assert(stats.finish_calls == 1u);
	}

#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	{
		capture_sink sink;
		engine_stats stats;
		stats.throw_process = true;
		auto output{
			::fast_io::make_otranscoder(sink, identity_engine{&stats})};
		::std::string large(owner_type::traits_type::public_buffer_size, 'x');
		bool caught{};
		try
		{
			::fast_io::operations::write_all(
				::std::move(output), large.data(),
				large.data() + large.size());
		}
		catch (finish_test_exception const &)
		{
			// Observe the process error while verifying finish was never attempted.
			caught = true;
		}
		assert(caught);
		assert(stats.finish_calls == 0u);
		assert(output.state == ::fast_io::otranscoder_state::failed);
	}

	{
		capture_sink sink;
		engine_stats stats;
		stats.throw_finish = true;
		auto output{
			::fast_io::make_otranscoder(sink, identity_engine{&stats})};
		bool caught{};
		try
		{
			::fast_io::operations::write_all(
				::std::move(output), text, text + 3);
		}
		catch (finish_test_exception const &)
		{
			// Observe the checked-finish error at the public operation boundary.
			caught = true;
		}
		assert(caught);
		assert(stats.finish_calls == 1u);
		assert(output.state == ::fast_io::otranscoder_state::failed);
	}
#endif

	{
		capture_sink sink;
		engine_stats stats;
		instantiate_panic_paths(sink, stats, false);
		instantiate_panicln_paths(sink, stats, false);
		assert(sink.output.empty());
	}
}
