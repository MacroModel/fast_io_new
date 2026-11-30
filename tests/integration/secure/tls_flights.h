#pragma once
/** @file @brief Shared protocol regression for short TLS handshake flights and the boundary before application writes. */
#include <fast_io_unit/protocol.h>
#include <deque>

namespace fast_io_test
{
/** @brief Transfers one wire byte at a time and verifies precisely when each initial handshake ceases to be pending. */
template <typename Client,typename Server,typename Check>
void split_final_flights(Client &&client,Server &&server,Check require)
{
	::fast_io::basic_protocol_session local{::std::move(client)};
	::fast_io::basic_protocol_session remote{::std::move(server)};
	require(local.handshake_pending() && remote.handshake_pending());
	auto first{local.start({::fast_io::protocol_action::handshake})};
	auto second{remote.start({::fast_io::protocol_action::handshake})};
	::std::deque<::std::byte> toward_local,toward_remote;
	auto step=[&](auto &session,auto &operation,auto &input,auto &output) {
		auto edge{operation.poll()};
		switch (edge.edge)
		{
		case ::fast_io::protocol_edge::complete:
			require(!session.handshake_pending());
			return true;
		case ::fast_io::protocol_edge::send:
			require(session.handshake_pending() && edge.size);
			output.push_back(edge.send[0]);
			operation.commit(1);
			if (edge.size>1) require(session.handshake_pending());
			break;
		case ::fast_io::protocol_edge::receive:
			if (!input.empty())
			{
				edge.receive[0]=input.front(); input.pop_front();
				operation.commit(1);
			}
			break;
		default: require(false);
		}
		return false;
	};
	for (unsigned i{};;++i)
	{
		require(i<100000u);
		bool a{step(local,first,toward_local,toward_remote)};
		bool b{step(remote,second,toward_remote,toward_local)};
		if (a && b) break;
	}
	// An application record with pending ciphertext must not re-arm the initial-handshake marker.
	::std::byte value{0xa5};
	auto write{local.start({::fast_io::protocol_action::write,nullptr,&value,1})};
	for (;;)
	{
		auto edge{write.poll()};
		require(!local.handshake_pending());
		if (edge.edge==::fast_io::protocol_edge::complete) break;
		require(edge.edge==::fast_io::protocol_edge::send && edge.size);
		write.commit(1);
	}
}

}
