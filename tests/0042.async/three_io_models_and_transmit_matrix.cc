#include <algorithm>
#include <array>
#include <cstdint>
#include <cstring>
#include <span>
#include <string>
#include <string_view>
#include <vector>
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
#include <unistd.h>
#endif
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/base64.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_TEST_THROWS throws
#else
#define FAST_IO_TEST_THROWS
#endif

namespace
{

void check(bool ok, char const *msg)
{
	if (!ok)
	{
		::fast_io::io::perrln("THREE_IO_MODELS_FAIL: ", ::fast_io::mnp::os_c_str(msg));
		::fast_io::fast_terminate();
	}
}

/* ============================================================================
 * 1. Compile-Time Separation of Stream (S), Positioned (P), and Region (R)
 * ============================================================================ */
static_assert(::fast_io::stream_output_device<::fast_io::obuffer_view>);
static_assert(::fast_io::stream_input_device<::fast_io::ibuffer_view>);
static_assert(!::fast_io::region_output_device<::fast_io::obuffer_view>);
static_assert(!::fast_io::region_input_device<::fast_io::ibuffer_view>);

static_assert(!::fast_io::region_output_device<::std::vector<::std::byte>>);
static_assert(!::fast_io::region_input_device<::std::vector<::std::byte>>);
static_assert(!::fast_io::region_output_device<::std::span<::std::byte>>);
static_assert(!::fast_io::region_input_device<::std::span<::std::byte const>>);

static_assert(::fast_io::positioned_input_device<::fast_io::posix_io_observer>);
static_assert(::fast_io::positioned_output_device<::fast_io::posix_io_observer>);
static_assert(!::fast_io::region_input_device<::fast_io::posix_io_observer>);
static_assert(!::fast_io::region_output_device<::fast_io::posix_io_observer>);
static_assert(!::fast_io::region_output_device<::fast_io::native_file>);

static_assert(::fast_io::region_output_device<::fast_io::byte_oregion_view>);
static_assert(::fast_io::region_input_device<::fast_io::byte_iregion_view>);
static_assert(::fast_io::region_output_device<::fast_io::byte_ioregion_view>);
static_assert(::fast_io::region_input_device<::fast_io::byte_ioregion_view>);

using file_oregion_t = ::fast_io::basic_file_oregion<::fast_io::native_io_observer>;
using file_ioregion_t = ::fast_io::basic_file_ioregion<::fast_io::native_io_observer>;
static_assert(::fast_io::region_output_device<file_oregion_t>);
static_assert(::fast_io::region_byte_output_device<file_oregion_t>);
static_assert(!::fast_io::contiguous_output_region<file_oregion_t>);
static_assert(::fast_io::region_input_device<file_ioregion_t>);
static_assert(::fast_io::region_output_device<file_ioregion_t>);

template <typename Fn>
bool expect_error(Fn &&fn)
{
#if defined(__HERBCEPTIONS__)
	bool caught_herb{};
	try
	{
		fn();
	}
	catch throws(::std::error)
	{
		caught_herb = true;
	}
#if defined(__cpp_exceptions)
	catch (...)
	{
		return false;
	}
#endif
	return caught_herb;
#elif defined(__cpp_exceptions)
	try
	{
		fn();
	}
	catch (...)
	{
		return true;
	}
	return false;
#else
	(void)fn;
	return true;
#endif
}

struct canary_region_buffer
{
	static constexpr ::std::size_t guard_len{64u};
	::std::vector<::std::byte> storage;
	::std::size_t cap{};

	explicit canary_region_buffer(::std::size_t n)
		: storage(n + 2u * guard_len, ::std::byte{0xA5}), cap(n)
	{
		::std::fill_n(storage.data() + guard_len, n, ::std::byte{0});
	}

	[[nodiscard]] ::fast_io::byte_ioregion_view region() noexcept
	{
		return {storage.data() + guard_len, cap};
	}

	[[nodiscard]] ::fast_io::ioregion_view char_region() noexcept
	{
		return {reinterpret_cast<char *>(storage.data() + guard_len), cap};
	}

	[[nodiscard]] bool guards_intact() const noexcept
	{
		for (::std::size_t i{}; i != guard_len; ++i)
		{
			if (storage[i] != ::std::byte{0xA5} ||
				storage[guard_len + cap + i] != ::std::byte{0xA5})
			{
				return false;
			}
		}
		return true;
	}
};

void test_canary_bounds_and_overflow() FAST_IO_TEST_THROWS
{
	namespace io = ::fast_io::io;
	namespace mnp = ::fast_io::mnp;
	canary_region_buffer cb{16u};
	auto reg{cb.region()};

	/* rwrite_some truncates cleanly at region end without touching canary */
	char const *msg{"0123456789ABCDEFGH"};
	::std::size_t const partial{::fast_io::operations::rwrite_some_bytes(reg, mnp::beg(10u), msg, 8u)};
	check(partial == 6u && cb.guards_intact(), "rwrite_some_truncates_safely");
	check(::std::memcmp(reg.data() + 10u, "012345", 6u) == 0, "rwrite_some_bytes_eq");

	/* rwrite_all / rfill / rprint (static + dynamic width) / overflow math MUST reject without canary corruption */
	check(expect_error([&]() FAST_IO_TEST_THROWS { ::fast_io::operations::rwrite_all_bytes(reg, mnp::beg(10u), msg, 7u); }), "rwrite_all_overflow");
	check(cb.guards_intact(), "canary_after_rwrite_all_overflow");

	check(expect_error([&]() FAST_IO_TEST_THROWS { (void)::fast_io::operations::rfill(reg, mnp::beg(12u), 5u, ::std::byte{0x11}); }), "rfill_overflow");
	check(cb.guards_intact(), "canary_after_rfill_overflow");

	/* Offset integer overflow check: SIZE_MAX - 2 + 8 wraps if unguarded */
	check(expect_error([&]() FAST_IO_TEST_THROWS { ::fast_io::operations::rwrite_all_bytes(reg, mnp::beg(SIZE_MAX - 2u), msg, 8u); }), "u64_add_overflow");
	check(expect_error([&]() FAST_IO_TEST_THROWS {
			  ::fast_io::u32ioregion_view u32reg{reinterpret_cast<char32_t *>(reg.data()), 4u};
			  char32_t const c{U'A'};
			  ::fast_io::operations::rwrite_all(u32reg, mnp::beg(0u), &c, SIZE_MAX / 2u);
		  }),
		  "elem_mul_overflow");
	check(cb.guards_intact(), "canary_after_math_overflow");

	/* Dynamic formatted rprint exceeding capacity */
	auto creg{cb.char_region()};
	check(expect_error([&]() FAST_IO_TEST_THROWS { (void)io::rprint(creg, mnp::beg(8u), mnp::right(999999999999ULL, 24u, '0')); }),
		  "dynamic_rprint_overflow");
	check(cb.guards_intact(), "canary_after_dynamic_rprint_overflow");

	/* Stateful transcoder `.finish()` or expansion overflow past region end */
	canary_region_buffer in_cb{5u};
	auto in_reg{in_cb.region()};
	::fast_io::operations::rwrite_all_bytes(in_reg, mnp::beg(0u), "abcde", 5u); /* Base64 encodes 5 bytes -> 8 bytes including '==' tail */
	canary_region_buffer small_b64{6u};
	auto small_reg{small_b64.region()};
	check(expect_error([&]() FAST_IO_TEST_THROWS {
			  (void)::fast_io::operations::rtranscode(in_reg, mnp::beg(0u), 5u, small_reg, mnp::beg(0u), ::fast_io::transcoders::base64_encode{});
		  }),
		  "rtranscode_base64_tail_overflow");
	check(small_b64.guards_intact(), "canary_after_rtranscode_b64_overflow");

	canary_region_buffer lf_in_cb{4u};
	::fast_io::operations::rwrite_all_bytes(lf_in_cb.region(), mnp::beg(0u), "a\nb\n", 4u); /* LF->CRLF = 6 bytes */
	canary_region_buffer crlf_out_cb{5u};
	check(expect_error([&]() FAST_IO_TEST_THROWS {
			  (void)::fast_io::operations::rtranscode(lf_in_cb.region(), mnp::beg(0u), 4u, crlf_out_cb.region(), mnp::beg(0u),
													  ::fast_io::transcoders::lf_to_crlf{});
		  }),
		  "rtranscode_crlf_overflow");
	check(crlf_out_cb.guards_intact(), "canary_after_rtranscode_crlf_overflow");

	/* Exact capacity rtranscode succeeds */
	canary_region_buffer b64_ok{8u};
	auto const tr{::fast_io::operations::rtranscode(in_reg, mnp::beg(0u), 5u, b64_ok.region(), mnp::beg(0u), ::fast_io::transcoders::base64_encode{})};
	check(tr.out_written == 8u && b64_ok.guards_intact() &&
			  ::std::memcmp(b64_ok.region().data(), "YWJjZGU=", 8u) == 0,
		  "rtranscode_exact_fit");
}

void test_pscan_rscan_exact_advancement_and_cursor_preservation() FAST_IO_TEST_THROWS
{
	namespace io = ::fast_io::io;
	namespace mnp = ::fast_io::mnp;
	::fast_io::native_file file{::fast_io::io_temp};
	io::print(file, "STREAM_HEAD");
	auto const seek_before{::fast_io::operations::io_stream_seek_bytes(file, 0, ::fast_io::seekdir::cur)};
	check(seek_before == 11, "stream_seek_head");

	auto const p_end{io::pprint(file, mnp::beg(32), 123, " ", 4567, " ", 89, " tail")};
	check(p_end > 32, "pprint_end");
	auto const seek_after_p{::fast_io::operations::io_stream_seek_bytes(file, 0, ::fast_io::seekdir::cur)};
	check(seek_after_p == 11, "positioned_preserves_stream_cursor");

	/* pscan must advance strictly by scanner-consumed bytes (123=3 -> 35; space+4567=5 -> 40; space+89=3 -> 43) */
	::std::uint_least64_t a{}, b{}, c{};
	auto const off1{io::pscan(file, mnp::beg(32), a)};
	auto const off2{io::pscan(file, mnp::beg(off1), b)};
	auto const off3{io::pscan(file, mnp::beg(off2), c)};
	check(a == 123u && b == 4567u && c == 89u, "pscan_values");
	check(off1 == 35 && off2 == 40 && off3 == 43, "pscan_exact_consumed_offset");
	check(::fast_io::operations::io_stream_seek_bytes(file, 0, ::fast_io::seekdir::cur) == 11,
		  "pscan_preserves_stream_cursor");

	/* Same exact advancement guarantee for Region rscan */
	char const *src_txt{"10 200 3000!"};
	::fast_io::iregion_view rview{src_txt, 12u};
	::std::uint_least64_t r1{}, r2{}, r3{};
	auto const ro1{io::rscan(rview, mnp::beg(0u), r1)};
	auto const ro2{io::rscan(rview, mnp::beg(ro1), r2)};
	auto const ro3{io::rscan(rview, mnp::beg(ro2), r3)};
	check(r1 == 10u && r2 == 200u && r3 == 3000u && ro1 == 2u && ro2 == 6u && ro3 == 11u,
		  "rscan_exact_consumed_offset");
}

void test_file_region_bounds_and_non_extension() FAST_IO_TEST_THROWS
{
	namespace io = ::fast_io::io;
	namespace mnp = ::fast_io::mnp;
	::fast_io::native_file file{::fast_io::io_temp};

	/* Empty file rejects unallocated region */
	check(expect_error([&]() FAST_IO_TEST_THROWS { (void)::fast_io::operations::iregion(file, mnp::beg(0u), 64u); }), "unallocated_iregion_rejected");
	check(expect_error([&]() FAST_IO_TEST_THROWS { (void)::fast_io::operations::oregion(file, mnp::beg(0u), 64u); }), "unallocated_oregion_rejected");

	/* Establish file region [16, 80) -> logical size 80 */
	auto freg{::fast_io::operations::establish_file_region(file, mnp::beg(16u), 64u)};
	check(::fast_io::details::query_file_region_extent(file) == 80u, "established_file_extent");

	/* Writing within [0, 64) works, writing past end throws AND never expands file size beyond 80! */
	::std::string fill32(32u, 'R');
	::fast_io::operations::rwrite_all_bytes(freg, mnp::beg(0u), fill32.data(), fill32.size());
	check(expect_error([&]() FAST_IO_TEST_THROWS { ::fast_io::operations::rwrite_all_bytes(freg, mnp::beg(48u), fill32.data(), fill32.size()); }),
		  "file_region_overflow_rejected");
	check(expect_error([&]() FAST_IO_TEST_THROWS { (void)io::rprint(freg, mnp::beg(56u), "TOO_LONG_TEXT_OVERFLOW"); }),
		  "file_region_rprint_overflow_rejected");
	check(::fast_io::details::query_file_region_extent(file) == 80u,
		  "file_region_never_extends_file");

	/* Cross-model transfer into file region exceeding [0, 64) rejects without growing file */
	char const oversize_src[80]{"0123456789"};
	::fast_io::ibuffer_view ib_over{oversize_src, oversize_src + sizeof(oversize_src)};
	check(expect_error([&]() FAST_IO_TEST_THROWS { (void)io::srtransmit(ib_over, freg, mnp::beg(0u)); }),
		  "srtransmit_until_eof_overflow_rejected");
	check(::fast_io::details::query_file_region_extent(file) == 80u,
		  "srtransmit_never_extends_file");
}

void test_nine_way_transmit_and_overlap() FAST_IO_TEST_THROWS
{
	namespace io = ::fast_io::io;
	namespace mnp = ::fast_io::mnp;
	::std::string const data{"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd"}; /* 40 bytes */
	auto const N{data.size()};

	/* Helper lambdas resetting Stream/Positioned/Region endpoints cleanly */
	auto run_one_combo = [&](int in_kind, int out_kind) FAST_IO_TEST_THROWS {
		::fast_io::native_file p_in{::fast_io::io_temp};
		::fast_io::native_file p_out{::fast_io::io_temp};
		::fast_io::operations::pwrite_all_bytes(p_in, mnp::beg(0), data.data(), data.size());

		::std::vector<::std::byte> r_in_vec(N);
		::std::memcpy(r_in_vec.data(), data.data(), N);
		::fast_io::byte_iregion_view r_in{r_in_vec.data(), N};

		::std::vector<::std::byte> r_out_vec(N + 16u, ::std::byte{0});
		::fast_io::byte_ioregion_view r_out{r_out_vec.data(), r_out_vec.size()};

		::fast_io::ibuffer_view s_in{data.data(), data.data() + N};
		::std::vector<char> s_out_vec(N + 16u, '\0');
		::fast_io::obuffer_view s_out{s_out_vec.data(), s_out_vec.data() + s_out_vec.size()};

		/* 1. until_eof across all 9 (S/P/R -> S/P/R) */
		if (in_kind == 0 && out_kind == 0)
		{
			auto const tx{io::transmit(s_in, s_out)};
			check(tx.transmitted == N && ::std::memcmp(s_out_vec.data(), data.data(), N) == 0, "SS_eof");
		}
		else if (in_kind == 0 && out_kind == 1)
		{
			auto const tx{io::sptransmit(s_in, p_out, mnp::beg(4))};
			::std::string rb(N, '\0');
			::fast_io::operations::pread_all_bytes(p_out, mnp::beg(4), rb.data(), rb.size());
			check(tx.transmitted == N && rb == data, "SP_eof");
		}
		else if (in_kind == 0 && out_kind == 2)
		{
			auto const tx{io::srtransmit(s_in, r_out, mnp::beg(2u))};
			check(tx.transmitted == N && ::std::memcmp(r_out_vec.data() + 2u, data.data(), N) == 0, "SR_eof");
		}
		else if (in_kind == 1 && out_kind == 0)
		{
			auto const tx{io::pstransmit(p_in, mnp::beg(0), s_out)};
			check(tx.transmitted == N && ::std::memcmp(s_out_vec.data(), data.data(), N) == 0, "PS_eof");
		}
		else if (in_kind == 1 && out_kind == 1)
		{
			auto const tx{io::pptransmit(p_in, mnp::beg(0), p_out, mnp::beg(8))};
			::std::string rb(N, '\0');
			::fast_io::operations::pread_all_bytes(p_out, mnp::beg(8), rb.data(), rb.size());
			check(tx.transmitted == N && rb == data, "PP_eof");
		}
		else if (in_kind == 1 && out_kind == 2)
		{
			auto const tx{io::prtransmit(p_in, mnp::beg(0), r_out, mnp::beg(3u))};
			check(tx.transmitted == N && ::std::memcmp(r_out_vec.data() + 3u, data.data(), N) == 0, "PR_eof");
		}
		else if (in_kind == 2 && out_kind == 0)
		{
			auto const tx{io::rstransmit(r_in, mnp::beg(0u), s_out)};
			check(tx.transmitted == N && ::std::memcmp(s_out_vec.data(), data.data(), N) == 0, "RS_eof");
		}
		else if (in_kind == 2 && out_kind == 1)
		{
			auto const tx{io::rptransmit(r_in, mnp::beg(0u), p_out, mnp::beg(6))};
			::std::string rb(N, '\0');
			::fast_io::operations::pread_all_bytes(p_out, mnp::beg(6), rb.data(), rb.size());
			check(tx.transmitted == N && rb == data, "RP_eof");
		}
		else
		{
			auto const tx{io::rrtransmit(r_in, mnp::beg(0u), r_out, mnp::beg(5u))};
			check(tx.transmitted == N && ::std::memcmp(r_out_vec.data() + 5u, data.data(), N) == 0, "RR_eof");
		}

		/* 2. _some & _all (16 bytes) across all 9 combos */
		::fast_io::ibuffer_view s_in2{data.data(), data.data() + N};
		::std::fill(s_out_vec.begin(), s_out_vec.end(), '\0');
		::fast_io::obuffer_view s_out2{s_out_vec.data(), s_out_vec.data() + s_out_vec.size()};
		::std::fill(r_out_vec.begin(), r_out_vec.end(), ::std::byte{0});

		if (in_kind == 0 && out_kind == 0)
		{
			check(io::transmit_all(s_in2, s_out2, 16u).transmitted == 16u, "SS_all");
			check(io::transmit_some(s_in2, s_out2, 12u).transmitted == 12u, "SS_some");
			check(::std::string_view(s_out_vec.data(), 28u) == data.substr(0u, 28u), "SS_some_all_eq");
		}
		else if (in_kind == 0 && out_kind == 1)
		{
			check(io::sptransmit_all(s_in2, p_out, mnp::beg(0), 16u).transmitted == 16u, "SP_all");
			check(io::sptransmit_some(s_in2, p_out, mnp::beg(16), 12u).transmitted == 12u, "SP_some");
		}
		else if (in_kind == 0 && out_kind == 2)
		{
			check(io::srtransmit_all(s_in2, r_out, mnp::beg(0u), 16u).transmitted == 16u, "SR_all");
			check(io::srtransmit_some(s_in2, r_out, mnp::beg(16u), 100u).transmitted == N - 16u, "SR_some_bounded");
		}
		else if (in_kind == 1 && out_kind == 0)
		{
			check(io::pstransmit_all(p_in, mnp::beg(2), s_out2, 16u).transmitted == 16u, "PS_all");
			check(io::pstransmit_some(p_in, mnp::beg(18), s_out2, 10u).transmitted == 10u, "PS_some");
		}
		else if (in_kind == 1 && out_kind == 1)
		{
			check(io::pptransmit_all(p_in, mnp::beg(3), p_out, mnp::beg(1), 20u).transmitted == 20u, "PP_all");
			check(io::pptransmit_some(p_in, mnp::beg(23), p_out, mnp::beg(21), 10u).transmitted == 10u, "PP_some");
		}
		else if (in_kind == 1 && out_kind == 2)
		{
			check(io::prtransmit_all(p_in, mnp::beg(4), r_out, mnp::beg(2u), 18u).transmitted == 18u, "PR_all");
			check(io::prtransmit_some(p_in, mnp::beg(22), r_out, mnp::beg(20u), 8u).transmitted == 8u, "PR_some");
		}
		else if (in_kind == 2 && out_kind == 0)
		{
			check(io::rstransmit_all(r_in, mnp::beg(5u), s_out2, 14u).transmitted == 14u, "RS_all");
			check(io::rstransmit_some(r_in, mnp::beg(19u), s_out2, 10u).transmitted == 10u, "RS_some");
		}
		else if (in_kind == 2 && out_kind == 1)
		{
			check(io::rptransmit_all(r_in, mnp::beg(6u), p_out, mnp::beg(2), 15u).transmitted == 15u, "RP_all");
			check(io::rptransmit_some(r_in, mnp::beg(21u), p_out, mnp::beg(17), 9u).transmitted == 9u, "RP_some");
		}
		else
		{
			check(io::rrtransmit_all(r_in, mnp::beg(1u), r_out, mnp::beg(1u), 20u).transmitted == 20u, "RR_all");
			check(io::rrtransmit_some(r_in, mnp::beg(21u), r_out, mnp::beg(21u), 12u).transmitted == 12u, "RR_some");
		}
	};

	for (int i{}; i != 3; ++i)
	{
		for (int o{}; o != 3; ++o)
		{
			run_one_combo(i, o);
		}
	}

	/* until_eof MUST NOT truncate silently when Region output fills with remaining input! */
	::std::string const forty(40u, 'X');
	::std::vector<::std::byte> small_out_buf(20u);
	::fast_io::byte_ioregion_view small_r{small_out_buf.data(), small_out_buf.size()};
	::fast_io::ibuffer_view ib40{forty.data(), forty.data() + forty.size()};
	check(expect_error([&]() FAST_IO_TEST_THROWS { (void)io::srtransmit(ib40, small_r, mnp::beg(0u)); }), "srtransmit_until_eof_no_fake_eof");

	::fast_io::iregion_view ir40{forty.data(), forty.size()};
	check(expect_error([&]() FAST_IO_TEST_THROWS { (void)io::rrtransmit(ir40, mnp::beg(0u), small_r, mnp::beg(0u)); }), "rrtransmit_until_eof_no_fake_eof");

	/* Exact fit (20 bytes -> 20 byte region) succeeds cleanly */
	::fast_io::iregion_view ir20{forty.data(), 20u};
	check(io::rrtransmit(ir20, mnp::beg(0u), small_r, mnp::beg(0u)).transmitted == 20u, "rrtransmit_until_eof_exact_fit");

	/* Overlapping memory copy: forward overlap & backward overlap */
	::std::string mem_ov{"0123456789abcdefghij----"};
	::fast_io::ioregion_view ov_reg{mem_ov.data(), mem_ov.size()};
	check(io::rrtransmit_all(ov_reg, mnp::beg(0u), ov_reg, mnp::beg(4u), 16u).transmitted == 16u, "mem_forward_overlap");
	check(mem_ov.substr(4u, 16u) == "0123456789abcdef", "mem_forward_overlap_eq");
	check(io::rrtransmit_all(ov_reg, mnp::beg(4u), ov_reg, mnp::beg(0u), 16u).transmitted == 16u, "mem_backward_overlap");
	check(mem_ov.substr(0u, 16u) == "0123456789abcdef", "mem_backward_overlap_eq");

	/* Overlapping same-file Positioned & File-Region copy */
	::fast_io::native_file sf{::fast_io::io_temp};
	::fast_io::operations::pwrite_all_bytes(sf, mnp::beg(0), "AAAABBBBCCCCDDDD----", 20u);
	check(io::pptransmit_all(sf, mnp::beg(0), sf, mnp::beg(4), 12u).transmitted == 12u, "same_file_pp_forward_overlap");
	::std::string sf_rb(20u, '\0');
	::fast_io::operations::pread_all_bytes(sf, mnp::beg(0), sf_rb.data(), sf_rb.size());
	check(sf_rb.substr(0u, 16u) == "AAAAAAAABBBBCCCC", "same_file_pp_forward_overlap_eq");

	auto sf_reg{::fast_io::operations::ioregion(sf, mnp::beg(0u), 20u)};
	check(io::rrtransmit_all(sf_reg, mnp::beg(4u), sf_reg, mnp::beg(0u), 12u).transmitted == 12u, "same_file_rr_backward_overlap");
	::fast_io::operations::rread_all_bytes(sf_reg, mnp::beg(0u), sf_rb.data(), 16u);
	check(sf_rb.substr(0u, 12u) == "AAAABBBBCCCC", "same_file_rr_backward_overlap_eq");
}

void test_vectored_scatter_zero_alloc_async_and_relocated_linker() FAST_IO_TEST_THROWS
{
	namespace io = ::fast_io::io;
	namespace mnp = ::fast_io::mnp;

#if !defined(_WIN32)
	static_assert(::fast_io::vectored_positioned_input_device<::fast_io::posix_file>);
	static_assert(::fast_io::vectored_positioned_output_device<::fast_io::posix_file>);
	static_assert(::fast_io::async::native_scatter_positioned_input<::fast_io::posix_io_observer>);
	static_assert(::fast_io::async::native_scatter_positioned_output<::fast_io::posix_io_observer>);
	static_assert(::fast_io::cache_temporal_output_region<::fast_io::posix_region_file_writer>);
#endif
	static_assert(::fast_io::direct_transcodable_region_pair<
				  ::fast_io::byte_iregion_view, ::fast_io::byte_oregion_view, ::fast_io::transcoders::base64_encode>);

	/* 1. Zero-allocation immediate ready awaiters for contiguous Region ops */
	canary_region_buffer src_cb{64u};
	canary_region_buffer dst_cb{128u};
	auto sreg{src_cb.region()};
	auto dreg{dst_cb.region()};

	auto fill_aw{::fast_io::operations::rfill(mnp::async(sreg), mnp::beg(0u), 48u, ::std::byte{0x5Au})};
	check(fill_aw.await_ready(), "contig_rfill_await_ready");
	check(fill_aw.get() == 48u, "contig_rfill_get");

	auto tx_aw{::fast_io::operations::rtranscode(mnp::async(sreg), mnp::beg(0u), 48u, dreg, mnp::beg(0u), ::fast_io::transcoders::base64_encode{})};
	check(tx_aw.await_ready(), "contig_rtranscode_await_ready");
	auto const tx_res{tx_aw.get()};
	check(tx_res.in_consumed == 48u && tx_res.out_written == 64u, "contig_rtranscode_exact");

	canary_region_buffer back_cb{64u};
	auto breg{back_cb.region()};
	auto dec_res{::fast_io::operations::rtranscode(dreg, mnp::beg(0u), 64u, breg, mnp::beg(0u), ::fast_io::transcoders::base64_decode{})};
	check(dec_res.out_written == 48u && ::std::memcmp(breg.data(), sreg.data(), 48u) == 0,
		  "direct_rtranscode_roundtrip");

	auto rr_aw{io::rrtransmit_all(mnp::async(sreg), mnp::beg(0u), breg, mnp::beg(0u), 48u)};
	check(rr_aw.await_ready() && rr_aw.get().transmitted == 48u, "contig_rrtransmit_await_ready");

	/* 2. Vectored `preadv` / `pwritev` + `IORING_OP_READV` / `IORING_OP_WRITEV` + 64 KiB kernel `copy_file_range` */
	::fast_io::native_file vf1{::fast_io::io_temp};
	::fast_io::native_file vf2{::fast_io::io_temp};
	::std::string a(20000u, 'X'), b(25000u, 'Y'), c(20536u, 'Z');
	::fast_io::io_scatter_t wsc[3]{{a.data(), a.size()}, {b.data(), b.size()}, {c.data(), c.size()}};
	::fast_io::operations::scatter_pwrite_all_bytes(mnp::async(vf1), mnp::beg(0), wsc, 3u).get();

	auto vf2_reg{::fast_io::operations::establish_file_region(vf2, mnp::beg(0u), 65536u)};
	static_assert(::fast_io::vectored_region_output_device<decltype(vf2_reg)>);
	static_assert(::fast_io::vectored_region_input_device<decltype(vf2_reg)>);
	check(io::prtransmit_all(vf1, mnp::beg(0), vf2_reg, mnp::beg(0u), 65536u).transmitted == 65536u, "copy_file_range_prtransmit_64k");

	::std::string ra(20000u, '\0'), rb(25000u, '\0'), rc_s(20536u, '\0');
	::fast_io::io_scatter_t rsc[3]{{ra.data(), ra.size()}, {rb.data(), rb.size()}, {rc_s.data(), rc_s.size()}};
	::fast_io::operations::scatter_rread_all_bytes(mnp::async(vf2_reg), mnp::beg(0u), rsc, 3u).get();
	check(ra == a && rb == b && rc_s == c, "async_vectored_scatter_rread_64k");

	/* 3. `mnp::parallel_relocated_scatter` (`mold` `copy_buf` L1-fused section + relocation patching & OOB safety) */
	::fast_io::parallel::work_stealing_pool pool{4u};
	::std::array<::std::byte, 16> sec0{};
	sec0[0] = ::std::byte{0xE8}; /* x86 CALL rel32 */
	::std::array<::std::byte, 16> sec1{};
	sec1[0] = ::std::byte{0x48};
	::fast_io::mnp::region_relocation_patch rel0{
		1u, 0x402000ULL, -4, ::fast_io::mnp::region_relocation_kind::pc32_le};
	::fast_io::mnp::region_relocation_patch rel1{
		8u, 0xDEADBEEFCAFEBABEULL, 0, ::fast_io::mnp::region_relocation_kind::abs64_le};
	::fast_io::mnp::region_relocated_copy_spec rspecs[2]{
		{sec0.data(), 0u, 16u, 0x401000ULL, &rel0, 1u},
		{sec1.data(), 16u, 16u, 0x401010ULL, &rel1, 1u}};

	canary_region_buffer elf_cb{32u};
	auto elf_reg{elf_cb.region()};
	(void)io::rprint(mnp::parallel(pool, elf_reg), mnp::beg(0u), mnp::parallel_relocated_scatter(rspecs, 2u));
	::std::uint32_t got_disp{};
	::std::uint64_t got_abs{};
	::std::memcpy(&got_disp, elf_reg.data() + 1u, 4u);
	::std::memcpy(&got_abs, elf_reg.data() + 24u, 8u);
	check(got_disp == static_cast<::std::uint32_t>((0x402000ULL - 4ULL) - 0x401001ULL), "mold_reloc_pc32_eq");
	check(got_abs == 0xDEADBEEFCAFEBABEULL && elf_cb.guards_intact(), "mold_reloc_abs64_eq");

	/* Out-of-bounds relocation (rel_offset + 8 > section len 16) MUST reject without corrupting canary */
	::fast_io::mnp::region_relocation_patch bad_rel{
		12u, 0x1234ULL, 0, ::fast_io::mnp::region_relocation_kind::abs64_le};
	::fast_io::mnp::region_relocated_copy_spec bad_spec{sec0.data(), 16u, 16u, 0x401010ULL, &bad_rel, 1u};
	check(expect_error([&]() FAST_IO_TEST_THROWS {
			  (void)io::rprint(mnp::parallel(pool, elf_reg), mnp::beg(0u), mnp::parallel_relocated_scatter(&bad_spec, 1u));
		  }),
		  "mold_reloc_oob_rejected");
	check(elf_cb.guards_intact(), "mold_reloc_oob_canary_intact");
}

} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		test_canary_bounds_and_overflow();
		test_pscan_rscan_exact_advancement_and_cursor_preservation();
		test_file_region_bounds_and_non_extension();
		test_nine_way_transmit_and_overlap();
		test_vectored_scatter_zero_alloc_async_and_relocated_linker();
	}
	catch throws(::std::error)
	{
		return 99;
	}
#else
	test_canary_bounds_and_overflow();
	test_pscan_rscan_exact_advancement_and_cursor_preservation();
	test_file_region_bounds_and_non_extension();
	test_nine_way_transmit_and_overlap();
	test_vectored_scatter_zero_alloc_async_and_relocated_linker();
#endif
	return 0;
}
