/** @file @brief Times checked public print, scan and value conversion on Linux. */
#include "record_fixture.h"
#include "counter_window.h"

namespace
{
/** @brief Emits the same record through the structural grammar or ordinary typed print planner. */
template <bool Mark, bool Grammar, typename Out>
void emit(Out &out, unsigned count) FAST_IO_BENCH_THROWS
{
	for (unsigned index{}; index != count; ++index)
	{
		if constexpr (Grammar && Mark)
		{
			fast_io::fmt::print<"123 {} 456\n">(::fast_io::async::async(out), value(index)).get();
		}
		else if constexpr (Grammar)
		{
			fast_io::fmt::print<"123 {} 456\n">(out, value(index));
		}
		else if constexpr (Mark)
		{
			fast_io::io::print(::fast_io::async::async(out), 123, " ", value(index), " 456\n").get();
		}
		else
		{
			fast_io::io::print(out, 123, " ", value(index), " 456\n");
		}
	}
}

/** @brief Retains every scanned value for verification after the timed interval. */
template <bool Mark, typename In>
void consume(In &in, std::vector<unsigned> &values) FAST_IO_BENCH_THROWS
{
	for (std::size_t i{}; i < values.size(); i += 3)
	{
		if constexpr (Mark)
		{
			fast_io::io::scan(::fast_io::async::async(in), values[i], values[i + 1], values[i + 2]).get();
		}
		else
		{
			fast_io::io::scan(in, values[i], values[i + 1], values[i + 2]);
		}
	}
}

/** @brief Measures complete output including buffer flush and verifies the physical byte stream. */
template <bool Mark, bool Grammar>
double output(std::string_view device, char const *directory, unsigned count) FAST_IO_BENCH_THROWS
{
	auto expected{reference(count, device == "stack")};
	std::string bytes(expected.size() + 128, '\0');
	auto file{async_benchmark::temporary(directory)};
	fast_io_bench::counter_window counters;
	counters.change("enable\n");
	auto start{clock_type::now()};
	if (device == "view")
	{
		fast_io::obuffer_view out{bytes};
		emit<Mark, Grammar>(out, count);
		check(out.size() == expected.size());
	}
	else if (device == "raw")
	{
		fast_io::posix_io_observer out{file.fd};
		emit<Mark, Grammar>(out, count);
	}
	else
	{
		fast_io::obuf_file out{::dup(file.fd)};
		if (device == "stack")
		{
			using fast_io::transcoders::lf_to_crlf;
			auto chain{fast_io::make_otranscoder(out, lf_to_crlf{}, lf_to_crlf{})};
			emit<Mark, Grammar>(chain, count);
			fast_io::operations::output_stream_finish(chain);
		}
		else
		{
			check(device == "buffer");
			emit<Mark, Grammar>(out, count);
		}
		// The buffered owner flushes on scope exit, before the clock is read.
	}
	double seconds{std::chrono::duration<double>(clock_type::now() - start).count()};
	counters.change("disable\n");
	if (device != "view")
	{
		check(::lseek(file.fd, 0, SEEK_END) == static_cast<off_t>(expected.size()));
		check(::lseek(file.fd, 0, SEEK_SET) == 0);
		async_benchmark::transfer_all<false>(file.fd, bytes.data(), expected.size());
	}
	check(bytes.compare(0, expected.size(), expected) == 0);
	return seconds;
}

/** @brief Scans three numbers per record from a finite range, buffered file or stacked decoders. */
template <bool Mark>
double input(std::string_view device, char const *directory, unsigned count) FAST_IO_BENCH_THROWS
{
	auto text{reference(count, device == "stack")};
	std::vector<unsigned> values(3ull * count);
	auto file{async_benchmark::temporary(directory)};
	async_benchmark::transfer_all<true>(file.fd, text.data(), text.size());
	check(::lseek(file.fd, 0, SEEK_SET) == 0);
	fast_io_bench::counter_window counters;
	counters.change("enable\n");
	auto start{clock_type::now()};
	if (device == "view")
	{
		fast_io::ibuffer_view in{text};
		consume<Mark>(in, values);
	}
	else if (device == "stack")
	{
		using fast_io::transcoders::crlf_to_lf;
		auto chain{fast_io::make_itranscoder(fast_io::posix_io_observer{file.fd}, crlf_to_lf{}, crlf_to_lf{})};
		fast_io::basic_ibuf<decltype(chain)> in{std::move(chain)};
		consume<Mark>(in, values);
	}
	else
	{
		check(device == "buffer");
		fast_io::ibuf_file in{::dup(file.fd)};
		consume<Mark>(in, values);
	}
	double seconds{std::chrono::duration<double>(clock_type::now() - start).count()};
	counters.change("disable\n");
	for (unsigned i{}; i != count; ++i)
	{
		check(values[3ull * i] == 123 && values[3ull * i + 1] == value(i) && values[3ull * i + 2] == 456);
	}
	return seconds;
}

/** @brief Converts changing values to unsigned integers and checks every conversion outside timing. */
template <bool Grammar>
double convert(unsigned count) FAST_IO_BENCH_THROWS
{
	std::vector<unsigned> values(count);
	fast_io_bench::counter_window counters;
	counters.change("enable\n");
	auto start{clock_type::now()};
	for (unsigned i{}; i != count; ++i)
	{
		if constexpr (Grammar)
		{
			values[i] = fast_io::fmt::to<"{}", unsigned>(value(i));
		}
		else
		{
			values[i] = fast_io::to<unsigned>(value(i));
		}
	}
	double seconds{std::chrono::duration<double>(clock_type::now() - start).count()};
	counters.change("disable\n");
	for (unsigned i{}; i != count; ++i)
	{
		check(values[i] == value(i));
	}
	return seconds;
}

/** @brief Selects valid device and marking combinations and reports verified records and physical bytes per second. */
int run(int argc, char **argv) FAST_IO_BENCH_THROWS
{
	if (argc != 6)
	{
		return 2;
	}
	std::string_view op{argv[1]}, device{argv[2]}, mode{argv[3]};
	bool marked{mode == "async"};
	check(marked || mode == "sync");
	auto count{static_cast<unsigned>(std::stoul(argv[5]))};
	check(count != 0);
	double seconds{};
	if (op == "scan")
	{
		seconds = marked ? input<true>(device, argv[4], count) : input<false>(device, argv[4], count);
	}
	else if (op == "print")
	{
		seconds = marked ? output<true, false>(device, argv[4], count) : output<false, false>(device, argv[4], count);
	}
	else if (op == "fmt-print")
	{
		seconds = marked ? output<true, true>(device, argv[4], count) : output<false, true>(device, argv[4], count);
	}
	else
	{
		check(!marked && device == "value" && (op == "to" || op == "fmt-to"));
		seconds = op == "to" ? convert<false>(count) : convert<true>(count);
	}
	if (device == "value")
	{
		// Value conversion produces no device bytes. Leave both byte fields empty.
		std::printf("%s,%s,%s,%u,,%.9f,%.3f,\n", argv[1], argv[2], argv[3], count, seconds, count / seconds);
		return 0;
	}
	auto bytes{static_cast<unsigned long long>(count) * (device == "value" ? 6u : device == "stack" ? 17u
																									: 15u)};
	std::printf("%s,%s,%s,%u,%llu,%.9f,%.3f,%.3f\n", argv[1], argv[2], argv[3], count, bytes, seconds,
				count / seconds, bytes / seconds / 1048576.);
	return 0;
}
} // namespace

/** @brief Enters the requested exception ABI and treats a failed operation as a failed benchmark. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return run(argc, argv);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	return run(argc, argv);
#endif
}
