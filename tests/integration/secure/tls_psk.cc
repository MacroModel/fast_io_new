/** @file @brief Interoperates the external-PSK TLS provider with independent OpenSSL clients and servers. */
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto/secure/tls.h>
#include <fast_io_crypto/secure/tls_psk.h>
#include <openssl/ssl.h>
#include <algorithm>
#include <chrono>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include "tls_flights.h"
#include <source_location>
#include <thread>
#include <vector>
#include <sys/socket.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_TEST_TLS_THROWS throws
#else
#define FAST_IO_TEST_TLS_THROWS
#endif

namespace
{
using byte = ::std::byte;
namespace sec = ::fast_io::secure;
constexpr char identity[]{"test-pair-A"};
constexpr auto test_key = [] {
	::std::array<byte,32> key{};
	for (unsigned i{}; i!=32; ++i) key[i]=static_cast<byte>(i);
	return key;
}();

/** @brief Keeps interoperability assertions active in optimized test binaries. */
void require(bool value, ::std::source_location at=::std::source_location::current())
{
	if (!value) { ::std::fprintf(stderr,"TLS PSK check at %s(%u)\n",at.file_name(),at.line()); ::std::abort(); }
}

/** @brief Supplies OpenSSL's external TLS 1.3 PSK client with the fixture's binary secret. */
unsigned openssl_client_key(SSL *,char const *,char *id,unsigned id_size,unsigned char *key,unsigned key_size)
{
	if (id_size<sizeof(identity) || key_size<test_key.size()) return 0;
	::std::memcpy(id,identity,sizeof(identity));
	::std::memcpy(key,test_key.data(),test_key.size());
	return test_key.size();
}

/** @brief Resolves the single provisioned identity at the OpenSSL server. */
unsigned openssl_server_key(SSL *,char const *id,unsigned char *key,unsigned key_size)
{
	if (!id || ::std::strcmp(id,identity) || key_size<test_key.size()) return 0;
	::std::memcpy(key,test_key.data(),test_key.size());
	return test_key.size();
}

/** @brief Configures a TLS 1.3 peer with the same cipher, group and external identity as the independent provider. */
auto context(bool server)
{
	::std::unique_ptr<SSL_CTX,decltype(&SSL_CTX_free)> ctx{SSL_CTX_new(server ? TLS_server_method() : TLS_client_method()),SSL_CTX_free};
	require(ctx!=nullptr);
	require(SSL_CTX_set_min_proto_version(ctx.get(),TLS1_3_VERSION)==1 && SSL_CTX_set_max_proto_version(ctx.get(),TLS1_3_VERSION)==1);
	require(SSL_CTX_set_ciphersuites(ctx.get(),"TLS_AES_128_GCM_SHA256")==1 && SSL_CTX_set1_groups_list(ctx.get(),"X25519")==1);
	require(SSL_CTX_set_num_tickets(ctx.get(),1)==1);
	require(SSL_CTX_set_max_send_fragment(ctx.get(),1024)==1);
	SSL_CTX_set_psk_client_callback(ctx.get(),openssl_client_key);
	SSL_CTX_set_psk_server_callback(ctx.get(),openssl_server_key);
	return ctx;
}

/** @brief Exchanges fragmented application records, processes key updates and checks both authenticated close flights. */
void exchange(bool own_server,unsigned seed,bool wrong_key=false)
{
	int fds[2];
	require(::socketpair(AF_UNIX,SOCK_STREAM,0,fds)==0);
	::std::vector<byte> data(1u+seed%32779u);
	for (auto &v : data) { seed=1664525u*seed+1013904223u; v=static_cast<byte>(seed>>24u); }
	auto ctx{context(!own_server)};
	::std::thread other{[&] {
		::fast_io::native_file transport{fds[1]};
		::std::unique_ptr<SSL,decltype(&SSL_free)> ssl{SSL_new(ctx.get()),SSL_free};
		require(ssl && SSL_set_fd(ssl.get(),fds[1])==1);
		auto result{own_server ? SSL_connect(ssl.get()) : SSL_accept(ssl.get())};
		if (wrong_key) { require(result!=1); return; }
		require(result==1 && SSL_version(ssl.get())==TLS1_3_VERSION);
		require(!::std::strcmp(SSL_get_cipher_name(ssl.get()),"TLS_AES_128_GCM_SHA256"));
		require(SSL_key_update(ssl.get(),SSL_KEY_UPDATE_REQUESTED)==1);
		::std::size_t n{};
		require(SSL_write_ex(ssl.get(),data.data(),data.size(),&n)==1 && n==data.size());
		::std::vector<byte> returned(data.size());
		for (::std::size_t i{}; i!=returned.size(); i+=n)
			require(SSL_read_ex(ssl.get(),returned.data()+i,returned.size()-i,&n)==1 && n);
		require(returned==data);
		auto close{SSL_shutdown(ssl.get())};
		require(close==1 || (close==0 && SSL_shutdown(ssl.get())==1));
	}};
	bool accepted{};
	{
		::fast_io::native_file transport{fds[0]};
		auto key{test_key};
		if (wrong_key) key[16]^=byte{1};
		sec::tls13_external_psk psk{{reinterpret_cast<byte const *>(identity),sizeof(identity)-1u},key};
		if (wrong_key)
		{
			// Drive the public protocol session so every supported exception ABI can inspect its precise terminal result.
			::fast_io::basic_protocol_session session{sec::tls13_psk_engine{own_server,psk}};
			auto op{session.start({::fast_io::protocol_action::handshake})};
			for (;;)
			{
				auto edge{op.poll()};
				if (edge.edge==::fast_io::protocol_edge::failed)
				{
					require(edge.error==sec::errc::authentication || edge.error==sec::errc::tls_protocol);
					break;
				}
				if (edge.edge==::fast_io::protocol_edge::receive)
				{
					auto end{::fast_io::operations::read_some_bytes(transport,edge.receive,edge.receive+edge.size)};
					op.commit(static_cast<::std::size_t>(end-edge.receive));
				}
				else
				{
					require(edge.edge==::fast_io::protocol_edge::send);
					::fast_io::operations::write_all_bytes(transport,edge.send,edge.send+edge.size);
					op.commit(edge.size);
				}
			}
		}
		else
		{
			auto stream{own_server ? sec::tls_server(transport,psk) : sec::tls_client(transport,psk)};
			stream.handshake();
			accepted=true;
			::std::vector<byte> received(data.size());
			::fast_io::operations::read_all_bytes(stream,received.data(),received.data()+received.size());
			require(received==data);
			::fast_io::operations::write_all_bytes(stream,data.data(),data.data()+data.size());
			stream.shutdown();
		}
	}
	other.join();
	require(accepted!=wrong_key);
}

/** @brief Checks that rejected tags and associated headers leave every byte of the output quarantined. */
void altered_record(unsigned seed) FAST_IO_TEST_TLS_THROWS
{
	sec::details::tls13_traffic producer,consumer;
	producer.install(test_key);
	consumer.install(test_key);
	::std::array<byte,71> data{};
	for (auto &v:data) { seed=1664525u*seed+1013904223u; v=static_cast<byte>(seed>>24u); }
	byte header[]{byte{23},byte{3},byte{3},byte{},byte{88}};
	unsigned char tag[16];
	producer.protect(data,header,tag);
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	auto ciphertext{data};
	if (seed&1u) tag[(seed>>8u)%16u]^=1u;
	else header[1]^=byte{1};
	bool rejected{};
	try { consumer.unprotect(data,header,tag); }
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error e) { rejected=e==sec::errc::authentication; }
#else
	catch (::fast_io::error e) { rejected=e==sec::errc::authentication; }
#endif
	require(rejected && data==ciphertext);
#else
	// With both channels off, test authenticated opening of valid records; the separate death test covers rejection.
	consumer.unprotect(data,header,tag);
#endif
}

/** @brief Exercises both reasons to rotate, request coalescing and the final permitted sending epoch. */
void epoch_limits() FAST_IO_TEST_TLS_THROWS
{
	using updates=sec::details::tls13_send_updates;
	updates outgoing{updates::maximum-2u,false};
	require(!outgoing.take(false));
	outgoing.requested=true;
	require(outgoing.take(false) && !outgoing.requested && outgoing.count==updates::maximum-1u);
	require(!outgoing.take(false) && outgoing.take(true) && outgoing.count==updates::maximum);
	outgoing.requested=true;
	require(!outgoing.take(false) && !outgoing.requested && outgoing.count==updates::maximum);
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	bool rejected{};
	try { (void)outgoing.take(true); }
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error e) { rejected=e==sec::errc::usage_limit; }
#else
	catch (::fast_io::error e) { rejected=e==sec::errc::usage_limit; }
#endif
	require(rejected);
#endif
}

/** @brief Checks the exact overflow alert and the terminal state of a provider even when driven directly through ADL. */
[[maybe_unused]] void rejected_header(sec::tls13_external_psk config)
{
	sec::tls13_psk_engine server{true,config};
	auto need{protocol_step_define(server,{::fast_io::protocol_action::handshake})};
	require(need.status==::fast_io::protocol_status::need_input);
	auto in{protocol_input_window_define(server)};
	constexpr byte header[]{byte{22},byte{3},byte{3},byte{0x40},byte{1}};
	require(in.size==sizeof(header));
	::std::copy_n(header,in.size,in.data);
	protocol_input_commit_define(server,in.size);
	auto failed{protocol_step_define(server,{::fast_io::protocol_action::handshake})};
	require(failed.status==::fast_io::protocol_status::failed && failed.error==sec::errc::tls_record_overflow);
	constexpr byte alert[]{byte{21},byte{3},byte{3},byte{0},byte{2},byte{2},byte{22}};
	auto out{protocol_output_window_define(server)};
	require(out.size==sizeof(alert) && ::std::equal(alert,alert+sizeof(alert),out.data));
	protocol_output_consume_define(server,out.size);
	auto again{protocol_step_define(server,{::fast_io::protocol_action::handshake})};
	require(again.status==::fast_io::protocol_status::failed && again.error==failed.error && !protocol_output_window_define(server).size);
}

}

/** @brief Accepts a record count, minimum seconds and seed, optionally followed by a CA, certificate and key for the certificate backend. */
int exercise(int argc,char **argv) FAST_IO_TEST_TLS_THROWS
{
	::std::signal(SIGPIPE,SIG_IGN);
	unsigned count{argc>1 ? static_cast<unsigned>(::std::strtoul(argv[1],nullptr,10)) : 257u};
	auto seconds{argc>2 ? static_cast<unsigned>(::std::strtoul(argv[2],nullptr,10)) : 0u};
	unsigned seed{argc>3 ? static_cast<unsigned>(::std::strtoul(argv[3],nullptr,10)) : 31337u};
	epoch_limits();
	sec::tls13_external_psk psk{{reinterpret_cast<byte const *>(identity),sizeof(identity)-1u},test_key};
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	rejected_header(psk);
#endif
	auto confirm=[](bool value, ::std::source_location where=::std::source_location::current()) { require(value,where); };
	fast_io_test::split_final_flights(sec::tls13_psk_engine{false,psk},sec::tls13_psk_engine{true,psk},confirm);
	if (argc==7)
	{
		sec::tls_client_context client{argv[4]};
		sec::tls_server_context server{{argv[5],argv[6]}};
		fast_io_test::split_final_flights(sec::tls_engine{client,"localhost",71},sec::tls_engine{server,67},confirm);
	}
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	exchange(false,seed,true);
	exchange(true,seed,true);
#endif
	auto start{::std::chrono::steady_clock::now()};
	::std::uint_least64_t n{},sessions{};
	do
	{
		if (!(n%4096u)) { exchange(false,seed); exchange(true,seed); sessions+=2u; }
		seed=1664525u*seed+1013904223u;
		altered_record(seed);
		++n;
	} while (n<count || ::std::chrono::steady_clock::now()-start<::std::chrono::seconds(seconds));
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	::std::printf("%llu invalid records rejected before release, %llu successful independent TLS sessions, both failed-authentication cases passed\n",
#else
	::std::printf("%llu valid authenticated records opened, %llu successful independent TLS sessions\n",
#endif
		static_cast<unsigned long long>(n),static_cast<unsigned long long>(sessions));
	return 0;
}

/** @brief Reports an unexpected deterministic failure in the same way as a failed interoperability assertion. */
int main(int argc,char **argv)
{
#if defined(__HERBCEPTIONS__)
	try { return exercise(argc,argv); }
	catch throws(::std::error) { return 1; }
#else
	return exercise(argc,argv);
#endif
}
#undef FAST_IO_TEST_TLS_THROWS
