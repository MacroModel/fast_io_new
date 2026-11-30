/** @file @brief Measures identically driven verified stream round trips for every asynchronous server. */
#include "counter_window.h"
#include <algorithm>
#include <array>
#include <barrier>
#include <cerrno>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <signal.h>
#include <sys/socket.h>
#include <thread>
#include <unistd.h>
#include <vector>

namespace
{
using clock_type = std::chrono::steady_clock;
constexpr unsigned warmup{16u};
struct endpoints { int input; int output; };

/** @brief Completes an exact byte range using the same blocking peer for each test engine. */
template<bool Write>
void exact(int fd, char *ptr, std::size_t length)
{
	while (length != 0)
	{
		auto result{Write ? ::write(fd, ptr, length) : ::read(fd, ptr, length)};
		if (result < 0 && errno == EINTR) continue;
		if (result <= 0) std::abort();
		ptr += result;
		length -= static_cast<std::size_t>(result);
	}
}

/** @brief Emits one distinct message and verifies every returned byte before the next request. */
void exchange(endpoints pair, char *source, char *sink, std::size_t length, unsigned number)
{
	std::memcpy(source, &number, sizeof(number));
	exact<true>(pair.output, source, length);
	exact<false>(pair.input, sink, length);
	if (std::memcmp(source, sink, length) != 0) std::abort();
}

/** @brief Warms a lane, times individual round trips, and signals EOF after the shared window. */
void lane(endpoints pair, std::size_t length, unsigned salt, std::vector<double> &latency,
	std::barrier<> &ready, std::barrier<> &start, std::barrier<> &done)
{
	std::vector<char> source(length), sink(length);
	for (std::size_t i{}; i != length; ++i)
	{
		source[i] = static_cast<char>((i * 29u + i / 31u + salt) & 255u);
	}
	for (unsigned i{}; i != warmup; ++i) exchange(pair, source.data(), sink.data(), length, i);
	ready.arrive_and_wait();
	start.arrive_and_wait();
	for (unsigned i{}; i != latency.size(); ++i)
	{
		auto const begin{clock_type::now()};
		exchange(pair, source.data(), sink.data(), length, warmup + i);
		latency[i] = std::chrono::duration<double, std::nano>(clock_type::now() - begin).count();
	}
	done.arrive_and_wait();
	if (pair.input == pair.output)
	{
		if (::shutdown(pair.output, SHUT_WR) != 0) std::abort();
	}
	else
	{
		if (::close(pair.output) != 0) std::abort();
	}
	char end;
	if (::read(pair.input, &end, 1) != 0) std::abort();
}
}

/** @brief Reports the batch duration and latency percentiles, excluding startup and teardown. */
int main(int argc, char **argv)
{
	if (argc != 5 && argc != 19) return 2;
	::signal(SIGPIPE, SIG_IGN);
	std::size_t const length{std::strtoul(argv[1], nullptr, 10)}, iterations{std::strtoul(argv[2], nullptr, 10)};
	if (length < sizeof(unsigned) || iterations == 0) return 2;
	auto const count{static_cast<std::size_t>((argc - 3) / 2)};
	std::barrier ready(static_cast<std::ptrdiff_t>(count + 1));
	std::barrier start(static_cast<std::ptrdiff_t>(count + 1));
	std::barrier done(static_cast<std::ptrdiff_t>(count + 1));
	std::vector<std::vector<double>> observations(count, std::vector<double>(iterations));
	std::vector<std::jthread> jobs;
	for (std::size_t i{}; i != count; ++i)
	{
		endpoints pair{std::atoi(argv[3 + 2 * i]), std::atoi(argv[4 + 2 * i])};
		jobs.emplace_back(lane, pair, length, static_cast<unsigned>(i), std::ref(observations[i]),
			std::ref(ready), std::ref(start), std::ref(done));
	}
	ready.arrive_and_wait();
	fast_io_bench::counter_window counters;
	counters.change("enable\n");
	auto const begin{clock_type::now()};
	start.arrive_and_wait();
	done.arrive_and_wait();
	auto const elapsed{std::chrono::duration<double>(clock_type::now() - begin).count()};
	counters.change("disable\n");
	jobs.clear();
	std::vector<double> flat;
	flat.reserve(iterations * count);
	for (auto const &row : observations) flat.insert(flat.end(), row.begin(), row.end());
	std::sort(flat.begin(), flat.end());
	auto percentile = [&](unsigned p) { return flat[(flat.size() - 1) * p / 100]; };
	std::printf("%.9f,%.1f,%.1f,%.1f\n", elapsed, percentile(50), percentile(95), percentile(99));
}
