/** @file @brief Measures three constant tiers in a mixed five-shape print record on each public character domain. */
#include "record_fixture.h"
#include "shape_fixture.h"

namespace
{
using namespace async_shape_fixture;

/** @brief Prints identical bytes for a structural value, an ordinary literal and a value supplied at runtime. */
template <std::integral Char, unsigned Tier, bool Mark>
int sample(unsigned count, unsigned number) FAST_IO_BENCH_THROWS
{
	static_assert(fast_io::static_precise_reserve_printable<Char, field<shape::static_exact>> &&
				  fast_io::precise_reserve_printable<Char, field<shape::dynamic_exact>> &&
				  fast_io::reserve_printable<Char, field<shape::static_max>> &&
				  fast_io::dynamic_reserve_printable<Char, field<shape::dynamic_max>> &&
				  fast_io::scatter_printable<Char, separator>);
	std::vector<Char> storage(static_cast<std::size_t>(count) * 29u);
	fast_io::basic_obuffer_view<Char> out{storage};
	auto start{std::chrono::steady_clock::now()};
	for (unsigned i{}; i != count; ++i)
	{
		auto width{1u + i % 4u};
		auto emit = [&](auto &sink, auto value) FAST_IO_BENCH_THROWS {
			if constexpr (Mark)
			{
				fast_io::io::print(::fast_io::async::async(sink), field<shape::static_exact>{0}, field<shape::dynamic_exact>{width},
								   separator{}, field<shape::static_max>{width}, field<shape::dynamic_max>{width}, value)
					.get();
			}
			else
			{
				fast_io::io::print(sink, field<shape::static_exact>{0}, field<shape::dynamic_exact>{width}, separator{},
								   field<shape::static_max>{width}, field<shape::dynamic_max>{width}, value);
			}
		};
		if constexpr (Tier == 0)
		{
			emit(out, fast_io::mnp::static_arg<123u>);
		}
		else if constexpr (Tier == 1)
		{
			emit(out, 123u);
		}
		else
		{
			emit(out, number);
		}
	}
	auto seconds{std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count()};
	// Validate every element with an independent builder after reading the stop time.
	std::basic_string<Char> expected;
	expected.reserve(out.size());
	auto digits{std::to_string(Tier == 2 ? number : 123u)};
	for (unsigned i{}; i != count; ++i)
	{
		std::size_t const width{1u + i % 4u};
		expected.append(2u, static_cast<Char>('A'));
		expected.append(width, static_cast<Char>('B'));
		expected.append(2u, static_cast<Char>(':'));
		expected.append(width, static_cast<Char>('C'));
		expected.append(width, static_cast<Char>('D'));
		for (auto c : digits)
		{
			expected.push_back(static_cast<Char>(c));
		}
	}
	if (expected.size() != out.size() || !std::equal(expected.begin(), expected.end(), storage.begin()))
	{
		return 3;
	}
	std::printf("%u,%zu,%.9f\n", count, out.size() * sizeof(Char), seconds);
	return 0;
}

/** @brief Keeps the measured marks and tier fixed at template instantiation. */
template <std::integral Char, bool Mark>
int dispatch(unsigned tier, unsigned count, unsigned number) FAST_IO_BENCH_THROWS
{
	switch (tier)
	{
	case 0:
		return sample<Char, 0, Mark>(count, number);
	case 1:
		return sample<Char, 1, Mark>(count, number);
	case 2:
		return sample<Char, 2, Mark>(count, number);
	default:
		return 2;
	}
}

/** @brief Selects the public code-unit type independently of the host wchar_t width. */
template <bool Mark>
int select_char(std::string_view name, unsigned tier, unsigned count, unsigned number) FAST_IO_BENCH_THROWS
{
	if (name == "char")
	{
		return dispatch<char, Mark>(tier, count, number);
	}
	if (name == "u8")
	{
		return dispatch<char8_t, Mark>(tier, count, number);
	}
	if (name == "u16")
	{
		return dispatch<char16_t, Mark>(tier, count, number);
	}
	if (name == "u32")
	{
		return dispatch<char32_t, Mark>(tier, count, number);
	}
	if (name == "wchar")
	{
		return dispatch<wchar_t, Mark>(tier, count, number);
	}
	return 2;
}
} // namespace

/** @brief Times one mode per process and reports the actual number of typed bytes produced. */
int main(int argc, char **argv)
{
	if (argc != 6)
	{
		return 2;
	}
	auto tier{static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10))};
	auto count{static_cast<unsigned>(std::strtoul(argv[4], nullptr, 10))};
	auto number{static_cast<unsigned>(std::strtoul(argv[5], nullptr, 10))};
	if (std::string_view(argv[3]) == "async")
	{
		return select_char<true>(argv[1], tier, count, number);
	}
	if (std::string_view(argv[3]) == "sync")
	{
		return select_char<false>(argv[1], tier, count, number);
	}
	return 2;
}
