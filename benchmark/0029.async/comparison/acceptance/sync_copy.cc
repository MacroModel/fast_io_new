/** @file @brief Times named-file synchronous transmit and the byte-equivalent userspace strategies. */
#include <fast_io.h>
#include "../counter_window.h"

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <thread>
#include <vector>

namespace
{

/** @brief Runs one freshly opened file pair through the selected stream protocol. */
void copy_lane(char const *directory, unsigned index)
{
	std::string path{directory};
	auto const suffix{std::to_string(index)};
	auto input_path{path + "/in-" + suffix};
	auto output_path{path + "/out-" + suffix};
	::fast_io::posix_file input(::fast_io::mnp::os_c_str(input_path.c_str()), ::fast_io::open_mode::in);
#if defined(FAST_IO_BENCH_EXISTING_EMPTY_OUTPUT)
	// The driver has already truncated this named output outside the measurement window.
	constexpr auto output_mode{::fast_io::open_mode::in | ::fast_io::open_mode::out | ::fast_io::open_mode::follow};
#else
	constexpr auto output_mode{::fast_io::open_mode::out};
#endif
	::fast_io::posix_file output(::fast_io::mnp::os_c_str(output_path.c_str()), output_mode);
#if defined(FAST_IO_BENCH_TRANSCODE)
	using ::fast_io::transcoders::crlf_to_lf;
	using ::fast_io::transcoders::lf_to_crlf;
	auto source{::fast_io::make_itranscoder(::fast_io::posix_io_observer{input.fd}, lf_to_crlf{}, lf_to_crlf{})};
	auto sink{::fast_io::make_otranscoder(::fast_io::posix_io_observer{output.fd}, crlf_to_lf{}, crlf_to_lf{})};
	// Pass the output owner so transmit completes both output stages, including their terminal suffix.
	::fast_io::io::transmit(source, ::std::move(sink));
#elif defined(FAST_IO_BENCH_IN_MEMORY_COPY)
	// Benchmark the ordinary byte-read/write protocol using the library's own generic implementation.
	auto source{::fast_io::operations::input_stream_ref(input)};
	auto sink{::fast_io::operations::output_stream_ref(output)};
	::fast_io::details::transmit_until_eof_main_impl(sink, source);
#else
	::fast_io::io::transmit(input, output);
#endif
	input.close();
	output.close();
}

/** @brief Opens independent file descriptions for every lane and joins only after all closes. */
void copy_batch(char const *directory, unsigned lanes)
{
	if (lanes == 1)
	{
		copy_lane(directory, 0);
		return;
	}
	::std::vector<::std::jthread> tasks;
	tasks.reserve(lanes);
	for (unsigned index{}; index != lanes; ++index)
	{
		tasks.emplace_back(copy_lane, directory, index);
	}
}

} // namespace

/** @brief Counts hardware events only around each open-to-EOF and close workload. */
int main(int argc, char **argv)
{
	if (argc != 4)
	{
		return 2;
	}
	auto const lanes{static_cast<unsigned>(::std::strtoul(argv[2], nullptr, 10))};
	auto const repeats{static_cast<unsigned>(::std::strtoul(argv[3], nullptr, 10))};
	if (lanes == 0 || lanes > 64 || repeats == 0)
	{
		return 2;
	}
	::fast_io_bench::counter_window counter;
	counter.change("enable\n");
	auto const start{::std::chrono::steady_clock::now()};
	for (unsigned run{}; run != repeats; ++run)
	{
		copy_batch(argv[1], lanes);
	}
	auto const elapsed{::std::chrono::duration<double>(::std::chrono::steady_clock::now() - start).count()};
	counter.change("disable\n");
	::std::printf("%.9f\n", elapsed);
}
