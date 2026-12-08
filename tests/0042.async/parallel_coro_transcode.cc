#include <cstring>
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto.h>
#include <fast_io_unit/utf.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_HERBCEPTIONS_THROWS throws
#else
#define FAST_IO_HERBCEPTIONS_THROWS
#endif

int run_parallel_coro_transcode_test() FAST_IO_HERBCEPTIONS_THROWS
{
	namespace mnp = ::fast_io::mnp;
	::fast_io::parallel::work_stealing_pool pool(4u);
	::std::u8string u8_src;
	for (::std::size_t i{}; i != 4000u; ++i)
	{
		u8_src += u8"CDP並列非同期変換🚀αβγ_";
	}
	::std::u16string ref_u16(u8_src.size() + 16u, u'\0');
	auto *ref_end{::fast_io::details::codecvt::general_code_cvt_full<
		::fast_io::encoding_scheme::utf, ::fast_io::encoding_scheme::utf>(
		u8_src.data(), u8_src.data() + u8_src.size(), ref_u16.data())};
	::std::size_t const ref_bytes{static_cast<::std::size_t>(ref_end - ref_u16.data()) * sizeof(char16_t)};

	::std::size_t const in_bytes{u8_src.size() * sizeof(char8_t)};
	::fast_io::byte_iregion_view const u8_in{
		reinterpret_cast<::std::byte const *>(u8_src.data()), in_bytes};
	::fast_io::transcoders::utf_wire<char8_t, char16_t,
									 ::fast_io::encoding_scheme::utf,
									 ::fast_io::encoding_scheme::utf>
		eng{};

	// Quadrant (0, 1): Sync × Parallel `::fast_io::operations::rtranscode`
	::fast_io::cache_aligned_numa_buffer out_arena(ref_bytes + 512u);
	auto const sync_res{::fast_io::operations::rtranscode(
		u8_in, mnp::beg(0u), in_bytes, mnp::parallel(pool, out_arena), mnp::beg(0u), eng)};
	if (sync_res.out_written != ref_bytes || ::std::memcmp(out_arena.data(), ref_u16.data(), ref_bytes) != 0)
	{
		return 1;
	}

	// Quadrant (1, 1): Async × Parallel in BOTH nesting orders + Positioned `ptranscode` on `native_file`!
	::fast_io::native_file tmp_in(::fast_io::io_temp);
	::fast_io::operations::pwrite_all_bytes(tmp_in, mnp::beg(0), u8_in.data(), u8_in.data() + in_bytes);
	::fast_io::native_file tmp(::fast_io::io_temp);
	::fast_io::cache_aligned_numa_buffer copy_arena(ref_bytes);
	::fast_io::blake3_context b3_serial;
	::fast_io::io::print(mnp::as_file(b3_serial), mnp::as_bytes(u8_src.data(), u8_src.size()));
	::std::byte dig_ser[32]{};
	b3_serial.squeeze(dig_ser, dig_ser + 32u);

	::fast_io::blake3_context b3_async_par;
	::std::byte dig_par[32]{};
	bool async_ok{};
	auto job{[&]() FAST_IO_HERBCEPTIONS_THROWS -> ::fast_io::async::task<void> {
		auto const pt_res{co_await ::fast_io::operations::ptranscode(
			tmp_in, mnp::beg(0), in_bytes,
			mnp::async(mnp::parallel(pool, tmp)),
			mnp::beg(0), eng)};
		::fast_io::byte_iregion_view const src_view{out_arena.data(), ref_bytes};
		::fast_io::byte_ioregion_view dst_view{copy_arena.data(), ref_bytes};
		// Note: `io::rrtransmit(in, in_pos, out, out_pos)`! Test `mnp::parallel(pool, mnp::async(...))` reverse nesting too!
		auto const tx_res{co_await ::fast_io::io::rrtransmit(
			mnp::parallel(pool, mnp::async(src_view)), mnp::beg(0u), dst_view, mnp::beg(0u))};
		// Async × Parallel BLAKE3 Merkle absorption via `io::print`!
		co_await ::fast_io::io::print(
			mnp::async(mnp::parallel(pool, mnp::as_file(b3_async_par))),
			mnp::as_bytes(u8_src.data(), u8_src.size()));
		b3_async_par.squeeze(dig_par, dig_par + 32u);
		::fast_io::cache_aligned_numa_buffer file_rb(ref_bytes);
		::fast_io::operations::pread_all_bytes(tmp, mnp::beg(0), file_rb.data(), file_rb.data() + ref_bytes);
		async_ok = (pt_res.out_written == ref_bytes && tx_res.transmitted == ref_bytes &&
					::std::memcmp(file_rb.data(), ref_u16.data(), ref_bytes) == 0 &&
					::std::memcmp(copy_arena.data(), ref_u16.data(), ref_bytes) == 0 &&
					::std::memcmp(dig_ser, dig_par, 32u) == 0);
	}};
	::fast_io::async::wait_all(job());
	if (!async_ok)
	{
		return 2;
	}

	// Verify Single-Thread Fallback async path (`0` coroutine suspension, `0` thread spawns!)
	::fast_io::parallel::work_stealing_pool single_pool(1u);
	bool single_ok{};
	auto single_job{[&]() FAST_IO_HERBCEPTIONS_THROWS -> ::fast_io::async::task<void> {
		::fast_io::byte_ioregion_view dst_view{copy_arena.data(), ref_bytes};
		auto const res{co_await ::fast_io::operations::rtranscode(
			u8_in, mnp::beg(0u), in_bytes,
			mnp::async(mnp::parallel(single_pool, dst_view)),
			mnp::beg(0u), eng)};
		single_ok = (res.out_written == ref_bytes);
	}};
	::fast_io::async::wait_all(single_job());
	if (!single_ok)
	{
		return 3;
	}
	return 0;
}

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return run_parallel_coro_transcode_test();
	}
	catch throws(::std::error)
	{
		return 99;
	}
#else
	return run_parallel_coro_transcode_test();
#endif
}
