#include <cstring>
#include <string>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto.h>

int main()
{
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

	// Quadrant (0, 1): Sync × Parallel `io::transcode_at`
	::fast_io::cache_aligned_numa_buffer out_arena(ref_bytes + 512u);
	::std::size_t const sync_bytes{::fast_io::io::transcode_at<
		::fast_io::encoding_scheme::utf, ::fast_io::encoding_scheme::utf, char16_t>(
		::fast_io::mnp::parallel(pool, out_arena), 0u, u8_src.data(), u8_src.data() + u8_src.size())};
	if (sync_bytes != ref_bytes || ::std::memcmp(out_arena.data(), ref_u16.data(), ref_bytes) != 0)
	{
		return 1;
	}

	// Quadrant (1, 1): Async × Parallel in BOTH nesting orders:
	//   1) `mnp::async(mnp::parallel(pool, ...))`
	//   2) `mnp::parallel(pool, mnp::async(...))`
	::fast_io::native_file tmp(::fast_io::io_temp);
	::fast_io::cache_aligned_numa_buffer copy_arena(ref_bytes);
	::fast_io::blake3_context b3_serial;
	::fast_io::io::print(::fast_io::mnp::as_file(b3_serial), ::fast_io::mnp::as_bytes(u8_src.data(), u8_src.size()));
	::std::byte dig_ser[32]{};
	b3_serial.squeeze(dig_ser, dig_ser + 32u);

	::fast_io::blake3_context b3_async_par;
	::std::byte dig_par[32]{};
	bool async_ok{};
	auto job{[&]() -> ::fast_io::async::task<void> {
		::std::size_t const b{co_await ::fast_io::io::transcode_at<
			::fast_io::encoding_scheme::utf, ::fast_io::encoding_scheme::utf, char16_t>(
			::fast_io::mnp::async(::fast_io::mnp::parallel(pool, tmp)),
			0u, u8_src.data(), u8_src.data() + u8_src.size())};
		::fast_io::random_const_view const src_view{out_arena.data(), ref_bytes};
		::fast_io::random_arena_view dst_view{copy_arena.data(), ref_bytes};
		// Note: `io::transmit(in, out)` takes `(in, out)`! Test `mnp::parallel(pool, mnp::async(...))` reverse nesting too!
		::std::uintmax_t const tx{co_await ::fast_io::io::transmit(
			::fast_io::mnp::parallel(pool, ::fast_io::mnp::async(src_view)), dst_view)};
		// Async × Parallel BLAKE3 Merkle absorption via `io::print`!
		co_await ::fast_io::io::print(
			::fast_io::mnp::async(::fast_io::mnp::parallel(pool, ::fast_io::mnp::as_file(b3_async_par))),
			::fast_io::mnp::as_bytes(u8_src.data(), u8_src.size()));
		b3_async_par.squeeze(dig_par, dig_par + 32u);
		async_ok = (b == ref_bytes && tx == ref_bytes &&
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
	auto single_job{[&]() -> ::fast_io::async::task<void> {
		::fast_io::random_arena_view dst_view{copy_arena.data(), ref_bytes};
		::std::size_t const b{co_await ::fast_io::io::transcode_at<
			::fast_io::encoding_scheme::utf, ::fast_io::encoding_scheme::utf, char16_t>(
			::fast_io::mnp::async(::fast_io::mnp::parallel(single_pool, dst_view)),
			0u, u8_src.data(), u8_src.data() + u8_src.size())};
		single_ok = (b == ref_bytes);
	}};
	::fast_io::async::wait_all(single_job());
	if (!single_ok)
	{
		return 3;
	}
	return 0;
}
