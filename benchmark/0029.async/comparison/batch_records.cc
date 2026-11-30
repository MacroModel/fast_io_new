/** @file @brief Runs eight concurrently awaited record streams through independent input or output devices. */
#include "record_fixture.h"
#include <array>

namespace
{
/** @brief Owns each lane's cursor, file description and verification storage throughout suspension. */
struct lane
{
	std::string expected, bytes;
	std::vector<unsigned> numbers;
	async_benchmark::descriptor file;

	lane(char const *directory, unsigned count, bool scan, bool stack) : expected(reference(count, stack)), bytes(expected.size() + 128, '\0'), numbers(3ull * count),
																		 file(async_benchmark::temporary(directory))
	{
		if (scan)
		{
			async_benchmark::transfer_all<true>(file.fd, expected.data(), expected.size());
			check(::lseek(file.fd, 0, SEEK_SET) == 0);
		}
	}
};

/** @brief Issues one logical operation at a time on this lane while allowing other lanes to resume. */
template <bool Scan, bool Grammar, bool Mark, typename Stream>
fast_io::async::task<void> sequence(Stream stream, lane &item, unsigned count) FAST_IO_BENCH_THROWS
{
	for (unsigned i{}; i != count; ++i)
	{
		if constexpr (Scan)
		{
			auto *v{item.numbers.data() + 3ull * i};
			if constexpr (Mark)
			{
				co_await fast_io::io::scan(::fast_io::async::async(stream), v[0], v[1], v[2]);
			}
			else
			{
				fast_io::io::scan(stream, v[0], v[1], v[2]);
			}
		}
		else if constexpr (Grammar && Mark)
		{
			co_await fast_io::fmt::print<"123 {} 456\n">(::fast_io::async::async(stream), value(i));
		}
		else if constexpr (Grammar)
		{
			fast_io::fmt::print<"123 {} 456\n">(stream, value(i));
		}
		else if constexpr (Mark)
		{
			co_await fast_io::io::print(::fast_io::async::async(stream), 123, " ", value(i), " 456\n");
		}
		else
		{
			fast_io::io::print(stream, 123, " ", value(i), " 456\n");
		}
	}
	if constexpr (!Scan)
	{
		using ref = decltype(fast_io::operations::output_stream_ref(stream));
		if constexpr (fast_io::operations::decay::defines::has_output_stream_finish_define<std::remove_cvref_t<ref>>)
		{
			fast_io::operations::output_stream_finish(stream);
		}
	}
	if constexpr (std::same_as<Stream, fast_io::obuffer_view>)
	{
		check(stream.size() == item.expected.size());
	}
	co_return;
}

/** @brief Keeps every layer of a buffered or transformed stream alive until its last awaited record. */
template <bool Scan, bool Grammar, bool Mark>
fast_io::async::task<void> process(std::string_view device, lane &item, unsigned n) FAST_IO_BENCH_THROWS
{
	if constexpr (Scan)
	{
		if (device == "view")
		{
			fast_io::ibuffer_view s{item.expected};
			return sequence<true, Grammar, Mark>(std::move(s), item, n);
		}
		else if (device == "stack")
		{
			using fast_io::transcoders::crlf_to_lf;
			auto chain{fast_io::make_itranscoder(fast_io::posix_io_observer{item.file.fd}, crlf_to_lf{}, crlf_to_lf{})};
			fast_io::basic_ibuf<decltype(chain)> s{std::move(chain)};
			return sequence<true, Grammar, Mark>(std::move(s), item, n);
		}
		else
		{
			check(device == "buffer");
			fast_io::ibuf_file s{::dup(item.file.fd)};
			return sequence<true, Grammar, Mark>(std::move(s), item, n);
		}
	}
	else if (device == "raw")
	{
		fast_io::posix_io_observer s{item.file.fd};
		return sequence<false, Grammar, Mark>(std::move(s), item, n);
	}
	else if (device == "view")
	{
		fast_io::obuffer_view s{item.bytes};
		return sequence<false, Grammar, Mark>(std::move(s), item, n);
	}
	else
	{
		fast_io::obuf_file s{::dup(item.file.fd)};
		if (device == "stack")
		{
			using fast_io::transcoders::lf_to_crlf;
			auto chain{fast_io::make_otranscoder(std::move(s), lf_to_crlf{}, lf_to_crlf{})};
			return sequence<false, Grammar, Mark>(std::move(chain), item, n);
		}
		else
		{
			check(device == "buffer");
			return sequence<false, Grammar, Mark>(std::move(s), item, n);
		}
	}
}

/** @brief Runs all roots together and validates every physical byte or scanned scalar after timing. */
template <bool Scan, bool Grammar, bool Mark, std::size_t... I>
double batch(std::string_view device, char const *directory, unsigned count, std::index_sequence<I...>) FAST_IO_BENCH_THROWS
{
	std::vector<lane> lanes;
	lanes.reserve(sizeof...(I));
	for (auto i : {I...})
	{
		(void)i;
		lanes.emplace_back(directory, count, Scan, device == "stack");
	}
	auto start{clock_type::now()};
	{
		std::array jobs{process<Scan, Grammar, Mark>(device, lanes[I], count)...};
		fast_io::async::details::run(jobs[I]...);
		(jobs[I].get(), ...);
	}
	auto seconds{std::chrono::duration<double>(clock_type::now() - start).count()};
	for (auto &item : lanes)
	{
		if constexpr (Scan)
		{
			for (unsigned i{}; i != count; ++i)
			{
				auto v{item.numbers.data() + 3ull * i};
				check(v[0] == 123 && v[1] == value(i) && v[2] == 456);
			}
		}
		else
		{
			if (device != "view")
			{
				check(::lseek(item.file.fd, 0, SEEK_END) == static_cast<off_t>(item.expected.size()));
				check(::lseek(item.file.fd, 0, SEEK_SET) == 0);
				async_benchmark::transfer_all<false>(item.file.fd, item.bytes.data(), item.expected.size());
			}
			check(item.bytes.compare(0, item.expected.size(), item.expected) == 0);
		}
	}
	return seconds;
}

/** @brief Reports aggregate record and byte throughput for eight concurrently live streams. */
int run_batch(int argc, char **argv) FAST_IO_BENCH_THROWS
{
	if (argc != 6)
	{
		return 2;
	}
	std::string_view op{argv[1]}, d{argv[2]}, m{argv[3]};
	unsigned n{static_cast<unsigned>(std::stoul(argv[5]))};
	check(n && (m == "async" || m == "sync"));
	auto run = [&]<bool Scan, bool Fmt>() FAST_IO_BENCH_THROWS {
		using seq = std::make_index_sequence<8>;
		return m == "async" ? batch<Scan, Fmt, true>(d, argv[4], n, seq{}) : batch<Scan, Fmt, false>(d, argv[4], n, seq{});
	};
	double seconds{};
	if (op == "scan")
	{
		seconds = run.template operator()<true, false>();
	}
	else if (op == "print")
	{
		seconds = run.template operator()<false, false>();
	}
	else
	{
		check(op == "fmt-print");
		seconds = run.template operator()<false, true>();
	}
	auto total{8ull * n}, bytes{total * (d == "stack" ? 17u : 15u)};
	std::printf("%s,%s,%s,%llu,%llu,%.9f,%.3f,%.3f\n", argv[1], argv[2], argv[3], total, bytes, seconds, total / seconds, bytes / seconds / 1048576.);
	return 0;
}
} // namespace

int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return run_batch(argc, argv);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	return run_batch(argc, argv);
#endif
}
