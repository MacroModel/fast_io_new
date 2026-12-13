/** @file @brief Checks capture lifetime, deferred allocation and terminal setup errors for TLS stream factories. */
#include <fast_io_device.h>
#include <fast_io_crypto/secure/tls.h>
#include <fast_io_crypto/secure/tls_psk.h>
#include <atomic>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <thread>
#include <sys/socket.h>
#include <unistd.h>

namespace
{
namespace sec = ::fast_io::secure;
using byte = ::std::byte;

void require(bool good) { if (!good) ::std::abort(); }

#if defined(FAST_IO_TEST_WRAP_TLS)
::std::atomic<unsigned> ssl_created{}, bio_created{};
bool omit_ssl{}, omit_bio{};
#endif

struct tally
{
	unsigned parameters{}, engines{}, opened{}, steps{};
	bool reject{};
};

/** @brief Tracks the point at which a live engine supplants its captured parameters. */
struct engine_probe
{
	tally *p{};
	explicit engine_probe(tally &counts) noexcept : p(&counts) {}
	engine_probe(engine_probe &&v) noexcept : p(::std::exchange(v.p,nullptr)) {}
	~engine_probe() { if (p) ++p->engines; }
	friend bool protocol_handshake_pending_define(engine_probe const &) noexcept { return false; }
	friend auto protocol_input_window_define(engine_probe &) { return ::fast_io::basic_protocol_window<byte>{}; }
	friend auto protocol_output_window_define(engine_probe &) { return ::fast_io::basic_protocol_window<byte const>{}; }
	[[maybe_unused]] friend void protocol_input_commit_define(engine_probe &,::std::size_t) { require(false); }
	[[maybe_unused]] friend void protocol_output_consume_define(engine_probe &,::std::size_t) { require(false); }
	friend ::fast_io::protocol_result protocol_step_define(engine_probe &e,::fast_io::protocol_request)
	{
		require(e.p->parameters==1u);
		++e.p->steps;
		return {};
	}
};

/** @brief Models the one owned capture that must be released on abandonment, success and setup failure. */
struct parameters_probe
{
	using engine_type = engine_probe;
	tally *p;
	explicit parameters_probe(tally &counts) noexcept : p(&counts) {}
	parameters_probe(parameters_probe &&v) noexcept : p(::std::exchange(v.p,nullptr)) {}
	~parameters_probe() { if (p) ++p->parameters; }
	sec::details::protocol_open_result<engine_type> open() const noexcept
	{
		++p->opened;
		if (p->reject) return {{},sec::errc::configuration};
		return {engine_probe{*p}};
	}
};

/** @brief Verifies exact ownership counts and repeated status reads without invoking a real transport. */
void check_lifetimes()
{
	tally unused{},good{},bad{};
	bad.reject=true;
	for (auto *p : {&unused,&good,&bad})
	{
		sec::details::deferred_protocol_engine original{parameters_probe{*p}};
		auto device{::std::move(original)};
		require(protocol_handshake_pending_define(device) && !protocol_input_window_define(device).size &&
			!protocol_output_window_define(device).size && !p->opened);
		if (p==&unused) continue;
		auto first{protocol_step_define(device,{::fast_io::protocol_action::handshake})};
		auto second{protocol_step_define(device,{::fast_io::protocol_action::handshake})};
		require(first.status==second.status && !protocol_handshake_pending_define(device));
		if (p->reject) require(first.status==::fast_io::protocol_status::failed && first.error==sec::errc::configuration && second.error==first.error);
		else require(first.status==::fast_io::protocol_status::complete);
	}
	require(unused.parameters==1u && !unused.opened && !unused.engines);
	require(good.parameters==1u && good.opened==1u && good.engines==1u && good.steps==2u);
	require(bad.parameters==1u && bad.opened==1u && !bad.engines && !bad.steps);
}

/** @brief Exchanges application bytes after destroying the factory arguments and all external context references. */
template <typename ClientFactory,typename ServerFactory>
void session_pair(ClientFactory client_factory,ServerFactory server_factory)
{
	int fds[2]; require(!::socketpair(AF_UNIX,SOCK_STREAM,0,fds));
	::fast_io::native_file left{fds[0]},right{fds[1]};
	auto client{client_factory(left)};
	auto server{server_factory(right)};
#if defined(FAST_IO_TEST_WRAP_TLS)
	require(!ssl_created && !bio_created);
#endif
	::std::thread other{[&] {
		server.handshake();
		byte b{};require(server.read(&b,1)==1u && b==byte{87});
		require(server.write(&b,1)==1u);
		server.shutdown();
	}};
	client.handshake();
	byte sent{87},reply{};
	require(client.write(&sent,1)==1u && client.read(&reply,1)==1u && sent==reply);
	client.shutdown();
	other.join();
}

/** @brief Discards a role-specific caller buffer after capture so that borrowing either key would break peer authentication. */
auto captured_psk(::fast_io::native_file &wire,bool server)
{
	byte identity[]{byte{2},byte{3}};
	::std::array<byte,32> key{};key[5]=byte{17};
	sec::tls13_external_psk opts{identity,key};
	auto session{server ? sec::tls_server(wire,opts) : sec::tls_client(wire,opts)};
	byte const replacement{server ? byte{61} : byte{62}};
	for (volatile byte &b : key) b=replacement;
	for (volatile byte &b : identity) b=replacement;
	return session;
}
}

#if defined(FAST_IO_TEST_WRAP_TLS)
extern "C" SSL *__real_SSL_new(SSL_CTX *);
extern "C" int __real_BIO_new_bio_pair(BIO **,::std::size_t,BIO **,::std::size_t);
extern "C" SSL *__wrap_SSL_new(SSL_CTX *ctx)
{
	++ssl_created;
	return omit_ssl ? nullptr : __real_SSL_new(ctx);
}
extern "C" int __wrap_BIO_new_bio_pair(BIO **a,::std::size_t cap_a,BIO **b,::std::size_t cap_b)
{
	++bio_created;
	if (omit_bio) { *a=*b=nullptr; return 0; }
	return __real_BIO_new_bio_pair(a,cap_a,b,cap_b);
}
#endif

/** @brief Exercises production stream factories, optional SSL/BIO fault injection, and the transport-independent lifetime contract. */
int main(int argc,char **argv)
{
	check_lifetimes();
	if (argc==2 && !::std::strcmp(argv[1],"capture-only"))
	{
		::fast_io::native_file untouched{};
		require(::write(2,"capture-begin\n",14)==14);
		for (unsigned i{};i!=24;++i) (void)captured_psk(untouched,i%2u!=0u);
		require(::write(2,"capture-end\n",12)==12);
		return 0;
	}
	require(argc>=4);
	session_pair([](auto &w){return captured_psk(w,false);},[](auto &w){return captured_psk(w,true);});
	session_pair([&](auto &w) {
		sec::tls_client_context trust{argv[1]};
		char peer[]{"localhost"};
		auto session{sec::tls_client(w,trust,peer)};
		::std::memset(peer,'z',sizeof(peer)-1u);
		return session;
	},[&](auto &w) {
		sec::tls_server_context identity{{argv[2],argv[3]}};
		return sec::tls_server(w,identity);
	});
#if defined(FAST_IO_TEST_WRAP_TLS)
	require(ssl_created==2u && bio_created==2u);
	sec::tls_client_context trust{argv[1]};
	for (bool fail_ssl : {true,false})
	{
		omit_ssl=fail_ssl;
		omit_bio=!fail_ssl;
		ssl_created=bio_created=0;
		sec::details::deferred_protocol_engine engine{sec::tls_engine::parameters{trust,"localhost"}};
		require(!ssl_created && !bio_created);
		auto first{protocol_step_define(engine,{::fast_io::protocol_action::handshake})};
		auto again{protocol_step_define(engine,{::fast_io::protocol_action::handshake})};
		require(first.status==::fast_io::protocol_status::failed && again.error==first.error);
		require(first.error==(fail_ssl ? sec::errc::configuration : sec::errc::provider));
		require(ssl_created==1u && bio_created==(fail_ssl ? 0u : 1u));
	}
#endif
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	// Invalid caller configuration is still rejected during capture, before a device can be returned.
	::fast_io::native_file unused{};
	sec::tls_client_context checked{argv[1]};
	bool caught_name{},caught_psk{};
	try { (void)sec::tls_client(unused,checked,"bad..name"); }
	catch (::fast_io::error e) { caught_name=e==sec::errc::configuration; }
	::std::array<byte,32> key{};
	try { (void)sec::tls_client(unused,sec::tls13_external_psk{{},key}); }
	catch (::fast_io::error e) { caught_psk=e==sec::errc::configuration; }
	require(caught_name && caught_psk);
#endif
	::std::puts("Deferred capture, abandonment, real PSK/certificate peers, one initialization, and terminal failure checks passed.");
}
