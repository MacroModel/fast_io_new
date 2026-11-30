/** @file @brief Times all four marks across independent logical inputs and outputs and checks their physical bytes. */
#include "record_fixture.h"
#include <atomic>

namespace
{
/** @brief Applies one newline transducer using a byte-string oracle independent of fast_io. */
std::string newline(std::string const &s, bool expand)
{
	std::string out;
	for (std::size_t i{}; i != s.size(); ++i)
	{
		if (expand && s[i] == '\n')
		{
			out.push_back('\r');
		}
		if (!expand && s[i] == '\r' && i + 1 != s.size() && s[i + 1] == '\n')
		{
			++i;
		}
		out.push_back(s[i]);
	}
	return out;
}

/** @brief Builds the same logical input categories for every destination type. */
template <typename F>
void with_input(std::string_view kind, std::string const &data, int fd, F function) FAST_IO_BENCH_THROWS
{
	if (kind == "view")
	{
		fast_io::ibuffer_view source{data};
		function(source);
	}
	else
	{
		check(::lseek(fd, 0, SEEK_SET) == 0);
		fast_io::posix_io_observer raw{fd};
		if (kind == "raw")
		{
			function(raw);
		}
		else if (kind == "buffer")
		{
			fast_io::ibuf_file source{::dup(fd)};
			function(source);
		}
		else
		{
			check(kind == "stack");
			using fast_io::transcoders::crlf_to_lf;
			auto source{fast_io::make_itranscoder(raw, crlf_to_lf{}, crlf_to_lf{})};
			function(source);
		}
	}
}

/** @brief Checks the physical sink cursor after flushing, including both layers of an expanding stream. */
template <typename F>
void with_output(std::string_view kind, std::string &data, int fd, std::size_t size, F function) FAST_IO_BENCH_THROWS
{
	if (kind == "view")
	{
		fast_io::obuffer_view sink{data};
		function(sink);
		check(sink.size() == size);
	}
	else
	{
		check(::lseek(fd, 0, SEEK_SET) == 0);
		fast_io::posix_io_observer raw{fd};
		if (kind == "raw")
		{
			function(raw);
		}
		else if (kind == "buffer")
		{
			fast_io::obuf_file sink{::dup(fd)};
			function(sink);
		}
		else
		{
			check(kind == "stack");
			using fast_io::transcoders::lf_to_crlf;
			auto sink{fast_io::make_otranscoder(raw, lf_to_crlf{}, lf_to_crlf{})};
			function(sink);
			fast_io::operations::output_stream_finish(sink);
		}
		check(::lseek(fd, 0, SEEK_CUR) == static_cast<off_t>(size));
	}
}

/** @brief Uses the input-first public spelling in each of the four marking configurations. */
template <typename I, typename O>
auto transmit(int mark, I &in, O &out) FAST_IO_BENCH_THROWS
{

	switch (mark)
	{
	case 0:
		return fast_io::io::transmit(in, out).transmitted;
	case 1:
		return fast_io::io::transmit(::fast_io::async::async(in), out).get().transmitted;
	case 2:
		return fast_io::io::transmit(in, ::fast_io::async::async(out)).get().transmitted;
	default:
		return fast_io::io::transmit(::fast_io::async::async(in), ::fast_io::async::async(out)).get().transmitted;
	}
}

/** @brief Measures repeated complete transfers and verifies count, output length and all physical bytes. */
int run(int argc, char **argv) FAST_IO_BENCH_THROWS
{
	if (argc != 7)
	{
		return 2;
	}
	std::string_view source{argv[1]}, sink{argv[2]};
	int mark{std::stoi(argv[3])};
	auto n{std::stoul(argv[4])}, repetitions{std::stoul(argv[5])};
	std::string raw(n, 'a');
	for (std::size_t i{}; i != n; ++i)
	{
		raw[i] = "Q\r\r\na\nZ\r"[i % 8];
	}
	auto logical{source == "stack" ? newline(newline(raw, false), false) : raw};
	auto expected{sink == "stack" ? newline(newline(logical, true), true) : logical};
	std::string bytes(expected.size() + 1u, '?');
	auto input{async_benchmark::temporary(argv[6])}, output{async_benchmark::temporary(argv[6])};
	async_benchmark::transfer_all<true>(input.fd, raw.data(), raw.size());
	double seconds{};
	auto one = [&]() FAST_IO_BENCH_THROWS {
		if (mark == 4)
		{
			// A compiler fence makes each separate standard-library memmove visible to the benchmark.
			check(source == "view" && sink == "view");
			std::memmove(bytes.data(), raw.data(), n);
		}
		else
		{
			with_input(source, raw, input.fd, [&](auto &in) FAST_IO_BENCH_THROWS {
				with_output(sink, bytes, output.fd, expected.size(), [&](auto &out) FAST_IO_BENCH_THROWS {
					check(transmit(mark, in, out) == logical.size());
				});
			});
		}
		std::atomic_signal_fence(std::memory_order_seq_cst);
	};
	one();
	auto start{clock_type::now()};
	for (std::size_t i{}; i != repetitions; ++i)
	{
		one();
	}
	seconds = std::chrono::duration<double>(clock_type::now() - start).count();
	if (sink != "view")
	{
		check(::lseek(output.fd, 0, SEEK_END) == static_cast<off_t>(expected.size()));
		check(::lseek(output.fd, 0, SEEK_SET) == 0);
		async_benchmark::transfer_all<false>(output.fd, bytes.data(), expected.size());
	}
	check(bytes.back() == '?' && std::equal(expected.begin(), expected.end(), bytes.begin()));
	std::printf("%s,%s,%d,%zu,%zu,%zu,%zu,%.9f\n", argv[1], argv[2], mark, raw.size(), logical.size(), expected.size(), repetitions, seconds);
	return 0;
}
} // namespace

/** @brief Enters the selected exception ABI and returns failure on any incorrect transfer. */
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
