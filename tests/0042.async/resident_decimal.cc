/** @file @brief Differentially checks the transactional decimal scanner against the ordinary grammar. */
#include <fast_io.h>
#include <array>
#include <cstdint>
#include <cstdlib>
#include <random>

namespace
{
/** @brief Varies padding, sign, magnitude, invalid prefixes and the exact code unit after the number. */
template <typename Char, typename T>
void check(std::mt19937_64 &random)
{
	std::array<Char, 48> data{};
	auto *first{data.data() + (random() & 7u)}, *p{first};
	constexpr std::array prefixes{' ', '\n', '\t', '\r', '-', '+', '0'};
	if (random() & 1u) *p++ = static_cast<Char>(prefixes[random() % prefixes.size()]);
	if ((random() & 3u) == 0u) *p++ = static_cast<Char>('-');
	if ((random() & 3u) == 0u) *p++ = static_cast<Char>('0');
	for (unsigned n{static_cast<unsigned>(random() % 12u)}; n; --n)
		*p++ = static_cast<Char>('0' + random() % 10u);
	*p = static_cast<Char>(random());
	Char const *actual_cursor{first};
	T actual{42}, expected{42};
	if (fast_io::details::io_buffer::short_decimal(actual_cursor, actual))
	{
		auto alias{scan_alias_define(fast_io::io_alias, expected)};
		auto const ref{scan_contiguous_define(fast_io::io_reserve_type<Char, decltype(alias)>,
			static_cast<Char const *>(first), static_cast<Char const *>(data.data() + data.size()), alias)};
		if (ref.code != fast_io::parse_code::ok || actual_cursor != ref.iter || actual != expected) std::abort();
	}
	else if (actual_cursor != first || actual != 42) std::abort();
}
}

/** @brief Checks signed and unsigned fields in four character domains with a reproducible seed. */
int main(int argc, char **argv)
{
	std::mt19937_64 random{argc == 2 ? std::strtoull(argv[1], nullptr, 10) : 20261120ull};
	for (unsigned i{}; i != 250000u; ++i)
	{
		check<char, std::int64_t>(random);
		check<char8_t, unsigned>(random);
		check<char16_t, short>(random);
		check<char32_t, unsigned long>(random);
	}
}
