/** @file @brief Measures synchronous calls, individual gets and a parent coroutine on the same resident data. */
#include "record_fixture.h"
#include "counter_window.h"
#include <cstdio>
#include <cstdlib>
#include <vector>
#include <string_view>
#if defined(FAST_IO_BENCH_VTUNE)
#include <ittnotify.h>
#endif

namespace
{
enum class operation
{
	print,
	scan
};


/** @brief Retains every decoded field for validation after the counter window. */
struct fields
{
	unsigned a, b, c;
};

/** @brief Uses identical operand types and spellings in an ordinary calling loop. */
template <operation Op, bool Mark, typename Device>
[[gnu::noinline]] void ordinary(Device &device, fields *values, unsigned count)
{
	for (unsigned i{}; i != count; ++i)
	{
		if constexpr (Op == operation::print)
		{
			if constexpr (Mark)
			{
				fast_io::io::print(::fast_io::mnp::async(device), 123, " ", value(i), " 456\n").get();
			}
			else
			{
				fast_io::io::print(device, 123, " ", value(i), " 456\n");
			}
		}
		else
		{
			auto &v{values[i]};
			if constexpr (Mark)
			{
				fast_io::io::scan(::fast_io::mnp::async(device), v.a, v.b, v.c).get();
			}
			else
			{
				fast_io::io::scan(device, v.a, v.b, v.c);
			}
		}
	}
}

/** @brief Runs the same calls from a single parent coroutine on the issuing thread. */
template <operation Op, typename Device>
fast_io::async::task<void> parent(Device &device, fields *values, unsigned count) FAST_IO_BENCH_THROWS
{
	for (unsigned i{}; i != count; ++i)
	{
		if constexpr (Op == operation::print)
		{
			co_await fast_io::io::print(::fast_io::mnp::async(device), 123, " ", value(i), " 456\n");
		}
		else
		{
			auto &v{values[i]};
			co_await fast_io::io::scan(::fast_io::mnp::async(device), v.a, v.b, v.c);
		}
	}
}

/** @brief Times only the public calls and keeps device construction and explicit final flush outside the interval. */
template <operation Op, typename Device>
double measure(Device &device, fields *values, unsigned count, std::string_view mode)
{
	fast_io_bench::counter_window pmu;
	pmu.change("enable\n");
#if defined(FAST_IO_BENCH_VTUNE)
	__itt_resume();
#endif
	auto before{clock_type::now()};
	if (mode == "sync")
	{
		ordinary<Op, false>(device, values, count);
	}
	else if (mode == "get")
	{
		ordinary<Op, true>(device, values, count);
	}
	else if (mode == "await")
	{
		parent<Op>(device, values, count).get();
	}
	else
	{
		std::abort();
	}
	auto elapsed{std::chrono::duration<double>(clock_type::now() - before).count()};
#if defined(FAST_IO_BENCH_VTUNE)
	__itt_pause();
#endif
	pmu.change("disable\n");
	return elapsed;
}

/** @brief Reads or writes in-process storage, optionally through the production refillable file-buffer type. */
double run(std::string_view op, std::string_view kind, std::string_view mode, unsigned count)
{
	auto gold{reference(count, false)};
	std::vector<fields> values(count);
	double seconds{};
	if (op == "print")
	{
		std::string output(gold.size(), '\0');
		fast_io::obuffer_view view{output};
		if (kind == "view")
		{
			seconds = measure<operation::print>(view, values.data(), count, mode);
		}
		else
		{
			fast_io::basic_obuf<fast_io::obuffer_view> buffered{std::move(view)};
			seconds = measure<operation::print>(buffered, values.data(), count, mode);
			// Buffer destruction commits the final suffix after the timed loop.
		}
		check(output == gold);
	}
	else if (op == "scan")
	{
		fast_io::ibuffer_view view{gold};
		if (kind == "view")
		{
			seconds = measure<operation::scan>(view, values.data(), count, mode);
		}
		else
		{
			fast_io::basic_ibuf<fast_io::ibuffer_view> buffered{std::move(view)};
			seconds = measure<operation::scan>(buffered, values.data(), count, mode);
		}
		for (unsigned i{}; i != count; ++i)
		{
			check(values[i].a == 123 && values[i].b == value(i) && values[i].c == 456);
		}
	}
	else
	{
		std::abort();
	}
	return seconds;
}
} // namespace
/** @brief Prints checked wall time for one selected device, operation and way of consuming the result. */
int main(int argc, char **argv)
{
	if (argc != 5 && argc != 6)
	{
		return 2;
	}
	std::string_view device{argv[2]};
	if (device != "view" && device != "buffer")
	{
		return 2;
	}
	auto count{static_cast<unsigned>(std::strtoul(argv[4], nullptr, 10))};
	auto rounds{argc == 6 ? static_cast<unsigned>(std::strtoul(argv[5], nullptr, 10)) : 1u};
	if (!count || !rounds)
	{
		return 2;
	}
	double seconds{};
	for (unsigned i{}; i != rounds; ++i)
	{
		seconds += run(argv[1], device, argv[3], count);
	}
	std::printf("%.9f\n", seconds);
}
