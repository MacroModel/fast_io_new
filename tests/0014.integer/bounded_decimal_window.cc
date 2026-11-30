#include <algorithm>
#include <array>
#include <cstdint>
#include <limits>
#include <string_view>

#include "../scan_outcome.h"

namespace
{

using ::fast_io::details::io_buffer::scan_bounded_decimal;
using ::fast_io::parse_code;

/// @brief Checks the resident value and delimiter against the ordinary scanner.
template <typename T>
constexpr bool commits(::std::string_view field, char delimiter, T expected) noexcept
{
	::std::array<char, 96> storage;
	storage.fill('8');
	auto const first{storage.data()};
	auto const end{::std::copy(field.begin(), field.end(), first)};
	*end = delimiter;
	T actual{71};
	T ordinary{71};
	auto const limit{first + storage.size()};
	auto const result{::fast_io::parse_by_scan(first, limit, ordinary)};
	return scan_bounded_decimal(first, limit, actual) == end && actual == expected &&
		   result.iter == end && result.code == parse_code::ok && ordinary == expected;
}

/// @brief Checks that a declined resident scan preserves the destination.
template <typename T>
constexpr bool declines(::std::string_view field, parse_code expected) noexcept
{
	T target{71};
	T ordinary{};
	auto const first{field.data()};
	auto const last{first + field.size()};
	return scan_bounded_decimal(first, last, target) == nullptr && target == 71 &&
		   ::fast_io::parse_by_scan(first, last, ordinary).code == expected;
}

/// @brief Exercises narrow integer limits and leading-zero rejection.
constexpr bool narrow_boundaries() noexcept
{
	return commits<::std::int8_t>("-128", '!', -128) &&
		   commits<::std::uint8_t>("\v255", ',', 255) &&
		   commits<::std::int16_t>("\n-32768", ':', -32768) &&
		   commits<::std::uint16_t>("65535", '\0', 65535) &&
		   declines<::std::int8_t>("-129          ", parse_code::overflow) &&
		   declines<::std::uint8_t>("256          ", parse_code::overflow) &&
		   declines<::std::int16_t>("-032768          ", parse_code::invalid) &&
		   declines<::std::uint16_t>("65535", parse_code::ok);
}

/** @brief Checks the first digit run, including a sign and delimiters next to later digits. */
template <typename T>
constexpr bool signed_word_boundaries() noexcept
{
	if constexpr (::fast_io::details::io_buffer::bounded_decimal_target<T>)
	{
		return commits<T>("\v\r\n\t-2147483648", '/', (::std::numeric_limits<T>::min)()) &&
			   commits<T>("  5", '!', 5) && commits<T>("\t-12", ',', -12) &&
			   commits<T>(" -123", static_cast<char>(0xff), -123) &&
			   commits<T>("2147483647", '\0', (::std::numeric_limits<T>::max)()) &&
			   declines<T>("2147483648!111111111", parse_code::overflow) &&
			   declines<T>("-2147483649,11111111", parse_code::overflow) &&
			   declines<T>("12345678901\t1111111", parse_code::overflow) &&
			   declines<T>("\r -01!11111111111111", parse_code::invalid) &&
			   declines<T>("\v- 1!11111111111111", parse_code::invalid) &&
			   declines<T>("1111111111111111", parse_code::overflow);
	}
	return true;
}

/// @brief Exercises 64-bit limits, delimiters and terminal fields.
constexpr bool wide_boundaries() noexcept
{
	return commits<::std::int64_t>(" -9223372036854775808", '/', (::std::numeric_limits<::std::int64_t>::min)()) &&
		   commits<::std::uint64_t>("18446744073709551615", '=', (::std::numeric_limits<::std::uint64_t>::max)()) &&
		   commits<::std::uint64_t>("0", 'x', 0) &&
		   declines<::std::int64_t>("-9223372036854775809             ", parse_code::overflow) &&
		   declines<::std::uint64_t>("18446744073709551616             ", parse_code::overflow) &&
		   declines<::std::uint64_t>("00018446744073709551615          ", parse_code::invalid) &&
		   declines<::std::int64_t>("9223372036854775807", parse_code::ok);
}

#if defined(__SIZEOF_INT128__)
/// @brief Exercises native 128-bit limits and adjacent overflow spellings.
constexpr bool int128_boundaries() noexcept
{
	return commits<__int128_t>("-170141183460469231731687303715884105728", ':', (::std::numeric_limits<__int128_t>::min)()) &&
		   commits<__uint128_t>("340282366920938463463374607431768211455", ';', (::std::numeric_limits<__uint128_t>::max)()) &&
		   declines<__int128_t>("-170141183460469231731687303715884105729             ", parse_code::overflow) &&
		   declines<__uint128_t>("340282366920938463463374607431768211456             ", parse_code::overflow);
}
#endif

/// @brief Scans a field into a destination that shares the input storage.
bool scan_aliased_field() FAST_IO_TEST_THROWS
{
	::std::array<::std::uint64_t, 5> storage{};
	auto const first{reinterpret_cast<char *>(&storage)};
	constexpr ::std::string_view spelling{"42!ABCDEFGHIJKLMNOPQRSTUVWXYZ"};
	auto const last{::std::copy(spelling.begin(), spelling.end(), first)};
	::fast_io::ibuffer_view input{first, last};
	::fast_io::io::scan(input, storage.front());
	return storage.front() == 42 && input.curr_ptr == first + 2;
}

/// @brief Checks that the public scanner accepts a complete field at EOF.
bool scan_at_eof() FAST_IO_TEST_THROWS
{
	constexpr char spelling[]{"18446744073709551615"};
	auto const last{spelling + sizeof(spelling) - 1u};
	::fast_io::ibuffer_view input{spelling, last};
	::std::uint64_t value{};
	::fast_io::io::scan(input, value);
	return input.curr_ptr == last && value == (::std::numeric_limits<::std::uint64_t>::max)();
}

/// @brief Checks short terminal spellings and the unconsumed delimiter.
bool scan_short_terminal() FAST_IO_TEST_THROWS
{
	struct sample
	{
		::std::string_view text;
		::std::uint32_t value;
		::std::size_t consumed;
	};
	for (auto const &test : {sample{"7", 7, 1}, sample{"42", 42, 2}, sample{"12345!", 12345, 5},
							 sample{"12345678", 12345678, 8}, sample{"4294967295", 4294967295u, 10}})
	{
		auto const first{test.text.data()};
		::fast_io::ibuffer_view input{first, first + test.text.size()};
		::std::uint32_t value{};
		::fast_io::io::scan(input, value);
		if (value != test.value || input.curr_ptr != first + test.consumed)
		{
			return false;
		}
	}
	return true;
}

/// @brief Runs the resident leaf and public scan checks.
bool check() FAST_IO_TEST_THROWS
{
	return narrow_boundaries() && signed_word_boundaries<::std::int32_t>() && wide_boundaries() &&
#if defined(__SIZEOF_INT128__)
		   int128_boundaries() &&
#endif
		   scan_aliased_field() && scan_at_eof() && scan_short_terminal();
}

} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return !check();
	}
	catch throws(::std::error)
	{
		return 1;
	}
#else
	return !check();
#endif
}
