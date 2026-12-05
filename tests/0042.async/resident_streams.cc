/** @file @brief Verifies the byte and lifetime contracts of a resident output reservation and a refilling input tuple. */
#include <fast_io.h>
#include <array>
#include <charconv>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <random>
#include <string>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_RESIDENT_TEST_THROWS throws
#else
#define FAST_IO_RESIDENT_TEST_THROWS
#endif

namespace
{
/** @brief Verifies signs, zero and both 64-bit extrema in each character domain on the bounded async writer. */
template <typename Char>
void fixed_decimals() FAST_IO_RESIDENT_TEST_THROWS
{
	constexpr char expected[]{"-9223372036854775808/0/7/123/18446744073709551615"};
	constexpr Char separator[]{static_cast<Char>('/'), Char{}};
	constexpr auto length{sizeof(expected) - 1};
	for (auto extent : {length, length + 48})
	{
		::std::array<Char, length + 49> storage{};
		storage.fill(static_cast<Char>('#'));
		::fast_io::basic_obuffer_view<Char> view{storage.data(), storage.data() + extent};
		::fast_io::io::print(::fast_io::mnp::async(view), INT64_MIN, separator, 0, separator, 7u,
							 separator, 123, separator, UINT64_MAX)
			.get();
		if (view.size() != length || storage[length] != static_cast<Char>('#'))
		{
			std::abort();
		}
		for (::std::size_t i{}; i != length; ++i)
		{
			if (storage[i] != static_cast<Char>(expected[i]))
			{
				std::abort();
			}
		}
	}
}

/** @brief Compares a deferred record with independent decimal formatting at both sides of its reservation bound. */
void one(std::mt19937_64 &rng) FAST_IO_RESIDENT_TEST_THROWS
{
	std::array<char, 128> expected{}, actual{};
	char word[5]{'a', static_cast<char>('a' + rng() % 26u), 'c', 'd', '\0'};
	char const(&literal)[5]{word};
	auto n{static_cast<std::int32_t>(rng())};
	auto m{rng()};
	auto *p{expected.data()};
	auto number{std::to_chars(p, expected.data() + expected.size(), n)};
	if (number.ec != std::errc{})
	{
		std::abort();
	}
	p = number.ptr;
	std::memcpy(p, word, 4);
	p += 4;
	number = std::to_chars(p, expected.data() + expected.size(), m);
	if (number.ec != std::errc{})
	{
		std::abort();
	}
	auto length{static_cast<std::size_t>(number.ptr - expected.data())};
	auto extent{length + rng() % (actual.size() - length)};
	actual.fill('#');
	fast_io::obuffer_view view{actual.data(), actual.data() + extent};
	auto job{fast_io::io::print(::fast_io::mnp::async(view), n, literal, m)};
	// Captured fields can change after construction, before either the ready or the slow path runs.
	n = 0;
	m = 0;
	word[1] = '!';
	if (view.size() != 0)
	{
		std::abort();
	}
	job.get();
	if (view.size() != length || std::memcmp(actual.data(), expected.data(), length) || actual[length] != '#')
	{
		std::abort();
	}
}

/** @brief Drives successive buffered refills and checks every signed field and repeated target. */
void buffered(std::mt19937_64 &rng) FAST_IO_RESIDENT_TEST_THROWS
{
	std::string input;
	std::array<int, 8192> expected{};
	for (auto &v : expected)
	{
		v = static_cast<int>(rng() % 2000001) - 1000000;
		char bytes[24];
		auto out{std::to_chars(bytes, bytes + sizeof(bytes), v)};
		input.append(bytes, out.ptr).append(" 0\n");
	}
	fast_io::basic_ibuf<fast_io::ibuffer_view> in{fast_io::ibuffer_view{input}};
	for (std::size_t i{}; i != expected.size(); ++i)
	{
		int first{}, second{42};
		if (i & 1u)
		{
			fast_io::io::scan(in, first, second);
		}
		else
		{
			fast_io::io::scan(::fast_io::mnp::async(in), first, second).get();
		}
		if (first != expected[i] || second != 0)
		{
			std::abort();
		}
	}
}
} // namespace
/** @brief Checks one million saved records and 8,192 refilling tuples for the selected seed. */
int main(int argc, char **argv)
{
	std::mt19937_64 random{argc == 2 ? std::strtoull(argv[1], nullptr, 10) : 928578ull};
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		fixed_decimals<char>();
		fixed_decimals<wchar_t>();
		fixed_decimals<char8_t>();
		fixed_decimals<char16_t>();
		fixed_decimals<char32_t>();
		for (unsigned i{}; i != 1000000; ++i)
		{
			one(random);
		}
		buffered(random);
	}
#if defined(__HERBCEPTIONS__)
	catch throws(std::error)
	{
		return 1;
	}
#endif
}
