/**
 * @file full_cpo_cross_axis_and_libc_matrix.cc
 * @brief Exhaustive 6-axis CPO orthogonality, non-mutation, transactional forwarding,
 *        multi-libc/filebuf read-buffer preservation, stacked region/async itranscoder,
 *        and secure-clear propagation verification suite.
 */

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string_view>
#include <thread>
#include <vector>

#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto.h>
#include <fast_io_legacy.h>
#include <fast_io_unit/encoding.h>
#include <fast_io_format/format.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_TEST_THROWS throws
#else
#define FAST_IO_TEST_THROWS
#endif

namespace fast_io_cpo_matrix_test
{

void require_true(bool ok, char const *msg) noexcept
{
	if (!ok) [[unlikely]]
	{
		::fast_io::io::perrln("FULL_CPO_MATRIX_FAIL: ", ::fast_io::mnp::os_c_str(msg));
		::fast_io::fast_terminate();
	}
}

// Custom minimal device with input_stream_require_secure_clear_define / output_stream_require_secure_clear_define
struct mock_sensitive_io_device
{
	using input_char_type = char;
	using output_char_type = char;
};

inline constexpr mock_sensitive_io_device
input_stream_ref_define(mock_sensitive_io_device d) noexcept
{
	return d;
}

inline constexpr mock_sensitive_io_device
output_stream_ref_define(mock_sensitive_io_device d) noexcept
{
	return d;
}

inline constexpr void input_stream_require_secure_clear_define(mock_sensitive_io_device) noexcept
{}
inline constexpr void output_stream_require_secure_clear_define(mock_sensitive_io_device) noexcept
{}

inline char *read_some_underflow_define(mock_sensitive_io_device, char *first, char *) noexcept
{
	return first;
}

inline void write_all_overflow_define(mock_sensitive_io_device, char const *, char const *) noexcept
{}

// Static proof: secure_clear propagates across direct device AND basic_io_lockable!
using sensitive_in_tc_t =
	decltype(::fast_io::make_itranscoder(::std::declval<mock_sensitive_io_device &>(), ::fast_io::transcoders::lf_to_crlf{}));
using sensitive_out_tc_t =
	decltype(::fast_io::make_otranscoder(::std::declval<mock_sensitive_io_device &>(), ::fast_io::transcoders::lf_to_crlf{}));
static_assert(sensitive_in_tc_t::traits_type::secure_clear);
static_assert(sensitive_out_tc_t::traits_type::secure_clear);

using lockable_sensitive_t = ::fast_io::basic_io_lockable<mock_sensitive_io_device>;
using lockable_sensitive_in_tc_t =
	decltype(::fast_io::make_itranscoder(::std::declval<lockable_sensitive_t &>(), ::fast_io::transcoders::lf_to_crlf{}));
using lockable_sensitive_out_tc_t =
	decltype(::fast_io::make_otranscoder(::std::declval<lockable_sensitive_t &>(), ::fast_io::transcoders::lf_to_crlf{}));
static_assert(lockable_sensitive_in_tc_t::traits_type::secure_clear);
static_assert(lockable_sensitive_out_tc_t::traits_type::secure_clear);

using white_hole_in_tc_t =
	decltype(::fast_io::make_itranscoder(::std::declval<::fast_io::ibuf_white_hole &>(), ::fast_io::transcoders::lf_to_crlf{}));
static_assert(white_hole_in_tc_t::traits_type::secure_clear);

// Static proof: tx CPOs compose across posix_file, c_file, filebuf_file, obuf_file, and basic_io_lockable!
static_assert(::fast_io::tx::durable_sync_device<::fast_io::posix_io_observer>);
static_assert(::fast_io::tx::fused_durable_positioned_output_device<::fast_io::posix_io_observer>);
static_assert(::fast_io::tx::durable_sync_device<::fast_io::c_io_observer>);
static_assert(::fast_io::tx::fused_durable_positioned_output_device<::fast_io::c_io_observer>);
static_assert(::fast_io::tx::durable_sync_device<::fast_io::filebuf_io_observer>);
static_assert(::fast_io::tx::fused_durable_positioned_output_device<::fast_io::filebuf_io_observer>);
static_assert(::fast_io::tx::durable_sync_device<::fast_io::basic_io_buffer_ref<::fast_io::obuf_file>>);
static_assert(::fast_io::tx::fused_durable_positioned_output_device<::fast_io::basic_io_buffer_ref<::fast_io::obuf_file>>);
static_assert(::fast_io::tx::durable_sync_device<
			  ::fast_io::basic_general_io_lockable_ref<::fast_io::posix_file, ::fast_io::native_mutex>>);
static_assert(::fast_io::tx::fused_durable_positioned_output_device<
			  ::fast_io::basic_general_io_lockable_ref<::fast_io::posix_file, ::fast_io::native_mutex>>);
static_assert(::fast_io::tx::durable_sync_device<
			  ::fast_io::basic_general_io_lockable_ref<::fast_io::obuf_file, ::fast_io::native_mutex>>);
static_assert(::fast_io::tx::fused_durable_positioned_output_device<
			  ::fast_io::basic_general_io_lockable_ref<::fast_io::obuf_file, ::fast_io::native_mutex>>);

// Static proof: strict coordinate rejections across operations:: and io::
template <typename Dev, typename Coord>
concept can_ops_pwrite_bytes = requires(Dev &d, Coord c, ::std::byte const *p) {
	::fast_io::operations::pwrite_all_bytes(d, c, p, p);
};

template <typename Reg, typename Coord>
concept can_ops_rwrite_bytes = requires(Reg &r, Coord c, ::std::byte const *p) {
	::fast_io::operations::rwrite_all_bytes(r, c, p, p);
};

template <typename Reg, typename Coord>
concept can_io_rprint_leading_coord = requires(Reg &r, Coord c) {
	::fast_io::io::rprint(r, c, "x");
};

template <typename Reg, typename Coord>
concept can_io_rprint_mid_coord = requires(Reg &r, Coord c) {
	::fast_io::io::rprint(r, ::fast_io::mnp::beg(0), "x", c, "y");
};

static_assert(can_ops_pwrite_bytes<::fast_io::posix_file, decltype(::fast_io::mnp::beg(0))>);
static_assert(can_ops_pwrite_bytes<::fast_io::posix_file, decltype(::fast_io::mnp::dev_cur(0))>);
static_assert(can_ops_pwrite_bytes<::fast_io::posix_file, decltype(::fast_io::mnp::end(0))>);
static_assert(!can_ops_pwrite_bytes<::fast_io::posix_file, int>);
static_assert(!can_ops_pwrite_bytes<::fast_io::posix_file, ::std::size_t>);
static_assert(!can_ops_pwrite_bytes<::fast_io::posix_file, decltype(::fast_io::mnp::task_cur(0))>);

static_assert(can_ops_rwrite_bytes<::fast_io::byte_oregion_view, decltype(::fast_io::mnp::beg(0))>);
static_assert(can_ops_rwrite_bytes<::fast_io::byte_oregion_view, decltype(::fast_io::mnp::end(0))>);
static_assert(!can_ops_rwrite_bytes<::fast_io::byte_oregion_view, int>);
static_assert(!can_ops_rwrite_bytes<::fast_io::byte_oregion_view, decltype(::fast_io::mnp::dev_cur(0))>);
static_assert(!can_ops_rwrite_bytes<::fast_io::byte_oregion_view, decltype(::fast_io::mnp::task_cur(0))>);

static_assert(can_io_rprint_leading_coord<::fast_io::oregion_view, decltype(::fast_io::mnp::beg(0))>);
static_assert(can_io_rprint_leading_coord<::fast_io::oregion_view, decltype(::fast_io::mnp::end(0))>);
static_assert(!can_io_rprint_leading_coord<::fast_io::oregion_view, decltype(::fast_io::mnp::task_cur(0))>);
static_assert(!can_io_rprint_leading_coord<::fast_io::oregion_view, decltype(::fast_io::mnp::dev_cur(0))>);
static_assert(can_io_rprint_mid_coord<::fast_io::oregion_view, decltype(::fast_io::mnp::task_cur(0))>);
static_assert(!can_io_rprint_mid_coord<::fast_io::oregion_view, decltype(::fast_io::mnp::dev_cur(0))>);

void test_readonly_c_file_and_filebuf_pread_preserves_buffer() FAST_IO_TEST_THROWS
{
	constexpr ::std::string_view fname{"fast_io_cpo_ro_pread_check.bin"};
	{
		::fast_io::native_file wf(fname,
								  ::fast_io::open_mode::out | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc);
		::fast_io::io::print(wf, "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ");
	}

	// 1. Read-only c_file ("r"): populate stdio read buffer, then pread via beg, dev_cur, end, then finish stream read!
	{
		::fast_io::c_file cf(fname, ::fast_io::open_mode::in);
		::std::byte head[4]{};
		::fast_io::operations::read_all_bytes(cf, head, head + 4);
		require_true(::std::memcmp(head, "0123", 4) == 0, "c_file head read");

		::std::byte mid[6]{};
		::fast_io::operations::pread_all_bytes(cf, ::fast_io::mnp::dev_cur(2), mid, mid + 6);
		require_true(::std::memcmp(mid, "6789AB", 6) == 0, "c_file pread dev_cur(+2) from logical offset 4");

		::std::byte tail_p[4]{};
		::fast_io::operations::pread_all_bytes(cf, ::fast_io::mnp::end(-4), tail_p, tail_p + 4);
		require_true(::std::memcmp(tail_p, "WXYZ", 4) == 0, "c_file pread end(-4)");

		::std::byte next_stream[6]{};
		::fast_io::operations::read_all_bytes(cf, next_stream, next_stream + 6);
		require_true(::std::memcmp(next_stream, "456789", 6) == 0, "c_file unread buffer intact after pread");
	}

	// 2. Read-only filebuf_file: populate streambuf get area, then pread, then finish stream read!
	{
		::fast_io::filebuf_file fbf(fname, ::fast_io::open_mode::in);
		::std::byte head[5]{};
		::fast_io::operations::read_all_bytes(fbf, head, head + 5);
		require_true(::std::memcmp(head, "01234", 5) == 0, "filebuf_file head read");

		::std::byte pbuf[5]{};
		::fast_io::operations::pread_all_bytes(fbf, ::fast_io::mnp::dev_cur(5), pbuf, pbuf + 5);
		require_true(::std::memcmp(pbuf, "ABCDE", 5) == 0, "filebuf_file pread dev_cur(+5)");

		::std::byte next_stream[5]{};
		::fast_io::operations::read_all_bytes(fbf, next_stream, next_stream + 5);
		require_true(::std::memcmp(next_stream, "56789", 5) == 0, "filebuf_file get area intact after pread");
	}

	::fast_io::native_unlinkat(::fast_io::at_fdcwd(), fname);
}

void test_tx_across_lockable_iobuffer_cfile_filebuf_and_transcoders() FAST_IO_TEST_THROWS
{
	constexpr ::std::string_view fname{"fast_io_cpo_tx_wrappers_check.bin"};

	// 1. basic_io_lockable<posix_file> + pcommit_batch + mnp::tx::dsync + sync_range
	{
		::fast_io::basic_io_lockable<::fast_io::posix_file> lpf(
			fname,
			::fast_io::open_mode::in | ::fast_io::open_mode::out | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc);
		::fast_io::tx::write_batch wb;
		wb.put("k1", "v1_lockable");
		wb.seal();
		auto const end_b{::fast_io::operations::tx::pcommit_batch(
			wb, lpf, ::fast_io::mnp::beg(0), ::fast_io::tx::durability_mode::data_only, false)};
		require_true(end_b == static_cast<::fast_io::intfpos_t>(wb.frame_size()), "lockable pcommit_batch size");

		auto const p2{::fast_io::io::pprint(::fast_io::mnp::tx::dsync(lpf), ::fast_io::mnp::beg(end_b), "TAIL_OK")};
		::fast_io::operations::tx::sync_range(lpf, ::fast_io::mnp::beg(0), static_cast<::std::size_t>(p2));
		::fast_io::operations::tx::sync_all(lpf);

		::std::vector<::std::byte> verify(wb.frame_size());
		::fast_io::operations::pread_all_bytes(lpf, ::fast_io::mnp::beg(0), verify.data(), verify.data() + verify.size());
		require_true(::fast_io::operations::tx::verify_batch_frame(verify.data(), verify.size()),
					 "lockable batch frame verified");
	}

	// 2. obuf_file + c_file + filebuf_file + both nesting orders of make_otranscoder & mnp::tx::dsync
	{
		::fast_io::obuf_file obf(
			fname,
			::fast_io::open_mode::out | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc);
		::fast_io::io::print(obf, "OBUF_PREFIX:");
		auto const off1{::fast_io::io::pprint(::fast_io::mnp::tx::dsync(obf), ::fast_io::mnp::dev_cur(0), "POS_DSYNC")};
		require_true(off1 == 21, "obuf_file flushed prefix before positioned dsync write");
		::fast_io::operations::tx::sync_data(obf);
	}
	{
		::fast_io::c_file cf(fname, ::fast_io::open_mode::in | ::fast_io::open_mode::out);
		::std::byte check[21]{};
		::fast_io::operations::pread_all_bytes(cf, ::fast_io::mnp::beg(0), check, check + 21);
		require_true(::std::memcmp(check, "OBUF_PREFIX:POS_DSYNC", 21) == 0, "c_file verifies obuf_file dsync bytes");

		auto const off2{::fast_io::io::pprint(::fast_io::mnp::tx::fsync(cf), ::fast_io::mnp::beg(21), "|CFILE_TX")};
		require_true(off2 == 30, "c_file tx pprint");
		::fast_io::operations::tx::sync_data(cf);
	}
	{
		::fast_io::filebuf_file fbf(fname, ::fast_io::open_mode::in | ::fast_io::open_mode::out);
		auto const off3{::fast_io::io::pprint(::fast_io::mnp::tx::dsync(fbf), ::fast_io::mnp::beg(30), "|FBUF_TX")};
		require_true(off3 == 38, "filebuf_file tx pprint");
		::fast_io::operations::tx::sync_data(fbf);
	}
	{
		::fast_io::posix_file pf(fname, ::fast_io::open_mode::in | ::fast_io::open_mode::out);
		// Order A: mnp::tx::dsync(make_otranscoder(pf, ...))
		auto tc_a{::fast_io::make_otranscoder<char>(pf, ::fast_io::transcoders::lf_to_crlf{})};
		auto const off_a{::fast_io::io::pprint(::fast_io::mnp::tx::dsync(tc_a), ::fast_io::mnp::beg(38), "\nA\n")};
		require_true(off_a == 43, "Order A dsync(otranscoder) CRLF byte count");
		// Order B: make_otranscoder(mnp::tx::dsync(pf), ...)
		auto tc_b{::fast_io::make_otranscoder<char>(::fast_io::mnp::tx::dsync(pf), ::fast_io::transcoders::lf_to_crlf{})};
		auto const off_b{::fast_io::io::pprint(tc_b, ::fast_io::mnp::beg(43), "B\n")};
		require_true(off_b == 46, "Order B otranscoder(dsync) CRLF byte count");
		::fast_io::operations::tx::sync_data(tc_a);

		char all[46]{};
		::fast_io::operations::pread_all_bytes(
			pf, ::fast_io::mnp::beg(0), reinterpret_cast<::std::byte *>(all), reinterpret_cast<::std::byte *>(all) + 46);
		require_true(::std::string_view{all, 46u} == "OBUF_PREFIX:POS_DSYNC|CFILE_TX|FBUF_TX\r\nA\r\nB\r\n",
					 "combined obuf/cfile/filebuf/transcoder tx payload exact match");
	}

	::fast_io::native_unlinkat(::fast_io::at_fdcwd(), fname);
}

void test_region_and_async_itranscoder_and_scatter_tx() FAST_IO_TEST_THROWS
{
	// 1. Region stacked itranscoder + iotranscoder + async rscan over make_itranscoder
	char wire_buf[128]{};
	::fast_io::ioregion_view ioreg{wire_buf, sizeof(wire_buf)};
	auto r_io_tc{::fast_io::make_iotranscoder<char, char>(
		ioreg, ::fast_io::transcoders::crlf_to_lf{}, ::fast_io::transcoders::lf_to_crlf{})};
	auto const written{::fast_io::io::rprint(r_io_tc, ::fast_io::mnp::beg(0u), "100 200\n300 400\n")};
	require_true(written == 18u, "iotranscoder lf_to_crlf length");

	::fast_io::iregion_view encoded_reg{wire_buf, written};
	auto r_in_tc{::fast_io::make_itranscoder<char>(encoded_reg, ::fast_io::transcoders::crlf_to_lf{})};

	// Exercise region_read_some_bytes_define on basic_region_itranscoder AND basic_region_iotranscoder!
	::std::byte raw_decoded[16]{};
	auto *end1{::fast_io::operations::rread_some_bytes(r_in_tc, ::fast_io::mnp::beg(0u), raw_decoded, raw_decoded + 16)};
	require_true(static_cast<::std::size_t>(end1 - raw_decoded) == 16u &&
					 ::std::memcmp(raw_decoded, "100 200\n300 400\n", 16) == 0,
				 "basic_region_itranscoder rread_some_bytes");

	::std::byte raw_decoded2[16]{};
	auto *end2{::fast_io::operations::rread_some_bytes(r_io_tc, ::fast_io::mnp::beg(0u), raw_decoded2, raw_decoded2 + 16)};
	require_true(static_cast<::std::size_t>(end2 - raw_decoded2) == 16u &&
					 ::std::memcmp(raw_decoded2, "100 200\n300 400\n", 16) == 0,
				 "basic_region_iotranscoder rread_some_bytes");

	// Exercise async rscan over transcoded region!
	int a{}, b{}, c{}, d{};
	auto const scan_end{::fast_io::io::rscan(::fast_io::mnp::async(r_in_tc), ::fast_io::mnp::beg(0u), a, b, c, d).get()};
	require_true(a == 100 && b == 200 && c == 300 && d == 400 && scan_end > 0u,
				 "async rscan over basic_region_itranscoder");

	// 2. Async vectored scatter_pwrite_all_bytes on mnp::async(mnp::tx::dsync(posix_file))!
	constexpr ::std::string_view fname{"fast_io_cpo_async_scatter_tx.bin"};
	{
		::fast_io::posix_file pf(
			fname,
			::fast_io::open_mode::in | ::fast_io::open_mode::out | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc);
		char const s1[]{"ASYNC_"};
		char const s2[]{"SCATTER_"};
		char const s3[]{"TX_OK"};
		::fast_io::io_scatter_t const scs[3]{
			{s1, 6u},
			{s2, 8u},
			{s3, 5u}};
		::fast_io::operations::scatter_pwrite_all_bytes(
			::fast_io::mnp::async(::fast_io::mnp::tx::dsync(pf)), ::fast_io::mnp::beg(0), scs, 3u)
			.get();
		require_true(::fast_io::operations::io_stream_seek_bytes(pf, 0, ::fast_io::seekdir::cur) == 0,
					 "async scatter_pwrite tx preserved dev_cur == 0");

		char verify[19]{};
		::fast_io::operations::pread_all_bytes(
			::fast_io::mnp::async(pf), ::fast_io::mnp::beg(0),
			reinterpret_cast<::std::byte *>(verify), reinterpret_cast<::std::byte *>(verify) + 19)
			.get();
		require_true(::std::string_view{verify, 19u} == "ASYNC_SCATTER_TX_OK",
					 "async scatter_pwrite tx payload verified");
	}
	::fast_io::native_unlinkat(::fast_io::at_fdcwd(), fname);
}

} // namespace fast_io_cpo_matrix_test

int main()
{
	using namespace fast_io_cpo_matrix_test;
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		test_readonly_c_file_and_filebuf_pread_preserves_buffer();
		test_tx_across_lockable_iobuffer_cfile_filebuf_and_transcoders();
		test_region_and_async_itranscoder_and_scatter_tx();
#if defined(__HERBCEPTIONS__)
	}
	catch throws(::std::error)
	{
		return 1;
	}
#endif
	return 0;
}
