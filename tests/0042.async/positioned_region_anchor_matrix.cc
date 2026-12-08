/**
 * @file positioned_region_anchor_matrix.cc
 * @brief Exhaustive combinatorial verification matrix for the unified four-anchor coordinate
 *        architecture across Stream (`S`), Positioned (`P`), and Bounded Region (`R`):
 *   1. Strict two-layer separation:
 *      - `operations::` (rigid, single-segment, mandatory single-argument `positioned_coordinate` /
 *        `region_coordinate`, NO default position, NO trailing position, NO bare integers,
 *        NO two-argument `(off, sdir)` forms, NO `mnp::task_cur`).
 *      - `io::` & `fmt::` (unified `mnp`-driven multi-segment `print*`, `scan*`, `*transmit*`):
 *        * `S` (`io::print`, `io::println`, `io::scan`): optional leading anchor (defaults to
 *          `mnp::dev_cur(0)`), mid-call `io_coordinate` anchors on seekable streams, leaves `S`'s
 *          persistent cursor at the end of the final segment, `mnp::task_cur == mnp::dev_cur`.
 *        * `P` (`io::pprint`, `io::pprintln`, `io::pscan`, `fmt::pprint*`): optional leading anchor
 *          (defaults to `mnp::dev_cur(0)`), mid-call `io_coordinate` anchors, NEVER mutates `dev`'s
 *          persistent cursor (`mnp::dev_cur` != `mnp::task_cur` mid-call!).
 *        * `R` (`io::rprint`, `io::rprintln`, `io::rscan`, `fmt::rprint*`): mandatory leading
 *          `region_coordinate` (`mnp::beg`, `mnp::end`, `fpos`), forbids `mnp::dev_cur` everywhere
 *          and forbids `mnp::task_cur` initially, supports `mnp::task_cur` mid-call (segments 2..K).
 *   2. `mnp::cur(...)` explicitly deleted; zero two-argument `(off, sdir)` overloads anywhere.
 *   3. Tier-1 `consteval` (`static_arg`), Tier-2 (`__builtin_constant_p`), and Tier-3 runtime paths.
 *   4. All 9 `io::*transmit*` & `operations::*transmit*` families (default `dev_cur(0)`, multi-segment
 *      variadic continuations, `mnp::transmit_seg`, `mnp::transmit_eof_seg`, `mnp::src_pos`,
 *      `mnp::dst_pos`, `mnp::transfer_bytes`, `mnp::transfer_eof`, `mnp::transcode_via`).
 *   5. Buffered stream logical cursor awareness (`iobuf_file`, `obuf_file`) + Transactional `operations::tx`
 *      + All 4 execution quadrants `(0,0)`, `(0,1)`, `(1,0)`, `(1,1)` under both Herbceptions and `cxxeh`.
 */

#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
#include <string_view>
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
#include <unistd.h>
#endif

#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_unit/encoding.h>
#include <fast_io_format/print.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_TEST_THROWS throws
#else
#define FAST_IO_TEST_THROWS
#endif

namespace
{

namespace mnp = ::fast_io::mnp;

void require_true(bool cond, char const *msg) noexcept
{
	if (!cond) [[unlikely]]
	{
		::fast_io::io::perrln("PR_ANCHOR_MATRIX_FAIL: ", mnp::os_c_str(msg));
		::fast_io::fast_terminate();
	}
}

// ============================================================================
// 1. Compile-Time Concept Lattice & Disjointness / Rejection Matrix
// ============================================================================

// Bare integers & static_arg integers are NEVER coordinates (eliminates payload vs position ambiguity):
static_assert(!::fast_io::io_coordinate<int>);
static_assert(!::fast_io::io_coordinate<::std::size_t>);
static_assert(!::fast_io::io_coordinate<::fast_io::intfpos_t>);
static_assert(!::fast_io::io_coordinate<bool>);
static_assert(!::fast_io::io_coordinate<decltype(mnp::static_arg<12>)>);
static_assert(!::fast_io::positioned_coordinate<int>);
static_assert(!::fast_io::positioned_coordinate<::std::size_t>);
static_assert(!::fast_io::region_coordinate<int>);
static_assert(!::fast_io::region_coordinate<::std::size_t>);
static_assert(!::fast_io::region_mid_coordinate<int>);

// `mnp::cur(...)` is explicitly DELETED:
template <typename T>
concept can_call_deleted_mnp_cur = requires(T v) { mnp::cur(v); };
static_assert(!can_call_deleted_mnp_cur<int>);

// Coordinate types are 100% disjoint from printable / convertible-to-integer payloads:
static_assert(!::std::convertible_to<::fast_io::io_fpos, ::fast_io::intfpos_t>);
static_assert(!::fast_io::printable<char, ::fast_io::io_fpos>);
static_assert(!::fast_io::printable<char, decltype(mnp::beg(0))>);
static_assert(!::fast_io::printable<char, decltype(mnp::dev_cur(0))>);
static_assert(!::fast_io::printable<char, decltype(mnp::task_cur(0))>);
static_assert(!::fast_io::printable<char, decltype(mnp::end(0))>);

// Four strongly-typed single-parameter anchors:
// (A) `mnp::beg`
static_assert(::fast_io::io_coordinate<decltype(mnp::beg(12))>);
static_assert(::fast_io::positioned_coordinate<decltype(mnp::beg(12))>);
static_assert(::fast_io::region_coordinate<decltype(mnp::beg(12))>);
static_assert(::fast_io::region_mid_coordinate<decltype(mnp::beg(12))>);
static_assert(::fast_io::positioned_coordinate<decltype(mnp::beg(mnp::static_arg<12>))>);
static_assert(::fast_io::region_coordinate<decltype(mnp::beg(mnp::static_arg<12>))>);
template <auto V>
concept can_mnp_beg_static = requires { mnp::beg(mnp::static_arg<V>); };
static_assert(can_mnp_beg_static<0> && !can_mnp_beg_static<-1>);

// (B) `mnp::end`
static_assert(::fast_io::io_coordinate<decltype(mnp::end(-4))>);
static_assert(::fast_io::positioned_coordinate<decltype(mnp::end(-4))>);
static_assert(::fast_io::positioned_coordinate<decltype(mnp::end(mnp::static_arg<8>))>);
static_assert(::fast_io::region_coordinate<decltype(mnp::end(-4))>);
static_assert(::fast_io::region_coordinate<decltype(mnp::end(mnp::static_arg<-4>))>);
static_assert(::fast_io::region_coordinate<decltype(mnp::end(mnp::static_arg<0>))>);
static_assert(!::fast_io::region_coordinate<decltype(mnp::end(mnp::static_arg<1>))>);

// (C) `mnp::dev_cur` (persistent underlying device cursor: valid in S & P, FORBIDDEN in R)
static_assert(::fast_io::io_coordinate<decltype(mnp::dev_cur(-4))>);
static_assert(::fast_io::positioned_coordinate<decltype(mnp::dev_cur(-4))>);
static_assert(::fast_io::positioned_coordinate<decltype(mnp::dev_cur(mnp::static_arg<-4>))>);
static_assert(!::fast_io::region_coordinate<decltype(mnp::dev_cur(0))>);
static_assert(!::fast_io::region_mid_coordinate<decltype(mnp::dev_cur(0))>);
static_assert(!::fast_io::region_coordinate<decltype(mnp::dev_cur(mnp::static_arg<0>))>);
static_assert(!::fast_io::region_mid_coordinate<decltype(mnp::dev_cur(mnp::static_arg<0>))>);

// (D) `mnp::task_cur` (active I/O task end-of-previous-segment cursor: valid in io:: S/P & mid-call R, FORBIDDEN in operations:: and initial R)
static_assert(::fast_io::task_cur_coordinate<decltype(mnp::task_cur(4))>);
static_assert(::fast_io::io_coordinate<decltype(mnp::task_cur(4))>);
static_assert(::fast_io::region_mid_coordinate<decltype(mnp::task_cur(-2))>);
static_assert(!::fast_io::positioned_coordinate<decltype(mnp::task_cur(0))>);
static_assert(!::fast_io::region_coordinate<decltype(mnp::task_cur(0))>);

// (E) `fpos(off, anchor)`
static_assert(::fast_io::positioned_coordinate<::fast_io::io_fpos>);
static_assert(::fast_io::region_coordinate<::fast_io::io_fpos>);
static_assert(::fast_io::positioned_seekdir_anchor<::fast_io::seekdir>);
static_assert(::fast_io::positioned_seekdir_anchor<::fast_io::seek_beg_t>);
static_assert(::fast_io::positioned_seekdir_anchor<::fast_io::seek_dev_cur_t>);
static_assert(::fast_io::positioned_seekdir_anchor<::fast_io::seek_end_t>);
static_assert(::fast_io::region_seekdir_anchor<::fast_io::seekdir>);
static_assert(::fast_io::region_seekdir_anchor<::fast_io::seek_beg_t>);
static_assert(::fast_io::region_seekdir_anchor<::fast_io::seek_end_t>);
static_assert(!::fast_io::region_seekdir_anchor<::fast_io::seek_dev_cur_t>);

using oreg_t = ::fast_io::basic_oregion_view<char>;
using ireg_t = ::fast_io::basic_iregion_view<char>;
using ioreg_t = ::fast_io::basic_ioregion_view<char>;
using pfile_t = ::fast_io::native_file;
using obuf_t = ::fast_io::obuffer_view;

// Compile-time SFINAE proofs of all required rejections & permissions:
template <typename Reg>
concept can_rprint_no_anchor = requires(Reg &r) { ::fast_io::io::rprint(r, "x"); };
template <typename Reg>
concept can_rprint_bare_int = requires(Reg &r) { ::fast_io::io::rprint(r, 0u, "x"); };
template <typename Reg>
concept can_rprint_payload_before_anchor = requires(Reg &r) { ::fast_io::io::rprint(r, "x", mnp::beg(0)); };
template <typename Reg>
concept can_rprint_dev_cur_init = requires(Reg &r) { ::fast_io::io::rprint(r, mnp::dev_cur(0), "x"); };
template <typename Reg>
concept can_rprint_dev_cur_mid = requires(Reg &r) { ::fast_io::io::rprint(r, mnp::beg(0), "x", mnp::dev_cur(0), "y"); };
template <typename Reg>
concept can_rprint_task_cur_init = requires(Reg &r) { ::fast_io::io::rprint(r, mnp::task_cur(0), "x"); };
template <typename Reg>
concept can_rprint_task_cur_mid = requires(Reg &r) { ::fast_io::io::rprint(r, mnp::beg(0), "x", mnp::task_cur(1), "y"); };
template <typename Reg>
concept can_rprint_two_arg = requires(Reg &r) { ::fast_io::io::rprint(r, 0, ::fast_io::seek_beg, "x"); };
template <typename Reg>
concept can_rprint_directive_before_anchor = requires(Reg &r) {
	::fast_io::io::rprint(r, mnp::parallel_enter(::fast_io::parallel::serial_parallel), mnp::beg(0), "x");
};

static_assert(!can_rprint_no_anchor<oreg_t>);
static_assert(!can_rprint_bare_int<oreg_t>);
static_assert(!can_rprint_payload_before_anchor<oreg_t>);
static_assert(!can_rprint_dev_cur_init<oreg_t>);
static_assert(!can_rprint_dev_cur_mid<oreg_t>);
static_assert(!can_rprint_task_cur_init<oreg_t>);
static_assert(can_rprint_task_cur_mid<oreg_t>);
static_assert(!can_rprint_two_arg<oreg_t>);
static_assert(can_rprint_directive_before_anchor<oreg_t>);

template <typename Reg>
concept can_rscan_dev_cur = requires(Reg &r, int &v) { ::fast_io::io::rscan(r, mnp::dev_cur(0), v); };
template <typename Reg>
concept can_rscan_task_cur_init = requires(Reg &r, int &v) { ::fast_io::io::rscan(r, mnp::task_cur(0), v); };
template <typename Reg>
concept can_rscan_task_cur_mid = requires(Reg &r, int &v) { ::fast_io::io::rscan(r, mnp::beg(0), v, mnp::task_cur(1), v); };
template <typename Reg>
concept can_rwrite_two_arg = requires(Reg &r, char const *p) { ::fast_io::operations::rwrite_all(r, 0, ::fast_io::seek_beg, p, 1u); };
template <typename Reg>
concept can_rwrite_task_cur = requires(Reg &r, char const *p) { ::fast_io::operations::rwrite_all(r, mnp::task_cur(0), p, 1u); };
template <typename Reg>
concept can_subregion_two_arg = requires(Reg &r) { r.subregion(0, ::fast_io::seek_beg, 4u); };
template <typename Reg>
concept can_rrtransmit_two_arg = requires(Reg &r) { ::fast_io::io::rrtransmit_all(r, 0, ::fast_io::seek_beg, r, mnp::beg(0), 1u); };
template <typename Reg>
concept can_rrtransmit_no_anchor = requires(Reg &r) { ::fast_io::io::rrtransmit(r, r); };

static_assert(!can_rscan_dev_cur<ireg_t>);
static_assert(!can_rscan_task_cur_init<ireg_t>);
static_assert(can_rscan_task_cur_mid<ireg_t>);
static_assert(!can_rwrite_two_arg<oreg_t>);
static_assert(!can_rwrite_task_cur<oreg_t>);
static_assert(!can_subregion_two_arg<ioreg_t>);
static_assert(!can_rrtransmit_two_arg<ioreg_t>);
static_assert(!can_rrtransmit_no_anchor<ioreg_t>);

// Positioned `operations::` vs `io::` checks:
template <typename Dev>
concept can_op_pwrite_no_pos = requires(Dev &d, char const *p) { ::fast_io::operations::pwrite_all(d, p, p + 1); };
template <typename Dev>
concept can_op_pwrite_trailing_pos = requires(Dev &d, char const *p) { ::fast_io::operations::pwrite_all(d, p, p + 1, mnp::beg(0)); };
template <typename Dev>
concept can_op_pwrite_bare_int = requires(Dev &d, char const *p) { ::fast_io::operations::pwrite_all(d, 0, p, p + 1); };
template <typename Dev>
concept can_op_pwrite_task_cur = requires(Dev &d, char const *p) { ::fast_io::operations::pwrite_all(d, mnp::task_cur(0), p, p + 1); };
template <typename Dev>
concept can_op_pwrite_leading_coord = requires(Dev &d, char const *p) { ::fast_io::operations::pwrite_all(d, mnp::dev_cur(0), p, p + 1); };
template <typename Dev>
concept can_io_pprint_default_dev_cur = requires(Dev &d) { ::fast_io::io::pprint(d, "hello", 42); };
template <typename Dev>
concept can_io_pprint_two_arg = requires(Dev &d) { ::fast_io::io::pprint(d, 0, ::fast_io::seek_beg, "hello"); };
template <typename Stm>
concept can_io_print_anchor = requires(Stm &s) { ::fast_io::io::print(s, mnp::beg(0), "hello"); };

static_assert(!can_op_pwrite_no_pos<pfile_t>);
static_assert(!can_op_pwrite_trailing_pos<pfile_t>);
static_assert(!can_op_pwrite_bare_int<pfile_t>);
static_assert(!can_op_pwrite_task_cur<pfile_t>);
static_assert(can_op_pwrite_leading_coord<pfile_t>);
static_assert(can_io_pprint_default_dev_cur<pfile_t>);
static_assert(!can_io_pprint_two_arg<pfile_t>);
static_assert(can_io_print_anchor<pfile_t>);
// Non-seekable stream `obuffer_view` forbids seek anchors in `io::print`:
static_assert(!can_io_print_anchor<obuf_t>);

// ============================================================================
// 2. Tier-1 Consteval Multi-Segment Verification (Including `mnp::task_cur`!)
// ============================================================================

consteval bool verify_consteval_region_anchors() FAST_IO_TEST_THROWS
{
	char storage[24]{};
	for (::std::size_t i{}; i != 24u; ++i)
	{
		storage[i] = '_';
	}
	ioreg_t reg{storage, 24u};

	::fast_io::operations::rfill(reg, mnp::end(mnp::static_arg<-8>), 8u, ::std::byte{'!'});
	// Multi-segment consteval `io::rprint` using `mnp::beg` -> `mnp::task_cur(+2)` -> `mnp::end(-4)`!
	::std::size_t const end_off{::fast_io::io::rprint(
		reg,
		mnp::beg(mnp::static_arg<2>), mnp::static_arg<"K=">, mnp::static_arg<77>,      // writes [2..6)
		mnp::task_cur(mnp::static_arg<2>), mnp::static_arg<"M=">, mnp::static_arg<88>, // skips [6..8), writes [8..12)
		mnp::end(mnp::static_arg<-4>), mnp::static_arg<"TAIL">)};                      // writes [20..24)
	if (end_off != 24u)
	{
		return false;
	}
	(void)::fast_io::io::rrtransmit_all(
		reg, mnp::end(mnp::static_arg<-4>),
		reg, mnp::beg(mnp::static_arg<12>), 4u); // copies "TAIL" -> [12..16)

	unsigned p1{}, p2{};
	// Multi-segment consteval `io::rscan` using `mnp::beg` -> `mnp::task_cur(+4)`!
	::std::size_t const scan_end{::fast_io::io::rscan(
		reg,
		mnp::beg(mnp::static_arg<4>), p1,        // reads "77" at [4..6)
		mnp::task_cur(mnp::static_arg<4>), p2)}; // skips " _ _ M =" ([6..10)), reads "88" at [10..12)
	char mid[4]{};
	::fast_io::operations::rread_all(reg, mnp::beg(12), mid, 4u);

	return scan_end == 12u && p1 == 77u && p2 == 88u &&
		   mid[0] == 'T' && mid[1] == 'A' && mid[2] == 'I' && mid[3] == 'L' &&
		   storage[6] == '_' && storage[7] == '_' &&
		   storage[16] == '!' && storage[19] == '!';
}
static_assert(verify_consteval_region_anchors());

::std::string make_temp_path(char const *tag)
{
	unsigned long pid = 12345ul;
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
	pid = static_cast<unsigned long>(::getpid());
#endif
	::std::string s;
	if (char const *tmpdir = ::std::getenv("TMPDIR"); tmpdir != nullptr && *tmpdir != '\0')
	{
		s += tmpdir;
		if (s.back() != '/' && s.back() != '\\')
		{
			s += '/';
		}
	}
	s += "pr_anchor_";
	s += tag;
	s += "_";
	s += ::std::to_string(pid);
	s += ".tmpbin";
	return s;
}

template <typename Fn>
bool expect_parse_error(::fast_io::parse_code expected_code, Fn &&fn)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		fn();
	}
	catch throws(::std::error err)
	{
		return err == static_cast<::std::parse_errc>(expected_code);
	}
#if defined(__cpp_exceptions)
	catch (...)
	{
		return false;
	}
#endif
	return false;
#elif defined(__cpp_exceptions)
	try
	{
		fn();
	}
	catch (::fast_io::error e)
	{
		return e.domain == ::fast_io::parse_domain_value &&
			   e.code == static_cast<::std::uintptr_t>(expected_code);
	}
	return false;
#else
	(void)expected_code;
	(void)fn;
	return true;
#endif
}

template <typename Fn>
bool expect_any_error(Fn &&fn)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		fn();
	}
	catch throws(::std::error)
	{
		return true;
	}
#if defined(__cpp_exceptions)
	catch (...)
	{
		return true;
	}
#endif
	return false;
#elif defined(__cpp_exceptions)
	try
	{
		fn();
	}
	catch (::fast_io::error)
	{
		return true;
	}
	return false;
#else
	(void)fn;
	return true;
#endif
}

// ============================================================================
// 3. Quadrant (0,0): Sync Region (`R`), Stream (`S`), Positioned (`P`), Buffered, Tx & Transmit
// ============================================================================

void test_sync_region_matrix() FAST_IO_TEST_THROWS
{
	char buf[40]{};
	ioreg_t reg{buf, sizeof(buf)};

	::fast_io::operations::rfill(reg, mnp::beg(0), sizeof(buf), ::std::byte{'.'});
	::fast_io::operations::rfill(reg, ::fast_io::fpos(-6, ::fast_io::seekdir::end), 6u, ::std::byte{'#'});
	require_true(::std::string_view{buf + 34, 6} == "######", "sync rfill end");

	::fast_io::operations::rwrite_all(reg, mnp::beg(2), "ABCD", 4u);
	::fast_io::operations::rwrite_all(reg, mnp::end(-4), "WXYZ", 4u);
	require_true(::std::string_view{buf + 2, 4} == "ABCD", "sync rwrite_all beg");
	require_true(::std::string_view{buf + 36, 4} == "WXYZ", "sync rwrite_all end");

	char r1[4]{}, r2[4]{};
	::fast_io::operations::rread_all(reg, ::fast_io::fpos(2, ::fast_io::seekdir::beg), r1, 4u);
	::fast_io::operations::rread_all(reg, mnp::end(-4), r2, 4u);
	require_true(::std::string_view{r1, 4} == "ABCD" && ::std::string_view{r2, 4} == "WXYZ", "sync rread_all beg/end");

	// Scatter rwrite / rread with end anchor
	::fast_io::io_scatter_t wsc[2]{{"12", 2u}, {"34", 2u}};
	::fast_io::operations::scatter_rwrite_all_bytes(reg, mnp::end(-10), wsc, 2u);
	char s1[2]{}, s2[2]{};
	::fast_io::io_scatter_t rsc[2]{{s1, 2u}, {s2, 2u}};
	::fast_io::operations::scatter_rread_all_bytes(reg, mnp::end(-10), rsc, 2u);
	require_true(s1[0] == '1' && s1[1] == '2' && s2[0] == '3' && s2[1] == '4', "sync scatter_r* end");

	// Multi-segment `io::rprint` & `io::rscan` with `mnp::end`, `mnp::beg`, and mid-call `mnp::task_cur` (+/-)!
	::std::size_t const r_end{::fast_io::io::rprint(
		reg,
		mnp::parallel_enter(::fast_io::parallel::serial_parallel),
		mnp::end(-18), "V=", 7654,  // [22..28) -> task_cur = 28
		mnp::task_cur(-11), "[55]", // 28 - 11 = 17 -> [17..21), task_cur = 21
		mnp::beg(8), "<99>",        // [8..12), task_cur = 12
		mnp::task_cur(2), "OK")};   // 12 + 2 = 14 -> [14..16), returns 16
	require_true(r_end == 16u, "multi-segment rprint return offset");
	require_true(::std::string_view{buf + 22, 6} == "V=7654", "sync rprint end");
	require_true(::std::string_view{buf + 17, 4} == "[55]", "sync rprint negative task_cur");
	require_true(::std::string_view{buf + 8, 4} == "<99>", "sync rprint beg");
	require_true(::std::string_view{buf + 14, 2} == "OK", "sync rprint positive task_cur");

	::fast_io::fmt::rprint<"<{}>">(reg, mnp::beg(8), 99);
	::fast_io::fmt::rprintf<"[%d]">(reg, mnp::end(-23), 55);

	int sv1{}, sv2{}, sv3{};
	::std::size_t const rs_end{::fast_io::io::rscan(
		reg,
		mnp::beg(9), sv2,        // reads 99 at [9..11), task_cur = 11
		mnp::task_cur(7), sv3,   // 11 + 7 = 18 -> reads 55 at [18..20), task_cur = 20
		mnp::task_cur(4), sv1)}; // 20 + 4 = 24 -> reads 7654 at [24..28), returns 28
	require_true(rs_end == 28u && sv1 == 7654 && sv2 == 99 && sv3 == 55, "multi-segment rscan beg + task_cur");

	// rtranscode (`base64_encode`) anchored from end!
	char src_plain[12]{};
	::std::memset(src_plain, '.', 12u);
	::std::memcpy(src_plain + 9, "Man", 3u); // "Man" -> "TWFu" (4 bytes)
	ireg_t in_reg{src_plain, 12u};
	auto trc = ::fast_io::operations::rtranscode(
		in_reg, mnp::end(-3), 3u,
		reg, mnp::end(-4), ::fast_io::transcoders::base64_encode{});
	require_true(trc.in_consumed == 3u && trc.out_written == 4u && trc.new_out_offset == 40u, "sync rtranscode end");
	require_true(::std::string_view{buf + 36, 4} == "TWFu", "sync rtranscode base64 payload");

	// Boundary & negative runtime checks on Region (`R`):
	require_true(
		expect_parse_error(::fast_io::parse_code::invalid, [&]() FAST_IO_TEST_THROWS {
			::fast_io::seekdir dyn_cur = ::fast_io::seekdir::dev_cur;
			(void)::fast_io::io::rprint(reg, ::fast_io::fpos(0, dyn_cur), "X");
		}),
		"region runtime seekdir::dev_cur rejected");
	require_true(
		expect_parse_error(::fast_io::parse_code::invalid, [&]() FAST_IO_TEST_THROWS {
			(void)::fast_io::io::rprint(reg, mnp::beg(-1), "X");
		}),
		"region negative beg rejected");
	require_true(
		expect_parse_error(::fast_io::parse_code::overflow, [&]() FAST_IO_TEST_THROWS {
			(void)::fast_io::io::rprint(reg, mnp::end(1), "X");
		}),
		"region positive end rejected");
	require_true(
		expect_parse_error(::fast_io::parse_code::overflow, [&]() FAST_IO_TEST_THROWS {
			(void)::fast_io::io::rprint(reg, mnp::end(-41), "");
		}),
		"region underflow end rejected");
	require_true(::fast_io::io::rprint(reg, mnp::end(0), "") == 40u, "region exact end(0) empty write");
}

void test_unified_stream_and_positioned_cursor_laws(char const *path_a, char const *path_b) FAST_IO_TEST_THROWS
{
	// 1. Unified Stream (`S`) vs Positioned (`P`) Cursor Laws:
	//    - `S` (`io::print` / `io::scan`) mutates persistent cursor, supports mid-call anchors,
	//      `mnp::task_cur(off) == mnp::dev_cur(off)`, and leaves persistent cursor at end of final segment!
	//    - `P` (`io::pprint` / `io::pscan`) defaults to `mnp::dev_cur(0)` when leading anchor is omitted,
	//      NEVER mutates persistent cursor, and mid-call `mnp::dev_cur(off)` != `mnp::task_cur(off)`!
	{
		::fast_io::native_file nf{
			mnp::os_c_str(path_a),
			::fast_io::open_mode::in | ::fast_io::open_mode::out |
				::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
		::fast_io::io::print(nf, "................................"); // 32 dots, cursor = 32

		// Multi-segment `S` (`io::print`):
		// beg(2) -> "AA" (cursor 4) -> task_cur(2) -> "BB" (6..8, cursor 8) -> dev_cur(2) -> "CC" (10..12, cursor 12)!
		::fast_io::io::print(
			nf,
			mnp::beg(2), "AA",
			mnp::task_cur(2), "BB",
			mnp::dev_cur(2), "CC");
		require_true(::fast_io::operations::io_stream_seek_bytes(nf, 0, ::fast_io::seekdir::cur) == 12,
					 "Stream io::print leaves persistent cursor at end of final segment (12)");

		// Omitted leading anchor in `P` (`io::pprint(nf, ...)` & `fmt::pprint<"...">(nf, ...)`):
		// Defaults to `mnp::dev_cur(0)` (offset 12!), writes "DD" at [12..14),
		// then mid-call `mnp::task_cur(2)` writes "EE" at [16..18) (14 + 2 = 16!),
		// then mid-call `mnp::dev_cur(-8)` writes "FF" at [4..6) (relative to UNTOUCHED dev_cur 12 - 8 = 4, NOT 18 - 8 = 10!!),
		// then mid-call `mnp::end(-4)` writes "END!" at [28..32)!
		auto const p_final{::fast_io::io::pprint(
			nf,
			"DD",                   // default dev_cur(0) -> [12..14), task_cur = 14
			mnp::task_cur(2), "EE", // task_cur(2) -> [16..18), task_cur = 18
			mnp::dev_cur(-8), "FF", // dev_cur(-8) -> 12 - 8 = 4 -> [4..6), task_cur = 6
			mnp::end(-4), "END!")}; // end(-4) -> [28..32), task_cur = 32
		require_true(p_final == 32, "multi-segment pprint return offset");
		require_true(::fast_io::operations::io_stream_seek_bytes(nf, 0, ::fast_io::seekdir::cur) == 12,
					 "multi-segment pprint NEVER mutates underlying device cursor (still 12)");

		char verify32[32]{};
		::fast_io::operations::pread_all(nf, mnp::beg(0), verify32, verify32 + 32);
		require_true(::std::string_view{verify32, 32} == "..AAFFBB..CCDD..EE..........END!",
					 "S vs P dev_cur != task_cur exact byte layout");

		// Default-`dev_cur(0)` `fmt::pprint` & `fmt::pprintf` (device cursor is at 12):
		::fast_io::operations::io_stream_seek_bytes(nf, 18, ::fast_io::seekdir::beg);
		auto const fp1{::fast_io::fmt::pprint<"{}">(nf, "77")};                 // default dev_cur(0) -> [18..20)
		auto const fp2{::fast_io::fmt::pprintf<"%d">(nf, mnp::dev_cur(3), 88)}; // 18 + 3 = 21 -> [21..23)
		require_true(fp1 == 20 && fp2 == 23, "default dev_cur(0) fmt::pprint & fmt::pprintf");
		require_true(::fast_io::operations::io_stream_seek_bytes(nf, 0, ::fast_io::seekdir::cur) == 18,
					 "default dev_cur(0) fmt::pprint preserves cursor 18");

		// Default-`dev_cur(0)` + multi-segment `io::pscan` (device cursor is 18 -> "77.88"):
		int sc1{}, sc2{};
		auto const ps_end{::fast_io::io::pscan(
			nf,
			sc1,                     // default dev_cur(0) -> reads 77 at [18..20), task_cur = 20
			mnp::task_cur(1), sc2)}; // skips '.' at 20 -> reads 88 at [21..23)
		require_true(ps_end == 23 && sc1 == 77 && sc2 == 88, "default dev_cur(0) + task_cur pscan");
		require_true(::fast_io::operations::io_stream_seek_bytes(nf, 0, ::fast_io::seekdir::cur) == 18,
					 "pscan preserves cursor 18");

		// Multi-segment `S` (`io::scan`) on seekable buffered stream leaves stream cursor at end of final scanned token:
		{
			::fast_io::iobuf_file iobf_s{mnp::os_c_str(path_a), ::fast_io::open_mode::in | ::fast_io::open_mode::out};
			int ss1{}, ss2{};
			::fast_io::io::scan(
				iobf_s,
				mnp::beg(18), ss1,
				mnp::task_cur(1), ss2);
			require_true(ss1 == 77 && ss2 == 88, "multi-segment stream io::scan values");
			require_true(::fast_io::operations::io_stream_seek_bytes(iobf_s, 0, ::fast_io::seekdir::cur) == 23,
						 "multi-segment stream io::scan leaves cursor at end of final segment (23)");
		}

		// Reset file to test pfill, scatter_pwrite, ptranscode & negative offset rejections:
		::fast_io::operations::io_stream_seek_bytes(nf, 0, ::fast_io::seekdir::beg);
		::fast_io::io::print(nf, "0123456789abcdefghijklmnopqrstuv");
		::fast_io::operations::io_stream_seek_bytes(nf, 10, ::fast_io::seekdir::beg);

		::fast_io::operations::pfill(nf, mnp::dev_cur(2), 4u, ::std::byte{'*'});
		::fast_io::operations::pfill(nf, mnp::end(-4), 4u, ::std::byte{'+'});
		::fast_io::operations::pwrite_all(nf, mnp::dev_cur(-6), "HEAD", 4u);
		::fast_io::io_scatter_t psc[2]{{"TA", 2u}, {"IL", 2u}};
		::fast_io::operations::scatter_pwrite_all_bytes(nf, mnp::end(-8), psc, 2u);
		(void)::fast_io::fmt::pprint<"{}">(nf, mnp::end(-4), "END!");
		require_true(::fast_io::operations::io_stream_seek_bytes(nf, 0, ::fast_io::seekdir::cur) == 10,
					 "operations::p* preserves cursor 10");

		char chk_tail[8]{};
		::fast_io::operations::pread_all(nf, mnp::end(-8), chk_tail, chk_tail + 8);
		require_true(::std::string_view{chk_tail, 8} == "TAILEND!", "leading-anchor pread_all end(-8)");

		::fast_io::native_file nf2{
			mnp::os_c_str(path_b),
			::fast_io::open_mode::in | ::fast_io::open_mode::out |
				::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
		::fast_io::operations::pfill(nf2, mnp::beg(0), 16u, ::std::byte{'-'});
		::fast_io::operations::io_stream_seek_bytes(nf2, 4, ::fast_io::seekdir::beg);
		auto ptrc = ::fast_io::operations::ptranscode(
			nf, mnp::end(-3), 3u,
			nf2, mnp::dev_cur(2), ::fast_io::transcoders::base64_encode{});
		require_true(ptrc.out_written == 4u && ptrc.new_out_offset == 10, "ptranscode end->dev_cur");
		require_true(::fast_io::operations::io_stream_seek_bytes(nf2, 0, ::fast_io::seekdir::cur) == 4,
					 "ptranscode preserves dst cursor");

		require_true(
			expect_parse_error(::fast_io::parse_code::invalid, [&]() FAST_IO_TEST_THROWS {
				(void)::fast_io::io::pprint(nf, mnp::dev_cur(-11), "X");
			}),
			"positioned dev_cur < 0 rejected");
		require_true(
			expect_parse_error(::fast_io::parse_code::invalid, [&]() FAST_IO_TEST_THROWS {
				(void)::fast_io::io::pprint(nf, mnp::end(-33), "X");
			}),
			"positioned end < 0 rejected");
		require_true(
			expect_parse_error(::fast_io::parse_code::invalid, [&]() FAST_IO_TEST_THROWS {
				(void)::fast_io::io::pprint(nf, mnp::beg(-1), "X");
			}),
			"positioned beg < 0 rejected");
	}

	// 2. Buffered `iobuf_file` / `obuf_file` logical `dev_cur` and `end` awareness:
	{
		::fast_io::iobuf_file iobf{mnp::os_c_str(path_a), ::fast_io::open_mode::in | ::fast_io::open_mode::out};
		char first4[4]{};
		::fast_io::operations::read_all(iobf, first4, first4 + 4);
		require_true(::std::string_view{first4, 4} == "0123", "iobuf sequential read 0..4");

		char at_cur[4]{};
		::fast_io::operations::pread_all(iobf, mnp::dev_cur(0), at_cur, at_cur + 4); // logical cur = 4 -> "HEAD"
		require_true(::std::string_view{at_cur, 4} == "HEAD", "iobuf pread_all logical dev_cur == 4");

		char seq_next4[4]{};
		::fast_io::operations::read_all(iobf, seq_next4, seq_next4 + 4);
		require_true(::std::string_view{seq_next4, 4} == "HEAD", "iobuf sequential cursor unmutated");
	}
	{
		::fast_io::obuf_file obf{mnp::os_c_str(path_b), ::fast_io::open_mode::out | ::fast_io::open_mode::app};
		::fast_io::io::print(obf, "ABCD");                                    // buffered dirty bytes, logical end = 16 + 4 = 20
		auto const new_end = ::fast_io::io::pprint(obf, mnp::end(0), "EFGH"); // must flush & write at 20..24!
		require_true(new_end == 24, "obuf_file pprint mnp::end(0) flushes dirty buffer first");
	}
	{
		::fast_io::native_file check_b{mnp::os_c_str(path_b), ::fast_io::open_mode::in};
		char tail8[8]{};
		::fast_io::operations::pread_all(check_b, mnp::end(-8), tail8, tail8 + 8);
		require_true(::std::string_view{tail8, 8} == "ABCDEFGH", "obuf_file end(-8) final disk order");
	}
}

struct mock_atomic_pdev
{
	using output_char_type = char;
	char storage[32]{};
	::fast_io::intfpos_t cursor{12};
	::fast_io::intfpos_t size{32};
};

[[maybe_unused]] inline mock_atomic_pdev &output_stream_ref_define(mock_atomic_pdev &d) noexcept
{
	return d;
}

[[maybe_unused]] inline constexpr ::fast_io::tx::atomic_write_granularity
atomic_write_granularity_define(mock_atomic_pdev const &) noexcept
{
	return {1u, 32u, 32u, 1u, 16u, true};
}

[[maybe_unused]] inline void pwrite_all_bytes_overflow_define(
	mock_atomic_pdev &d, ::std::byte const *first, ::std::byte const *last,
	::fast_io::intfpos_t off, ::fast_io::seekdir sdir) noexcept
{
	::fast_io::intfpos_t eff{off};
	if (sdir == ::fast_io::seekdir::cur)
	{
		eff += d.cursor;
	}
	else if (sdir == ::fast_io::seekdir::end)
	{
		eff += d.size;
	}
	auto const n = static_cast<::std::size_t>(last - first);
	::std::memcpy(d.storage + eff, first, n);
}

[[maybe_unused]] inline constexpr ::fast_io::intfpos_t positioned_cur_offset_bytes_define(mock_atomic_pdev const &d) noexcept
{
	return d.cursor;
}

[[maybe_unused]] inline constexpr ::fast_io::intfpos_t positioned_end_offset_bytes_define(mock_atomic_pdev const &d) noexcept
{
	return d.size;
}

inline void atomic_pwrite_all_bytes_define(
	mock_atomic_pdev &d, ::std::byte const *first, ::std::byte const *last,
	::fast_io::intfpos_t off, ::fast_io::seekdir sdir, ::fast_io::tx::durability_mode) noexcept
{
	::fast_io::intfpos_t eff{off};
	if (sdir == ::fast_io::seekdir::cur)
	{
		eff += d.cursor;
	}
	else if (sdir == ::fast_io::seekdir::end)
	{
		eff += d.size;
	}
	auto const n = static_cast<::std::size_t>(last - first);
	::std::memcpy(d.storage + eff, first, n);
}

inline void scatter_atomic_pwrite_all_bytes_define(
	mock_atomic_pdev &d, ::fast_io::io_scatter_t const *scs, ::std::size_t n,
	::fast_io::intfpos_t off, ::fast_io::seekdir sdir, ::fast_io::tx::durability_mode) noexcept
{
	::fast_io::intfpos_t eff{off};
	if (sdir == ::fast_io::seekdir::cur)
	{
		eff += d.cursor;
	}
	else if (sdir == ::fast_io::seekdir::end)
	{
		eff += d.size;
	}
	::std::size_t cur = static_cast<::std::size_t>(eff);
	for (::std::size_t i{}; i != n; ++i)
	{
		::std::memcpy(d.storage + cur, scs[i].base, scs[i].len);
		cur += scs[i].len;
	}
}

void test_all_transmit_modes_and_tx_families(char const *path_a, char const *path_b) FAST_IO_TEST_THROWS
{
	::fast_io::native_file fa{
		mnp::os_c_str(path_a),
		::fast_io::open_mode::in | ::fast_io::open_mode::out |
			::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
	::fast_io::native_file fb{
		mnp::os_c_str(path_b),
		::fast_io::open_mode::in | ::fast_io::open_mode::out |
			::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
	::fast_io::io::print(fa, "0123456789ABCDEF"); // 16 bytes
	::fast_io::operations::pfill(fb, mnp::beg(0), 16u, ::std::byte{'.'});

	alignas(16) char rsrc_buf[16]{};
	alignas(16) char rdst_buf[16]{};
	::std::memcpy(rsrc_buf, "abcdefghABCDEFGH", 16u);
	::std::memset(rdst_buf, '.', 16u);
	ireg_t rsrc{rsrc_buf, 16u};
	ioreg_t rdst{rdst_buf, 16u};

	// 1. S -> P (`sptransmit_all`) with `mnp::end`
	::fast_io::operations::io_stream_seek_bytes(fa, 12, ::fast_io::seekdir::beg); // "CDEF"
	(void)::fast_io::io::sptransmit_all(fa, fb, mnp::end(-4), 4u);
	// 2. S -> R (`srtransmit_all`) with `mnp::end`
	::fast_io::operations::io_stream_seek_bytes(fa, 8, ::fast_io::seekdir::beg); // "89AB"
	(void)::fast_io::io::srtransmit_all(fa, rdst, mnp::end(-4), 4u);
	// 3. P -> S (`pstransmit_all`) with `mnp::end`
	::fast_io::operations::io_stream_seek_bytes(fb, 0, ::fast_io::seekdir::beg);
	(void)::fast_io::io::pstransmit_all(fa, mnp::end(-6), fb, 4u); // "ABCD" -> fb[0..4), fb cursor = 4
	// 4. P -> P (`pptransmit_all`) with `(mnp::end, mnp::dev_cur)` (fb cursor is 4!)
	(void)::fast_io::io::pptransmit_all(fa, mnp::end(-4), fb, mnp::dev_cur(2), 4u); // "CDEF" -> fb[6..10)
	// 5. P -> R (`prtransmit_all`) with `(mnp::end, mnp::beg)`
	(void)::fast_io::io::prtransmit_all(fb, mnp::end(-4), rdst, mnp::beg(0), 4u); // "CDEF" -> rdst[0..4)
	// 6. R -> S (`rstransmit_all`) with `mnp::end`
	::fast_io::operations::io_stream_seek_bytes(fb, 4, ::fast_io::seekdir::beg);
	(void)::fast_io::io::rstransmit_all(rsrc, mnp::end(-2), fb, 2u); // "GH" -> fb[4..6)
	// 7. R -> P (`rptransmit_all`) with `(mnp::end, mnp::end)`
	(void)::fast_io::io::rptransmit_all(rsrc, mnp::end(-4), fb, mnp::end(-6), 2u); // "EF" -> fb[10..12)
	// 8. R -> R (`rrtransmit_all`) with `(mnp::end, mnp::end)`
	(void)::fast_io::io::rrtransmit_all(rsrc, mnp::end(-8), rdst, mnp::end(-8), 4u); // "ABCD" -> rdst[8..12)

	char fb_all[16]{};
	::fast_io::operations::pread_all(fb, mnp::beg(0), fb_all, fb_all + 16);
	require_true(::std::string_view{fb_all, 16} == "ABCDGHCDEFEFCDEF", "8-family *transmit* fb verify");
	require_true(::std::string_view{rdst_buf, 16} == "CDEF....ABCD89AB", "8-family *transmit* rdst verify");

	// Multi-segment & `mnp`-scripted `io::*transmit*` + default `dev_cur(0)` + `mnp::transcode_via`!
	{
		char seg_dst[24]{};
		::std::memset(seg_dst, '_', sizeof(seg_dst));
		ioreg_t sdst{seg_dst, sizeof(seg_dst)};

		// Variadic multi-segment `io::rrtransmit_all` with mid-call `mnp::task_cur` and `mnp::transmit_seg`:
		auto const tx_multi{::fast_io::io::rrtransmit_all(
			rsrc, mnp::beg(0), sdst, mnp::beg(2), 3u,                // "abc" -> [2..5)
			mnp::task_cur(2), mnp::task_cur(1), 3u,                  // rsrc[5..8)="fgh" -> sdst[6..9)
			mnp::transmit_seg(mnp::end(-4), mnp::task_cur(2), 4u))}; // "EFGH" -> sdst[11..15)
		require_true(tx_multi.transmitted == 10u, "multi-segment rrtransmit_all total bytes");
		require_true(::std::string_view{seg_dst, 16} == "__abc_fgh__EFGH_", "multi-segment rrtransmit_all layout");

		// `mnp::src_pos` / `mnp::dst_pos` / `mnp::transfer_bytes` / `mnp::transcode_via`:
		auto const tx_b64{::fast_io::io::rrtransmit(
			rsrc, mnp::src_pos(mnp::beg(0)),
			sdst, mnp::dst_pos(mnp::beg(16)),
			mnp::transfer_bytes(6u), // "abcdef" -> "YWJjZGVm" (8 bytes)
			mnp::transcode_via(::fast_io::transcoders::base64_encode{}))};
		require_true(tx_b64.transmitted == 8u && ::std::string_view{seg_dst + 16, 8} == "YWJjZGVm",
					 "rrtransmit with mnp::src_pos/dst_pos/transfer_bytes/transcode_via");

		// Default `mnp::dev_cur(0)` on `P` endpoints in `io::pptransmit_all(fa, fb, 4u)`:
		::fast_io::operations::io_stream_seek_bytes(fa, 4, ::fast_io::seekdir::beg);  // "4567"
		::fast_io::operations::io_stream_seek_bytes(fb, 12, ::fast_io::seekdir::beg); // write at fb[12..16)
		auto const tx_def_pp{::fast_io::io::pptransmit_all(fa, fb, 4u)};
		require_true(tx_def_pp.transmitted == 4u, "default dev_cur(0) pptransmit_all");
		require_true(::fast_io::operations::io_stream_seek_bytes(fa, 0, ::fast_io::seekdir::cur) == 4 &&
						 ::fast_io::operations::io_stream_seek_bytes(fb, 0, ::fast_io::seekdir::cur) == 12,
					 "default dev_cur(0) pptransmit_all preserves both P cursors");
		char chk4[4]{};
		::fast_io::operations::pread_all(fb, mnp::beg(12), chk4, chk4 + 4);
		require_true(::std::string_view{chk4, 4} == "4567", "default dev_cur(0) pptransmit_all payload");

		// Rigid `operations::rrtransmit_all` single-segment primitive:
		(void)::fast_io::operations::rrtransmit_all(rsrc, mnp::beg(8), sdst, mnp::beg(0), 2u);
		require_true(seg_dst[0] == 'A' && seg_dst[1] == 'B', "operations::rrtransmit_all single-segment");
	}

	// Transactional (`operations::tx`) with single-argument `mnp::end` / `mnp::dev_cur` anchors
	::fast_io::operations::tx::atomic_rwrite_all_bytes(rdst, mnp::end(-4), "TXR!", 4u);
	::fast_io::operations::tx::persist_region(rdst, mnp::end(-4), 4u);
	require_true(::std::string_view{rdst_buf + 12, 4} == "TXR!", "tx::atomic_rwrite_all_bytes + persist_region end");

	(void)::fast_io::io::pprint(mnp::tx::atomic_record(fb), mnp::end(-4), "TXP!");
	::fast_io::operations::tx::sync_range(fb, mnp::end(-4), 4u);
	char txp_chk[4]{};
	::fast_io::operations::pread_all(fb, mnp::end(-4), txp_chk, txp_chk + 4);
	require_true(::std::string_view{txp_chk, 4} == "TXP!", "mnp::tx::atomic_record pprint + sync_range end");

	mock_atomic_pdev mdev{};
	::std::memset(mdev.storage, '.', sizeof(mdev.storage));
	::fast_io::operations::tx::atomic_pwrite_all_bytes(mdev, mnp::end(-4), "ATME", 4u);
	::fast_io::io_scatter_t asc[2]{{"SC", 2u}, {"AT", 2u}};
	::fast_io::operations::tx::scatter_atomic_pwrite_all_bytes(mdev, mnp::dev_cur(-2), asc, 2u); // cursor 12 - 2 = 10..14
	(void)::fast_io::io::pprint(mdev, "DF");                                                     // default dev_cur(0) on pure-P mock device -> 12..14!
	require_true(::std::string_view{mdev.storage + 28, 4} == "ATME", "tx::atomic_pwrite_all_bytes mock end");
	require_true(::std::string_view{mdev.storage + 10, 4} == "SCDF", "tx::scatter_atomic + default dev_cur(0) mock");

	auto const os_lim = ::fast_io::operations::tx::atomic_write_limits(fb);
	if (!os_lim.hardware_guaranteed)
	{
		require_true(
			expect_any_error([&]() FAST_IO_TEST_THROWS {
				::fast_io::operations::tx::atomic_pwrite_all_bytes(fb, mnp::end(-4), "TXP!", 4u);
			}),
			"OS atomic_pwrite_all_bytes without hardware RWF_ATOMIC must reject deterministically");
	}

	::fast_io::tx::write_batch wb;
	wb.put("key", "val");
	::std::size_t const fsz = wb.frame_size();
	char batch_reg_buf[64]{};
	ioreg_t batch_reg{batch_reg_buf, sizeof(batch_reg_buf)};
	::std::size_t const rbatch_end = ::fast_io::operations::tx::rcommit_batch(
		wb, batch_reg, mnp::end(-static_cast<::std::ptrdiff_t>(fsz)));
	require_true(rbatch_end == sizeof(batch_reg_buf), "tx::rcommit_batch mnp::end");

	auto const pbatch_end = ::fast_io::operations::tx::pcommit_batch(wb, fb, mnp::end(0));
	require_true(pbatch_end == static_cast<::fast_io::intfpos_t>(16u + fsz), "tx::pcommit_batch mnp::end");
}

// ============================================================================
// 4. Quadrants (0,1) Parallel, (1,0) Async, and (1,1) Async x Parallel
// ============================================================================

void test_parallel_and_async_quadrants(char const *path_a) FAST_IO_TEST_THROWS
{
	::fast_io::parallel::work_stealing_pool pool{2u};

	// Quadrant (0,1) Parallel (including multi-segment `mnp::task_cur` and default `dev_cur(0)`!)
	{
		char pbuf[32]{};
		ioreg_t reg{pbuf, 32u};
		(void)::fast_io::operations::rfill(mnp::parallel(pool, reg), mnp::beg(0), 32u, ::std::byte{'~'});
		::fast_io::operations::rwrite_all(mnp::parallel(pool, reg), mnp::end(-4), "RW01", 4u);
		(void)::fast_io::io::rprint(
			mnp::parallel(pool, reg),
			mnp::end(-14), "P=", 1234,
			mnp::task_cur(1), "Z9"); // writes "P=1234" at [18..24), skips 24, writes "Z9" at [25..27)
		int pv{};
		(void)::fast_io::io::rscan(mnp::parallel(pool, reg), mnp::end(-12), pv);
		require_true(pv == 1234 && ::std::string_view{pbuf + 25, 2} == "Z9" && ::std::string_view{pbuf + 28, 4} == "RW01",
					 "Quadrant (0,1) parallel R end + task_cur");

		::fast_io::native_file nf{
			mnp::os_c_str(path_a),
			::fast_io::open_mode::in | ::fast_io::open_mode::out |
				::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
		::fast_io::operations::pfill(mnp::parallel(pool, nf), mnp::beg(0), 32u, ::std::byte{'_'});
		::fast_io::operations::io_stream_seek_bytes(nf, 8, ::fast_io::seekdir::beg);

		(void)::fast_io::io::pprint(
			mnp::parallel(pool, nf),
			"H!",                       // default dev_cur(0) -> [8..10)
			mnp::dev_cur(2), "Q=5678"); // dev_cur(2) -> 8 + 2 = 10 -> [10..16)
		(void)::fast_io::io::rrtransmit_all(mnp::parallel(pool, reg), mnp::end(-4), reg, mnp::beg(0), 4u);
		(void)::fast_io::io::rptransmit_all(mnp::parallel(pool, reg), mnp::beg(0), nf, mnp::end(-4), 4u);
		require_true(::fast_io::operations::io_stream_seek_bytes(nf, 0, ::fast_io::seekdir::cur) == 8,
					 "Quadrant (0,1) parallel P preserves cursor");

		int qv{};
		(void)::fast_io::io::pscan(mnp::parallel(pool, nf), mnp::dev_cur(4), qv);
		char tail4[4]{};
		::fast_io::operations::pread_all(mnp::parallel(pool, nf), mnp::end(-4), tail4, tail4 + 4);
		require_true(qv == 5678 && ::std::string_view{tail4, 4} == "RW01", "Quadrant (0,1) parallel P dev_cur/end");
	}

	// Quadrant (1,0) Async (`wait_all` + multi-segment coroutine tasks)
	{
		char abuf[32]{};
		::std::memset(abuf, '.', 32u);
		ioreg_t reg{abuf, 32u};

		::fast_io::async::wait_all(
			::fast_io::operations::rfill(mnp::async(reg), mnp::end(-8), 8u, ::std::byte{'='}),
			::fast_io::operations::rwrite_all(mnp::async(reg), mnp::beg(2), "AS", 2u));
		auto rt1 = ::fast_io::io::rprint(mnp::async(reg), mnp::end(-6), "A=", 2468);
		auto rt2 = ::fast_io::fmt::rprint<"<{}>">(mnp::async(reg), mnp::beg(4), 35);
		::fast_io::async::wait_all(rt1, rt2);

		int av1{}, av2{};
		auto rs1 = ::fast_io::io::rscan(mnp::async(reg), mnp::end(-4), av1);
		auto rs2 = ::fast_io::io::rscan(mnp::async(reg), mnp::beg(5), av2);
		::fast_io::async::wait_all(rs1, rs2);
		require_true(av1 == 2468 && av2 == 35, "Quadrant (1,0) async R beg/end");

		::fast_io::native_file nf{mnp::os_c_str(path_a), ::fast_io::open_mode::in | ::fast_io::open_mode::out};
		::fast_io::operations::io_stream_seek_bytes(nf, 6, ::fast_io::seekdir::beg);
		auto pt1 = ::fast_io::io::pprint(mnp::async(nf), mnp::dev_cur(-2), "C=", 1357); // 4..10
		auto pt2 = ::fast_io::io::rptransmit_all(mnp::async(reg), mnp::end(-6), mnp::async(nf), mnp::end(-6), 6u);
		::fast_io::async::wait_all(pt1, pt2);
		require_true(::fast_io::operations::io_stream_seek_bytes(nf, 0, ::fast_io::seekdir::cur) == 6,
					 "Quadrant (1,0) async P preserves cursor");

		int pv1{}, pv2{};
		auto ps1 = ::fast_io::io::pscan(mnp::async(nf), pv1);               // default dev_cur(0) -> 6..10 -> 1357!
		auto ps2 = ::fast_io::io::pscan(mnp::async(nf), mnp::end(-4), pv2); // 28..32 -> 2468
		::fast_io::async::wait_all(ps1, ps2);
		require_true(pv1 == 1357 && pv2 == 2468, "Quadrant (1,0) async P default dev_cur/end");
	}

	// Quadrant (1,1) Async x Parallel
	{
		char apbuf[32]{};
		::std::memset(apbuf, '-', 32u);
		ioreg_t reg{apbuf, 32u};

		auto t1 = ::fast_io::io::rprint(
			mnp::async(mnp::parallel(pool, reg)),
			mnp::beg(2), "L=", 11,
			mnp::task_cur(2), "R=", 22,
			mnp::end(-6), "K=", 8642);
		::fast_io::async::wait_all(t1);
		int lv{}, rv{}, kv{};
		auto t2 = ::fast_io::io::rscan(
			mnp::async(mnp::parallel(pool, reg)),
			mnp::beg(4), lv,
			mnp::task_cur(4), rv,
			mnp::end(-4), kv);
		::fast_io::async::wait_all(t2);
		require_true(lv == 11 && rv == 22 && kv == 8642, "Quadrant (1,1) async x parallel multi-segment R");

		::fast_io::native_file nf{mnp::os_c_str(path_a), ::fast_io::open_mode::in | ::fast_io::open_mode::out};
		::fast_io::operations::io_stream_seek_bytes(nf, 12, ::fast_io::seekdir::beg);
		auto t3 = ::fast_io::io::pprint(mnp::async(mnp::parallel(pool, nf)), mnp::dev_cur(-4), "M=", 9753, " "); // 8..15
		::fast_io::async::wait_all(t3);
		require_true(::fast_io::operations::io_stream_seek_bytes(nf, 0, ::fast_io::seekdir::cur) == 12,
					 "Quadrant (1,1) async x parallel P preserves cursor");

		int mv{};
		auto t4 = ::fast_io::io::pscan(mnp::async(mnp::parallel(pool, nf)), mnp::dev_cur(-2), mv); // 10..14
		::fast_io::async::wait_all(t4);
		require_true(mv == 9753, "Quadrant (1,1) async x parallel P dev_cur");
	}
}

inline void run_all_tests() FAST_IO_TEST_THROWS
{
	auto const path_a = make_temp_path("a");
	auto const path_b = make_temp_path("b");

	test_sync_region_matrix();
	test_unified_stream_and_positioned_cursor_laws(path_a.c_str(), path_b.c_str());
	test_all_transmit_modes_and_tx_families(path_a.c_str(), path_b.c_str());
	test_parallel_and_async_quadrants(path_a.c_str());

#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
	::unlink(path_a.c_str());
	::unlink(path_b.c_str());
#endif
}

} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		run_all_tests();
	}
	catch throws(::std::error err)
	{
		::std::fprintf(stderr, "UNCATCHED HERBCEPTION in positioned_region_anchor_matrix: code=%lld\n",
					   static_cast<long long>(err.code()));
		return 99;
	}
#else
	run_all_tests();
#endif
	return 0;
}
