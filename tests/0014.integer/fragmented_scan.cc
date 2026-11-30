#include <algorithm>
#include <array>
#include <charconv>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <span>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "../0002.printscan/scan_concept_support.h"

namespace
{

using ::fast_io::parse_code;

constexpr ::std::string_view lower_digits{"0123456789abcdefghijklmnopqrstuvwxyz"};
constexpr ::std::string_view upper_digits{"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"};
constexpr ::std::string_view whitespace{" \t\n\r\f\v"};
constexpr ::std::array chunk_sizes{1u, 2u, 3u, 4u, 5u, 6u, 7u, 8u, 15u, 16u, 17u, 31u, 32u, 33u, 63u, 64u, 65u};

template <typename T>
constexpr T sentinel{71};

template <unsigned Base, bool Prefix = false, bool SkipZero = false,
		  bool AllowPlus = false, bool NoSkipWhitespace = false, bool ModernOctal = false>
struct radix_scan
{
	static constexpr unsigned base{Base};
	static constexpr bool prefix{Prefix && Base != 10u};
	static constexpr bool skip_zero{SkipZero};
	static constexpr bool allow_plus{AllowPlus};
	static constexpr bool modern_octal{ModernOctal};

	auto operator()(auto &value) const noexcept
	{
		return ::fast_io::mnp::base_get<Base, NoSkipWhitespace, SkipZero, Prefix,
										ModernOctal, AllowPlus>(value);
	}
};

template <typename U>
::std::string digits_for(U value, unsigned base, bool uppercase = false)
{
	auto const alphabet{uppercase ? upper_digits : lower_digits};
	::std::string digits;
	do
	{
		digits.push_back(alphabet[static_cast<::std::size_t>(value % base)]);
		value = static_cast<U>(value / base);
	} while (value != 0u);
	::std::reverse(digits.begin(), digits.end());
	return digits;
}

// Increment the spelling so the first value above a destination's maximum
// can be constructed even when its magnitude has no wider native type.
::std::string next_magnitude(::std::string digits, unsigned base)
{
	for (auto digit{digits.rbegin()}; digit != digits.rend(); ++digit)
	{
		auto const next{lower_digits.find(*digit) + 1u};
		if (next != base)
		{
			*digit = lower_digits[next];
			return digits;
		}
		*digit = '0';
	}
	digits.insert(digits.begin(), '1');
	return digits;
}

::std::string radix_prefix(unsigned base, bool uppercase = false, bool modern_octal = false)
{
	switch (base)
	{
	case 2u:
		return uppercase ? "0B" : "0b";
	case 3u:
		return uppercase ? "0T" : "0t";
	case 8u:
		return modern_octal ? (uppercase ? "0O" : "0o") : "0";
	case 10u:
		return {};
	case 16u:
		return uppercase ? "0X" : "0x";
	default:
		return "0[" + digits_for(base, 10u) + ']';
	}
}

template <typename T>
struct expected_scan
{
	::std::string_view text;
	parse_code code;
	::std::size_t consumed;
	T value{sentinel<T>};
};

template <typename T>
bool check_result(expected_scan<T> expected, unsigned base, char const *path,
				  ::std::size_t split, parse_code code, ::std::size_t consumed, T value)
{
	if (code == expected.code && consumed == expected.consumed && value == expected.value)
	{
		return true;
	}
	using U = ::fast_io::details::my_make_unsigned_t<T>;
	::std::fprintf(stderr,
				   "%s base %u %c%d, chunk %zu, input '%.*s': code %u offset %zu (expected %u %zu), value %s\n",
				   path, base, ::std::numeric_limits<T>::is_signed ? 'i' : 'u', ::std::numeric_limits<U>::digits,
				   split, static_cast<int>(expected.text.size()), expected.text.data(),
				   static_cast<unsigned>(code), consumed, static_cast<unsigned>(expected.code),
				   expected.consumed, value == expected.value ? "matches" : "differs");
	return false;
}

template <typename T, typename Scanner>
bool check_context(expected_scan<T> expected, Scanner scanner, ::std::size_t chunk,
				   bool split_once)
{
	T value{sentinel<T>};
	auto target{scanner(value)};
	constexpr ::fast_io::io_reserve_type_t<char, decltype(target)> tag{};
	typename decltype(scan_context_type(tag))::type state{};
	auto const first{expected.text.data()};
	auto const last{first + expected.text.size()};
	for (auto current{first}; current != last;)
	{
		auto const remaining{static_cast<::std::size_t>(last - current)};
		auto const count{split_once && current != first ? remaining : (::std::min)(remaining, chunk)};
		auto const end{current + count};
		auto const result{scan_context_define(tag, state, current, end, target)};
		if (result.iter < current || end < result.iter)
		{
			::std::fprintf(stderr, "base %u context returned a cursor outside its chunk, width %zu\n",
						   Scanner::base, chunk);
			return false;
		}
		if (result.code != parse_code::partial)
		{
			return check_result(expected, Scanner::base, split_once ? "split" : "context", chunk,
								result.code, static_cast<::std::size_t>(result.iter - first), value);
		}
		if (result.iter != end || value != sentinel<T>)
		{
			::std::fprintf(stderr, "base %u context failed to consume a partial chunk or published prematurely\n",
						   Scanner::base);
			return false;
		}
		if (split_once)
		{
			auto const empty{scan_context_define(tag, state, end, end, target)};
			if (empty.code != parse_code::partial || empty.iter != end || value != sentinel<T>)
			{
				::std::fprintf(stderr, "base %u changed its result on an empty chunk at offset %zu\n",
							   Scanner::base, static_cast<::std::size_t>(end - first));
				return false;
			}
		}
		current = end;
	}
	auto const code{scan_context_eof_define(tag, state, target)};
	return check_result(expected, Scanner::base, "EOF", chunk, code, expected.text.size(), value);
}

template <typename T, typename Scanner>
bool check_case(Scanner scanner, expected_scan<T> expected)
{
	T value{sentinel<T>};
	auto target{scanner(value)};
	constexpr ::fast_io::io_reserve_type_t<char, decltype(target)> tag{};
	auto const first{expected.text.data()};
	auto const result{scan_contiguous_define(tag, first, first + expected.text.size(), target)};
	if (!check_result(expected, Scanner::base, "contiguous", 0u, result.code,
					  static_cast<::std::size_t>(result.iter - first), value))
	{
		return false;
	}
	for (auto chunk : chunk_sizes)
	{
		if (!check_context(expected, scanner, chunk, false))
		{
			return false;
		}
	}
	for (::std::size_t split{1u}; split < expected.text.size(); ++split)
	{
		if (!check_context(expected, scanner, split, true))
		{
			return false;
		}
	}
	return true;
}

template <typename T, typename Scanner>
bool check_field(Scanner scanner, ::std::string text, T value, parse_code code = parse_code::ok,
				 char delimiter = '!')
{
	auto const field_size{text.size()};
	if (!check_case(scanner, expected_scan<T>{text, code, field_size, value}))
	{
		return false;
	}
	text.push_back(delimiter);
	text += "17";
	return check_case(scanner, expected_scan<T>{text, code, field_size, value});
}

template <typename T, typename Scanner>
bool check_limits(Scanner scanner, ::std::string const &prefix)
{
	using U = ::fast_io::details::my_make_unsigned_t<T>;
	constexpr auto maximum{(::std::numeric_limits<T>::max)()};
	constexpr auto base{Scanner::base};
	auto const max_digits{digits_for(static_cast<U>(maximum), base)};
	if (!check_field(scanner, prefix + '0', T{}, parse_code::ok, '\0') ||
		!check_field(scanner, prefix + digits_for(static_cast<U>(maximum - 1), base, true),
					 static_cast<T>(maximum - 1), parse_code::ok, ',') ||
		!check_field(scanner, ::std::string{whitespace} + prefix + max_digits, maximum, parse_code::ok, '\t') ||
		!check_field(scanner, prefix + next_magnitude(max_digits, base), sentinel<T>, parse_code::overflow) ||
		!check_field(scanner, prefix + ::std::string(145u, '1'), sentinel<T>, parse_code::overflow, '/'))
	{
		return false;
	}
	if constexpr (::std::numeric_limits<T>::is_signed)
	{
		constexpr auto minimum{(::std::numeric_limits<T>::min)()};
		constexpr auto magnitude{static_cast<U>(U{} - static_cast<U>(minimum))};
		auto const min_digits{digits_for(magnitude, base)};
		return check_field(scanner, '-' + prefix + '0', T{}) &&
			   check_field(scanner, '-' + prefix + '1', static_cast<T>(-1)) &&
			   check_field(scanner, '-' + prefix + digits_for(static_cast<U>(magnitude - 1u), base),
						   static_cast<T>(minimum + 1)) &&
			   check_field(scanner, ::std::string{whitespace} + '-' + prefix + min_digits, minimum) &&
			   check_field(scanner, '-' + prefix + next_magnitude(min_digits, base), sentinel<T>,
						   parse_code::overflow);
	}
	return check_case(scanner, expected_scan<T>{"-1!", parse_code::invalid, 0u});
}

template <typename T, ::std::size_t... Index>
bool check_width(::std::index_sequence<Index...>)
{
	return (check_limits<T>(radix_scan<static_cast<unsigned>(Index + 2u)>{}, {}) && ...) &&
		   check_limits<T>(radix_scan<2u, true>{}, "0b") &&
		   check_limits<T>(radix_scan<3u, true>{}, "0t") &&
		   check_limits<T>(radix_scan<7u, true>{}, "0[7]") &&
		   check_limits<T>(radix_scan<8u, true>{}, "0") &&
		   check_limits<T>(radix_scan<8u, true, false, false, false, true>{}, "0o") &&
		   check_limits<T>(radix_scan<12u, true>{}, "0[12]") &&
		   check_limits<T>(radix_scan<16u, true>{}, "0x") &&
		   check_limits<T>(radix_scan<36u, true>{}, "0[36]");
}

template <unsigned Base>
bool check_prefix()
{
	if constexpr (Base == 10u)
	{
		return check_field(radix_scan<10u, true>{}, "123", 123);
	}
	else
	{
		auto const prefix{radix_prefix(Base)};
		auto const scanner{radix_scan<Base, true>{}};
		auto const modern{radix_prefix(Base, true, Base == 8u)};
		auto const case_scanner{radix_scan<Base, true, false, true, false, Base == 8u>{}};
		if (!check_field(scanner, '-' + prefix + "11", -static_cast<int>(Base + 1u)) ||
			!check_field(case_scanner, '+' + modern + "11", Base + 1u) ||
			!check_case(scanner, expected_scan<int>{"1!", parse_code::invalid, 0u}) ||
			!check_case(scanner, expected_scan<int>{prefix, parse_code::invalid, prefix.size()}) ||
			!check_case(scanner, expected_scan<int>{prefix + '!', parse_code::invalid, prefix.size()}) ||
			!check_case(scanner, expected_scan<int>{'-' + prefix + '!', parse_code::invalid, prefix.size() + 1u}) ||
			!check_case(scanner, expected_scan<unsigned>{prefix + '!', parse_code::invalid, prefix.size()}) ||
			!check_case(scanner, expected_scan<int>{prefix + "01!", parse_code::invalid, prefix.size() + 1u}) ||
			!check_case(scanner, expected_scan<int>{'+' + prefix + "1!", parse_code::invalid, 0u}) ||
			!check_field(radix_scan<Base, true, true>{}, prefix + "0001", 1) ||
			!check_field(radix_scan<Base, true, true>{}, prefix + "000", 0))
		{
			return false;
		}
		for (::std::size_t size{1u}; size < prefix.size(); ++size)
		{
			auto const incomplete{::std::string_view{prefix}.substr(0u, size)};
			if (!check_case(scanner, expected_scan<int>{incomplete, parse_code::invalid, size}) ||
				!check_case(scanner, expected_scan<int>{::std::string{incomplete} + '!', parse_code::invalid, size}))
			{
				return false;
			}
		}
		return true;
	}
}

template <::std::size_t... Index>
bool check_prefixes(::std::index_sequence<Index...>)
{
	return (check_prefix<static_cast<unsigned>(Index + 2u)>() && ...);
}

bool check_grammar()
{
	using decimal = radix_scan<10u>;
	using decimal_skip_zero = radix_scan<10u, false, true>;
	using decimal_noskip = radix_scan<10u, false, false, true, true>;
	return check_case(decimal{}, expected_scan<int>{"", parse_code::end_of_file, 0u}) &&
		   check_case(decimal{}, expected_scan<int>{whitespace, parse_code::end_of_file, whitespace.size()}) &&
		   check_case(decimal{}, expected_scan<int>{"-", parse_code::invalid, 1u}) &&
		   check_case(decimal{}, expected_scan<int>{"- 7", parse_code::invalid, 1u}) &&
		   check_case(decimal{}, expected_scan<int>{"+7", parse_code::invalid, 0u}) &&
		   check_case(decimal{}, expected_scan<int>{"01", parse_code::invalid, 1u}) &&
		   check_case(decimal{}, expected_scan<unsigned>{"01", parse_code::invalid, 1u}) &&
		   check_case(decimal_noskip{}, expected_scan<int>{" 7", parse_code::invalid, 0u}) &&
		   check_case(decimal_noskip{}, expected_scan<int>{"+", parse_code::invalid, 1u}) &&
		   check_case(decimal_noskip{}, expected_scan<unsigned>{"+!", parse_code::invalid, 1u}) &&
		   check_field(decimal_noskip{}, "+7", 7) &&
		   check_field(decimal_noskip{}, "+7", 7u) &&
		   check_field(decimal_skip_zero{}, "-0007", -7) &&
		   check_field(decimal_skip_zero{}, "0007", 7u) &&
		   check_field(decimal_skip_zero{}, "-000", 0) &&
		   check_field(decimal_skip_zero{}, "000", 0u) &&
		   check_field(decimal_skip_zero{}, ::std::string(145u, '0') + '7', 7u) &&
		   check_case(radix_scan<2u>{}, expected_scan<int>{"1012", parse_code::ok, 3u, 5}) &&
		   check_case(radix_scan<8u>{}, expected_scan<int>{"178", parse_code::ok, 2u, 15}) &&
		   check_case(radix_scan<16u>{}, expected_scan<int>{"aFz", parse_code::ok, 2u, 175}) &&
		   check_field(radix_scan<36u>{}, "zZ", 1295);
}

bool check_vector_whitespace()
{
	// A long run of newlines reaches the SIMD whitespace classifier. Its
	// sign-biased interval check has to subtract modulo the lane width.
	::std::string text(193u, '\n');
	text += "7!";
	return check_case(radix_scan<10u>{}, expected_scan<int>{text, parse_code::ok, text.size() - 1u, 7});
}

bool check_zero_run()
{
	// On a big-endian word, the '1' followed by zeroes must end the
	// leading-zero run even though the lower bytes can generate a borrow.
	auto const text{"0b01000000000000000"};
	return check_case(radix_scan<2u, true, true>{}, expected_scan<unsigned>{text, parse_code::ok, 19u, 32768u});
}

struct reader_state
{
	::std::string_view remaining;
	::std::size_t chunk;
	::std::size_t refills{};
	::std::span<::std::size_t const> chunk_ends{};
	::std::size_t position{};
};

struct reader
{
	using input_char_type = char;
	reader_state *state;
};

reader input_stream_ref_define(reader &source) noexcept
{
	return source;
}

char *read_some_underflow_define(reader source, char *first, char *last) noexcept
{
	auto &state{*source.state};
	++state.refills;
	auto const chunk{state.chunk_ends.empty() ? state.chunk : state.chunk_ends.front() - state.position};
	auto const count{(::std::min)({static_cast<::std::size_t>(last - first), chunk, state.remaining.size()})};
	if (count == 0u)
	{
		return first;
	}
	auto const end{::std::copy_n(state.remaining.data(), count, first)};
	state.remaining.remove_prefix(count);
	state.position += count;
	if (!state.chunk_ends.empty() && state.chunk_ends.front() == state.position)
	{
		state.chunk_ends = state.chunk_ends.subspan(1u);
	}
	return end;
}

template <typename Source>
bool public_fields(Source &input) FAST_IO_TEST_THROWS
{
	::std::int8_t binary{63};
	::std::int16_t octal{63};
	::std::uint64_t decimal{63};
	::std::uint32_t hex{63};
	unsigned ternary{63};
	int base7{63};
	unsigned address{63};
	unsigned base36{63};
	char slash{}, comma{}, semicolon{};
	::fast_io::io::scan(input, ::fast_io::mnp::bin0b_get(binary), ::fast_io::mnp::ch_get(slash),
						::fast_io::mnp::oct0o_get(octal), decimal, ::fast_io::mnp::hex0x_get(hex),
						::fast_io::mnp::ch_get(comma), ::fast_io::mnp::base_get<3u, false, false, true>(ternary),
						::fast_io::mnp::base_get<7u, false, false, true>(base7), ::fast_io::mnp::ch_get(semicolon),
						::fast_io::mnp::addrvw_get<false, true>(address), ::fast_io::mnp::base_get<36u, false, false, true>(base36));
	constexpr auto maximum{(::std::numeric_limits<::std::uint64_t>::max)()};
	if (binary != -128 || octal != -32768 || decimal != maximum || hex != 0xffffffffu ||
		ternary != 7u || base7 != -8 || address != 15u || base36 != 1295u ||
		slash != '/' || comma != ',' || semicolon != ';')
	{
		return false;
	}
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	unsigned untouched{63};
	return !::fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS {
		::fast_io::io::scan(input, untouched);
	}) && untouched == 63u;
#else
	return true;
#endif
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
bool public_error(::std::string_view text, ::std::size_t chunk, parse_code expected) FAST_IO_TEST_THROWS
{
	reader_state state{text, chunk};
	::fast_io::basic_ibuf<reader> input{reader{&state}};
	unsigned preceding{63};
	::std::uint8_t value{63};
	char delimiter{};
	bool matched{};
#if defined(__HERBCEPTIONS__)
	try
	{
		::fast_io::io::scan(input, preceding, ::fast_io::mnp::hex0x_get(value));
	}
	catch throws(::std::error error)
	{
		matched = error == static_cast<::std::parse_errc>(expected);
	}
#else
	try
	{
		::fast_io::io::scan(input, preceding, ::fast_io::mnp::hex0x_get(value));
	}
	catch (::fast_io::error const &error)
	{
		matched = error == expected;
	}
#endif
	if (!matched)
	{
		return false;
	}
	::fast_io::io::scan(input, ::fast_io::mnp::ch_get(delimiter));
	return preceding == 7u && value == 63u && delimiter == '!';
}
#endif

#if defined(__SIZEOF_INT128__)
bool check_public_128(::std::size_t chunk) FAST_IO_TEST_THROWS
{
	reader_state state{"-0x80000000000000000000000000000000,340282366920938463463374607431768211455", chunk};
	::fast_io::basic_ibuf<reader> input{reader{&state}};
	__int128_t minimum{};
	__uint128_t maximum{};
	char comma{};
	::fast_io::io::scan(input, ::fast_io::mnp::hex0x_get(minimum), ::fast_io::mnp::ch_get(comma), maximum);
	return minimum == (::std::numeric_limits<__int128_t>::min)() &&
		   maximum == (::std::numeric_limits<__uint128_t>::max)() && comma == ',' &&
		   state.refills > 1u && state.remaining.empty();
}
#endif

bool check_public_buffers() FAST_IO_TEST_THROWS
{
	constexpr ::std::string_view text{
		" \t-0B10000000/ -0O100000\r18446744073709551615\n 0XfFfFfFfF,0T21 -0[7]11;+0x000F 0[36]zZ"};
	for (auto chunk : chunk_sizes)
	{
		if (chunk <= ::scan_concept_harness::refill_storage_size)
		{
			::scan_concept_harness::bounded_refill_source source;
			source.reset(text, chunk);
			if (!public_fields(source) || source.underflows < 2u)
			{
				::std::fprintf(stderr, "public bounded refill failed, chunk %u\n", chunk);
				return false;
			}
		}
		reader_state state{text, chunk};
		::fast_io::basic_ibuf<reader> input{reader{&state}};
		if (!public_fields(input) || state.refills < 2u || !state.remaining.empty())
		{
			::std::fprintf(stderr, "public buffered scan failed, chunk %u\n", chunk);
			return false;
		}
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		if (!public_error("7 0x!2", chunk, parse_code::invalid) ||
			!public_error("7 0X100000000000000000000000!2", chunk, parse_code::overflow))
		{
			::std::fprintf(stderr, "public buffered error failed, chunk %u\n", chunk);
			return false;
		}
#endif
#if defined(__SIZEOF_INT128__)
		if (!check_public_128(chunk))
		{
			::std::fprintf(stderr, "public buffered 128-bit scan failed, chunk %u\n", chunk);
			return false;
		}
#endif
	}

	using file_traits = ::fast_io::basic_io_buffer_traits<
		::fast_io::buffer_mode::in, ::fast_io::native_global_allocator, char, void, 1u>;
	::fast_io::native_file file{::fast_io::io_temp};
	::fast_io::io::print(file, text);
	::fast_io::operations::input_stream_seek_bytes(file, 0, ::fast_io::seekdir::beg);
	::fast_io::basic_io_buffer<::fast_io::native_file, file_traits> buffered_file{::std::move(file)};
	return public_fields(buffered_file);
}

struct random_words
{
	::std::uint64_t state;

	::std::uint64_t next() noexcept
	{
		state += UINT64_C(0x9e3779b97f4a7c15);
		auto value{state};
		value = (value ^ (value >> 30u)) * UINT64_C(0xbf58476d1ce4e5b9);
		value = (value ^ (value >> 27u)) * UINT64_C(0x94d049bb133111eb);
		return value ^ (value >> 31u);
	}

	::std::size_t below(::std::size_t limit) noexcept
	{
		return static_cast<::std::size_t>(next() % limit);
	}
};

struct radix_options
{
	unsigned base;
	bool prefix;
	bool skip_zero;
	bool allow_plus;
	bool modern_octal;
};

template <typename T>
struct random_field
{
	::std::string text;
	::std::size_t consumed{};
	parse_code code{parse_code::ok};
	T value{sentinel<T>};
	char separator{};
	unsigned next_value{};
};

template <typename U>
U random_bits(random_words &random) noexcept
{
	auto value{static_cast<U>(random.next())};
	if constexpr (::std::numeric_limits<U>::digits > 64)
	{
		value |= static_cast<U>(random.next()) << 64u;
	}
	return static_cast<U>(value >> random.below(::std::numeric_limits<U>::digits));
}

// Generate the expected value before formatting. For error cases, construct
// the exact syntactic failure or a magnitude proven past the destination limit.
template <typename T>
random_field<T> make_random_field(random_words &random, radix_options options, ::std::size_t ordinal)
{
	using U = ::fast_io::details::my_make_unsigned_t<T>;
	constexpr bool is_signed{::std::numeric_limits<T>::is_signed};
	auto const base{options.base};
	random_field<T> field;
	auto &text{field.text};
	auto const spaces{random.below(9u) == 0u ? 65u + random.below(64u) : random.below(8u)};
	for (::std::size_t i{}; i != spaces; ++i)
	{
		text += whitespace[random.below(whitespace.size())];
	}
	auto const sign_position{text.size()};
	auto const negative{is_signed && random.below(2u) == 0u};
	if (negative)
	{
		text += '-';
	}
	else if (options.allow_plus && random.below(2u) == 0u)
	{
		text += '+';
	}
	auto const prefix_position{text.size()};
	auto const prefix{options.prefix ? radix_prefix(base, random.below(2u) == 0u, options.modern_octal) : ::std::string{}};
	text += prefix;
	auto const digits_position{text.size()};
	constexpr auto max_positive{static_cast<U>((::std::numeric_limits<T>::max)())};
	auto const limit{static_cast<U>(max_positive + negative)};
	U magnitude{};
	switch (random.below(8u))
	{
	case 0u:
		magnitude = 0u;
		break;
	case 1u:
		magnitude = limit;
		break;
	case 2u:
		magnitude = static_cast<U>(limit - 1u);
		break;
	default:
		// For a negative signed value the limit is a single high bit.
		// Keep ordinary samples spread over the full valid range.
		magnitude = static_cast<U>(random_bits<U>(random) & max_positive);
		break;
	}
	auto assign_value = [&] {
		if constexpr (is_signed)
		{
			if (negative)
			{
				field.value = magnitude == limit
								  ? (::std::numeric_limits<T>::min)()
								  : static_cast<T>(-static_cast<T>(magnitude));
				return;
			}
		}
		field.value = static_cast<T>(magnitude);
	};
	auto const out_of_base{base < lower_digits.size() && random.below(2u) == 0u ? lower_digits[base] : '#'};
	auto digits{digits_for(magnitude, base)};
	for (auto &digit : digits)
	{
		if (random.below(2u) == 0u)
		{
			digit = upper_digits[lower_digits.find(digit)];
		}
	}
	switch (ordinal % 14u)
	{
	case 0u:
	case 1u:
	case 2u:
	case 3u:
		if (options.skip_zero)
		{
			text.append(random.below(8u), '0');
		}
		text += digits;
		assign_value();
		break;
	case 4u:
		// An out-of-radix character after valid digits terminates the field.
		// More digits after that character must stay available to the caller.
		text += digits;
		assign_value();
		field.consumed = text.size();
		field.separator = out_of_base;
		field.next_value = 10u + static_cast<unsigned>(random.below(90u));
		text += field.separator;
		text += digits_for(field.next_value, 10u);
		return field;
	case 5u:
		field.code = parse_code::invalid;
		field.consumed = digits_position;
		text += out_of_base;
		text += digits;
		return field;
	case 6u:
		if (!prefix.empty())
		{
			auto const wrong{prefix_position + random.below(prefix.size())};
			text[wrong] = '#';
			text += digits;
			field.code = parse_code::invalid;
			field.consumed = wrong;
			return field;
		}
		text += '#';
		text += digits;
		field.code = parse_code::invalid;
		field.consumed = digits_position;
		return field;
	case 7u:
		// Truncate at any position in an admitted sign or required prefix.
		text.resize(sign_position + random.below(digits_position - sign_position + 1u));
		field.code = text.size() == sign_position ? parse_code::end_of_file : parse_code::invalid;
		field.consumed = text.size();
		return field;
	case 8u:
		text.resize(sign_position);
		if (!options.allow_plus)
		{
			text += '+';
		}
		else if (!is_signed)
		{
			text += '-';
		}
		else
		{
			text += '+';
			++field.consumed;
			text += '-';
		}
		text += prefix;
		text += digits;
		field.code = parse_code::invalid;
		field.consumed += sign_position;
		return field;
	case 9u:
		text.append(1u + random.below(130u), '0');
		text += digits;
		if (!options.skip_zero)
		{
			field.code = parse_code::invalid;
			field.consumed = digits_position + 1u;
			return field;
		}
		assign_value();
		break;
	case 10u:
		text += next_magnitude(digits_for(limit, base), base);
		field.code = parse_code::overflow;
		break;
	case 11u:
		text += digits_for(limit, base);
		for (auto count{66u + random.below(96u)}; count != 0u; --count)
		{
			auto const alphabet{random.below(2u) == 0u ? upper_digits : lower_digits};
			text += alphabet[random.below(base)];
		}
		field.code = parse_code::overflow;
		break;
	case 12u:
		text.resize(sign_position);
		field.code = parse_code::end_of_file;
		field.consumed = text.size();
		return field;
	case 13u:
		text += '0';
		field.value = 0;
		break;
	}
	field.consumed = text.size();
	if (random.below(2u) == 0u)
	{
		constexpr ::std::string_view separators{"!,/;:"};
		field.separator = separators[random.below(separators.size())];
		field.next_value = 10u + static_cast<unsigned>(random.below(90u));
		text += field.separator;
		text += digits_for(field.next_value, 10u);
	}
	return field;
}

void random_partition(::std::vector<::std::size_t> &ends, ::std::size_t size, random_words &random)
{
	ends.clear();
	// All candidate offsets have independent draws. Randomly select a density
	// from sparse cuts to nearly byte-at-a-time reads for each input.
	constexpr ::std::array probabilities{8u, 32u, 96u, 224u};
	auto const probability{probabilities[random.below(probabilities.size())]};
	for (::std::size_t offset{1u}; offset < size; ++offset)
	{
		if (random.below(256u) < probability)
		{
			ends.push_back(offset);
		}
	}
	if (ends.empty() && size > 1u)
	{
		ends.push_back(1u + random.below(size - 1u));
	}
	if (size != 0u)
	{
		ends.push_back(size);
	}
}

template <typename T, typename Scanner>
bool random_context(expected_scan<T> expected, Scanner scanner, ::std::span<::std::size_t const> ends)
{
	auto const initial{expected.code == parse_code::ok && expected.value == sentinel<T> ? T{72} : sentinel<T>};
	auto value{initial};
	auto target{scanner(value)};
	constexpr ::fast_io::io_reserve_type_t<char, decltype(target)> tag{};
	typename decltype(scan_context_type(tag))::type state{};
	auto const first{expected.text.data()};
	auto current{first};
	for (auto offset : ends)
	{
		auto const last{first + offset};
		auto const result{scan_context_define(tag, state, current, last, target)};
		if (result.iter < current || last < result.iter)
		{
			::std::fputs("integer context returned a cursor outside its chunk\n", stderr);
			return false;
		}
		if (result.code != parse_code::partial)
		{
			return check_result(expected, Scanner::base, "random context", offset, result.code,
								static_cast<::std::size_t>(result.iter - first), value);
		}
		if (result.iter != last || value != initial)
		{
			::std::fputs("integer context changed the destination or left bytes unread on partial\n", stderr);
			return false;
		}
		current = last;
	}
	auto const code{scan_context_eof_define(tag, state, target)};
	return check_result(expected, Scanner::base, "random EOF", expected.text.size(), code, expected.text.size(), value);
}

template <typename Source, typename Operand>
parse_code public_random_scan(Source &input, Operand field, bool marked) FAST_IO_TEST_THROWS
{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try
	{
#endif
		if (marked)
		{
			auto operation{::fast_io::io::scan(::fast_io::async::async(input), field)};
			operation.get();
		}
		else
		{
			::fast_io::io::scan(input, field);
		}
		return parse_code::ok;
#if defined(__HERBCEPTIONS__)
	}
	catch throws(::std::error error)
	{
		for (auto code : {parse_code::end_of_file, parse_code::invalid, parse_code::overflow})
		{
			if (error == static_cast<::std::parse_errc>(code))
			{
				return code;
			}
		}
		::std::fputs("unexpected scan error domain\n", stderr);
		::std::abort();
	}
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
}
catch (::fast_io::error const &error)
{
	for (auto code : {parse_code::end_of_file, parse_code::invalid, parse_code::overflow})
	{
		if (error == code)
		{
			return code;
		}
	}
	::std::fputs("unexpected public scan error domain\n", stderr);
	::std::abort();
}
#endif
}

template <typename T, typename Scanner>
bool check_public_random(random_field<T> const &field, Scanner scanner,
						 ::std::span<::std::size_t const> ends, bool marked) FAST_IO_TEST_THROWS
{
	reader_state state{field.text, 1u, 0u, ends};
	::fast_io::basic_ibuf<reader> input{reader{&state}};
	T value{sentinel<T>};
	auto const code{public_random_scan(input, scanner(value), marked)};
	auto const ref{::fast_io::operations::input_stream_ref(input)};
	auto const current{ibuffer_curr(ref)};
	auto const end{ibuffer_end(ref)};
	auto const unread{current == end ? 0u : static_cast<::std::size_t>(end - current)};
	auto const consumed{state.position - unread};
	if (!check_result(expected_scan<T>{field.text, field.code, field.consumed, field.value}, Scanner::base,
					  marked ? "random async" : "random public", ends.size(), code, consumed, value))
	{
		return false;
	}
	if (field.separator != 0)
	{
		char separator{};
		unsigned next{};
		auto const separator_result{public_random_scan(input, ::fast_io::mnp::ch_get(separator), marked)};
		auto const next_result{public_random_scan(input, ::fast_io::scan_alias_define(::fast_io::io_alias, next), marked)};
		if (separator_result != parse_code::ok || next_result != parse_code::ok ||
			separator != field.separator || next != field.next_value)
		{
			::std::fputs("random public scan failed to recover the separator and following field\n", stderr);
			return false;
		}
	}
	return true;
}

struct random_counts
{
	::std::size_t valid{};
	::std::size_t invalid{};
	::std::size_t overflow{};
	::std::size_t eof{};
	::std::size_t past_64{};
	::std::size_t fragmented{};
	::std::size_t public_scans{};
	::std::size_t async_scans{};
};

template <typename T, typename Scanner>
bool random_cases(Scanner scanner, ::std::size_t count, ::std::uint64_t seed,
				  random_counts &counts) FAST_IO_TEST_THROWS
{
	using U = ::fast_io::details::my_make_unsigned_t<T>;
	constexpr auto width{::std::numeric_limits<U>::digits};
	constexpr bool is_signed{::std::numeric_limits<T>::is_signed};
	constexpr radix_options grammar{Scanner::base, Scanner::prefix, Scanner::skip_zero,
									Scanner::allow_plus, Scanner::modern_octal};
	constexpr unsigned flags{grammar.prefix | (grammar.skip_zero << 1u) |
							 (grammar.allow_plus << 2u) | (grammar.modern_octal << 3u)};
	constexpr auto domain{static_cast<::std::uint64_t>(((width * 2u + is_signed) * 37u + grammar.base) * 16u + flags) << 32u};
	::std::vector<::std::size_t> ends;
	for (::std::size_t ordinal{}; ordinal != count; ++ordinal)
	{
		auto const key{seed ^ domain ^ static_cast<::std::uint64_t>(ordinal)};
		random_words tokens{key}, partitions{key ^ UINT64_C(0x243f6a8885a308d3)};
		auto const field{make_random_field<T>(tokens, grammar, ordinal)};
		random_partition(ends, field.text.size(), partitions);
		counts.valid += field.code == parse_code::ok;
		counts.invalid += field.code == parse_code::invalid;
		counts.overflow += field.code == parse_code::overflow;
		counts.eof += field.code == parse_code::end_of_file;
		counts.past_64 += ends.size() >= 2u && ends[ends.size() - 2u] > 64u;
		counts.fragmented += ends.size() >= 2u;
		auto const ok{random_context(expected_scan<T>{field.text, field.code, field.consumed, field.value}, scanner, ends)};

		// Cover public dispatch with a representative width/radix subset,
		// including different prefix families, without instantiating hundreds
		// of identical buffered coroutine runners.
		auto matched{ok};
		if constexpr ((width == 8 || width == 32 || width >= 64) &&
					  (grammar.base == 2u || grammar.base == 3u || grammar.base == 8u ||
					   grammar.base == 10u || grammar.base == 16u || grammar.base == 36u))
		{
			bool const can_scan_public{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
				true
#else
				field.code == parse_code::ok
#endif
			};
			if (ok && can_scan_public && (ordinal < 28u || ordinal % 113u == 0u))
			{
				++counts.public_scans;
				matched = check_public_random(field, scanner, ends, false);
				if (matched && (ordinal < 14u || ordinal % 3u == 0u))
				{
					++counts.async_scans;
					matched = check_public_random(field, scanner, ends, true);
				}
			}
		}
		if (!matched)
		{
			::std::fprintf(stderr, "seed %llu, case %zu, base %u, %c%d, flags %u, cuts",
						   static_cast<unsigned long long>(seed), ordinal, grammar.base, is_signed ? 'i' : 'u', width, flags);
			for (auto offset : ends)
			{
				::std::fprintf(stderr, " %zu", offset);
			}
			::std::fputs("\ninput bytes", stderr);
			for (auto byte : field.text)
			{
				::std::fprintf(stderr, " %02x", static_cast<unsigned>(static_cast<unsigned char>(byte)));
			}
			::std::fputc('\n', stderr);
			return false;
		}
	}
	return true;
}

template <typename T, ::std::size_t... Index>
bool random_width(::std::index_sequence<Index...>, ::std::size_t count,
				  ::std::uint64_t seed, random_counts &counts) FAST_IO_TEST_THROWS
{
	auto const prefixed_count{count / 8u};
	return (random_cases<T>(radix_scan<static_cast<unsigned>(Index + 2u)>{}, count, seed, counts) && ...) &&
		   random_cases<T>(radix_scan<2u, true>{}, prefixed_count, seed, counts) &&
		   random_cases<T>(radix_scan<3u, true>{}, prefixed_count, seed, counts) &&
		   random_cases<T>(radix_scan<7u, true>{}, prefixed_count, seed, counts) &&
		   random_cases<T>(radix_scan<8u, true>{}, prefixed_count, seed, counts) &&
		   random_cases<T>(radix_scan<8u, true, false, false, false, true>{}, prefixed_count, seed, counts) &&
		   random_cases<T>(radix_scan<12u, true>{}, prefixed_count, seed, counts) &&
		   random_cases<T>(radix_scan<16u, true>{}, prefixed_count, seed, counts) &&
		   random_cases<T>(radix_scan<36u, true>{}, prefixed_count, seed, counts);
}

template <::std::size_t... Index>
bool random_prefixes(::std::index_sequence<Index...>, ::std::size_t count,
					 ::std::uint64_t seed, random_counts &counts) FAST_IO_TEST_THROWS
{
	return (random_cases<int>(radix_scan<static_cast<unsigned>(Index + 2u), true, true, true,
										 false, Index + 2u == 8u>{},
							  count, seed, counts) &&
			...);
}

bool check_random(bool full, ::std::uint64_t seed) FAST_IO_TEST_THROWS
{
	constexpr ::std::make_index_sequence<35u> bases{};
	// The full run supplies more than a million valid numeric fields even
	// without a native 128-bit destination.
	auto const count{full ? 8192u : 128u};
	random_counts counts;
	if (!(random_width<::std::int8_t>(bases, count, seed, counts) &&
		  random_width<::std::uint8_t>(bases, count, seed, counts) &&
		  random_width<::std::int16_t>(bases, count, seed, counts) &&
		  random_width<::std::uint16_t>(bases, count, seed, counts) &&
		  random_width<::std::int32_t>(bases, count, seed, counts) &&
		  random_width<::std::uint32_t>(bases, count, seed, counts) &&
		  random_width<::std::int64_t>(bases, count, seed, counts) &&
		  random_width<::std::uint64_t>(bases, count, seed, counts) &&
#if defined(__SIZEOF_INT128__)
		  random_width<__int128_t>(bases, count, seed, counts) &&
		  random_width<__uint128_t>(bases, count, seed, counts) &&
#endif
		  random_prefixes(bases, count / 8u, seed, counts)))
	{
		return false;
	}
	::std::printf("seed=%llu cases=%zu valid=%zu invalid=%zu overflow=%zu eof=%zu fragmented=%zu cuts-past-64=%zu public=%zu async=%zu\n",
				  static_cast<unsigned long long>(seed), counts.valid + counts.invalid + counts.overflow + counts.eof,
				  counts.valid, counts.invalid, counts.overflow, counts.eof, counts.fragmented,
				  counts.past_64, counts.public_scans, counts.async_scans);
	return true;
}

bool check() FAST_IO_TEST_THROWS
{
	constexpr ::std::make_index_sequence<35u> bases{};
	return check_grammar() && check_vector_whitespace() && check_zero_run() && check_prefixes(bases) && check_public_buffers() &&
		   check_width<::std::int8_t>(bases) && check_width<::std::uint8_t>(bases) &&
		   check_width<::std::int16_t>(bases) && check_width<::std::uint16_t>(bases) &&
		   check_width<::std::int32_t>(bases) && check_width<::std::uint32_t>(bases) &&
		   check_width<::std::int64_t>(bases) && check_width<::std::uint64_t>(bases)
#if defined(__SIZEOF_INT128__)
		   && check_width<__int128_t>(bases) && check_width<__uint128_t>(bases)
#endif
		;
}

} // namespace

int main(int argc, char **argv)
{
	bool full{};
	auto seed{UINT64_C(20261125)};
	if (argc != 1)
	{
		::std::string_view const mode{argv[1]};
		if (mode != "--full" || argc > 3)
		{
			::std::fputs("usage: fragmented_scan [--full [seed]]\n", stderr);
			return 2;
		}
		full = true;
		if (argc == 3)
		{
			::std::string_view const argument{argv[2]};
			auto const parsed{::std::from_chars(argument.data(), argument.data() + argument.size(), seed)};
			if (parsed.ec != ::std::errc{} || parsed.ptr != argument.data() + argument.size())
			{
				::std::fputs("invalid unsigned decimal seed\n", stderr);
				return 2;
			}
		}
	}
#if defined(__HERBCEPTIONS__)
	try
	{
		return !(check() && check_random(full, seed));
	}
	catch throws(::std::error)
	{
		return 1;
	}
#else
	return !(check() && check_random(full, seed));
#endif
}
