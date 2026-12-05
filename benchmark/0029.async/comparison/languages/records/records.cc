/** @file @brief Runs the checked language record fixture through fast_io's public coroutine endpoints. */
#include <fast_io.h>
#include <fast_io_device.h>
#include "record_fixture.h"
#include <fast_io_hosted/async/native_batch_issuer.h>
#include <array>
#include <barrier>
#include <thread>
#include <vector>
#include <chrono>
#include <ctime>
#include <cstdio>
#include <cstdlib>
#include <string>

/** @brief Opens one buffered stream and validates every field while scanning. */
template <bool Scan>
fast_io::async::task<void> lane(std::string path, unsigned count) FAST_IO_BENCH_THROWS
{
	if constexpr (Scan)
	{
		fast_io::ibuf_file in{path};
		for (unsigned i{}; i != count; ++i)
		{
			unsigned a{}, b{}, c{};
			co_await fast_io::io::scan(fast_io::mnp::async(in), a, b, c);
			if (a != 123 || b != 100000u + i % 900000u || c != 456)
			{
				std::abort();
			}
		}
		unsigned extra{};
		try
		{
			co_await fast_io::io::scan(fast_io::mnp::async(in), extra);
			std::abort();
		}
#if defined(__HERBCEPTIONS__)
		catch throws(std::error error)
		{
			if (error != std::parse_errc::end_of_file)
			{
				throw throws error;
			}
		}
#else
		catch (fast_io::error error)
		{
			if (error != fast_io::parse_code::end_of_file)
			{
				throw;
			}
		}
#endif
		in.close();
	}
	else
	{
		fast_io::obuf_file out{path};
		for (unsigned i{}; i != count; ++i)
		{
			co_await fast_io::io::print(fast_io::mnp::async(out), 123, " ", 100000u + i % 900000u, " 456\n");
		}
		// Publish completion only after the final buffered write and descriptor close succeed.
		out.close();
	}
}
#if defined(__linux__)
/** @brief Samples execution charged to the current Linux issuer or its entire process. */
static long long phase_cpu(clockid_t id)
{
	timespec t{};
	if (clock_gettime(id, &t))
	{
		std::abort();
	}
	return t.tv_sec * 1000000000LL + t.tv_nsec;
}
#endif
/** @brief Owns a reusable file issuer with an independent scheduler for each submitted batch. */
template <std::size_t N>
using record_issuer = fast_io::async::details::native_batch_issuer<fast_io::native_thread, void, N>;

/** @brief Measures root construction, optional handoff, and checked completion through file close. */
template <bool Scan, std::size_t... I>
void batch(std::string const &dir, unsigned n, std::index_sequence<I...>, record_issuer<sizeof...(I)> *issuer_thread) FAST_IO_BENCH_THROWS
{
#if defined(__linux__)
	auto measured{std::getenv("FAST_IO_BENCH_PHASES") != nullptr};
	std::chrono::steady_clock::time_point start{}, returned{};
	long long issuer{}, process{};
	if (measured)
	{
		issuer = phase_cpu(CLOCK_THREAD_CPUTIME_ID);
		process = phase_cpu(CLOCK_PROCESS_CPUTIME_ID);
		start = clock_type::now();
	}
#endif
	std::array jobs{lane<Scan>(dir + (Scan ? "/in-" : "/out-") + std::to_string(I), n)...};
	if (issuer_thread != nullptr)
	{
		issuer_thread->submit(std::move(jobs));
#if defined(__linux__)
		if (measured)
		{
			returned = clock_type::now();
		}
#endif
		auto completed{issuer_thread->take()};
		(completed[I].get(), ...);
	}
	else
	{
#if defined(__linux__)
		if (measured)
		{
			returned = clock_type::now();
		}
#endif
		fast_io::async::details::run(jobs[I]...);
		(jobs[I].get(), ...);
	}
#if defined(__linux__)
	if (measured)
	{
		auto end{clock_type::now()};
		auto ns = [&](auto t) { return static_cast<long long>(std::chrono::duration_cast<std::chrono::nanoseconds>(t - start).count()); };
		std::printf("phase,%lld,%lld,%lld,%lld\n", ns(returned), ns(end), phase_cpu(CLOCK_THREAD_CPUTIME_ID) - issuer, phase_cpu(CLOCK_PROCESS_CPUTIME_ID) - process);
	}
#endif
}
/** @brief Starts persistent independent issuers before measuring the same open-through-close file operations. */
template <bool Scan>
static double independently(std::string const &directory, unsigned count, unsigned lanes, unsigned repetitions)
{
	std::barrier start(static_cast<std::ptrdiff_t>(lanes + 1u));
	std::barrier done(static_cast<std::ptrdiff_t>(lanes + 1u));
	std::vector<std::jthread> threads;
	threads.reserve(lanes);
	for (unsigned i{}; i != lanes; ++i)
	{
		threads.emplace_back([&, i] {
			auto const path{directory + (Scan ? "/in-" : "/out-") + std::to_string(i)};
			for (unsigned n{}; n <= repetitions; ++n)
			{
				start.arrive_and_wait();
				lane<Scan>(path, count).get();
				done.arrive_and_wait();
			}
		});
	}
	start.arrive_and_wait();
	done.arrive_and_wait();
	auto const begin{std::chrono::steady_clock::now()};
	for (unsigned n{}; n != repetitions; ++n)
	{
		start.arrive_and_wait();
		done.arrive_and_wait();
	}
	return std::chrono::duration<double>(std::chrono::steady_clock::now() - begin).count();
}

/** @brief Times the same open-through-close interval as the other runtimes. */
static int run(int argc, char **argv) FAST_IO_BENCH_THROWS
{
	if (argc != 6)
	{
		return 2;
	}
	std::string mode{argv[1]}, dir{argv[2]};
	auto lanes = std::stoul(argv[3]);
	auto n = static_cast<unsigned>(std::stoul(argv[4]));
	auto repeats = std::stoul(argv[5]);
	if ((lanes != 1 && lanes != 8) || (mode != "print" && mode != "scan"))
	{
		return 2;
	}
	if (std::getenv("FAST_IO_BENCH_PER_LANE_ISSUER") != nullptr)
	{
		auto const seconds{mode == "scan" ? independently<true>(dir, n, lanes, repeats) : independently<false>(dir, n, lanes, repeats)};
		std::printf("%.9f\n", seconds);
		return 0;
	}
	record_issuer<1> single;
	record_issuer<8> multiple;
	bool const background{std::getenv("FAST_IO_BENCH_NATIVE_ISSUER") != nullptr};
	auto run = [&]<bool Scan>() FAST_IO_BENCH_THROWS {
		if (lanes == 1)
		{
			batch<Scan>(dir, n, std::make_index_sequence<1>{}, background ? &single : nullptr);
		}
		else
		{
			batch<Scan>(dir, n, std::make_index_sequence<8>{}, background ? &multiple : nullptr);
		}
	};
	auto once = [&]() FAST_IO_BENCH_THROWS {
		if (mode == "scan")
		{
			run.template operator()<true>();
		}
		else
		{
			run.template operator()<false>();
		}
	};
	once();
	auto start = std::chrono::steady_clock::now();
	for (unsigned i{}; i != repeats; ++i)
	{
		once();
	}
	std::printf("%.9f\n", std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count());
	return 0;
}

/** @brief Adapts either coroutine exception ABI to the common process entry point. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return run(argc, argv);
	}
	catch throws(::std::error)
	{
		return 1;
	}
#else
	return run(argc, argv);
#endif
}
