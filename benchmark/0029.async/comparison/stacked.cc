/** @file @brief Measures four mark placements through two existing newline decoders and two encoders. */
#include <fast_io.h>
#include "workload.h"

namespace async_benchmark
{
/** @brief Counts the physical newlines once so the expanded public-domain result can be checked separately. */
struct text_lane : lane
{
	::std::size_t added{};
	/** @brief Reads the seeded file before timing and records the two inserted CR bytes per LF. */
	text_lane(char const *directory, ::std::size_t size, unsigned seed) : lane(directory, size, seed)
	{
		for (::std::size_t offset{}; offset != size;)
		{
			auto const length{::std::min(block_size, size - offset)};
			auto const n{::pread(input.fd, buffer.data(), length, static_cast<::off_t>(offset))};
			check(n > 0);
			added += 2u * static_cast<::std::size_t>(::std::count(buffer.begin(), buffer.begin() + n, '\n'));
			offset += static_cast<::std::size_t>(n);
		}
	}
};

/** @brief Runs independent stateful newline layers and verifies the logical and physical lengths agree. */
template <bool MarkInput, bool MarkOutput>
void transfer_text(text_lane &item)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	using ::fast_io::transcoders::lf_to_crlf;
	using ::fast_io::transcoders::crlf_to_lf;
	auto source{::fast_io::make_itranscoder(::fast_io::posix_io_observer{item.input.fd}, lf_to_crlf{}, lf_to_crlf{})};
	auto sink{::fast_io::make_otranscoder(::fast_io::posix_io_observer{item.output.fd}, crlf_to_lf{}, crlf_to_lf{})};
	::fast_io::transmit_result count;
	if constexpr (MarkInput && MarkOutput)
	{
		count = ::fast_io::io::transmit(::fast_io::async::async(source), ::fast_io::async::async(::std::move(sink))).get();
	}
	else if constexpr (MarkInput)
	{
		count = ::fast_io::io::transmit(::fast_io::async::async(source), ::std::move(sink)).get();
	}
	else if constexpr (MarkOutput)
	{
		count = ::fast_io::io::transmit(source, ::fast_io::async::async(::std::move(sink))).get();
	}
	else
	{
		count = ::fast_io::io::transmit(source, ::std::move(sink));
	}
	check(count.transmitted >= item.added);
	item.total = count.transmitted - item.added;
}
} // namespace async_benchmark

/** @brief Checks a complete four-layer round trip on one regular-file lane for the requested mark placement. */
int main(int argc, char **argv)
{
	using namespace async_benchmark;
	return main_impl(argc, argv, []<unsigned N>(char const *mode, char const *directory, ::std::size_t bytes, unsigned repetitions) {
		check(N == 1);
		measure<text_lane>(mode, directory, bytes, N, repetitions, [mode](auto &lanes) {
#if defined(__HERBCEPTIONS__)
			try
			{
#endif
				auto &lane{lanes.front()};
				if (::std::strcmp(mode, "both") == 0)
					transfer_text<true, true>(lane);
				else if (::std::strcmp(mode, "input") == 0)
					transfer_text<true, false>(lane);
				else if (::std::strcmp(mode, "output") == 0)
					transfer_text<false, true>(lane);
				else
				{
					check(::std::strcmp(mode, "sync") == 0);
					transfer_text<false, false>(lane);
				}
#if defined(__HERBCEPTIONS__)
			}
			catch throws(::std::error error)
			{
				::std::fprintf(stderr, "transcoder failed (%zu)\n", error.code());
				::std::abort();
			}
#endif
		});
	});
}
