/** @file @brief Verifies the identity, order and lifetime of observable starts across two real TLS 1.3 sessions. */
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto/secure/tls_psk.h>
#include <fast_io_unit/protocol_async.h>
#include <array>
#include <cstdlib>
#include <thread>
#include <sys/socket.h>

namespace
{
namespace ax = fast_io::async;
namespace sec = fast_io::secure;
using stage = fast_io::protocol_stage;

/** @brief Keeps assertions active on optimized builds. */
void check(bool condition) noexcept
{
	if (!condition)
	{
		std::abort();
	}
}

/** @brief Stops the root in a nested provider and leaves the final result with its original owner. */
template <auto Point, typename Operation>
ax::task<void> observe(Operation &operation)
{
	auto status = co_await operation.template when_started<Point>();
	check(!status.done() && status.state(Point) == ax::point_state::started);
}

/** @brief Applies two independent, test-only external PSKs and authenticates the payload through both layers. */
void nested(bool batch)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	int sockets[2];
	check(!::socketpair(AF_UNIX, SOCK_STREAM, 0, sockets));
	std::array<std::byte, 32> key1{}, key2{};
	for (unsigned i{}; i != 32; ++i)
	{
		key1[i] = static_cast<std::byte>(i + 1u);
		key2[i] = static_cast<std::byte>(i + 64u);
	}
	constexpr std::array id{std::byte{'t'}, std::byte{'1'}};
	sec::tls13_external_psk a{id, key1}, b{id, key2};
	std::thread peer([&] {
		fast_io::native_file wire{sockets[1]};
		auto inner{sec::tls_server(wire, a)};
		auto outer{sec::tls_server(inner, b)};
		std::array<char, 5> text{};
		fast_io::operations::read_all(outer, text.begin(), text.end());
		check(std::string_view{text.data(), text.size()} == "42:ok");
	});
	fast_io::native_file wire{sockets[0]};
	auto inner{sec::tls_client(::fast_io::mnp::async(wire), a)};
	auto outer{sec::tls_client(::fast_io::mnp::async(inner), b)};
	auto job{fast_io::io::print(::fast_io::mnp::async(outer), 42, ":ok")};
	using graph = decltype(job)::observable_points;
	static_assert(graph::count == 5 && ax::point_precedes<graph>(ax::output_point<0>, ax::output_point<1>) &&
				  ax::point_precedes<graph>(ax::output_point<2>, ax::output_point<3>));
	// The outer handshake uses the inner application stream for both send and receive traffic.
	observe<ax::output_point<0>>(job).get();
	check(job.state(ax::output_point<2>) == ax::point_state::pending);
	observe<ax::output_point<2>>(job).get();
	observe<ax::output_point<3>>(job).get();
	observe<ax::output_point<1>>(job).get();
	if (batch)
	{
		ax::details::run(job);
	}
	job.get();
	for (unsigned d{}; d != 4; ++d)
	{
		check(job.state({ax::point_side::output, d}) == ax::point_state::started);
	}
	check(job.state(ax::output_point<4>) == ax::point_state::complete);
	peer.join();
}
} // namespace

/** @brief Checks both direct and batched joins of a producer parked several coroutine frames below its owner. */
int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		nested(false);
		nested(true);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	nested(false);
	nested(true);
#endif
}
