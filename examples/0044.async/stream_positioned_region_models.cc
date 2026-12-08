/*
 * Example: Stream (S), Positioned (P), and Bounded Region (R) I/O models,
 * cross-model 9-way transmit, and orthogonal async x parallel execution.
 */
#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include <fast_io.h>
#include <fast_io_device.h>

int main()
{
	namespace io = fast_io::io;
	namespace mnp = fast_io::mnp;

	/* 1. Stream I/O (S): owns mutable cursor (`obuffer_view` / `ibuffer_view`). */
	char stream_storage[64]{};
	fast_io::obuffer_view stream_out{stream_storage, stream_storage + sizeof(stream_storage)};
	io::print(stream_out, "stream:", 42);
	if (std::string_view(stream_storage, stream_out.size()) != "stream:42")
	{
		return 1;
	}

	/* 2. Positioned I/O (P): explicit byte offset without mutating stream seek cursor. */
	fast_io::native_file pos_file{fast_io::io_temp};
	auto const p1{io::pprint(pos_file, mnp::beg(16), "alpha ", 123)};
	std::uint_least64_t parsed_u{};
	auto const p2{io::pscan(pos_file, mnp::beg(22), parsed_u)};
	if (parsed_u != 123u || p2 != 25 || p1 != 25)
	{
		return 2;
	}

	/* 3. Bounded Region I/O (R): strict [0, size) window + checked subregions. */
	std::array<char, 64> raw_region{};
	fast_io::ioregion_view mem_reg{raw_region.data(), raw_region.size()};
	auto header_sub{::fast_io::operations::subregion(mem_reg, mnp::beg(0u), 16u)};
	auto body_sub{::fast_io::operations::subregion(mem_reg, mnp::beg(16u), 32u)};
	(void)io::rprint(header_sub, mnp::beg(0u), "HDR=01");
	(void)io::rprint(body_sub, mnp::beg(0u), "BODY=", 777u);

	/* Bounded file region explicitly establishes extent before Region writes. */
	auto file_reg{::fast_io::operations::establish_file_region(pos_file, mnp::beg(64u), 32u)};
	auto const pend{io::rprint(file_reg, mnp::beg(0u), "FILE_REG")};
	if (pend != 8u)
	{
		return 3;
	}

	/* 4. Cross-Model 9-Way Transmit (`sptransmit`, `prtransmit`, `rstransmit`, `rrtransmit`). */
	fast_io::ibuffer_view stream_in{stream_storage, stream_storage + stream_out.size()};
	auto const sp{io::sptransmit(stream_in, pos_file, mnp::dst_pos(mnp::beg(100)))};
	auto const pr{io::prtransmit(pos_file, mnp::src_pos(mnp::beg(16)), mem_reg, mnp::dst_pos(mnp::beg(48u)), mnp::transfer_bytes(9u))};
	if (sp.transmitted != 9u || pr.transmitted != 9u ||
		std::string_view(raw_region.data() + 48, 9u) != "alpha 123")
	{
		return 4;
	}

	/* 5. Orthogonal Async x Parallel across P and R. */
	fast_io::parallel::work_stealing_pool pool{2u};
	std::array<std::byte, 4096> par_src{};
	std::array<std::byte, 4096> par_dst{};
	par_src.fill(std::byte{0x3Cu});
	fast_io::byte_iregion_view src_reg{par_src.data(), par_src.size()};
	fast_io::byte_ioregion_view dst_reg{par_dst.data(), par_dst.size()};
	auto const tx{io::rrtransmit(
					  mnp::async(src_reg), mnp::src_pos(mnp::beg(0u)),
					  mnp::parallel(pool, dst_reg), mnp::dst_pos(mnp::beg(0u)))
					  .get()};
	if (tx.transmitted != par_src.size() || par_dst.front() != std::byte{0x3Cu} ||
		par_dst.back() != std::byte{0x3Cu})
	{
		return 5;
	}

	return 0;
}
