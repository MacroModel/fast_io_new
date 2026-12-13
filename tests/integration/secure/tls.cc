/** @file @brief Exercises TLS over native and buffered transports, fragmented wire events and independent OpenSSL peers. */
#include <fast_io.h>
#include "exception_checks.h"
#include <fast_io_device.h>
#include <fast_io_crypto/secure/tls.h>
#include <fast_io_unit/protocol_async.h>
#include <fast_io_crypto/secure/aead.h>
#include <algorithm>
#include <array>
#include <chrono>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <latch>
#include <random>
#include <vector>
#include <source_location>
#include <string>
#include <thread>
#include <fcntl.h>
#include <sys/socket.h>
#include <unistd.h>

namespace
{
namespace sec = fast_io::secure;
namespace ops = fast_io::operations;
using action = fast_io::protocol_action;
using edge = fast_io::protocol_edge;

/** @brief Leaves checks enabled independently of NDEBUG. */
void check(bool condition, std::source_location pos = std::source_location::current())
{
	if (!condition)
	{
		std::fprintf(stderr, "%s:%u failed\n", pos.file_name(), pos.line());
		std::_Exit(1);
	}
}

/** @brief Owns both endpoints even through exceptions and peer authentication failures. */
struct endpoints
{
	int fd[2];
	endpoints()
	{
		check(::socketpair(AF_UNIX, SOCK_STREAM, 0, fd) == 0);
	}
	fast_io::native_file take(unsigned i)
	{
		return fast_io::native_file{std::exchange(fd[i], -1)};
	}
	~endpoints()
	{
		for (int n : fd)
		{
			if (n >= 0)
			{
				::close(n);
			}
		}
	}
};

/** @brief Reads to the authenticated end of an application stream. */
std::string read_all(auto &file)
{
	std::string data;
	std::array<char, 131> scratch;
	for (;;)
	{
		auto end = ops::read_some(file, scratch.data(), scratch.data() + scratch.size());
		if (end == scratch.data())
		{
			return data;
		}
		data.append(scratch.data(), static_cast<std::size_t>(end - scratch.data()));
	}
}

/** @brief Delivers the last buffered wire byte while the peer waits for a reply. */
void buffered_wire_prefix()
{
	endpoints pair;
	auto receiver = pair.take(0);
	auto sender = pair.take(1);
	auto flags = ::fcntl(receiver.fd, F_GETFL);
	check(flags != -1 && ::fcntl(receiver.fd, F_SETFL, flags | O_NONBLOCK) == 0);
	fast_io::iobuf_file wire{std::move(receiver)};
	constexpr char sent[]{"xy"};
	ops::write_all(sender, sent, sent + 2);
	std::array<std::byte, 16> bytes{};
	check(ops::read_some_bytes(wire, bytes.data(), bytes.data() + 1) == bytes.data() + 1 &&
		  bytes[0] == std::byte{'x'});
	// The second read must succeed from the get area even though a fresh socket read would return EAGAIN.
	check(ops::read_some_bytes(wire, bytes.data(), bytes.data() + bytes.size()) == bytes.data() + 1 &&
		  bytes[0] == std::byte{'y'});
}

/** @brief Runs a checked half-close on a native transport and a buffered transport, with a nested AEAD stream. */
void nested(sec::tls_server_context const &server_ctx, sec::tls_client_context const &client_ctx) FAST_IO_TEST_THROWS
{
	std::array<std::byte, 32> key{};
	std::string text(30000, 'x');
	for (std::size_t i{}; i < text.size(); ++i)
	{
		text[i] = static_cast<char>(i);
	}
	endpoints pair;
	std::thread server([&, fd = pair.take(1)]() mutable {
		fast_io::iobuf_file buffered{std::move(fd)};
		auto tls = sec::make_tls_server(buffered, server_ctx);
		// Implicit handshake on read must send the server flight in the opposite direction.
		auto input = sec::make_aead_input(tls, key);
		check(read_all(input) == "prefix" + text);
		fast_io::io::print(tls, "received ", text.size(), "\n");
		tls.shutdown();
	});
	auto tls = sec::make_tls_client(pair.take(0), client_ctx, "localhost");
	auto output = sec::make_aead_output(tls, key, 89);
	namespace ax = fast_io::async;
	auto prefix = fast_io::io::print(::fast_io::mnp::async(output), "prefix");
	using graph = decltype(prefix)::observable_points;
	static_assert(graph::kind(ax::output_point<0>) == ax::point_kind::decorator &&
				  graph::kind(ax::output_point<1>) == ax::point_kind::decorator &&
				  graph::kind(ax::output_point<2>) == ax::point_kind::decorator &&
				  graph::kind(ax::output_point<3>) == ax::point_kind::transport);
	prefix.get();
	check(prefix.state(ax::output_point<0>) == ax::point_state::complete &&
		  prefix.state(ax::output_point<1>) == ax::point_state::unavailable &&
		  prefix.state(ax::output_point<2>) == ax::point_state::unavailable &&
		  prefix.state(ax::output_point<3>) == ax::point_state::unused);
	fast_io::ibuffer_view source{text.data(), text.data() + text.size()};
	auto transfer = fast_io::io::transmit(source, ::fast_io::mnp::async(std::move(output)));
	check(transfer.get().transmitted == text.size());
	tls.close_write();
	tls.close_write();
	check(read_all(tls) == "received 30000\n");
	tls.shutdown();
	tls.shutdown();
	server.join();
}

/** @brief Supplies JSON digits in bounded pieces from an owning snapshot. */
struct digits_field
{
	std::string digits;
};

/** @brief Freezes all source characters before the caller can modify the original field. */
digits_field async_print_capture_define(fast_io::io_reserve_type_t<char, digits_field>, digits_field saved)
{
	return saved;
}

/** @brief Tracks how many captured digits have been formatted. */
[[maybe_unused]] constexpr auto async_print_cursor_type(fast_io::io_reserve_type_t<char, digits_field>) noexcept
{
	return fast_io::io_type<std::size_t>;
}

/** @brief Writes at most 79 digits per step so a long argument spans many cooperative steps. */
fast_io::context_print_result<char *> async_print_step_define(fast_io::io_reserve_type_t<char, digits_field>,
															  std::size_t &offset, digits_field const &saved, char *first, char *last) noexcept
{
	auto count = std::min({saved.digits.size() - offset, static_cast<std::size_t>(last - first), std::size_t{79}});
	std::memcpy(first, saved.digits.data() + offset, count);
	offset += count;
	return {first + count, offset == saved.digits.size()};
}

/** @brief Borrows the result location for a newline-terminated JSON record. */
struct line_field
{
	std::string *result;
};

/** @brief Copies the target address, which the caller keeps valid through field commit. */
line_field async_scan_bind_define(fast_io::io_reserve_type_t<char, line_field>, line_field target) noexcept
{
	return target;
}

/** @brief Accumulates scanned characters privately until the complete line is available. */
[[maybe_unused]] constexpr auto async_scan_cursor_type(fast_io::io_reserve_type_t<char, line_field>) noexcept
{
	return fast_io::io_type<std::string>;
}

/** @brief Consumes one authenticated prefix, committing only when the delimiter is reached. */
fast_io::parse_result<char const *> async_scan_step_define(fast_io::io_reserve_type_t<char, line_field>,
														   std::string &pending, line_field const &, char const *first, char const *last)
{
	auto newline = std::find(first, last, '\n');
	pending.append(first, newline);
	if (newline == last)
	{
		return {last, fast_io::parse_code::partial};
	}
	return {newline + 1, fast_io::parse_code::ok};
}

/** @brief Requires a delimiter for a started field and reports ordinary EOF before a new field. */
fast_io::parse_code async_scan_eof_define(fast_io::io_reserve_type_t<char, line_field>,
										  std::string &pending, line_field const &) noexcept
{
	return pending.empty() ? fast_io::parse_code::end_of_file : fast_io::parse_code::invalid;
}

/** @brief Publishes the completed record exactly once at its argument observation point. */
void async_scan_commit_define(fast_io::io_reserve_type_t<char, line_field>, std::string &pending, line_field const &target) noexcept
{
	*target.result = std::move(pending);
}

/** @brief Composes a captured argument and scan binding with authenticated records, TLS and a real socket. */
void value_layers(sec::tls_server_context const &server_ctx, sec::tls_client_context const &client_ctx) FAST_IO_TEST_THROWS
{
	namespace ax = fast_io::async;
	std::array<std::byte, 32> key{};
	for (bool long_record : {false, true})
	{
		std::string const digits(long_record ? 160000u : 2u, '1');
		endpoints pair;
		std::thread peer([&, fd = pair.take(1)]() mutable {
			auto tls = sec::make_tls_server(std::move(fd), server_ctx);
			auto dec = sec::make_aead_input(tls, key);
			using ref = decltype(input_stream_ref_define(dec));
			fast_io::basic_ibuf<ref> input{input_stream_ref_define(dec)};
			std::string result{"pending"};
			auto scan = fast_io::io::scan(::fast_io::mnp::async(input), ::fast_io::mnp::async(line_field{&result}));
			check(result == "pending");
#if defined(__HERBCEPTIONS__)
			try
			{
				scan.get();
			}
			catch throws(std::error)
			{
				check(false);
			}
#else
			scan.get();
#endif
			check(result == "{\"a\":" + digits + "}");
			check(scan.state(ax::argument_point<0>) == ax::point_state::complete);
			check(read_all(input).empty());
			tls.shutdown();
		});
		auto tls = sec::make_tls_client(pair.take(0), client_ctx, "localhost");
		auto enc = sec::make_aead_output(tls, key, 256);
		digits_field field{digits};
		auto print = fast_io::io::print(::fast_io::mnp::async(enc), "{\"a\":", ::fast_io::mnp::async(field), "}\n");
		field.digits = "changed";
		print.get();
		auto lower = long_record ? ax::point_state::complete : ax::point_state::unused;
		check(print.state(ax::argument_point<1>) == ax::point_state::complete &&
			  print.state(ax::output_point<0>) == ax::point_state::complete &&
			  print.state(ax::output_point<1>) == ax::point_state::unavailable &&
			  print.state(ax::output_point<2>) == ax::point_state::unavailable && print.state(ax::output_point<3>) == lower);
		enc.finish();
		tls.close_write();
		tls.shutdown();
		peer.join();
	}
}

/** @brief Exercises a fresh empty TLS close and terminal propagation through an owned TLS child. */
void empty_streams(sec::tls_server_context const &server_ctx, sec::tls_client_context const &client_ctx)
{
	for (bool encrypted : {false, true})
	{
		endpoints pair;
		std::array<std::byte, 32> key{};
		std::thread peer([&, fd = pair.take(1)]() mutable {
			auto tls = sec::make_tls_server(std::move(fd), server_ctx);
			if (encrypted)
			{
				auto reader = sec::make_aead_input(tls, key);
				check(read_all(reader).empty());
			}
			else
			{
				check(read_all(tls).empty());
			}
			tls.shutdown();
		});
		auto client = sec::make_tls_client(pair.take(0), client_ctx, "localhost");
		if (encrypted)
		{
			auto writer = sec::make_aead_output(std::move(client), key);
			writer.finish();
			peer.join();
		}
		else
		{
			client.shutdown();
			peer.join();
		}
	}
}

/** @brief Interoperates with an independently configured SSL peer using SSL_set_fd and a requested KeyUpdate. */
void openssl_peer(sec::tls_client_context const &ctx, sec::tls_credentials cred, bool abrupt) FAST_IO_TEST_THROWS
{
	endpoints pair;
	std::latch observed{1};
	std::thread peer([&, fd = pair.take(1)] {
		sec::details::owner<SSL_CTX, SSL_CTX_free> raw_ctx{SSL_CTX_new(TLS_server_method())};
		check(raw_ctx && SSL_CTX_use_certificate_chain_file(raw_ctx.get(), cred.chain_file) == 1 &&
			  SSL_CTX_use_PrivateKey_file(raw_ctx.get(), cred.private_key_file, SSL_FILETYPE_PEM) == 1);
		sec::details::owner<SSL, SSL_free> s{SSL_new(raw_ctx.get())};
		check(s && SSL_set_fd(s.get(), fd.fd) == 1 && SSL_accept(s.get()) == 1 &&
			  SSL_version(s.get()) == TLS1_3_VERSION);
		char message[8];
		check(SSL_read(s.get(), message, sizeof(message)) == 3 && !std::memcmp(message, "123", 3));
		check(SSL_key_update(s.get(), SSL_KEY_UPDATE_REQUESTED) == 1 && SSL_write(s.get(), "42 ", 3) == 3);
		if (!abrupt)
		{
			int rc = SSL_shutdown(s.get());
			if (!rc)
			{
				rc = SSL_shutdown(s.get());
			}
			check(rc == 1);
		}
		else
		{
			// Keep the read direction alive so the client's fatal alert can be delivered.
			check(::shutdown(fd.fd, SHUT_WR) == 0);
			observed.wait();
		}
	});
	auto tls = sec::make_tls_client(pair.take(0), ctx, "127.0.0.1");
	fast_io::io::print(tls, 123);
	auto buffered = ::fast_io::basic_ibuf<::fast_io::protocol_file_ref<decltype(tls)>>{io_stream_ref_define(tls)};
	unsigned value{};
	fast_io::io::scan(buffered, value);
	check(value == 42);
	auto error = fast_io_test::blocking_error([&] {
		check(read_all(buffered) == " ");
		tls.shutdown();
	});
	bool rejected = error && *error == sec::errc::tls_protocol;
	check(!error || rejected);
	observed.count_down();
	check(rejected == abrupt);
	peer.join();
}

/** @brief Confirms that another application read can consume cached authenticated plaintext without touching the wire. */
void cached_read(sec::tls_server_context const &server_ctx, sec::tls_client_context const &client_ctx) FAST_IO_TEST_THROWS
{
	endpoints pair;
	std::latch consumed{1};
	std::thread peer([&, fd = pair.take(1)]() mutable {
		auto server = sec::make_tls_server(std::move(fd), server_ctx);
		fast_io::io::print(server, "abcdef");
		consumed.wait();
		server.shutdown();
	});
	auto client = sec::make_tls_client(pair.take(0), client_ctx, "localhost");
	auto ref = io_stream_ref_define(client);
	std::array<std::byte, 6> message{};
	auto first = async_read_some_define(ref, message.data(), 1).get();
	check(first.transferred == 1 && !first.error.raise);
	bool inspected{};
	auto suffix = async_read_some_define(ref, message.data() + 1, 5).get([&](fast_io::async::details::observation_history const *history, bool failed, bool) {
		using H = fast_io::async::details::observation_history;
		check(history && !failed && history->lookup(H::tracked_input) &&
			  !history->lookup(H::key(fast_io::async::input_point<1>) + 1));
		inspected = true;
	});
	check(suffix.transferred == 5 && !suffix.error.raise && inspected && !std::memcmp(message.data(), "abcdef", 6));
	consumed.count_down();
	client.shutdown();
	peer.join();
}

/** @brief Runs both sides to completion or an authenticated rejection without accepting application data on failure. */
void authentication(sec::tls_server_context const &server_ctx, sec::tls_client_context const &client_ctx,
					char const *identity, bool succeeds)
{
	endpoints pair;
	bool server_ok{};
	std::thread peer([&, fd = pair.take(1)]() mutable {
		server_ok = !fast_io_test::blocking_error([&] {
			auto tls = sec::make_tls_server(std::move(fd), server_ctx);
			tls.handshake();
			fast_io::io::print(tls, "accepted");
			tls.shutdown();
		});
	});
	bool client_ok{};
	auto error = fast_io_test::blocking_error([&] {
		auto tls = sec::make_tls_client(pair.take(0), client_ctx, identity);
		tls.handshake();
		tls.close_write();
		bool received = read_all(tls) == "accepted";
		tls.shutdown();
		client_ok = received;
	});
	check(!error || !client_ok);
	peer.join();
	check(server_ok == succeeds && client_ok == succeeds);
}

/** @brief Moves only the bytes accepted by a simulated readiness completion, retaining stable pending ranges. */
template <typename operation>
bool tick(operation &op, std::deque<std::byte> &incoming, std::deque<std::byte> &outgoing,
		  bool &done, std::size_t &application, std::size_t quantum)
{
	if (done)
	{
		return false;
	}
	auto event = op.poll();
	auto repeated = op.poll();
	check(event.edge == repeated.edge && event.size == repeated.size && event.send == repeated.send && event.receive == repeated.receive);
	check(event.edge != edge::failed);
	if (event.edge == edge::complete)
	{
		done = true;
		application = event.size;
		return true;
	}
	auto n = std::min(event.size, quantum);
	if (event.edge == edge::send)
	{
		outgoing.insert(outgoing.end(), event.send, event.send + n);
	}
	else
	{
		n = std::min(n, incoming.size());
		if (!n)
		{
			return false;
		}
		for (std::size_t i{}; i != n; ++i)
		{
			event.receive[i] = incoming.front();
			incoming.pop_front();
		}
	}
	op.commit(n);
	return true;
}

/** @brief Drives two operations on one thread with deliberately tiny wire windows and asymmetric completions. */
std::size_t readiness(sec::tls_server_context const &server_ctx, sec::tls_client_context const &client_ctx, std::mt19937_64 &rng, bool corrupt = false)
{
	fast_io::basic_protocol_session client{sec::tls_engine{client_ctx, "localhost", 23 + rng() % 151}};
	fast_io::basic_protocol_session server{sec::tls_engine{server_ctx, 23 + rng() % 183}};
	std::deque<std::byte> to_client, to_server;
	std::size_t completions{};
	auto run = [&](fast_io::protocol_request a, fast_io::protocol_request b) {
		auto left = client.start(a);
		auto right = server.start(b);
		bool l{}, r{};
		std::size_t n{}, m{};
		while (!l || !r)
		{
			auto left_progress = tick(left, to_client, to_server, l, n, 1 + rng() % 17);
			auto right_progress = tick(right, to_server, to_client, r, m, 1 + rng() % 17);
			check(left_progress || right_progress);
			completions += static_cast<unsigned>(left_progress) + static_cast<unsigned>(right_progress);
		}
		return std::pair{n, m};
	};
	std::vector<std::byte> message(1 + rng() % 2048), received(message.size());
	for (std::size_t i{}; i != message.size(); ++i)
	{
		message[i] = static_cast<std::byte>(i);
	}
	if (corrupt)
	{
		// Finish the handshake before changing one application record's tag.
		run({action::handshake}, {action::handshake});
		auto writer = client.start({action::write, nullptr, message.data(), message.size()});
		bool done{};
		std::size_t n{};
		while (!done)
		{
			check(tick(writer, to_client, to_server, done, n, 11));
		}
		check(n == message.size() && to_server.size() > 16);
		to_server.back() ^= std::byte{1};
		std::fill(received.begin(), received.end(), std::byte{0xaa});
		done = false;
		auto reader = server.start({action::read, received.data(), nullptr, received.size()});
		for (;;)
		{
			auto event = reader.poll();
			if (event.edge == edge::failed)
			{
				check(event.error == sec::errc::tls_protocol);
				break;
			}
			check(event.edge != edge::complete && tick(reader, to_server, to_client, done, n, 5));
		}
		check(std::all_of(received.begin(), received.end(), [](auto v) { return v == std::byte{0xaa}; }));
		return completions;
	}
	auto [n, m] = run({action::write, nullptr, message.data(), message.size()},
					  {action::read, received.data(), nullptr, received.size()});
	check(n == message.size() && n == m && received == message);
	run({action::shutdown}, {action::shutdown});
	check(to_server.empty() && to_client.empty());

	return completions;
}

/** @brief Rejects an overlapping handshake and a retry after an incomplete flight was abandoned. */
void abandoned_session(sec::tls_client_context const &client_ctx) FAST_IO_TEST_THROWS
{
	fast_io::basic_protocol_session abandoned{sec::tls_engine{client_ctx, "localhost"}};
	auto reject_start = [&] {
		auto error = fast_io_test::blocking_error([&] { (void)abandoned.start({action::handshake}); });
		check(error && *error == fast_io::transcode_stream_errc::invalid_state);
	};
	{
		auto op = abandoned.start({action::handshake});
		check(op.poll().edge == edge::send);
		fast_io_test::blocking_case(true, reject_start);
	}
	fast_io_test::blocking_case(true, reject_start);
}

/** @brief Uses the public async print and transmit strategies with both TLS peers on one event loop. */
void coroutines(sec::tls_server_context const &server_ctx, sec::tls_client_context const &client_ctx) FAST_IO_TEST_THROWS
{
	endpoints pair;
	// Both peers share this issuer. Wire waits must let the opposite peer process its next TLS flight.
	auto client = sec::tls_client(fast_io::mnp::async(pair.take(0)), client_ctx, "localhost");
	auto server = sec::tls_server(fast_io::mnp::async(pair.take(1)), server_ctx);
	using ref = decltype(io_stream_ref_define(client));
	static_assert(fast_io::async::awaitable_input<ref> && fast_io::async::awaitable_output<ref>);
	static_assert(!fast_io::async::kernel_byte_output<ref>);
	using levels = decltype(fast_io::async::details::describe_file<false, ref>());
	static_assert(levels::count == 3 && levels::kind(2) == fast_io::async::point_kind::transport);
	std::string payload(70000, 'a');
	for (std::size_t i{}; i != payload.size(); ++i)
	{
		payload[i] = static_cast<char>(i);
	}
	auto send = [&]() FAST_IO_TEST_THROWS -> fast_io::async::task<void> {
		auto print = fast_io::io::print(::fast_io::mnp::async(client), "job ", 1234, "\n");
		namespace ax = fast_io::async;
		static_assert(decltype(print)::observable_points::count == levels::count);
		check(print.state(ax::output_point<0>) == ax::point_state::pending);
		auto negotiating = co_await print.template when_started<ax::output_point<0>>();
		check(!negotiating.done() && negotiating.state(ax::output_point<0>) == ax::point_state::started &&
			  negotiating.state(ax::output_point<1>) == ax::point_state::pending);
		auto application = co_await print.template when_started<ax::output_point<1>>();
		check(!application.done() && application.state(ax::output_point<1>) == ax::point_state::started);
		co_await print;
		check(print.state(ax::output_point<1>) == ax::point_state::started && print.state(ax::output_point<2>) == ax::point_state::complete);
		fast_io::ibuffer_view source{payload.data(), payload.data() + payload.size()};
		auto body = fast_io::io::transmit(source, ::fast_io::mnp::async<fast_io::protocol_stage::application_data>(client));
		auto sent = co_await body;
		check(sent.transmitted == payload.size() && body.state(ax::output_point<0>) == ax::point_state::unavailable &&
			  body.state(ax::output_point<1>) == ax::point_state::started);
		co_await fast_io::io::close_write(fast_io::mnp::async(client));
		co_await fast_io::io::shutdown(fast_io::mnp::async(client));
	};
	auto receive = [&]() FAST_IO_TEST_THROWS -> fast_io::async::task<void> {
		std::string result(payload.size() + 100, '?');
		fast_io::obuffer_view out{result.data(), result.data() + result.size()};
		auto got = co_await fast_io::io::transmit(::fast_io::mnp::async(server), out);
		result.resize(out.size());
		check(got.transmitted == result.size() && result == "job 1234\n" + payload);
		// OpenSSL already observed close_notify. A second drain performs no wire I/O.
		auto eof = fast_io::io::transmit(::fast_io::mnp::async(server), out);
		check((co_await eof).transmitted == 0);
		namespace ax = fast_io::async;
		check(eof.state(ax::input_point<0>) == ax::point_state::unused &&
			  eof.state(ax::input_point<1>) == ax::point_state::started &&
			  eof.state(ax::input_point<2>) == ax::point_state::unused);
		co_await fast_io::io::shutdown(fast_io::mnp::async(server));
	};
	auto sender = send();
	auto receiver = receive();
	fast_io::async::details::run(sender, receiver);
	sender.get();
	receiver.get();
}

/** @brief Verifies synchronous and coroutine-marked print through nested transcoder owners over authenticated TLS. */
template <bool Async>
void stacked_transcoders(sec::tls_server_context const &server_ctx, sec::tls_client_context const &client_ctx) FAST_IO_TEST_THROWS
{
	namespace ax = fast_io::async;
	constexpr char expected[]{"two layers through TLS 731\n"};
	endpoints pair;
	std::thread peer([&, fd = pair.take(1)]() mutable {
		auto tls = sec::make_tls_server(std::move(fd), server_ctx);
		auto inner = fast_io::make_itranscoder(tls, fast_io::transcoders::crlf_to_lf{});
		auto input = fast_io::make_itranscoder(inner, fast_io::transcoders::crlf_to_lf{});
		check(read_all(input) == expected);
		tls.shutdown();
	});

	auto tls = sec::make_tls_client(pair.take(0), client_ctx, "localhost");
	auto inner = fast_io::make_otranscoder(tls, fast_io::transcoders::lf_to_crlf{});
	auto output = fast_io::make_otranscoder(inner, fast_io::transcoders::lf_to_crlf{});
	using points = typename decltype(fast_io::io::print(::fast_io::mnp::async(output), expected))::observable_points;
	static_assert(points::count == 5);
	static_assert(points::kind(ax::output_point<0>) == ax::point_kind::decorator &&
				  points::kind(ax::output_point<1>) == ax::point_kind::decorator &&
				  points::kind(ax::output_point<2>) == ax::point_kind::decorator &&
				  points::kind(ax::output_point<3>) == ax::point_kind::decorator &&
				  points::kind(ax::output_point<4>) == ax::point_kind::transport);

	auto send = [&]() FAST_IO_TEST_THROWS -> ax::task<void> {
		if constexpr (Async)
		{
			co_await fast_io::io::handshake(fast_io::mnp::async(tls));
			auto job = fast_io::io::print(::fast_io::mnp::async(output), expected);
			co_await job;
			for (std::size_t depth{}; depth != points::count; ++depth)
			{
				auto state = job.state({ax::point_side::output, depth});
				check(state != ax::point_state::pending && state != ax::point_state::failed);
			}
		}
		else
		{
			fast_io::io::handshake(tls);
			fast_io::io::print(output, expected);
		}
		output.finish();
		inner.finish();
		if constexpr (Async)
		{
			co_await fast_io::io::close_write(fast_io::mnp::async(tls));
			co_await fast_io::io::shutdown(fast_io::mnp::async(tls));
		}
		else
		{
			fast_io::io::close_write(tls);
			fast_io::io::shutdown(tls);
		}
	};
	auto operation = send();
	operation.get();
	peer.join();
}

/** @brief Checks owned encrypted files, typed consumers and secure terminal validation on local file descriptors. */
void regular_file(char const *path)
{
	std::array<std::byte, 32> key{};
	{
		auto encrypted = sec::make_aead_output(fast_io::obuf_file{std::string{path}, fast_io::open_mode::out}, key, 32);
		fast_io::io::print(encrypted, "file ", 9001, "\n");
		encrypted.finish();
	}
	auto clear = sec::make_aead_input(fast_io::ibuf_file{std::string{path}}, key);
	check(read_all(clear) == "file 9001\n");
	clear.drain_and_finish();
}
} // namespace

/** @brief Runs authenticated TLS, terminal, nonblocking, duplex, certificate and file integration cases. */
int exercise(int argc, char **argv) FAST_IO_TEST_THROWS
{
	check(argc >= 7 && argc <= 10);
	std::signal(SIGPIPE, SIG_IGN);
	sec::tls_credentials cred{argv[2], argv[3]}, client_cred{argv[4], argv[5]};
	sec::tls_client_context trusted{argv[1]}, untrusted{argv[4]}, mutual{argv[1], &client_cred};
	sec::tls_server_context server{cred}, require_client{cred, argv[1]};
	buffered_wire_prefix();
	nested(server, trusted);
	value_layers(server, trusted);
	empty_streams(server, trusted);
	cached_read(server, trusted);
	openssl_peer(trusted, cred, false);
	fast_io_test::blocking_case(true, [&]() FAST_IO_TEST_THROWS { openssl_peer(trusted, cred, true); });
	auto seed = argc >= 9 ? std::strtoull(argv[8], nullptr, 10) : 9846ull;
	std::mt19937_64 rng{seed};
	readiness(server, trusted, rng);
	readiness(server, trusted, rng, true);
	abandoned_session(trusted);
	coroutines(server, trusted);
	stacked_transcoders<false>(server, trusted);
	stacked_transcoders<true>(server, trusted);
	fast_io_test::blocking_case(true, [&] { authentication(server, trusted, "wrong.example", false); });
	fast_io_test::blocking_case(true, [&] { authentication(server, trusted, "127.0.0.2", false); });
	fast_io_test::blocking_case(true, [&] { authentication(server, untrusted, "localhost", false); });
	fast_io_test::blocking_case(true, [&] { authentication(require_client, trusted, "localhost", false); });
	authentication(require_client, mutual, "localhost", true);
	regular_file(argv[6]);
	for (char const *name : {"", ".example.com", "*.example.com", "-name", "a..b"})
	{
		fast_io_test::blocking_case(true, [&] {
			auto error = fast_io_test::blocking_error([&] { (void)sec::tls_engine{trusted, name}; });
			check(error && *error == sec::errc::configuration);
		});
	}
	if (argc >= 8)
	{
		auto start = std::chrono::steady_clock::now();
		auto end = start + std::chrono::seconds(std::strtoul(argv[7], nullptr, 10));
		auto minimum = argc == 10 ? std::strtoull(argv[9], nullptr, 10) : 0ull;
		unsigned long long sessions{}, events{};
		do
		{
			events += readiness(server, trusted, rng);
			++sessions;
		} while (sessions < minimum || std::chrono::steady_clock::now() < end);
		std::printf("PASS %llu fresh TLS connections, %llu completed wire or application events, %.3f seconds, seed %llu\n",
					sessions, events, std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count(), seed);
	}
	std::puts("PASS TLS 1.3 socketpair, buffered transport, nested AEAD, async value capture and scan commit, OpenSSL SSL_set_fd, KeyUpdate, close, truncation, SAN, trust, mutual TLS, bounded readiness, and encrypted file");
	return 0;
}

/** @brief Reports unexpected deterministic coroutine errors at the application boundary. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return exercise(argc, argv);
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	return exercise(argc, argv);
#endif
}
