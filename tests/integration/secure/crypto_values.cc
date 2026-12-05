/** @file @brief Exercises binary crypto fields through the public print, scan and format operations. */
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include <fast_io_crypto/manipulators.h>
#include <fast_io_crypto/public_key_manipulators.h>
#include "../../scan_outcome.h"
#include "../../0002.printscan/scan_concept_support.h"
#include <algorithm>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <source_location>
#include <span>
#include <string_view>
#include <utility>

namespace scan_concept_harness
{
/** @brief The bounded fixture refills synchronously from memory. */
constexpr std::true_type input_stream_immediate_define(fast_io::io_type_t<bounded_refill_source_ref>) noexcept
{
	return {};
}
} // namespace scan_concept_harness

namespace
{
namespace mnp = fast_io::mnp;
namespace sec = fast_io::secure;
namespace ax = fast_io::async;

void require(bool condition, std::source_location where = std::source_location::current())
{
	if (!condition)
	{
		std::fprintf(stderr, "%s:%u: crypto field check failed\n", where.file_name(), static_cast<unsigned>(where.line()));
		std::abort();
	}
}

template <std::size_t N>
constexpr auto hex(char const (&text)[N]) noexcept
{
	static_assert(N % 2 == 1);
	std::array<std::byte, N / 2> bytes{};
	auto digit = [](char c) { return c >= 'a' ? c - 'a' + 10 : c - '0'; };
	for (std::size_t i{}; i < bytes.size(); ++i)
	{
		bytes[i] = static_cast<std::byte>(digit(text[2 * i]) * 16 + digit(text[2 * i + 1]));
	}
	return bytes;
}

std::string_view wire_view(std::span<std::byte const> bytes) noexcept
{
	return {reinterpret_cast<char const *>(bytes.data()), bytes.size()};
}

template <typename T>
concept accepts_async = requires(T &value) { ::fast_io::mnp::async(value); };

template <typename Char, typename T>
concept binary_output = fast_io::reserve_printable<Char, T> || fast_io::dynamic_reserve_printable<Char, T>;

template <typename T>
concept nothrow_binary_output = requires(char *out, T const &value) {
	{ print_reserve_define(fast_io::io_reserve_type<char, T>, out, value) } noexcept -> std::same_as<char *>;
};

/** @brief A third-party manipulator supplies its own capture and observable release. */
struct adapted
{
	using manip_tag = fast_io::manip_tag_t;
	char byte;
};
struct cursor
{};
constexpr adapted async_print_capture_define(fast_io::io_reserve_type_t<char, adapted>, adapted value) noexcept
{
	return value;
}
[[maybe_unused]] constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, adapted>) noexcept
{
	return fast_io::io_type<cursor>;
}
constexpr auto async_print_points_define(fast_io::io_reserve_type_t<char, adapted>) noexcept
{
	return ax::value_points<1>{};
}
constexpr ax::value_print_step<char *> async_print_step_define(fast_io::io_reserve_type_t<char, adapted>,
															   cursor &, adapted const &value, char *dest, char *) noexcept
{
	*dest = value.byte;
	return {dest + 1, true, ax::value_checkpoint::reached(0)};
}

using block_encoding = mnp::aes128_gcm_encoding<16>;
using dynamic_encoding = mnp::aes128_gcm_encoding<std::dynamic_extent>;
using decoding = mnp::aes128_gcm_decoding;
using seed_span = std::span<std::byte const, 32>;
using bytes_view = std::span<std::byte const>;
static_assert(accepts_async<adapted>);
static_assert(!accepts_async<block_encoding> && !accepts_async<dynamic_encoding> && !accepts_async<decoding>);
static_assert(!accepts_async<mnp::ed25519_signing> && !accepts_async<mnp::x25519_public_value>);
static_assert(fast_io::reserve_printable<char, block_encoding> && fast_io::dynamic_reserve_printable<char, dynamic_encoding>);
static_assert(fast_io::static_precise_reserve_printable<char, block_encoding> &&
			  fast_io::nothrow_precise_reserve_printable<char, dynamic_encoding>);
static_assert(nothrow_binary_output<block_encoding> && nothrow_binary_output<dynamic_encoding> &&
			  nothrow_binary_output<mnp::ed25519_signing> && nothrow_binary_output<mnp::x25519_public_value>);
static_assert(binary_output<signed char, block_encoding> && binary_output<unsigned char, block_encoding> &&
			  binary_output<char8_t, block_encoding>);
static_assert(!binary_output<char16_t, block_encoding> && !binary_output<bool, mnp::ed25519_signing>);
static_assert(!binary_output<char, decoding> && !fast_io::scatter_printable<char, decoding>);
static_assert(fast_io::context_scannable<char, decoding> && fast_io::context_scannable<char8_t, decoding> &&
			  !fast_io::context_scannable<char16_t, decoding>);
static_assert(noexcept(mnp::ed25519_sign(std::declval<seed_span>(), std::declval<bytes_view>())) &&
			  noexcept(mnp::x25519_public(std::declval<seed_span>())));

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
template <typename Operation>
void expect_scan_error(fast_io::parse_code expected, Operation &&operation) FAST_IO_TEST_THROWS
{
	bool caught{};
	try
	{
		operation();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(std::error error)
	{
		caught = error == (expected == fast_io::parse_code::end_of_file ? std::parse_errc::end_of_file : std::parse_errc::invalid);
	}
#else
	catch (fast_io::error error)
	{
		caught = error == expected;
	}
#endif
	require(caught);
}
#endif

constexpr std::array<std::byte, 16> zero_key{}, zero_block{};
constexpr std::array<std::byte, 12> zero_nonce{};
constexpr auto block_record = hex("0388dace60b6a392f328c2b971b2fe78ab6e47d42cec13bdf53a67b21257bddf");
constexpr auto empty_record = hex("58e2fccefa7e3061367f1d57a4e7455a");
constexpr auto tail_bytes = hex("a100fe7d");
static_assert(noexcept(mnp::aes128_gcm_encode(zero_key, zero_nonce, zero_block)) &&
			  noexcept(mnp::aes128_gcm_encode(zero_key, zero_nonce, std::declval<sec::gcm_input>())));

// Nonempty AAD and a partial second block. The expected record was generated with Python cryptography AESGCM.
constexpr auto aad_key = hex("000102030405060708090a0b0c0d0e0f");
constexpr auto aad_nonce = hex("101112131415161718191a1b");
constexpr auto aad_plain = hex("00017f80ff102030405060708090a0b0c0d0e0f001");
constexpr auto associated_data = hex("617574680062696e617279ff");
constexpr auto aad_record = hex("c42f7c2ff05f96df578d3d8547b74b8efa6c947737425906cf53480985346cb3ea5eaa8155");

template <std::size_t N>
auto followed_by_tail(std::array<std::byte, N> const &record)
{
	std::array<std::byte, N + tail_bytes.size()> input{};
	std::copy(record.begin(), record.end(), input.begin());
	std::copy(tail_bytes.begin(), tail_bytes.end(), input.begin() + N);
	return input;
}

/** @brief Covers exact extent, nonce snapshot, issue-time output staging and empty-message emission. */
void gcm_output() FAST_IO_TEST_THROWS
{
	auto key = zero_key;
	auto nonce = zero_nonce;
	auto plain = zero_block;
	auto field = mnp::aes128_gcm_encode(key, nonce, plain);
	nonce.fill(std::byte{1});
	std::array<char, 34> stored{};
	fast_io::obuffer_view out{stored};
	auto operation = fast_io::io::print(::fast_io::mnp::async(out), "[", field, "]");
	require(out.size() == 0);
	key.fill(std::byte{42});
	plain.fill(std::byte{42});
	operation.get();
	require(operation.status().done() && !operation.status().error);
	require(operation.state(ax::output_point<0>) == ax::point_state::complete);
	require(out.size() == stored.size() && stored.front() == '[' && stored.back() == ']');
	require(std::string_view(stored.data() + 1, block_record.size()) == wire_view(block_record));
	key = zero_key;
	plain = zero_block;
	std::array<char8_t, block_record.size()> encoded{};
	fast_io::u8obuffer_view binary{encoded};
	fast_io::fmt::print<u8"{}">(binary, field);
	require(binary.size() == encoded.size());
	require(wire_view(std::as_bytes(std::span{encoded})) == wire_view(block_record));

	auto const runtime = sec::gcm_input::try_bind(aad_plain, associated_data);
	require(runtime.has_value());
	auto dynamic = mnp::aes128_gcm_encode(aad_key, aad_nonce, *runtime);
	require(fast_io::concat_std(dynamic) == wire_view(aad_record));
	require(fast_io::fmt::concat_std<"{}">(mnp::aes128_gcm_encode(aad_key, aad_nonce, aad_plain, associated_data)) == wire_view(aad_record));
	std::span<std::byte const, 0> empty;
	require(fast_io::concat_std(mnp::aes128_gcm_encode(zero_key, zero_nonce, empty)) == wire_view(empty_record));
}

/** @brief Exercises RFC 8032 and RFC 7748 vectors in nested conditions and both formatting facades. */
void curve_output() FAST_IO_TEST_THROWS
{
	constexpr auto seed = hex("4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb");
	constexpr auto message = hex("72");
	constexpr auto signature = hex("92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da"
								   "085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00");
	constexpr auto scalar = hex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a");
	constexpr auto public_key = hex("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a");
	auto signing = mnp::ed25519_sign(seed, message);
	auto public_value = mnp::x25519_public(scalar);
	for (bool use_signature : {false, true})
	{
		auto selected = mnp::cond(true, mnp::cond(use_signature, signing, public_value), fast_io::io_null);
		auto unselected = mnp::cond(false, mnp::cond(use_signature, public_value, signing), fast_io::io_null);
		auto const expected = use_signature ? wire_view(signature) : wire_view(public_key);
		require(fast_io::concat_std(unselected, selected) == expected);
		require(fast_io::fmt::concat_std<"{}{}">(selected, unselected) == expected);
	}
	std::array<char, 33> storage{};
	fast_io::obuffer_view out{storage};
	auto operation = fast_io::io::print(::fast_io::mnp::async(out), ::fast_io::mnp::async(adapted{'!'}), public_value);
	operation.get();
	require(out.size() == storage.size() && storage.front() == '!');
	require(std::string_view(storage.data() + 1, public_key.size()) == wire_view(public_key));
	require(operation.state(ax::argument_subpoint<0, 0>) == ax::point_state::complete);
	require(operation.state(ax::output_point<0>) == ax::point_state::complete);
}

/** @brief Invokes the same public scan with either a plain or a marked source. */
template <bool Marked, typename Input>
void decode(Input &in, decoding target) FAST_IO_TEST_THROWS
{
	if constexpr (Marked)
	{
		auto operation = fast_io::io::scan(::fast_io::mnp::async(in), target);
		operation.get();
		require(operation.status().done() && !operation.status().error);
		require(operation.state(ax::input_point<0>) == ax::point_state::complete);
	}
	else
	{
		fast_io::io::scan(in, target);
	}
}

/** @brief Confirms that one field leaves the following octets available in order. */
template <typename Input>
void read_tail(Input &in) FAST_IO_TEST_THROWS
{
	std::array<char, tail_bytes.size()> tail{};
	fast_io::operations::read_all(in, tail.data(), tail.data() + tail.size());
	require(std::string_view(tail.data(), tail.size()) == wire_view(tail_bytes));
}

/** @brief Reads contiguous and fragmented fields, including a zero-length authenticated destination. */
template <bool Marked>
void gcm_input() FAST_IO_TEST_THROWS
{
	auto encoded = followed_by_tail(aad_record);
	std::array<std::byte, aad_plain.size()> plain{};
	auto wire = wire_view(encoded);
	fast_io::ibuffer_view contiguous{wire};
	auto nonce = aad_nonce;
	auto target = mnp::aes128_gcm_decoded_get(aad_key, nonce, plain, associated_data);
	nonce.fill(std::byte{});
	decode<Marked>(contiguous, target);
	require(plain == aad_plain && contiguous.curr_ptr == wire.data() + aad_record.size());
	read_tail(contiguous);

	for (std::size_t chunk{1}; chunk < aad_record.size(); ++chunk)
	{
		scan_concept_harness::bounded_refill_source fragmented;
		fragmented.reset(wire, chunk);
		plain.fill(std::byte{0x55});
		decode<Marked>(fragmented, target);
		require(plain == aad_plain && fragmented.underflows >= 2);
		require(fragmented.source_position - static_cast<std::size_t>(fragmented.end - fragmented.current) == aad_record.size());
		read_tail(fragmented);
	}
	auto empty_wire = followed_by_tail(empty_record);
	for (std::size_t chunk : {std::size_t{1}, empty_wire.size()})
	{
		scan_concept_harness::bounded_refill_source in;
		in.reset(wire_view(empty_wire), chunk);
		std::span<std::byte> empty;
		decode<Marked>(in, mnp::aes128_gcm_decoded_get(zero_key, zero_nonce, empty));
		require(in.source_position - static_cast<std::size_t>(in.end - in.current) == empty_record.size());
		read_tail(in);
	}
}

/** @brief Decrypts into the source itself and into overlapping ranges on each side. */
template <bool Marked>
void gcm_overlap() FAST_IO_TEST_THROWS
{
	for (std::size_t destination : {1u, 4u, 7u, 20u})
	{
		constexpr std::size_t source{4};
		auto framed = followed_by_tail(aad_record);
		std::array<std::byte, framed.size() + 8> storage{};
		storage.fill(std::byte{0xc3});
		std::copy(framed.begin(), framed.end(), storage.begin() + source);
		auto expected = storage;
		std::copy(aad_plain.begin(), aad_plain.end(), expected.begin() + destination);
		auto wire = wire_view(std::span{storage}.subspan(source, framed.size()));
		fast_io::ibuffer_view in{wire};
		decode<Marked>(in, mnp::aes128_gcm_decoded_get(aad_key, aad_nonce,
													   std::span{storage}.subspan(destination, aad_plain.size()), associated_data));
		require(storage == expected && in.curr_ptr == wire.data() + aad_record.size());
		read_tail(in);
	}
}

/** @brief Sends ciphertext through marked devices and releases plaintext only after a successful join. */
ax::task<void> transfer_record(bool tamper, std::span<std::byte, aad_plain.size()> plain,
							   fast_io::obuffer_view &public_out) FAST_IO_TEST_THROWS
{
	std::array<char, aad_record.size() + 1> wire{};
	fast_io::obuffer_view out{wire};
	auto encoding = mnp::aes128_gcm_encode(aad_key, aad_nonce, aad_plain, associated_data);
	auto write = fast_io::fmt::print<"{}!">(::fast_io::mnp::async(out), encoding);
	co_await write;
	require(write.state(ax::output_point<0>) == ax::point_state::complete);
	require(out.size() == wire.size() && wire.back() == '!' &&
			std::string_view(wire.data(), aad_record.size()) == wire_view(aad_record));
	if (tamper)
	{
		wire[aad_record.size() - 1] ^= 1;
	}
	scan_concept_harness::bounded_refill_source in;
	in.reset(std::string_view(wire.data(), wire.size()), 5);
	auto read = fast_io::io::scan(::fast_io::mnp::async(in), mnp::aes128_gcm_decoded_get(aad_key, aad_nonce, plain, associated_data));
	co_await read;
	require(read.state(ax::input_point<0>) == ax::point_state::complete);
	auto deliver = fast_io::io::print(::fast_io::mnp::async(public_out), wire_view(plain));
	co_await deliver;
	require(deliver.state(ax::output_point<0>) == ax::point_state::complete);
	char trailing{};
	fast_io::operations::read_all(in, &trailing, &trailing + 1);
	require(trailing == '!');
}

/** @brief Keeps destination canaries alive when a failed join unwinds the consumer coroutine. */
void gcm_marked_round_trip(bool tamper) FAST_IO_TEST_THROWS
{
	std::array<std::byte, aad_plain.size()> plain{};
	plain.fill(std::byte{0x55});
	std::array<char, aad_plain.size()> exposed{};
	exposed.fill('?');
	fast_io::obuffer_view out{exposed};
	auto transfer = transfer_record(tamper, plain, out);
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	if (tamper)
	{
		expect_scan_error(fast_io::parse_code::invalid, [&]() FAST_IO_TEST_THROWS { transfer.get(); });
		require(out.size() == 0 && std::all_of(exposed.begin(), exposed.end(), [](char c) { return c == '?'; }));
		require(std::all_of(plain.begin(), plain.end(), [](std::byte b) { return b == std::byte{0x55}; }));
		return;
	}
#endif
	transfer.get();
	require(plain == aad_plain);
	require(out.size() == exposed.size() && std::string_view(exposed.data(), exposed.size()) == wire_view(aad_plain));
}

enum class mutation
{
	record,
	key,
	nonce,
	aad,
	short_record,
	short_empty,
	empty_tag,
	exact_alias,
	partial_alias,
	tag_overlap
};
struct failure_case
{
	mutation kind;
	std::size_t index{};
	constexpr fast_io::parse_code expected() const noexcept
	{
		return (kind == mutation::short_record || kind == mutation::short_empty) && index == 0
				   ? fast_io::parse_code::end_of_file
				   : fast_io::parse_code::invalid;
	}
};

constexpr auto failure_cases = [] {
	constexpr std::size_t count = aad_record.size() * 2 + empty_record.size() * 2 + 6;
	std::array<failure_case, count> cases{};
	std::size_t i{};
	for (std::size_t n{}; n < aad_record.size(); ++n)
	{
		cases[i++] = {mutation::record, n};
		cases[i++] = {mutation::short_record, n};
	}
	for (std::size_t n{}; n < empty_record.size(); ++n)
	{
		cases[i++] = {mutation::empty_tag, n};
		cases[i++] = {mutation::short_empty, n};
	}
	for (auto kind : {mutation::key, mutation::nonce, mutation::aad, mutation::exact_alias, mutation::partial_alias, mutation::tag_overlap})
	{
		cases[i++] = {kind};
	}
	return cases;
}();

template <bool Marked, typename Input>
void check_failure(Input &in, decoding target, [[maybe_unused]] fast_io::parse_code expected) FAST_IO_TEST_THROWS
{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	if constexpr (Marked)
	{
		auto read = fast_io::io::scan(::fast_io::mnp::async(in), target);
		expect_scan_error(expected, [&]() FAST_IO_TEST_THROWS { read.get(); });
		require(read.status().done() && read.status().error);
	}
	else
	{
		expect_scan_error(expected, [&]() FAST_IO_TEST_THROWS { fast_io::io::scan(in, target); });
	}
#else
	if constexpr (Marked)
	{
		auto read = fast_io::io::scan(::fast_io::mnp::async(in), target);
		read.get();
	}
	else
	{
		fast_io::io::scan(in, target);
	}
#endif
}

/** @brief Checks a failing field's code and cursor without requesting exception delivery. */
template <typename Input>
void check_failure_code(Input &in, decoding target, fast_io::parse_code expected) noexcept
{
	constexpr auto tag = fast_io::io_reserve_type<char, decoding>;
	decltype(scan_context_type(tag))::type state{};
	auto ref = fast_io::operations::input_stream_ref(in);
	for (;;)
	{
		auto first = ibuffer_curr(ref);
		auto last = ibuffer_end(ref);
		if (first == last)
		{
			if (ibuffer_underflow(ref))
			{
				continue;
			}
			require(scan_context_eof_define(tag, state, target) == expected);
			return;
		}
		auto result = scan_context_define(tag, state, first, last, target);
		require(first <= result.iter && result.iter <= last);
		ibuffer_set_curr(ref, first + (result.iter - first));
		if (result.code == fast_io::parse_code::partial)
		{
			require(result.iter != first);
			continue;
		}
		require(result.code == expected);
		return;
	}
}

/** @brief Tests rejected records without losing the original destination or the next field's bytes. */
template <bool Marked, bool Direct = false>
void rejected(failure_case test) FAST_IO_TEST_THROWS
{
	auto key = aad_key;
	auto nonce = aad_nonce;
	auto aad = associated_data;
	auto record = followed_by_tail(aad_record);
	auto empty = followed_by_tail(empty_record);
	std::array<std::byte, aad_plain.size() + 2> guarded{};
	guarded.fill(std::byte{0x55});
	std::span<std::byte> target = std::span{guarded}.subspan(1, aad_plain.size());
	std::span<std::byte> wire = record;
	bytes_view extra = aad;
	switch (test.kind)
	{
	case mutation::record:
		record[test.index] ^= std::byte{1};
		break;
	case mutation::key:
		key[3] ^= std::byte{1};
		break;
	case mutation::nonce:
		nonce[4] ^= std::byte{1};
		break;
	case mutation::aad:
		aad[5] ^= std::byte{1};
		break;
	case mutation::short_record:
		wire = wire.first(test.index);
		break;
	case mutation::short_empty:
	case mutation::empty_tag:
		key = zero_key;
		nonce = zero_nonce;
		extra = {};
		target = target.first(0);
		if (test.kind == mutation::empty_tag)
		{
			empty[test.index] ^= std::byte{1};
		}
		wire = test.kind == mutation::short_empty ? std::span{empty}.first(test.index) : std::span<std::byte>{empty};
		break;
	case mutation::exact_alias:
	case mutation::partial_alias:
	case mutation::tag_overlap:
		record[aad_record.size() - 1] ^= std::byte{1};
		auto const shift = test.kind == mutation::exact_alias ? std::size_t{} : test.kind == mutation::partial_alias ? std::size_t{1}
																													 : aad_record.size() - aad_plain.size();
		target = wire.subspan(shift, aad_plain.size());
		break;
	}
	auto const original_record = record;
	auto const original_empty = empty;
	auto const original_guarded = guarded;
	auto const original_key = key;
	auto const original_nonce = nonce;
	auto const original_aad = aad;
	auto descriptor = mnp::aes128_gcm_decoded_get(key, nonce, target, extra);
	auto text = wire_view(wire);
	auto const split = test.kind == mutation::record || test.kind == mutation::short_record || test.kind == mutation::short_empty;
	auto const has_tail = test.kind != mutation::short_record && test.kind != mutation::short_empty;
	auto check_input = [&](auto &in) FAST_IO_TEST_THROWS {
		if constexpr (Direct)
		{
			check_failure_code(in, descriptor, test.expected());
		}
		else
		{
			check_failure<Marked>(in, descriptor, test.expected());
		}
	};
	if (split)
	{
		scan_concept_harness::bounded_refill_source in;
		in.reset(text, 7);
		check_input(in);
		if (has_tail)
		{
			read_tail(in);
		}
	}
	else
	{
		fast_io::ibuffer_view in{text};
		check_input(in);
		require(in.curr_ptr == text.end() - tail_bytes.size());
		read_tail(in);
	}
	require(record == original_record && empty == original_empty && guarded == original_guarded);
	require(key == original_key && nonce == original_nonce && aad == original_aad);
}

/** @brief A failed native output propagates after the field has been formatted. */
struct rejecting_output
{
	using output_char_type = char;
	std::size_t requested{};
};

constexpr rejecting_output &output_stream_ref_define(rejecting_output &out) noexcept
{
	return out;
}

struct rejected_write
{
	std::size_t *requested;
	std::size_t size;
	constexpr bool await_ready() const noexcept
	{
		return true;
	}
	constexpr bool await_suspend(std::coroutine_handle<>) const noexcept
	{
		return false;
	}
	ax::byte_completion await_resume() const noexcept
	{
		*requested = size;
		return {0, {ax::details::raise_invalid_progress, 0}};
	}
};

rejected_write async_write_some_define(rejecting_output &out, std::byte const *, std::size_t size) noexcept
{
	return {&out.requested, size};
}

[[maybe_unused]] void write_all_overflow_define(rejecting_output &, char const *, char const *) noexcept
{
	std::abort();
}

void output_failure() FAST_IO_TEST_THROWS
{
	rejecting_output out;
	auto write = fast_io::io::print(::fast_io::mnp::async(out), mnp::aes128_gcm_encode(aad_key, aad_nonce, aad_plain, associated_data));
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	expect_scan_error(fast_io::parse_code::invalid, [&]() FAST_IO_TEST_THROWS { write.get(); });
	require(write.status().done() && write.status().error && out.requested == aad_record.size());
#else
	write.get();
#endif
}

void exercise() FAST_IO_TEST_THROWS
{
	gcm_output();
	curve_output();
	gcm_input<false>();
	gcm_input<true>();
	gcm_overlap<false>();
	gcm_overlap<true>();
	gcm_marked_round_trip(false);
	for (auto test : failure_cases)
	{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		rejected<true>(test);
		rejected<false>(test);
#else
		rejected<false, true>(test);
#endif
	}
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	output_failure();
	gcm_marked_round_trip(true);
#endif
}
} // namespace

int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		if (argc == 2 && std::string_view(argv[1]) == "failure-count")
		{
			std::printf("%zu\n", failure_cases.size() * 2 + 2);
			return 0;
		}
		if (argc == 2 && std::string_view(argv[1]) == "termination")
		{
			fast_io::fast_terminate();
		}
		if (argc == 2)
		{
			char *end{};
			auto const index = std::strtoul(argv[1], &end, 10);
			if (end == argv[1] || *end || index > failure_cases.size() * 2 + 1)
			{
				return 2;
			}
			if (index == failure_cases.size() * 2 + 1)
			{
				gcm_marked_round_trip(true);
			}
			else if (index == failure_cases.size() * 2)
			{
				output_failure();
			}
			else if (index >= failure_cases.size())
			{
				rejected<true>(failure_cases[index - failure_cases.size()]);
			}
			else
			{
				rejected<false>(failure_cases[index]);
			}
			return 1;
		}
		exercise();
#if defined(__HERBCEPTIONS__)
	}
	catch throws(std::error)
	{
		return 1;
	}
#endif
}
