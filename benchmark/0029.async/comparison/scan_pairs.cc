/** @file @brief Times every ordered pair of precise, context-only and hybrid scanners on resident and refillable inputs. */
#include "record_fixture.h"
#include "../../../tests/0002.printscan/scan_concept_support.h"

namespace scan_concept_harness
{
/** @brief Exposes one opaque request for the benchmark's synchronous three-byte refill source.
 * @details The source models a custom blocking buffer. Its refills run under the same request
 * as the complete scan. It has no file descriptor or kernel completion to publish.
 */
constexpr auto async_input_levels_define(fast_io::io_type_t<bounded_refill_source_ref>) noexcept
{
	return fast_io::async::file_points<fast_io::async::point_kind::opaque>{};
}
} // namespace scan_concept_harness

namespace
{
using namespace scan_concept_harness;

/** @brief Selects independent target representations so the public planner observes each scanner protocol. */
template <unsigned I>
using target = std::conditional_t<I == 0, fixed_record_target<2>, literal_target<I == 2>>;

/** @brief Checks a complete assignment independently of the selected scanner implementation. */
template <unsigned I>
bool matches(target<I> const &t, std::string_view s) noexcept
{
	if constexpr (I == 0)
	{
		return t.calls == 1 && std::equal(t.value.begin(), t.value.end(), s.begin());
	}
	else
	{
		return t.commits == 1 && literal_equals(t, s);
	}
}

/** @brief Measures a complete pack through its public stream reference, retaining every target for verification. */
template <unsigned L, unsigned R>
void sample(std::string_view device, bool mark, unsigned count, char const *directory) FAST_IO_BENCH_THROWS
{
	struct values
	{
		target<L> left;
		target<R> right;
	};
	std::vector<values> fields(count);
	std::string data;
	for (unsigned i{}; i != count; ++i)
	{
		data.append(L == 0 ? "ab" : "ab|");
		data.append(R == 0 ? "cd" : "cd|");
	}
	auto file{async_benchmark::temporary(directory)};
	async_benchmark::transfer_all<true>(file.fd, data.data(), data.size());
	check(::lseek(file.fd, 0, SEEK_SET) == 0);
	auto run = [&](auto &in) FAST_IO_BENCH_THROWS {
		auto start{clock_type::now()};
		if (mark)
		{
			for (auto &v : fields)
			{
				fast_io::io::scan(::fast_io::mnp::async(in), v.left, v.right).get();
			}
		}
		else
		{
			for (auto &v : fields)
			{
				fast_io::io::scan(in, v.left, v.right);
			}
		}
		return std::chrono::duration<double>(clock_type::now() - start).count();
	};
	double seconds{};
	if (device == "view")
	{
		fast_io::ibuffer_view in{data};
		seconds = run(in);
		check(in.curr_ptr == in.end_ptr);
	}
	else if (device == "padded")
	{
		auto length{data.size()};
		data.resize(length + 16, '|');
		fast_io::basic_padded_ibuffer_view<char> in{data.data(), data.data() + length, 16};
		seconds = run(in);
		check(in.curr_ptr == in.end_ptr);
		data.resize(length);
	}
	else if (device == "buffer")
	{
		fast_io::ibuf_file in{::dup(file.fd)};
		seconds = run(in);
	}
	else
	{
		check(device == "refill");
		bounded_refill_source in;
		in.reset(data, 3);
		seconds = run(in);
	}
	for (auto const &v : fields)
	{
		check(matches<L>(v.left, "ab") && matches<R>(v.right, "cd"));
	}
	std::printf("%u,%u,%.*s,%u,%u,%zu,%.9f\n", L, R, static_cast<int>(device.size()), device.data(),
				static_cast<unsigned>(mark), count, data.size(), seconds);
}

/** @brief Allows both complete enumeration and a single selected pair for hardware sampling. */
template <std::size_t... I>
void run(std::index_sequence<I...>, int pair, std::string_view device, bool mark, unsigned count, char const *dir) FAST_IO_BENCH_THROWS
{
	((pair < 0 || pair == static_cast<int>(I) ? sample<I / 3, I % 3>(device, mark, count, dir) : void()), ...);
}
} // namespace

/** @brief Selects pair, device, mark and record count while respecting the compiled exception ABI. */
int main(int argc, char **argv)
{
	if (argc != 6)
	{
		return 2;
	}
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		run(std::make_index_sequence<9>{}, std::stoi(argv[1]), argv[2], std::stoi(argv[3]) != 0, std::stoul(argv[4]), argv[5]);
	}
#if defined(__HERBCEPTIONS__)
	catch throws(std::error)
	{
		return 1;
	}
#endif
}
