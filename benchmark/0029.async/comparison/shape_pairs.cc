/** @file @brief Measures and verifies ordered print-operand pairs across device, mark and constant tiers. */
#include "record_fixture.h"
#include "shape_fixture.h"

#ifndef FAST_IO_BENCH_CHAR
#define FAST_IO_BENCH_CHAR char
#endif

namespace
{
using Char = FAST_IO_BENCH_CHAR;
using namespace async_shape_fixture;

/** @brief Constructs the actual typed operand for each planner capability. */
template <unsigned Index>
constexpr auto operand(unsigned width) noexcept
{
	if constexpr (Index == 4)
	{
		return separator{};
	}
	else
	{
		return field<static_cast<shape>(Index)>{width};
	}
}

/** @brief Encodes one operand independently of its provider's reserve and scatter customizations. */
template <unsigned Index>
void expect(std::basic_string<Char> &s, unsigned width)
{
	if constexpr (Index == 4)
	{
		s.append(2, static_cast<Char>(':'));
	}
	else
	{
		s.append(Index == 0 ? 2u : width, static_cast<Char>('A' + Index));
	}
}

/** @brief Repeats one public template instantiation over changing widths and a fixed constant tier. */
template <unsigned L, unsigned R, bool Mark, unsigned Tier, typename Output>
double emit(Output &out, unsigned count, unsigned number) FAST_IO_BENCH_THROWS
{
	auto start{clock_type::now()};
	for (unsigned i{}; i != count; ++i)
	{
		auto a{operand<L>(1u + i % 4u)};
		auto b{operand<R>(4u - i % 4u)};
		auto print = [&](auto last) FAST_IO_BENCH_THROWS {
			if constexpr (Mark)
			{
				fast_io::io::print(::fast_io::async::async(out), a, b, last).get();
			}
			else
			{
				fast_io::io::print(out, a, b, last);
			}
		};
		if constexpr (Tier == 0)
		{
			print(fast_io::mnp::static_arg<123u>);
		}
		else if constexpr (Tier == 1)
		{
			print(123u);
		}
		else
		{
			print(number);
		}
	}
	return std::chrono::duration<double>(clock_type::now() - start).count();
}

/** @brief Uses distinct public expressions for structural constants, compiler-visible literals and runtime arguments. */
template <unsigned L, unsigned R, bool Mark, typename Output>
double tiers(Output &out, unsigned tier, unsigned count, unsigned number) FAST_IO_BENCH_THROWS
{
	if (tier == 0)
	{
		return emit<L, R, Mark, 0>(out, count, number);
	}
	if (tier == 1)
	{
		return emit<L, R, Mark, 1>(out, count, number);
	}
	return emit<L, R, Mark, 2>(out, count, number);
}

/** @brief Verifies every code unit through a fixed view and a real buffered file, including its final flush. */
template <unsigned L, unsigned R>
void sample(std::string_view device, unsigned tier, bool marked, unsigned count, unsigned number, char const *dir) FAST_IO_BENCH_THROWS
{
	std::basic_string<Char> expected;
	auto suffix{std::to_string(tier == 2 ? number : 123u)};
	for (unsigned i{}; i != count; ++i)
	{
		expect<L>(expected, 1u + i % 4u);
		expect<R>(expected, 4u - i % 4u);
		for (char c : suffix)
		{
			expected.push_back(static_cast<Char>(c));
		}
	}
	std::vector<Char> buffer(expected.size() + 64u);
	auto run = [&](auto &out) FAST_IO_BENCH_THROWS {
		return marked ? tiers<L, R, true>(out, tier, count, number) : tiers<L, R, false>(out, tier, count, number);
	};
	double seconds{};
	if (device == "view")
	{
		fast_io::basic_obuffer_view<Char> out{buffer};
		seconds = run(out);
		check(out.size() == expected.size());
	}
	else
	{
		check(device == "buffer");
		auto file{async_benchmark::temporary(dir)};
		auto start{clock_type::now()};
		{
			fast_io::basic_obuf<fast_io::basic_posix_file<Char>> out{::dup(file.fd)};
			run(out);
		}
		seconds = std::chrono::duration<double>(clock_type::now() - start).count();
		auto bytes{expected.size() * sizeof(Char)};
		check(::lseek(file.fd, 0, SEEK_END) == static_cast<off_t>(bytes));
		check(::lseek(file.fd, 0, SEEK_SET) == 0);
		async_benchmark::transfer_all<false>(file.fd, reinterpret_cast<char *>(buffer.data()), bytes);
	}
	check(std::equal(expected.begin(), expected.end(), buffer.begin()));
	std::printf("%u,%u,%.*s,%u,%u,%u,%zu,%.9f\n", L, R, static_cast<int>(device.size()), device.data(), tier,
				static_cast<unsigned>(marked), count, expected.size() * sizeof(Char), seconds);
}

/** @brief Instantiates every ordered pair and optionally selects a single row for counter attribution. */
template <std::size_t... I>
void run(std::index_sequence<I...>, int pair, std::string_view device, unsigned tier, bool mark,
		 unsigned count, unsigned number, char const *dir) FAST_IO_BENCH_THROWS
{
	((pair < 0 || pair == static_cast<int>(I) ? sample<I / 5, I % 5>(device, tier, mark, count, number, dir) : void()), ...);
}
} // namespace

/** @brief Accepts pair index, device, constant tier, mark, record count, runtime suffix and fixture directory. */
int main(int argc, char **argv)
{
	if (argc != 8)
	{
		return 2;
	}
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		run(std::make_index_sequence<25>{}, std::stoi(argv[1]), argv[2], std::stoul(argv[3]), std::stoi(argv[4]) != 0,
			std::stoul(argv[5]), std::stoul(argv[6]), argv[7]);
	}
#if defined(__HERBCEPTIONS__)
	catch throws(std::error)
	{
		return 1;
	}
#endif
}
