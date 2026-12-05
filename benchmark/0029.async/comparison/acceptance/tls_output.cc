/** @file @brief Compares checked TLS 1.3 application writes against a common direct OpenSSL receiver on Linux. */
#include <fast_io.h>
#include <fast_io_tls.h>
#include "../transform-matrix/meter.h"
#include <algorithm>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <latch>
#include <string_view>
#include <thread>
#include <vector>
#include <sys/socket.h>

namespace
{
namespace sec = fast_io::secure;
using ssl_owner = sec::details::owner<SSL, SSL_free>;

void check(bool condition)
{
	if (!condition)
	{
		std::abort();
	}
}

/** @brief Samples application-thread CPU time independently of the receiver and any backend work. */
std::uint64_t issuer_ns()
{
	timespec t{};
	check(clock_gettime(CLOCK_THREAD_CPUTIME_ID, &t) == 0);
	return static_cast<std::uint64_t>(t.tv_sec) * 1000000000u + static_cast<unsigned>(t.tv_nsec);
}

/** @brief Runs one authenticated connection. Both peers share the measured CPU affinity. Handshake and validation surround timing. */
void sample(unsigned round, unsigned index, std::size_t size, char const *ca, char const *chain, char const *key)
{
#ifdef FAST_IO_MATRIX_PROFILE
	// Extend each profile window so that hardware sampling can resolve the application and wire paths.
	constexpr std::size_t total{256u << 20};
#else
	constexpr std::size_t total{16u << 20};
#endif
	std::vector<char> block(size), received(total);
	for (std::size_t i{}; i != size; ++i)
	{
		block[i] = static_cast<char>((i * 17u + (i >> 5u)) & 255u);
	}
	int fd[2];
	check(socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, fd) == 0);
	auto server = sec::details::tls_context(true);
	sec::details::identity(server.get(), {chain, key});
	std::latch connected{1}, delivered{1};
	std::thread peer([&] {
		fast_io::posix_file wire{fd[1]};
		ssl_owner tls{SSL_new(server.get())};
		check(tls && SSL_set_fd(tls.get(), fd[1]) == 1 && SSL_accept(tls.get()) == 1);
		check(SSL_version(tls.get()) == TLS1_3_VERSION);
		connected.count_down();
		for (std::size_t n{}; n < total;)
		{
			std::size_t piece{};
			check(SSL_read_ex(tls.get(), received.data() + n, total - n, &piece) == 1 && piece);
			n += piece;
		}
		delivered.count_down();
	});
	auto measure = [&](auto write) {
		connected.wait();
		auto meter = matrix_meter();
		std::vector<std::uint64_t> issue(total / size);
		auto cpu = issuer_ns();
		auto measurement = matrix_begin(meter);
		for (auto &latency : issue)
		{
			write(latency);
		}
		delivered.wait();
		auto cycles = matrix_end(meter, &measurement);
		auto elapsed = measurement.ns;
		cpu = issuer_ns() - cpu;
		::close(meter);
		std::sort(issue.begin(), issue.end());
		constexpr char const *names[]{"OpenSSL SSL_write_ex", "fast_io sync", "fast_io TLS marked",
									  "fast_io socket marked", "fast_io TLS and socket marked"};
		std::printf("%u,%s,%zu,%zu,%llu,%llu,%llu,%llu,%llu\n", round, names[index], size, total,
					static_cast<unsigned long long>(elapsed), static_cast<unsigned long long>(cycles),
					static_cast<unsigned long long>(cpu), static_cast<unsigned long long>(issue[issue.size() / 2]),
					static_cast<unsigned long long>(issue[(issue.size() - 1) * 99 / 100]));
	};
	fast_io::posix_file client{fd[0]};
	if (!index)
	{
		auto context = sec::details::tls_context(false);
		sec::details::trust(context.get(), ca);
		SSL_CTX_set_verify(context.get(), SSL_VERIFY_PEER, nullptr);
		ssl_owner tls{SSL_new(context.get())};
		check(tls != nullptr);
		X509_VERIFY_PARAM_set_hostflags(SSL_get0_param(tls.get()),
										X509_CHECK_FLAG_NO_PARTIAL_WILDCARDS | X509_CHECK_FLAG_NEVER_CHECK_SUBJECT);
		check(SSL_set_fd(tls.get(), fd[0]) == 1 && SSL_set1_host(tls.get(), "localhost") == 1 &&
			  SSL_set_tlsext_host_name(tls.get(), "localhost") == 1 && SSL_connect(tls.get()) == 1);
		check(SSL_get_verify_result(tls.get()) == X509_V_OK && SSL_version(tls.get()) == TLS1_3_VERSION);
		measure([&](auto &latency) {
			auto start = matrix_ns();
			std::size_t n{};
			check(SSL_write_ex(tls.get(), block.data(), size, &n) == 1 && n == size);
			latency = matrix_ns() - start;
		});
	}
	else
	{
		sec::tls_client_context context{ca};
		using fast_io::mnp::async;
		auto run = [&]<bool mark_tls>(auto &tls) {
			tls.handshake();
			measure([&](auto &latency) {
				auto start{matrix_ns()};
				auto value{fast_io::mnp::strvw(block.data(), block.data() + block.size())};
				// Mark the session independently of the socket retained by its descriptor.
				auto issue = [&]() -> decltype(auto) {
					if constexpr (mark_tls)
					{
						return fast_io::io::print(async(tls), value);
					}
					else
					{
						return fast_io::io::print(tls, value);
					}
				};
				using wire = typename ::std::remove_reference_t<decltype(tls)>::decorated_stream_type;
				static_assert(::std::is_void_v<decltype(issue())> == (!mark_tls && !fast_io::async::annotated_operand<wire>));
				if constexpr (::std::is_void_v<decltype(issue())>)
				{
					issue();
					latency = matrix_ns() - start;
				}
				else
				{
					auto job{issue()};
					latency = matrix_ns() - start;
					job.get();
				}
			});
		};
		if (index < 3)
		{
			auto tls{sec::tls_client(client, context, "localhost")};
			if (index == 1)
			{
				run.template operator()<false>(tls);
			}
			else
			{
				run.template operator()<true>(tls);
			}
		}
		else
		{
			auto tls{sec::tls_client(async(client), context, "localhost")};
			if (index == 3)
			{
				run.template operator()<false>(tls);
			}
			else
			{
				run.template operator()<true>(tls);
			}
		}
	}
	peer.join();
	for (std::size_t i{}; i < total; i += size)
	{
		check(std::memcmp(block.data(), received.data() + i, size) == 0);
	}
}
} // namespace

/** @brief Accepts the fixture CA, chain and key. Select a round for paired timing or one engine for profiling. */
int main(int argc, char **argv)
{
	if (argc < 4 || !std::getenv("MATRIX_CPU"))
	{
		return 2;
	}
	std::signal(SIGPIPE, SIG_IGN);
	std::puts("round,engine,record_bytes,bytes,elapsed_ns,cycles,issuer_ns,return_p50_ns,return_p99_ns");
	unsigned first{}, last{9u}, engine{5u};
	if (argc == 6)
	{
		::std::string_view flag{argv[4]}, selected{argv[5]};
		if (selected.size() != 1 || selected[0] < '0' || selected[0] > '8')
		{
			return 2;
		}
		auto const number{static_cast<unsigned>(selected[0] - '0')};
		if (flag == "--round")
		{
			first = number;
			last = first + 1;
		}
		else if (flag == "--engine" && number < 5)
		{
			engine = number;
		}
		else
		{
			return 2;
		}
	}
	for (unsigned r{first}; r != last; ++r)
	{
		for (auto size : {4096u, 65536u})
		{
			for (unsigned i{}; i != 5; ++i)
			{
				auto const pick{(i + r) % 5};
				if (engine == 5 || pick == engine)
				{
					sample(r, pick, size, argv[1], argv[2], argv[3]);
				}
			}
		}
	}
}
