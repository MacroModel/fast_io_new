/** @file @brief Checks that peer rejection is observable in every exception configuration. */
#include <fast_io.h>
#include <fast_io_crypto/secure/tls.h>
#include <fast_io_unit/protocol_async.h>
#include <fast_io_crypto/secure/aead.h>
#include <array>
#include <csignal>
#include <cstdlib>
#include <cstdio>
#include <cstring>
#include <thread>
#include <sys/socket.h>
#include <unistd.h>

namespace
{
/** @brief Keeps assertions live in optimized exception-ABI builds. */
void check(bool ok)
{
	if (!ok)
	{
		std::abort();
	}
}

/** @brief A raw OpenSSL peer reads the fatal alert sent by the verifying fast_io client. */
void peer(int fd, fast_io::secure::tls_credentials cred)
{
	fast_io::native_file wire{fd};
	fast_io::secure::details::owner<SSL_CTX, SSL_CTX_free> ctx{SSL_CTX_new(TLS_server_method())};
	check(ctx && SSL_CTX_use_certificate_chain_file(ctx.get(), cred.chain_file) == 1 &&
		  SSL_CTX_use_PrivateKey_file(ctx.get(), cred.private_key_file, SSL_FILETYPE_PEM) == 1);
	fast_io::secure::details::owner<SSL, SSL_free> ssl{SSL_new(ctx.get())};
	check(ssl && SSL_set_fd(ssl.get(), fd) == 1);
	check(SSL_accept(ssl.get()) != 1);
}

/** @brief Checks the portable failure edge before any plaintext or successful handshake can be published. */
void poll_error(fast_io::secure::tls_client_context const &context, fast_io::secure::tls_credentials cred)
{
	int fds[2];
	check(::socketpair(AF_UNIX, SOCK_STREAM, 0, fds) == 0);
	fast_io::native_file wire{fds[0]};
	std::thread remote(peer, fds[1], cred);
	fast_io::basic_protocol_session session{fast_io::secure::tls_engine{context, "wrong.example", 37}};
	auto op = session.start({fast_io::protocol_action::handshake});
	for (;;)
	{
		auto event = op.poll();
		if (event.edge == fast_io::protocol_edge::failed)
		{
			check(event.error == fast_io::secure::errc::peer_identity && op.poll().error == event.error);
			break;
		}
		if (event.edge == fast_io::protocol_edge::receive)
		{
			auto n = ::read(fds[0], event.receive, event.size);
			check(n >= 0);
			op.commit(static_cast<std::size_t>(n));
		}
		else
		{
			check(event.edge == fast_io::protocol_edge::send);
			auto n = ::write(fds[0], event.send, event.size);
			check(n > 0);
			op.commit(static_cast<std::size_t>(n));
		}
	}
	remote.join();
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
/** @brief Verifies the coroutine consumer receives the native ABI's exception on failed TLS verification. */
void async_error(fast_io::secure::tls_client_context const &context, fast_io::secure::tls_credentials cred)
{
	int fds[2];
	check(::socketpair(AF_UNIX, SOCK_STREAM, 0, fds) == 0);
	auto file = fast_io::secure::make_tls_client(fast_io::native_file{fds[0]}, context, "wrong.example");
	std::thread remote(peer, fds[1], cred);
	bool caught{};
	try
	{
		(void)fast_io::io::handshake(fast_io::mnp::async(file)).get();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(std::error e)
	{
		caught = e == std::errc::protocol_error;
	}
#else
	catch (fast_io::error e)
	{
		caught = e == fast_io::secure::errc::peer_identity;
	}
#endif
	check(caught);
	remote.join();
}

/** @brief A joined failed handshake preserves its start and leaves its application stage unreached. */
void marked_error(fast_io::secure::tls_client_context const &context, fast_io::secure::tls_credentials cred)
{
	namespace ax = fast_io::async;
	int fds[2];
	check(::socketpair(AF_UNIX, SOCK_STREAM, 0, fds) == 0);
	auto file{fast_io::secure::tls_client(::fast_io::mnp::async(fast_io::native_file{fds[0]}), context, "wrong.example")};
	std::thread remote(peer, fds[1], cred);
	auto job{fast_io::io::print(::fast_io::mnp::async(file), "private payload")};
	bool caught{};
	try
	{
		job.get();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(std::error e)
	{
		caught = e == std::errc::protocol_error;
	}
#else
	catch (fast_io::error e)
	{
		caught = e == fast_io::secure::errc::peer_identity;
	}
#endif
	check(caught && job.state(ax::output_point<0>) == ax::point_state::started &&
		  job.state(ax::output_point<1>) == ax::point_state::unreached);
	remote.join();
}
#endif

/** @brief Exercises successful AEAD issue and checked finish without requiring a particular EH ABI. */
void records()
{
	std::array<char, 256> encoded{};
	fast_io::obuffer_view dest{encoded};
	std::array<std::byte, 32> key{};
	auto output = fast_io::secure::make_aead_output<64>(dest, key, 24);
	fast_io::io::print(output, "abcdefgh");
	output.finish();
	fast_io::ibuffer_view src{encoded.data(), encoded.data() + dest.size()};
	auto input = fast_io::secure::make_aead_input<64>(src, key);
	char clear[8]{};
	fast_io::operations::read_all(input, clear, clear + 8);
	input.drain_and_finish();
	check(!std::memcmp(clear, "abcdefgh", 8));
}
} // namespace

/** @brief Runs the same verified peer rejection against a fresh local certificate fixture. */
int main(int argc, char **argv)
{
	check(argc == 7);
	std::signal(SIGPIPE, SIG_IGN);
	fast_io::secure::tls_client_context client{argv[1]};
	fast_io::secure::tls_credentials server{argv[2], argv[3]};
	poll_error(client, server);
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
	async_error(client, server);
	marked_error(client, server);
#endif
	records();
	std::puts("PASS TLS verified failure edge and AEAD round trip");
}
