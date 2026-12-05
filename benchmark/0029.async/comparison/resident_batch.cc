/** @file @brief Measures workers, CPU time and completion of independently buffered roots on a Linux issuer. */
#include "record_fixture.h"
#include <array>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <fstream>
#include <vector>

namespace
{

using fields = std::array<unsigned, 3>;

/** @brief Counts live Linux threads before and after submission while the issuing context is alive. */
unsigned threads()
{
	std::ifstream stream{"/proc/self/status"};
	std::string key;
	while (stream >> key)
	{
		if (key == "Threads:")
		{
			unsigned n{};
			stream >> n;
			return n;
		}
		std::getline(stream, key);
	}
	std::abort();
}

/** @brief Reads issuer or process CPU time in nanoseconds. */
long long ticks(clockid_t id)
{
	timespec t{};
	check(clock_gettime(id, &t) == 0);
	return t.tv_sec * 1000000000LL + t.tv_nsec;
}

/** @brief Retains independent data and one stream per submitted root. */
template <bool Scan>
struct lane
{
	using stream_type = std::conditional_t<Scan, fast_io::basic_ibuf<fast_io::ibuffer_view>, fast_io::basic_obuf<fast_io::obuffer_view>>;
	std::string bytes;
	stream_type stream;
	fields values{};
	explicit lane(unsigned count) : bytes(Scan ? reference(count + 1u, false) : std::string((count + 1u) * 15ull, '\0')),
									stream(std::conditional_t<Scan, fast_io::ibuffer_view, fast_io::obuffer_view>{bytes})
	{
		if constexpr (Scan)
		{
			fast_io::io::scan(stream, values[0], values[1], values[2]);
		}
		else
		{
			fast_io::io::print(stream, 123, " ", value(0), " 456\n");
		}
	}

	/** @brief Submits one operation while its device and scan targets remain alive. */
	auto issue(unsigned i)
	{
		if constexpr (Scan)
		{
			return fast_io::io::scan(::fast_io::mnp::async(stream), values[0], values[1], values[2]);
		}
		else
		{
			return fast_io::io::print(::fast_io::mnp::async(stream), 123, " ", value(i), " 456\n");
		}
	}
};

/** @brief Starts all named operations together and explicitly observes every result before reusing a lane. */
template <bool Scan, std::size_t... I>
void batch(std::vector<lane<Scan>> &streams, unsigned i, std::index_sequence<I...>)
{
	std::array work{streams[I].issue(i)...};
	fast_io::async::details::run(work[I]...);
	(work[I].get(), ...);
}

/** @brief Starts with a resident window in every lane and verifies all bytes or fields. */
template <bool Scan, std::size_t N>
void measure(unsigned repetitions)
{
	std::vector<lane<Scan>> streams;
	streams.reserve(N);
	for (std::size_t i{}; i != N; ++i)
	{
		streams.emplace_back(repetitions);
	}
	auto initial{threads()};
	auto cpu{ticks(CLOCK_THREAD_CPUTIME_ID)}, process{ticks(CLOCK_PROCESS_CPUTIME_ID)};
	auto start{clock_type::now()};
	for (unsigned i{1}; i <= repetitions; ++i)
	{
		batch(streams, i, std::make_index_sequence<N>{});
		if constexpr (Scan)
		{
			for (auto const &s : streams)
			{
				check(s.values == fields{123, value(i), 456});
			}
		}
	}
	auto ns{std::chrono::duration_cast<std::chrono::nanoseconds>(clock_type::now() - start).count()};
	cpu = ticks(CLOCK_THREAD_CPUTIME_ID) - cpu;
	process = ticks(CLOCK_PROCESS_CPUTIME_ID) - process;
	auto final{threads()};
	if constexpr (!Scan)
	{
		for (auto &s : streams)
		{
			fast_io::operations::output_stream_buffer_flush(s.stream);
			check(s.bytes == reference(repetitions + 1u, false));
		}
	}
	std::printf("%zu,%u,%u,%u,%lld,%lld,%lld\n", N, repetitions, initial, final, static_cast<long long>(ns), cpu, process);
}
} // namespace
/** @brief Selects a fixed batch size to measure the library's internal multi-root issuer. */
int main(int argc, char **argv)
{
	if (argc != 4)
	{
		return 2;
	}
	auto lanes{std::strtoul(argv[2], nullptr, 10)}, n{std::strtoul(argv[3], nullptr, 10)};
	if (!n || n > 8000u)
	{
		return 2;
	}
	auto run = [&]<bool Scan>() {
		switch (lanes)
		{
		case 1:
			measure<Scan, 1>(n);
			break;
		case 8:
			measure<Scan, 8>(n);
			break;
		case 32:
			measure<Scan, 32>(n);
			break;
		case 64:
			measure<Scan, 64>(n);
			break;
		default:
			std::abort();
		}
	};
	if (!std::strcmp(argv[1], "scan"))
	{
		run.template operator()<true>();
	}
	else if (!std::strcmp(argv[1], "print"))
	{
		run.template operator()<false>();
	}
	else
	{
		return 2;
	}
}
