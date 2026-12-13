/** @file @brief Drives the independent TLS 1.3 implementation without linking an external TLS provider. */
#include <fast_io_crypto/secure/tls_psk.h>
#include "tls_flights.h"
#include <cstdlib>

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
namespace
{
using byte = ::std::byte;
namespace sec = ::fast_io::secure;
/** @brief Fails the program when an optimized test invariant is violated. */
void require(bool condition) { if (!condition) ::std::abort(); }

/** @brief Checks duplicate handling across the common and extended type ranges and the callback prefix on failure. */
template <::std::size_t N>
void check_extensions(unsigned const (&types)[N], ::std::size_t accepted)
{
	::std::array<byte,2u + 4u*N> wire{};
	wire[0] = static_cast<byte>((4u*N) >> 8u);
	wire[1] = static_cast<byte>(4u*N);
	for (::std::size_t i{}; i != N; ++i)
	{
		wire[2u + 4u*i] = static_cast<byte>(types[i] >> 8u);
		wire[3u + 4u*i] = static_cast<byte>(types[i]);
	}
	sec::details::tls_cursor cursor{wire};
	::std::size_t visited{};
	bool rejected{};
	try
	{
		sec::details::tls_extensions(cursor,[&](unsigned type,sec::details::tls_cursor &body,bool last) noexcept {
			require(visited < accepted && type == types[visited] && body.bytes.empty());
			++visited;
			require(last == (visited == N));
		});
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error e)
	{
		// The wire parser preserves the TLS error domain. Generic conditions use HC equivalence.
		require(e == sec::errc::tls_protocol && e.equivalent(::std::errc::protocol_error));
		rejected = true;
	}
#else
	catch (::fast_io::error e)
	{
		require(e == sec::errc::tls_protocol);
		rejected = true;
	}
#endif
	require(visited == accepted && rejected == (accepted != N));
}
/** @brief Establishes the first flight and returns the emitted client hello for before-and-after tamper cases. */
auto get_hello(sec::tls13_external_psk config)
{
	sec::tls13_psk_engine client{false,config};
	(void)protocol_step_define(client,{::fast_io::protocol_action::handshake});
	auto out{protocol_output_window_define(client)};
	require(out.size>38);
	return ::std::vector<byte>{out.data,out.data+out.size};
}
/** @brief Offers the complete prefix in short windows, checks the fatal alert and checks repeated polls preserve the error. */
void reject(::std::span<byte const> input, sec::tls13_external_psk config, sec::errc expected, unsigned alert)
{
	sec::tls13_psk_engine peer{true,config};
	auto step=[&] { return protocol_step_define(peer,{::fast_io::protocol_action::handshake}); };
	auto edge{step()};
	for (unsigned polls{};edge.status!=::fast_io::protocol_status::failed;++polls)
	{
		require(polls<10000);
		if (edge.status==::fast_io::protocol_status::need_input)
		{
			auto window{protocol_input_window_define(peer)};
			auto n{(::std::min)(input.size(),window.size)};
			require(n);
			::std::copy_n(input.data(),n,window.data);
			protocol_input_commit_define(peer,n);
			input=input.subspan(n);
		}
		edge=step();
	}
	require(input.empty() && edge.error==expected && !protocol_input_window_define(peer).size);
	auto out{protocol_output_window_define(peer)};
	require(out.size==7 && out.data[0]==byte{21} && out.data[5]==byte{2} && out.data[6]==static_cast<byte>(alert));
	protocol_output_consume_define(peer,out.size);
	auto again{step()};
	require(again.status==::fast_io::protocol_status::failed && again.error==edge.error && !protocol_output_window_define(peer).size);
}
}
#endif

/** @brief Forces short wire commits for the independent client and server using a fixed interoperability fixture. */
int main()
{
	namespace sec=::fast_io::secure;
	constexpr ::std::byte id[]{::std::byte{0x61},::std::byte{0x62}};
	::std::array<::std::byte,32> key{};
	for (unsigned i{};i!=key.size();++i) key[i]=static_cast<::std::byte>(i);
	sec::tls13_external_psk config{id,key};
	auto check=[](bool okay) { if (!okay) ::std::abort(); };
	fast_io_test::split_final_flights(sec::tls13_psk_engine{false,config},sec::tls13_psk_engine{true,config},check);
	// The factory engine captures the key but cannot construct its real connection until the driver starts the exchange.
	using deferred = sec::details::deferred_protocol_engine<sec::tls13_psk_engine::parameters>;
	fast_io_test::split_final_flights(deferred{sec::tls13_psk_engine::parameters{false,config}},
		deferred{sec::tls13_psk_engine::parameters{true,config}},check);
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	check_extensions({0u,43u,63u,41u},4);
	check_extensions({0u,63u,64u,65u,65535u,41u},6);
	check_extensions({63u,64u,65535u,63u},3);
	check_extensions({65535u,0u,65535u},2);
	check_extensions({43u,43u},1);
	check_extensions({43u,64u,128u,192u,256u,320u,384u,448u,512u,576u,65535u},11);
	check_extensions({43u,64u,128u,192u,256u,320u,384u,448u,512u,64u},9);
	check_extensions({43u,64u,128u,192u,256u,320u,384u,448u,512u,576u,43u},10);
	// Both enabled channels must preserve the exact wire error before the generic I/O layer decides how to expose it.
	constexpr byte over[]{byte{22},byte{3},byte{3},byte{0x40},byte{1}};
	reject(over,config,sec::errc::tls_record_overflow,22);
	auto hello{get_hello(config)};
	hello.back()^=byte{1};
	reject(hello,config,sec::errc::authentication,51);
	hello[5]=byte{2};
	reject(hello,config,sec::errc::tls_protocol,10);
#endif
}
