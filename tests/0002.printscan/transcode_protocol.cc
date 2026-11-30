#include <cassert>
#include <cstddef>
#include <cstdint>

#include <fast_io_core.h>

/*
 * Contract tests for the bounded transform-engine CPO layer. The engines below
 * exercise exact endpoint typing, bounded progress, optional sizing, custom
 * refs, and terminal drain without involving stream-adapter buffering.
 */

namespace
{

/** @brief Supplies independently typed checked process and finish results for compile-time dispatch tests. */
template <typename Process, typename Finish>
struct checked_observer
{
	using from_value_type = char;
	using to_value_type = char16_t;

	friend constexpr Process transcode_process_checked_define(checked_observer &, char const *, char const *,
															  char16_t *, char16_t *) noexcept { return {}; }
	friend constexpr Finish transcode_finish_checked_define(checked_observer &, char16_t *, char16_t *) noexcept { return {}; }
};

namespace cpo = ::fast_io::operations::decay::defines;
using checked_process = ::fast_io::basic_transcode_process_result<char, char16_t>;
using checked_finish = ::fast_io::basic_transcode_drain_result<char16_t>;
using other_finish = ::fast_io::basic_transcode_drain_result<char>;
using other_process = ::fast_io::basic_transcode_process_result<char16_t, char16_t>;
static_assert(cpo::has_transcode_process_checked_define<checked_observer<checked_process, other_finish>>);
static_assert(!cpo::has_transcode_finish_checked_define<checked_observer<checked_process, other_finish>>);
static_assert(!cpo::has_transcode_process_checked_define<checked_observer<other_process, checked_finish>>);
static_assert(cpo::has_transcode_finish_checked_define<checked_observer<other_process, checked_finish>>);

/** @brief Minimal exact-unit engine for mandatory protocol tests. */
struct identity_engine
{
	using from_value_type = char16_t;
	using to_value_type = char16_t;
};

/** @brief Copies exact source units within both bounded ranges. */
inline constexpr ::fast_io::basic_transcode_process_result<char16_t, char16_t>
transcode_process_define(identity_engine &, char16_t const *from_first,
						 char16_t const *from_last, char16_t *to_first,
						 char16_t *to_last) noexcept
{
	while (from_first != from_last && to_first != to_last)
	{
		// Advance one source and destination unit per identity step.
		*to_first = *from_first;
		++from_first;
		++to_first;
	}
	return {from_first, to_first,
			from_first == from_last
				? ::fast_io::transcode_step_status::need_input
				: ::fast_io::transcode_step_status::need_output};
}

/** @brief Guarantees one output unit for every identity-engine phase. */
inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<identity_engine>,
	::fast_io::transcode_phase) noexcept
{
	return 1u;
}

/** @brief Completes the stateless identity engine without terminal output. */
inline constexpr ::fast_io::basic_transcode_drain_result<char16_t>
transcode_finish_define(identity_engine &, char16_t *to_first,
						char16_t *) noexcept
{
	return {to_first, ::fast_io::transcode_drain_status::complete};
}

/** @brief Byte engine with observable sync-flush and finish markers. */
struct byte_framing_engine
{
	using from_value_type = ::std::byte;
	using to_value_type = ::std::byte;

	bool flushed{};
	bool finished{};
};

/** @brief Copies bounded byte input without interpreting its payload. */
inline constexpr ::fast_io::basic_transcode_process_result<
	::std::byte, ::std::byte>
transcode_process_define(byte_framing_engine &, ::std::byte const *from_first,
						 ::std::byte const *from_last, ::std::byte *to_first,
						 ::std::byte *to_last) noexcept
{
	while (from_first != from_last && to_first != to_last)
	{
		// Copy one raw byte while both bounded ranges retain capacity.
		*to_first = *from_first;
		++from_first;
		++to_first;
	}
	return {from_first, to_first,
			from_first == from_last
				? ::fast_io::transcode_step_status::need_input
				: ::fast_io::transcode_step_status::need_output};
}

/** @brief Emits the framing engine's nonterminal marker. */
inline constexpr ::fast_io::basic_transcode_drain_result<::std::byte>
transcode_sync_flush_define(byte_framing_engine &engine,
							::std::byte *to_first,
							::std::byte *to_last) noexcept
{
	if (to_first == to_last)
	{
		// Request capacity without changing flush state.
		return {to_first, ::fast_io::transcode_drain_status::need_output};
	}
	*to_first = ::std::byte{0xf0};
	engine.flushed = true;
	return {to_first + 1, ::fast_io::transcode_drain_status::complete};
}

/** @brief Emits the framing engine's terminal marker. */
inline constexpr ::fast_io::basic_transcode_drain_result<::std::byte>
transcode_finish_define(byte_framing_engine &engine, ::std::byte *to_first,
						::std::byte *to_last) noexcept
{
	if (to_first == to_last)
	{
		// Request capacity without changing terminal state.
		return {to_first, ::fast_io::transcode_drain_status::need_output};
	}
	*to_first = ::std::byte{0xff};
	engine.finished = true;
	return {to_first + 1, ::fast_io::transcode_drain_status::complete};
}

/** @brief Advertises phase-specific mandatory destination capacity. */
inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<byte_framing_engine>,
	::fast_io::transcode_phase phase) noexcept
{
	return phase == ::fast_io::transcode_phase::process ? 16u : 1u;
}

/** @brief Advertises the optional exact process-output upper bound. */
inline constexpr ::std::size_t transcode_max_output_size_define(
	::fast_io::transcode_reserve_t<byte_framing_engine>,
	::std::size_t input_units, ::fast_io::transcode_phase phase) noexcept
{
	return phase == ::fast_io::transcode_phase::process ? input_units : 1u;
}

/** @brief Custom observer proving CPOs need not reside on the engine type. */
struct custom_ref
{
	using from_value_type = char;
	using to_value_type = char;

	::std::size_t *calls;
};

/** @brief Counts normalization and process calls made through a custom ref. */
struct custom_ref_engine
{
	::std::size_t ref_calls{};
	::std::size_t process_calls{};
};

/** @brief Normalizes the engine to its custom observer and records the call. */
inline constexpr custom_ref transcode_ref_define(custom_ref_engine &engine) noexcept
{
	++engine.ref_calls;
	return {__builtin_addressof(engine.process_calls)};
}

/** @brief Copies bounded characters while recording custom-ref dispatch. */
inline constexpr ::fast_io::basic_transcode_process_result<char, char>
transcode_process_define(custom_ref ref, char const *from_first,
						 char const *from_last, char *to_first,
						 char *to_last) noexcept
{
	++*ref.calls;
	while (from_first != from_last && to_first != to_last)
	{
		// Copy one unit per bounded custom-observer step.
		*to_first = *from_first;
		++from_first;
		++to_first;
	}
	return {from_first, to_first,
			from_first == from_last
				? ::fast_io::transcode_step_status::need_input
				: ::fast_io::transcode_step_status::need_output};
}

/** @brief Supplies mandatory capacity metadata on the custom observer. */
[[maybe_unused]] inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<custom_ref>,
	::fast_io::transcode_phase) noexcept
{
	return 1u;
}

/** @brief Supplies terminal completion on the custom observer. */
[[maybe_unused]] inline constexpr ::fast_io::basic_transcode_drain_result<char>
transcode_finish_define(custom_ref, char *to_first, char *) noexcept
{
	return {to_first, ::fast_io::transcode_drain_status::complete};
}

/** @brief Invalid fixture whose floating source violates transcode_unit. */
struct invalid_endpoint_engine
{
	using from_value_type = float;
	using to_value_type = char;
};

/** @brief Invalid fixture with no transcode protocol vocabulary. */
struct not_an_engine
{};

/** @brief Invalid fixture lacking the mandatory terminal finish CPO. */
struct missing_finish_engine
{
	using from_value_type = char;
	using to_value_type = char;
};

/** @brief Supplies process only so the missing-finish concept check is isolated. */
inline constexpr ::fast_io::basic_transcode_process_result<char, char>
transcode_process_define(missing_finish_engine &, char const *from_first,
						 char const *, char *to_first, char *) noexcept
{
	return {from_first, to_first, ::fast_io::transcode_step_status::need_input};
}

/** @brief Supplies sizing only so missing finish remains the sole defect. */
[[maybe_unused]] inline constexpr ::std::size_t transcode_min_output_size_define(
	::fast_io::transcode_reserve_t<missing_finish_engine>,
	::fast_io::transcode_phase) noexcept
{
	return 1u;
}

static_assert(::fast_io::transcoder<identity_engine>);
static_assert(::fast_io::transcoder<byte_framing_engine>);
static_assert(::fast_io::transcoder<custom_ref_engine>);
static_assert(::fast_io::transcoder<::fast_io::transcoders::lf_to_crlf>);
static_assert(::fast_io::transcoder<::fast_io::transcoders::crlf_to_lf>);
static_assert(!::fast_io::transcoder<invalid_endpoint_engine>);
static_assert(!::fast_io::transcoder<not_an_engine>);
static_assert(!::fast_io::transcoder<missing_finish_engine>);
static_assert(!::fast_io::details::decay::print_freestanding_decay_param_okay_single<
			  char, identity_engine>::value);

static_assert(::fast_io::transcode_exact_units_bindable<char16_t, char16_t>);
static_assert(::fast_io::transcode_object_bytes_bindable<::std::byte, char16_t>);
static_assert(!::fast_io::transcode_automatically_bindable<char, char8_t>);
static_assert(!::fast_io::transcode_automatically_bindable<::std::uint_least16_t,
														   char16_t>);
static_assert(!::fast_io::transcode_automatically_bindable<char16_t, wchar_t>);
static_assert(::fast_io::transcode_unit_binding_for<char16_t, char16_t>() ==
			  ::fast_io::transcode_unit_binding::exact_units);
static_assert(::fast_io::transcode_unit_binding_for<::std::byte, char32_t>() ==
			  ::fast_io::transcode_unit_binding::object_bytes);

static_assert(::fast_io::operations::transcode_min_output_size(
				  ::fast_io::transcode_reserve<identity_engine>,
				  ::fast_io::transcode_phase::process) == 1u);
static_assert(::fast_io::operations::transcode_min_output_size(
				  ::fast_io::transcode_reserve<byte_framing_engine>,
				  ::fast_io::transcode_phase::process) == 16u);
static_assert(::fast_io::operations::transcode_max_output_size(
				  ::fast_io::transcode_reserve<byte_framing_engine>, 23u,
				  ::fast_io::transcode_phase::process) == 23u);

} // namespace

/** @brief Exercises normalized process, optional sync-flush, finish, and sizing. */
int main()
{
	identity_engine identity;
	char16_t const source[]{u'a', u'b', u'c'};
	char16_t destination[3]{};
	auto const process_result{::fast_io::operations::transcode_process(
		identity, source, source + 3, destination, destination + 2)};
	assert(process_result.from_next == source + 2);
	assert(process_result.to_next == destination + 2);
	assert(process_result.status == ::fast_io::transcode_step_status::need_output);
	assert(destination[0] == u'a' && destination[1] == u'b');

	auto const identity_flush{::fast_io::operations::transcode_sync_flush(
		identity, destination, destination + 3)};
	assert(identity_flush.to_next == destination);
	assert(identity_flush.status == ::fast_io::transcode_drain_status::complete);
	auto const identity_finish{::fast_io::operations::transcode_finish(
		identity, destination, destination + 3)};
	assert(identity_finish.to_next == destination);
	assert(identity_finish.status == ::fast_io::transcode_drain_status::complete);

	byte_framing_engine framing;
	::std::byte drain_buffer[1]{};
	auto const flush_result{::fast_io::operations::transcode_sync_flush(
		framing, drain_buffer, drain_buffer + 1)};
	assert(framing.flushed);
	assert(flush_result.to_next == drain_buffer + 1);
	assert(drain_buffer[0] == ::std::byte{0xf0});
	auto const finish_result{::fast_io::operations::transcode_finish(
		framing, drain_buffer, drain_buffer + 1)};
	assert(framing.finished);
	assert(finish_result.to_next == drain_buffer + 1);
	assert(drain_buffer[0] == ::std::byte{0xff});

	custom_ref_engine custom;
	char custom_source[]{'x'};
	char custom_destination[1]{};
	auto const custom_result{::fast_io::operations::transcode_process(
		custom, custom_source, custom_source + 1, custom_destination,
		custom_destination + 1)};
	assert(custom_result.status == ::fast_io::transcode_step_status::need_input);
	assert(custom.ref_calls == 1u);
	assert(custom.process_calls == 1u);
	assert(custom_destination[0] == 'x');

	::fast_io::transcoders::lf_to_crlf encode_eol;
	char const newline[]{'\n'};
	char encoded_newline[2]{};
	auto const encode_process{::fast_io::operations::transcode_process(
		encode_eol, newline, newline + 1, encoded_newline, encoded_newline + 1)};
	assert(encode_process.from_next == newline + 1);
	assert(encode_process.to_next == encoded_newline + 1);
	assert(encode_process.status == ::fast_io::transcode_step_status::need_input);
	assert(encoded_newline[0] == '\r');
	auto const encode_finish{::fast_io::operations::transcode_finish(
		encode_eol, encoded_newline + 1, encoded_newline + 2)};
	assert(encode_finish.to_next == encoded_newline + 2);
	assert(encode_finish.status == ::fast_io::transcode_drain_status::complete);
	assert(encoded_newline[1] == '\n');

	::fast_io::transcoders::crlf_to_lf decode_eol;
	char const carriage_return[]{'\r'};
	char decoded_newline[1]{};
	auto const decode_process{::fast_io::operations::transcode_process(
		decode_eol, carriage_return, carriage_return + 1, decoded_newline,
		decoded_newline + 1)};
	assert(decode_process.from_next == carriage_return + 1);
	assert(decode_process.to_next == decoded_newline);
	assert(decode_process.status == ::fast_io::transcode_step_status::need_input);
	auto const decode_flush{::fast_io::operations::transcode_sync_flush(
		decode_eol, decoded_newline, decoded_newline + 1)};
	assert(decode_flush.to_next == decoded_newline + 1);
	assert(decode_flush.status == ::fast_io::transcode_drain_status::complete);
	assert(decoded_newline[0] == '\r');
}
