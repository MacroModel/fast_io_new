#include <cstddef>
#include <cstdint>
#include <array>
#include <charconv>
#include <cstdlib>
#include <random>

#include <fast_io.h>
#include "../scan_outcome.h"

namespace
{

inline constexpr ::std::int64_t signed_sentinel{INT64_C(0x1122334455667788)};
inline constexpr ::std::uint64_t unsigned_sentinel{UINT64_C(0x1122334455667788)};

template <bool noskipws = false, ::std::size_t n>
constexpr bool check_signed(
	char const (&text)[n], ::fast_io::parse_code expected_code,
	::std::size_t expected_offset, ::std::int64_t expected_value)
{
	::std::int64_t destination{signed_sentinel};
	auto proxy{::fast_io::manipulators::dec_get<noskipws, false>(destination)};
	auto const result{::fast_io::scan_contiguous_define(
		::fast_io::io_reserve_type<char, decltype(proxy)>, text, text + n - 1u,
		proxy)};
	return result.code == expected_code &&
		   static_cast<::std::size_t>(result.iter - text) == expected_offset &&
		   destination == expected_value;
}

template <bool noskipws = false, ::std::size_t n>
constexpr bool check_unsigned(
	char const (&text)[n], ::fast_io::parse_code expected_code,
	::std::size_t expected_offset, ::std::uint64_t expected_value)
{
	::std::uint64_t destination{unsigned_sentinel};
	auto proxy{::fast_io::manipulators::dec_get<noskipws, false>(destination)};
	auto const result{::fast_io::scan_contiguous_define(
		::fast_io::io_reserve_type<char, decltype(proxy)>, text, text + n - 1u,
		proxy)};
	return result.code == expected_code &&
		   static_cast<::std::size_t>(result.iter - text) == expected_offset &&
		   destination == expected_value;
}

static_assert(check_signed("-", ::fast_io::parse_code::invalid, 1u,
						   signed_sentinel));
static_assert(check_signed("  -", ::fast_io::parse_code::invalid, 3u,
						   signed_sentinel));
static_assert(check_signed<true>("  -", ::fast_io::parse_code::invalid, 0u,
								 signed_sentinel));
static_assert(check_signed("+1", ::fast_io::parse_code::invalid, 0u,
						   signed_sentinel));
static_assert(check_signed("01", ::fast_io::parse_code::invalid, 1u,
						   signed_sentinel));
static_assert(check_signed("9223372036854775807x", ::fast_io::parse_code::ok,
						   19u, INT64_MAX));
static_assert(check_signed("9223372036854775808x",
						   ::fast_io::parse_code::overflow, 19u,
						   signed_sentinel));
static_assert(check_signed("-9223372036854775808x", ::fast_io::parse_code::ok,
						   20u, INT64_MIN));
static_assert(check_signed("-9223372036854775809x",
						   ::fast_io::parse_code::overflow, 20u,
						   signed_sentinel));
static_assert(check_signed("-18446744073709551615000x",
						   ::fast_io::parse_code::overflow, 24u,
						   signed_sentinel));

static_assert(check_unsigned("9999999999999999999x",
							 ::fast_io::parse_code::ok, 19u,
							 UINT64_C(9999999999999999999)));
static_assert(check_unsigned("18446744073709551615x",
							 ::fast_io::parse_code::ok, 20u, UINT64_MAX));
static_assert(check_unsigned("18446744073709551616x",
							 ::fast_io::parse_code::overflow, 20u,
							 unsigned_sentinel));
static_assert(check_unsigned("18446744073709551616000x",
								 ::fast_io::parse_code::overflow, 23u,
								 unsigned_sentinel));

template <::std::size_t n>
constexpr bool check_public_unsigned(
	char const (&text)[n], ::std::uint64_t expected_value,
	::std::size_t expected_offset)
{
	::fast_io::ibuffer_view input{text, text + n - 1u};
	::std::uint64_t destination{unsigned_sentinel};
	if (!::fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS { ::fast_io::io::scan(input, destination); }))
	{
		return false;
	}
	return destination == expected_value &&
		   static_cast<::std::size_t>(input.curr_ptr - text) == expected_offset;
}

static_assert(check_public_unsigned("7 ", 7u, 1u));
static_assert(check_public_unsigned("18446744073709551615 ", UINT64_MAX, 20u));

/** @brief Checks a compile-visible extent against the standard parser and the public decimal grammar. */
template <::std::size_t N, typename T>
void check_short_decimal(::std::array<char, N> const &text)
{
	T const sentinel{73};
	T actual{sentinel}, expected{sentinel};
	auto source{text.data()};
	auto last{source + N};
	auto proxy{::fast_io::manipulators::dec_get(actual)};
	auto parsed{::fast_io::scan_contiguous_define(::fast_io::io_reserve_type<char, decltype(proxy)>, source, last, proxy)};
	while (source != last && (*source == ' ' || (*source >= '\t' && *source <= '\r')))
	{
		++source;
	}
	auto position{source};
	using enum ::fast_io::parse_code;
	auto code{end_of_file};
	if (source != last)
	{
		if (*source == '0' && source + 1 != last && source[1] >= '0' && source[1] <= '9')
		{
			// The library's default grammar rejects a redundant leading zero.
			position = source + 1;
			code = invalid;
		}
		else
		{
			auto standard{::std::from_chars(source, last, expected)};
			position = standard.ptr;
			code = standard.ec == ::std::errc{} ? ok :
				   standard.ec == ::std::errc::result_out_of_range ? overflow : invalid;
		}
	}
	if (parsed.code != code || parsed.iter != position || expected != actual)
	{
		::std::abort();
	}
}

/** @brief Generates valid fields and mutations at each byte, including malformed and partial tokens. */
template <::std::size_t N, typename T>
void random_short_decimals(::std::mt19937 &generator)
{
	for (unsigned i{}; i != 1000000u; ++i)
	{
		::std::array<char, N> text;
		for (auto &ch : text)
		{
			ch = static_cast<char>('0' + generator() % 10u);
		}
		check_short_decimal<N, T>(text);
		text[generator() % N] = static_cast<char>(generator() & 255u);
		check_short_decimal<N, T>(text);
	}
}

} // namespace

int main()
{
	::std::mt19937 generator{0x462ed8c9u};
	random_short_decimals<4, unsigned short>(generator);
	random_short_decimals<6, unsigned>(generator);
	random_short_decimals<8, unsigned>(generator);
	check_short_decimal<6, unsigned>({'\t', ' ', '\v', '\f', '\r', '\n'});
	check_short_decimal<6, unsigned>({'1', '2', '\0', '3', '4', '5'});
}
