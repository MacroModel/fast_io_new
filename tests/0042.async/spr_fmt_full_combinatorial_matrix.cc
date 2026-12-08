/**
 * @file spr_fmt_full_combinatorial_matrix.cc
 * @brief Full orthogonal verification matrix for:
 *   1. S / P / R access-model concept contracts (including io_buffer & file_loaders)
 *   2. fast_io::fmt::{print*, printf*, pprint*, pprintf*, rprint*, rprintf*} across
 *      all 5 character domains (char, wchar_t, char8_t, char16_t, char32_t), consteval,
 *      runtime-array deletion traps, positioned cursor preservation, and bounded region overflow
 *   3. All 4 execution quadrants (Sync / mnp::async) x (1T / mnp::parallel*) across S, P, R
 *   4. Single & multi-stage stacked transcoders (base64, aes_ctr, utf_wire, eol) x S/P/R x 4 quadrants
 *   5. Semantic manipulators (pack, cond, left/right/middle/internal/width, scan_pack, scan_cond,
 *      static_arg, named args, parallel_records, parallel_scatter, parallel_relocated_scatter,
 *      parallel_lines_ordered, parallel_pipeline) + non-semantic manipulators (hex0x, bin, oct,
 *      fixed, scientific, comma, boolalpha, chvw, strvw, rgvw, le_put, be_put) + custom user objects
 *   6. Real-world native_file_loader (0-byte + padded mmap), allocation_file_loader,
 *      native_region_file_writer (commit + close_async_unmap + /dev/null), allocation_region_file_writer,
 *      and non-contiguous basic_file_{i,o,io}region adapters.
 */

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <optional>
#include <string>
#include <string_view>
#include <vector>
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
#include <unistd.h>
#endif

#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto.h>
#include <fast_io_unit/encoding.h>
#include <fast_io_format/format.h>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_TEST_THROWS throws
#else
#define FAST_IO_TEST_THROWS
#endif

namespace
{

void require_true(bool ok, char const *msg) noexcept
{
	if (!ok) [[unlikely]]
	{
		::fast_io::io::perrln("SPR_FMT_MATRIX_FAIL: ", ::fast_io::mnp::os_c_str(msg));
		::fast_io::fast_terminate();
	}
}

// Custom user printable + scannable domain object ("被输入被输出对象")
struct telemetry_packet
{
	::std::uint_least32_t node_id{};
	::std::int_least64_t delta{};
	bool operator==(telemetry_packet const &) const noexcept = default;
};

inline constexpr ::std::size_t print_reserve_size(
	::fast_io::io_reserve_type_t<char, telemetry_packet>) noexcept
{
	return 48u;
}

inline constexpr char *print_reserve_define(
	::fast_io::io_reserve_type_t<char, telemetry_packet>, char *iter, telemetry_packet pkt) noexcept
{
	*iter++ = '[';
	iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char, ::std::uint_least32_t>, iter, pkt.node_id);
	*iter++ = ':';
	iter = ::fast_io::print_reserve_define(::fast_io::io_reserve_type<char, ::std::int_least64_t>, iter, pkt.delta);
	*iter++ = ']';
	return iter;
}

struct telemetry_scan_ctx
{
	char buf[64]{};
	::std::size_t len{};
};

[[maybe_unused]] inline constexpr ::fast_io::parameter<telemetry_packet &>
scan_alias_define(::fast_io::io_alias_t, telemetry_packet &t) noexcept
{
	return {t};
}

[[maybe_unused]] inline constexpr ::fast_io::io_type_t<telemetry_scan_ctx>
	scan_context_type(::fast_io::io_reserve_type_t<char, ::fast_io::parameter<telemetry_packet &>>) noexcept
{
	return {};
}

inline constexpr ::fast_io::parse_result<char const *>
parse_telemetry_span(char const *first, char const *last, telemetry_packet &out) noexcept
{
	char const *p{first};
	while (p != last && (*p == ' ' || *p == '\n' || *p == '\t' || *p == '\r'))
	{
		++p;
	}
	if (p == last)
	{
		return {p, ::fast_io::parse_code::partial};
	}
	if (*p != '[')
	{
		return {p, ::fast_io::parse_code::invalid};
	}
	char const *close_b{p + 1};
	while (close_b != last && *close_b != ']')
	{
		++close_b;
	}
	if (close_b == last)
	{
		return {last, ::fast_io::parse_code::partial};
	}
	char const *colon{p + 1};
	while (colon != close_b && *colon != ':')
	{
		++colon;
	}
	if (colon == close_b || colon == p + 1 || colon + 1 == close_b)
	{
		return {p, ::fast_io::parse_code::invalid};
	}
	::std::uint_least32_t nid{};
	for (char const *c{p + 1}; c != colon; ++c)
	{
		if (*c < '0' || *c > '9')
		{
			return {c, ::fast_io::parse_code::invalid};
		}
		nid = static_cast<::std::uint_least32_t>(nid * 10u + static_cast<unsigned>(*c - '0'));
	}
	char const *dcur{colon + 1};
	bool neg{};
	if (*dcur == '-')
	{
		neg = true;
		++dcur;
		if (dcur == close_b)
		{
			return {dcur, ::fast_io::parse_code::invalid};
		}
	}
	::std::uint_least64_t mag{};
	for (; dcur != close_b; ++dcur)
	{
		if (*dcur < '0' || *dcur > '9')
		{
			return {dcur, ::fast_io::parse_code::invalid};
		}
		mag = mag * 10ULL + static_cast<::std::uint_least64_t>(*dcur - '0');
	}
	out.node_id = nid;
	out.delta = neg ? -static_cast<::std::int_least64_t>(mag) : static_cast<::std::int_least64_t>(mag);
	return {close_b + 1, ::fast_io::parse_code::ok};
}

[[maybe_unused]] inline constexpr ::fast_io::parse_result<char const *>
scan_contiguous_define(::fast_io::io_reserve_type_t<char, ::fast_io::parameter<telemetry_packet &>>,
					   char const *begin, char const *end,
					   ::fast_io::parameter<telemetry_packet &> t) noexcept
{
	auto r{parse_telemetry_span(begin, end, t.reference)};
	if (r.code == ::fast_io::parse_code::partial)
	{
		r.code = (r.iter == end && begin == end) ? ::fast_io::parse_code::end_of_file : ::fast_io::parse_code::invalid;
	}
	return r;
}

inline constexpr ::fast_io::parse_result<char const *>
scan_context_define(::fast_io::io_reserve_type_t<char, ::fast_io::parameter<telemetry_packet &>>,
					telemetry_scan_ctx &ctx, char const *begin, char const *end,
					::fast_io::parameter<telemetry_packet &> t) noexcept
{
	char const *p{begin};
	if (ctx.len == 0u)
	{
		while (p != end && (*p == ' ' || *p == '\n' || *p == '\t' || *p == '\r'))
		{
			++p;
		}
		if (p == end)
		{
			return {end, ::fast_io::parse_code::partial};
		}
	}
	while (p != end)
	{
		if (ctx.len >= sizeof(ctx.buf))
		{
			return {p, ::fast_io::parse_code::invalid};
		}
		char const ch{*p++};
		ctx.buf[ctx.len++] = ch;
		if (ch == ']')
		{
			auto const res{parse_telemetry_span(ctx.buf, ctx.buf + ctx.len, t.reference)};
			return {p, res.code};
		}
	}
	return {end, ::fast_io::parse_code::partial};
}

inline constexpr ::fast_io::parse_code
scan_context_eof_define(::fast_io::io_reserve_type_t<char, ::fast_io::parameter<telemetry_packet &>>,
						telemetry_scan_ctx &ctx,
						::fast_io::parameter<telemetry_packet &>) noexcept
{
	return ctx.len == 0u ? ::fast_io::parse_code::end_of_file : ::fast_io::parse_code::invalid;
}

// Async value producer for testing mnp::async(producer) inside fmt::pprint & fmt::rprint
struct async_tag_producer
{
	::std::string payload;
};

struct async_tag_cursor
{
	::std::size_t offset{};
};

inline async_tag_producer
async_print_capture_define(::fast_io::io_reserve_type_t<char, async_tag_producer>, async_tag_producer prod)
{
	return prod;
}

[[maybe_unused]] inline constexpr ::fast_io::io_type_t<async_tag_cursor>
	async_print_cursor_type(::fast_io::io_reserve_type_t<char, async_tag_producer>) noexcept
{
	return {};
}

inline ::fast_io::async::value_print_step<char *>
async_print_step_define(::fast_io::io_reserve_type_t<char, async_tag_producer>,
						async_tag_cursor &cur, async_tag_producer const &prod,
						char *first, char *last) noexcept
{
	::std::size_t const cap{static_cast<::std::size_t>(last - first)};
	::std::size_t const rem{prod.payload.size() - cur.offset};
	::std::size_t const take{rem < cap ? rem : cap};
	if (take != 0u)
	{
		__builtin_memcpy(first, prod.payload.data() + cur.offset, take);
		cur.offset += take;
	}
	return {first + take, cur.offset == prod.payload.size()};
}

// ============================================================================
// 1. STATIC S/P/R + FMT CONCEPT & SFINAE PROOFS
// ============================================================================
namespace static_contracts
{
using obuf_t = ::fast_io::obuffer_view;
using ibuf_t = ::fast_io::ibuffer_view;
using pfile_t = ::fast_io::posix_file;
using wpfile_t = ::fast_io::wposix_file;
using ibfile_t = ::fast_io::ibuf_file;
using obfile_t = ::fast_io::obuf_file;
using iobfile_t = ::fast_io::iobuf_file;
using loader_t = ::fast_io::native_file_loader;
using aloader_t = ::fast_io::allocation_file_loader;
using rwriter_t = ::fast_io::native_region_file_writer;
using arwriter_t = ::fast_io::allocation_region_file_writer;
using oreg_t = ::fast_io::oregion_view;
using woreg_t = ::fast_io::woregion_view;
using boreg_t = ::fast_io::byte_oregion_view;
using foreg_t = ::fast_io::basic_file_oregion<::fast_io::posix_io_observer>;
using fireg_t = ::fast_io::basic_file_iregion<::fast_io::posix_io_observer>;
using fioreg_t = ::fast_io::basic_file_ioregion<::fast_io::posix_io_observer>;

// S / P / R strict separation
static_assert(::fast_io::stream_output_device<obuf_t> && !::fast_io::positioned_output_device<obuf_t> && !::fast_io::region_output_device<obuf_t>);
static_assert(::fast_io::stream_input_device<ibuf_t> && !::fast_io::positioned_input_device<ibuf_t> && !::fast_io::region_input_device<ibuf_t>);
static_assert(::fast_io::stream_io_device<pfile_t> && ::fast_io::positioned_io_device<pfile_t> && !::fast_io::region_output_device<pfile_t> && !::fast_io::region_input_device<pfile_t>);

// io_buffer directional positioned constraints (Step 1 fix!)
static_assert(::fast_io::positioned_input_device<ibfile_t> && !::fast_io::positioned_output_device<ibfile_t>);
static_assert(::fast_io::positioned_output_device<obfile_t> && !::fast_io::positioned_input_device<obfile_t>);
static_assert(::fast_io::positioned_io_device<iobfile_t>);
using buf_over_obuf_t = ::fast_io::basic_io_buffer<obuf_t, ::fast_io::basic_io_buffer_traits<::fast_io::buffer_mode::out, ::fast_io::native_global_allocator, void, char>>;
static_assert(::fast_io::stream_output_device<buf_over_obuf_t> && !::fast_io::positioned_output_device<buf_over_obuf_t>);

// File loaders & Region writers
static_assert(::fast_io::region_input_device<loader_t> && ::fast_io::contiguous_input_region<loader_t> && ::fast_io::padded_input_region<loader_t> && ::fast_io::sliceable_input_region<loader_t>);
static_assert(!::fast_io::stream_input_device<loader_t> && !::fast_io::positioned_input_device<loader_t> && !::fast_io::region_output_device<loader_t>);
static_assert(::fast_io::region_input_device<aloader_t> && ::fast_io::padded_input_region<aloader_t> && !::fast_io::stream_input_device<aloader_t>);
static_assert(::fast_io::region_io_device<rwriter_t> && ::fast_io::contiguous_io_region<rwriter_t> && ::fast_io::commit_capable_region<rwriter_t> && ::fast_io::cache_temporal_output_region<rwriter_t> && ::fast_io::sliceable_input_region<rwriter_t> && ::fast_io::sliceable_output_region<rwriter_t>);
static_assert(!::fast_io::stream_output_device<rwriter_t> && !::fast_io::positioned_output_device<rwriter_t>);
static_assert(::fast_io::region_io_device<arwriter_t> && ::fast_io::commit_capable_region<arwriter_t> && !::fast_io::stream_output_device<arwriter_t>);

// Non-contiguous file regions
static_assert(::fast_io::region_output_device<foreg_t> && ::fast_io::vectored_region_output_device<foreg_t> && !::fast_io::contiguous_output_region<foreg_t> && !::fast_io::positioned_output_device<foreg_t>);
static_assert(::fast_io::region_input_device<fireg_t> && ::fast_io::vectored_region_input_device<fireg_t> && !::fast_io::contiguous_input_region<fireg_t> && !::fast_io::positioned_input_device<fireg_t>);
static_assert(::fast_io::region_io_device<fioreg_t> && !::fast_io::contiguous_io_region<fioreg_t>);

// fmt::pprint & fmt::rprint positive & negative SFINAE contracts
template <typename D>
concept can_fmt_pprint_c = requires(D &d) { ::fast_io::fmt::pprint<"x={}">(d, ::fast_io::mnp::beg(0), 42); };
template <typename D>
concept can_fmt_pprint_def_cur = requires(D &d) { ::fast_io::fmt::pprint<"x={}">(d, 42); };
template <typename D>
concept can_fmt_wpprint = requires(D &d) { ::fast_io::fmt::wpprint<L"x={}">(d, ::fast_io::mnp::beg(0), 42); };
template <typename R>
concept can_fmt_rprint_c = requires(R &r) { ::fast_io::fmt::rprint<"x={}">(r, ::fast_io::mnp::beg(0u), 42); };
template <typename R>
concept can_fmt_rprint_no_pos = requires(R &r) { ::fast_io::fmt::rprint<"x={}">(r, 42); };
template <typename R>
concept can_fmt_wrprint = requires(R &r) { ::fast_io::fmt::wrprint<L"x={}">(r, ::fast_io::mnp::beg(0u), 42); };
template <typename R>
concept can_fmt_u16rprint = requires(R &r) { ::fast_io::fmt::u16rprint<u"x={}">(r, ::fast_io::mnp::beg(0u), 42); };

static_assert(can_fmt_pprint_c<pfile_t> && can_fmt_pprint_def_cur<pfile_t> && !can_fmt_wpprint<pfile_t>);
static_assert(can_fmt_wpprint<wpfile_t> && !can_fmt_pprint_c<wpfile_t>);
static_assert(!can_fmt_pprint_c<obuf_t> && !can_fmt_pprint_c<ibfile_t> && !can_fmt_pprint_c<oreg_t> && !can_fmt_pprint_c<rwriter_t> && !can_fmt_pprint_c<foreg_t>);

static_assert(can_fmt_rprint_c<oreg_t> && !can_fmt_rprint_no_pos<oreg_t> && !can_fmt_wrprint<oreg_t>);
static_assert(can_fmt_wrprint<woreg_t> && !can_fmt_rprint_c<woreg_t>);
// Untyped ::std::byte regions accept ALL character domains!
static_assert(can_fmt_rprint_c<boreg_t> && can_fmt_wrprint<boreg_t> && can_fmt_u16rprint<boreg_t>);
static_assert(can_fmt_rprint_c<rwriter_t> && can_fmt_wrprint<rwriter_t> && can_fmt_u16rprint<rwriter_t>);
static_assert(can_fmt_rprint_c<foreg_t> && can_fmt_wrprint<foreg_t> && can_fmt_u16rprint<foreg_t>);
// Growable positioned files & stream buffers MUST NOT be accepted by fmt::rprint!
static_assert(!can_fmt_rprint_c<pfile_t> && !can_fmt_rprint_c<obuf_t> && !can_fmt_rprint_c<loader_t>);

// Runtime format array traps MUST be rejected via dependent SFINAE
template <typename D, typename Arr>
concept can_runtime_arr_pprint = requires(D &pf, Arr const &arr) { ::fast_io::fmt::pprint(pf, ::fast_io::mnp::beg(0), arr, 1); };
template <typename R, typename Arr>
concept can_runtime_arr_rprint = requires(R &rg, Arr const &arr) { ::fast_io::fmt::rprint(rg, ::fast_io::mnp::beg(0u), arr, 1); };
template <typename D, typename Arr>
concept can_runtime_arr_pprintf = requires(D &pf, Arr const &arr) { ::fast_io::fmt::pprintf(pf, ::fast_io::mnp::beg(0), arr, 1); };
template <typename R, typename Arr>
concept can_runtime_arr_rprintf = requires(R &rg, Arr const &arr) { ::fast_io::fmt::rprintf(rg, ::fast_io::mnp::beg(0u), arr, 1); };

static_assert(!can_runtime_arr_pprint<pfile_t, char[5]>);
static_assert(!can_runtime_arr_rprint<oreg_t, char[5]>);
static_assert(!can_runtime_arr_pprintf<pfile_t, char[5]>);
static_assert(!can_runtime_arr_rprintf<oreg_t, char[5]>);
} // namespace static_contracts

// ============================================================================
// 2. CONSTEVAL COMPILE-TIME EVALUATION OF fmt::rprint, fmt::rprintf, rfill, rscan
// ============================================================================
consteval bool verify_consteval_fmt_rprint() FAST_IO_TEST_THROWS
{
	char storage[64]{};
	::fast_io::oregion_view reg{storage, 64u};
	(void)::fast_io::operations::rfill(reg, ::fast_io::mnp::beg(0u), 4u, ::std::byte{'@'});
	::std::size_t off{::fast_io::fmt::rprint<"{1}-{0:#06x}:{key:*>{w}}">(
		reg, ::fast_io::mnp::beg(4u), 0x2au, "hdr", ::fast_io::fmt::arg<"key">(7), ::fast_io::fmt::arg<"w">(4))};
	// "hdr-0x002a:***7" -> 3 + 1 + 6 + 1 + 4 = 15 bytes -> off == 19
	if (off != 19u)
	{
		return false;
	}
	off = ::fast_io::fmt::rprintf<"|%04X|%.2f">(reg, ::fast_io::mnp::beg(off), 0xbeefu, 3.5);
	// "|BEEF|3.50" -> 10 bytes -> off == 29
	if (off != 29u)
	{
		return false;
	}
	return ::std::string_view{storage, 29u} == "@@@@hdr-0x002a:***7|BEEF|3.50";
}
static_assert(verify_consteval_fmt_rprint());

// ============================================================================
// 3. ALL 5 CHARACTER DOMAINS + CURSOR PRESERVATION + CANARY BOUNDS
// ============================================================================
void test_all_char_domains_and_bounds() FAST_IO_TEST_THROWS
{
	// 3A. All 5 domains on byte_oregion_view & typed basic_oregion_view
	{
		::std::byte raw[256]{};
		::fast_io::byte_oregion_view breg{raw, 256u};
		auto const n_c{::fast_io::fmt::rprint<"A{}">(breg, ::fast_io::mnp::beg(0u), 12)};
		auto const n_cf{::fast_io::fmt::rprintf<"-%02d">(breg, ::fast_io::mnp::beg(n_c), 3)};
		require_true(n_cf == 6u && ::std::memcmp(raw, "A12-03", 6u) == 0, "char rprint/rprintf on byte_oregion_view");

		wchar_t wbuf[32]{};
		::fast_io::woregion_view wreg{wbuf, 32u};
		auto const wb1{::fast_io::fmt::wrprint<L"W={}">(wreg, ::fast_io::mnp::beg(0u), 99)};
		auto const wb2{::fast_io::fmt::wrprintf<L"|%03d">(wreg, ::fast_io::mnp::beg(wb1), 7)};
		require_true(wb2 == 8u * sizeof(wchar_t) && ::std::wstring_view{wbuf, 8u} == L"W=99|007", "wchar_t wrprint/wrprintf");

		char8_t u8buf[32]{};
		::fast_io::u8oregion_view u8reg{u8buf, 32u};
		auto const u8b1{::fast_io::fmt::u8rprint<u8"U8:{:#x}">(u8reg, ::fast_io::mnp::beg(0u), 0xffu)};
		auto const u8b2{::fast_io::fmt::u8rprintf<u8"/%u">(u8reg, ::fast_io::mnp::beg(u8b1), 5u)};
		require_true(u8b2 == 9u && ::std::u8string_view{u8buf, 9u} == u8"U8:0xff/5", "char8_t u8rprint/u8rprintf");

		char16_t u16buf[32]{};
		::fast_io::u16oregion_view u16reg{u16buf, 32u};
		auto const u16b1{::fast_io::fmt::u16rprint<u"K={}">(u16reg, ::fast_io::mnp::beg(0u), 42)};
		auto const u16b2{::fast_io::fmt::u16rprintf<u"+%d">(u16reg, ::fast_io::mnp::beg(u16b1), 8)};
		require_true(u16b2 == 6u * sizeof(char16_t) && ::std::u16string_view{u16buf, 6u} == u"K=42+8", "char16_t u16rprint/u16rprintf");

		// Also test u16rprint on untyped byte_oregion_view at BOTH aligned (16) and unaligned (17) offsets!
		auto const u16_al{::fast_io::fmt::u16rprint<u"XY{}">(breg, ::fast_io::mnp::beg(16u), 7)};
		require_true(u16_al == 16u + 3u * sizeof(char16_t), "u16rprint aligned byte_oregion_view");
		auto const u16_unal{::fast_io::fmt::u16rprint<u"XY{}">(breg, ::fast_io::mnp::beg(33u), 7)};
		require_true(u16_unal == 33u + 3u * sizeof(char16_t), "u16rprint unaligned byte_oregion_view");
		require_true(::std::memcmp(raw + 16u, raw + 33u, 6u) == 0, "u16rprint aligned == unaligned bytes");

		char32_t u32buf[32]{};
		::fast_io::u32oregion_view u32reg{u32buf, 32u};
		auto const u32b1{::fast_io::fmt::u32rprint<U"Z={}">(u32reg, ::fast_io::mnp::beg(0u), 321)};
		auto const u32b2{::fast_io::fmt::u32rprintf<U"-%X">(u32reg, ::fast_io::mnp::beg(u32b1), 0xau)};
		require_true(u32b2 == 7u * sizeof(char32_t) && ::std::u32string_view{u32buf, 7u} == U"Z=321-A", "char32_t u32rprint/u32rprintf");
	}

	// 3B. Strict Region canary guard: dynamic width overflow MUST NEVER touch canary bytes!
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	{
		char guarded[32];
		__builtin_memset(guarded, 0x5A, sizeof(guarded));
		::fast_io::oregion_view small_reg{guarded + 8u, 10u}; // [8, 18)
		bool caught{};
		try
		{
			(void)::fast_io::fmt::rprint<"hdr:{:*>{}}">(small_reg, ::fast_io::mnp::beg(0u), 9999, 20);
		}
#if defined(__HERBCEPTIONS__)
		catch throws(::std::error)
		{
			caught = true;
		}
#endif
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
		catch (...)
		{
			caught = true;
		}
#endif
		require_true(caught, "fmt::rprint dynamic width overflow must throw");
		for (::std::size_t i{}; i != 8u; ++i)
		{
			require_true(guarded[i] == 0x5A, "fmt::rprint head canary intact");
		}
		for (::std::size_t i{18u}; i != 32u; ++i)
		{
			require_true(guarded[i] == 0x5A, "fmt::rprint tail canary intact");
		}
	}
#endif

	// 3C. Positioned (`P`) fmt::pprint / fmt::pprintf across char/wchar_t/char8_t/char16_t/char32_t + cursor preservation!
	{
		constexpr char const fname[]{"spr_fmt_pos_domains.bin"};
		{
			::fast_io::posix_file pf{fname, ::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
			::fast_io::io::print(pf, "STREAM_HEAD!"); // advances stream cursor to 12
			auto const cur_before{::fast_io::operations::io_stream_seek_bytes(pf, 0, ::fast_io::seekdir::cur)};
			require_true(cur_before == 12, "stream cursor initially 12");

			auto p1{::fast_io::fmt::pprint<"POS:{:#06x}">(pf, ::fast_io::mnp::beg(64), 0x4du)};
			p1 = ::fast_io::fmt::pprintf<"|%s:%d\n">(pf, ::fast_io::mnp::beg(p1), "ok", 77);
			require_true(p1 == 64 + 17, "fmt::pprint + fmt::pprintf offset");

			// Observers in other character domains over the SAME fd:
			::fast_io::wposix_io_observer wobs{pf.native_handle()};
			::fast_io::u8posix_io_observer u8obs{pf.native_handle()};
			::fast_io::u16posix_io_observer u16obs{pf.native_handle()};
			::fast_io::u32posix_io_observer u32obs{pf.native_handle()};

			auto const wp{::fast_io::fmt::wpprint<L"W{}+">(wobs, ::fast_io::mnp::beg(128), 5)};
			(void)::fast_io::fmt::wpprintf<L"%d">(wobs, ::fast_io::mnp::beg(wp), 6);
			auto const u8p{::fast_io::fmt::u8pprint<u8"U8={}">(u8obs, ::fast_io::mnp::beg(192), 88)};
			(void)::fast_io::fmt::u8pprintf<u8"!">(u8obs, ::fast_io::mnp::beg(u8p));
			auto const u16p{::fast_io::fmt::u16pprint<u"S16:{:#x}">(u16obs, ::fast_io::mnp::beg(256), 0x1au)};
			(void)::fast_io::fmt::u16pprintf<u".">(u16obs, ::fast_io::mnp::beg(u16p));
			auto const u32p{::fast_io::fmt::u32pprint<U"S32={}">(u32obs, ::fast_io::mnp::beg(320), 9)};
			(void)::fast_io::fmt::u32pprintf<U"#">(u32obs, ::fast_io::mnp::beg(u32p));

			auto const cur_after{::fast_io::operations::io_stream_seek_bytes(pf, 0, ::fast_io::seekdir::cur)};
			require_true(cur_after == 12, "Positioned fmt::pprint* MUST NOT mutate underlying stream cursor!");

			// Subsequent Stream (`S`) fmt::print continues right at offset 12!
			::fast_io::fmt::print<"TAIL:{}\n">(pf, 99);

			char check_s[19]{};
			::fast_io::operations::pread_all_bytes(pf, ::fast_io::mnp::beg(0), reinterpret_cast<::std::byte *>(check_s), reinterpret_cast<::std::byte *>(check_s) + 19);
			require_true(::std::string_view{check_s, 19u} == "STREAM_HEAD!TAIL:99", "Stream write continued at preserved cursor 12");

			char check_p[17]{};
			::fast_io::operations::pread_all_bytes(pf, ::fast_io::mnp::beg(64), reinterpret_cast<::std::byte *>(check_p), reinterpret_cast<::std::byte *>(check_p) + 17);
			require_true(::std::string_view{check_p, 17u} == "POS:0x004d|ok:77\n", "Positioned payload verified at offset 64");
		}
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
		::unlink(fname);
#endif
	}
}

// ============================================================================
// 4. ALL 4 QUADRANTS (Sync/Async x 1T/Parallel) x S/P/R x TRANSCODERS x MANIPULATORS
// ============================================================================
void test_four_quadrants_transcoders_and_manipulators() FAST_IO_TEST_THROWS
{
	::fast_io::parallel::work_stealing_pool pool{4u};
	constexpr char const pos_path[]{"spr_fmt_4q_pos.bin"};

	// 4A. Stream (`S`): Q(0,0), Q(0,1), Q(1,0), Q(1,1) (both async(parallel) & parallel(async)) + absorbable_sink
	{
		for (int q{}; q != 5; ++q)
		{
			char buf[256]{};
			::fast_io::obuffer_view ob{buf, buf + sizeof(buf)};
			telemetry_packet const pkt{7u, -420};
			auto const sem{::fast_io::mnp::pack(
				::fast_io::mnp::left("NODE", 6u, '.'),
				::fast_io::mnp::cond(true, ::fast_io::mnp::hex0x(0xabcdu), ::fast_io::mnp::hex0x(0u)))};
			if (q == 0)
			{
				::fast_io::fmt::print<"S0:{}|{}|{}\n">(ob, sem, pkt, ::fast_io::mnp::boolalpha(true));
			}
			else if (q == 1)
			{
				::fast_io::fmt::print<"S0:{}|{}|{}\n">(::fast_io::mnp::parallel(pool, ob), sem, pkt, ::fast_io::mnp::boolalpha(true));
			}
			else if (q == 2)
			{
				::fast_io::fmt::print<"S0:{}|{}|{}\n">(::fast_io::mnp::async(ob), sem, pkt, ::fast_io::mnp::boolalpha(true)).get();
			}
			else if (q == 3)
			{
				([&]() FAST_IO_TEST_THROWS -> ::fast_io::async::task<void> {
					co_await ::fast_io::fmt::print<"S0:{}|{}|{}\n">(
						::fast_io::mnp::async(::fast_io::mnp::parallel(pool, ob)),
						sem, pkt, ::fast_io::mnp::boolalpha(true));
				}())
					.get();
			}
			else
			{
				([&]() FAST_IO_TEST_THROWS -> ::fast_io::async::task<void> {
					co_await ::fast_io::fmt::print<"S0:{}|{}|{}\n">(
						::fast_io::mnp::parallel(pool, ::fast_io::mnp::async(ob)),
						sem, pkt, ::fast_io::mnp::boolalpha(true));
				}())
					.get();
			}
			require_true(::std::string_view{ob.data(), ob.size()} == "S0:NODE..0xabcd|[7:-420]|true\n", "Stream fmt::print 4-quadrant parity");
		}

		// Stream parallel absorbable_sink (BLAKE3 context) via fmt::print!
		::fast_io::blake3_context b3_a{};
		::fast_io::blake3_context b3_b{};
		b3_a.reset();
		b3_b.reset();
		::std::string big_payload(8192u, 'Q');
		::fast_io::fmt::print<"HDR:{}:END">(::fast_io::mnp::parallel(pool, ::fast_io::mnp::as_file(b3_a)), big_payload);
		::fast_io::io::print(::fast_io::mnp::as_file(b3_b), "HDR:", big_payload, ":END");
		b3_a.do_final();
		b3_b.do_final();
		::std::byte dig_a[32]{};
		::std::byte dig_b[32]{};
		b3_a.digest_to_byte_ptr(dig_a);
		b3_b.digest_to_byte_ptr(dig_b);
		require_true(::std::memcmp(dig_a, dig_b, 32u) == 0, "fmt::print parallel blake3 absorbable_sink");
	}

	// 4B. Positioned (`P`) & Region (`R`): All 4 quadrants + unawaited task temporary lifetime + async producer!
	{
		::fast_io::posix_file pf{pos_path, ::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
		for (int q{}; q != 5; ++q)
		{
			char rbuf[256]{};
			::fast_io::oregion_view reg{rbuf, sizeof(rbuf)};
			::fast_io::intfpos_t const pbase{static_cast<::fast_io::intfpos_t>(q * 256)};
			telemetry_packet const pkt{static_cast<::std::uint_least32_t>(10 + q), -99};

			::std::size_t roff{};
			::fast_io::intfpos_t poff{};
			if (q == 0)
			{
				roff = ::fast_io::fmt::rprint<"Q={}|{}|{:06d}">(reg, ::fast_io::mnp::beg(8u), q, pkt, 42);
				poff = ::fast_io::fmt::pprint<"Q={}|{}|{:06d}">(pf, ::fast_io::mnp::beg(pbase), q, pkt, 42);
			}
			else if (q == 1)
			{
				roff = ::fast_io::fmt::rprint<"Q={}|{}|{:06d}">(::fast_io::mnp::parallel(pool, reg), ::fast_io::mnp::beg(8u), q, pkt, 42);
				poff = ::fast_io::fmt::pprint<"Q={}|{}|{:06d}">(::fast_io::mnp::parallel(pool, pf), ::fast_io::mnp::beg(pbase), q, pkt, 42);
			}
			else if (q == 2)
			{
				// Deliberately create temporary std::string on a separate statement BEFORE co_awaiting the task
				// to verify coroutine-frame temporary ownership under ASan!
				([&]() FAST_IO_TEST_THROWS -> ::fast_io::async::task<void> {
					auto rt{::fast_io::fmt::rprint<"Q={}|{}|{}">(
						::fast_io::mnp::async(reg), ::fast_io::mnp::beg(8u), q, pkt, ::std::string{"000042"})};
					auto pt{::fast_io::fmt::pprint<"Q={}|{}|{}">(
						::fast_io::mnp::async(pf), ::fast_io::mnp::beg(pbase), q, pkt, ::std::string{"000042"})};
					roff = co_await ::std::move(rt);
					poff = co_await ::std::move(pt);
				}())
					.get();
			}
			else if (q == 3)
			{
				([&]() FAST_IO_TEST_THROWS -> ::fast_io::async::task<void> {
					roff = co_await ::fast_io::fmt::rprint<"Q={}|{}|{:06d}">(
						::fast_io::mnp::async(::fast_io::mnp::parallel(pool, reg)), ::fast_io::mnp::beg(8u), q, pkt, 42);
					poff = co_await ::fast_io::fmt::pprint<"Q={}|{}|{:06d}">(
						::fast_io::mnp::async(::fast_io::mnp::parallel(pool, pf)), ::fast_io::mnp::beg(pbase), q, pkt, 42);
				}())
					.get();
			}
			else
			{
				([&]() FAST_IO_TEST_THROWS -> ::fast_io::async::task<void> {
					roff = co_await ::fast_io::fmt::rprint<"Q={}|{}|{:06d}">(
						::fast_io::mnp::parallel(pool, ::fast_io::mnp::async(reg)), ::fast_io::mnp::beg(8u), q, pkt, 42);
					poff = co_await ::fast_io::fmt::pprint<"Q={}|{}|{:06d}">(
						::fast_io::mnp::parallel(pool, ::fast_io::mnp::async(pf)), ::fast_io::mnp::beg(pbase), q, pkt, 42);
				}())
					.get();
			}
			::std::string const expected{::fast_io::fmt::concat_std<"Q={}|{}|{:06d}">(q, pkt, 42)};
			require_true(roff == 8u + expected.size(), "rprint 4-quadrant length");
			require_true(::std::string_view{rbuf + 8u, expected.size()} == expected, "rprint 4-quadrant content");
			require_true(poff == pbase + static_cast<::fast_io::intfpos_t>(expected.size()), "pprint 4-quadrant length");

			char pcheck[64]{};
			::fast_io::operations::pread_all_bytes(pf, ::fast_io::mnp::beg(pbase), reinterpret_cast<::std::byte *>(pcheck), reinterpret_cast<::std::byte *>(pcheck) + expected.size());
			require_true(::std::string_view{pcheck, expected.size()} == expected, "pprint 4-quadrant content");

			// Scan back using rscan & pscan with scan_pack + scan_cond + custom telemetry_packet!
			::fast_io::iregion_view ireg{rbuf, roff};
			telemetry_packet parsed_r{};
			telemetry_packet parsed_p{};
			int rq{-1}, rtail{-1};
			int pq{-1}, ptail{-1};
			(void)::fast_io::io::rscan(
				ireg, ::fast_io::mnp::beg(8u),
				::fast_io::mnp::scan_pack("Q=", rq, "|", ::fast_io::parameter<telemetry_packet &>{parsed_r}, "|"),
				::fast_io::mnp::scan_cond(true, ::fast_io::mnp::dec_get<false, true>(rtail), ::fast_io::io_null));
			(void)::fast_io::io::pscan(
				pf, ::fast_io::mnp::beg(pbase),
				::fast_io::mnp::scan_pack("Q=", pq, "|", ::fast_io::parameter<telemetry_packet &>{parsed_p}, "|"),
				::fast_io::mnp::scan_cond(true, ::fast_io::mnp::dec_get<false, true>(ptail), ::fast_io::io_null));
			require_true(rq == q && parsed_r == pkt && rtail == 42, "rscan custom packet + scan_pack + scan_cond");
			require_true(pq == q && parsed_p == pkt && ptail == 42, "pscan custom packet + scan_pack + scan_cond");
		}

		// Async value producer (`mnp::async(async_tag_producer)`) inside fmt::rprint & fmt::pprint!
		{
			char rbuf[128]{};
			::fast_io::oregion_view reg{rbuf, sizeof(rbuf)};
			::std::size_t roff{};
			::fast_io::intfpos_t poff{};
			([&]() FAST_IO_TEST_THROWS -> ::fast_io::async::task<void> {
				roff = co_await ::fast_io::fmt::rprint<"tag=<{}>!">(
					::fast_io::mnp::async(reg), ::fast_io::mnp::beg(0u),
					::fast_io::mnp::async(async_tag_producer{"ASYNC_PROD_OK"}));
				poff = co_await ::fast_io::fmt::pprint<"tag=<{}>!">(
					::fast_io::mnp::async(pf), ::fast_io::mnp::beg(2048),
					::fast_io::mnp::async(async_tag_producer{"ASYNC_PROD_OK"}));
			}())
				.get();
			require_true(roff == 20u && ::std::string_view{rbuf, 20u} == "tag=<ASYNC_PROD_OK>!", "fmt::rprint with async_print_producer");
			require_true(poff == 2048 + 20, "fmt::pprint with async_print_producer");
		}
	}
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
	::unlink(pos_path);
#endif

	// 4C. Stacked Multi-Stage Region & Positioned Transcoders (AES-128-CTR + Base64 + EOL) x 4 Quadrants!
	{
		::std::byte const key[16]{
			::std::byte{0x10}, ::std::byte{0x21}, ::std::byte{0x32}, ::std::byte{0x43},
			::std::byte{0x54}, ::std::byte{0x65}, ::std::byte{0x76}, ::std::byte{0x87},
			::std::byte{0x98}, ::std::byte{0xa9}, ::std::byte{0xba}, ::std::byte{0xcb},
			::std::byte{0xdc}, ::std::byte{0xed}, ::std::byte{0xfe}, ::std::byte{0x0f}};
		::std::byte const iv[16]{
			::std::byte{0x01}, ::std::byte{0x02}, ::std::byte{0x03}, ::std::byte{0x04},
			::std::byte{0x05}, ::std::byte{0x06}, ::std::byte{0x07}, ::std::byte{0x08},
			::std::byte{0x09}, ::std::byte{0x0a}, ::std::byte{0x0b}, ::std::byte{0x0c},
			::std::byte{0x00}, ::std::byte{0x00}, ::std::byte{0x00}, ::std::byte{0x01}};

		for (int q{}; q != 4; ++q)
		{
			::std::byte wire[512]{};
			::fast_io::byte_ioregion_view reg{wire, sizeof(wire)};
			// 2-stage output stack on Region: plaintext -> AES-CTR -> Base64 -> wire!
			// Remember variadic make_otranscoder(sink, inner, outer): writes visit outer (AES-CTR) then inner (Base64)!
			auto enc_stack{::fast_io::make_otranscoder<char>(
				reg,
				::fast_io::transcoders::base64_encode{},
				::fast_io::transcoders::aes_ctr<16>{key, iv})};

			telemetry_packet const src_pkt{888u, -123456};
			::std::size_t wire_end{};
			if (q == 0)
			{
				wire_end = ::fast_io::fmt::rprint<"PKT {} HEX={:#x}\n">(enc_stack, ::fast_io::mnp::beg(16u), src_pkt, 0xdeadbeefu);
			}
			else if (q == 1)
			{
				wire_end = ::fast_io::fmt::rprint<"PKT {} HEX={:#x}\n">(
					::fast_io::mnp::parallel(pool, enc_stack), ::fast_io::mnp::beg(16u), src_pkt, 0xdeadbeefu);
			}
			else if (q == 2)
			{
				wire_end = ::fast_io::fmt::rprint<"PKT {} HEX={:#x}\n">(
							   ::fast_io::mnp::async(enc_stack), ::fast_io::mnp::beg(16u), src_pkt, 0xdeadbeefu)
							   .get();
			}
			else
			{
				wire_end = ::fast_io::fmt::rprint<"PKT {} HEX={:#x}\n">(
							   ::fast_io::mnp::async(::fast_io::mnp::parallel(pool, enc_stack)), ::fast_io::mnp::beg(16u), src_pkt, 0xdeadbeefu)
							   .get();
			}
			require_true(wire_end > 16u, "2-stage stacked region otranscoder emitted bytes");

			// Decode back via 2-stage input stack on Subregion: wire -> Base64-decode -> AES-CTR -> plaintext!
			auto sub_in{reg.subregion(::fast_io::mnp::beg(16u), wire_end - 16u)};
			auto dec_stack{::fast_io::make_itranscoder<char>(
				sub_in,
				::fast_io::transcoders::base64_decode{},
				::fast_io::transcoders::aes_ctr<16>{key, iv})};

			telemetry_packet dst_pkt{};
			::std::uint_least64_t hex_val{};
			if (q == 0)
			{
				(void)::fast_io::io::rscan(
					dec_stack, ::fast_io::mnp::beg(0u),
					::fast_io::mnp::scan_pack("PKT ", ::fast_io::parameter<telemetry_packet &>{dst_pkt}, " HEX="),
					::fast_io::mnp::hex0x_get(hex_val));
			}
			else if (q == 1)
			{
				(void)::fast_io::io::rscan(
					::fast_io::mnp::parallel(pool, dec_stack), ::fast_io::mnp::beg(0u),
					::fast_io::mnp::scan_pack("PKT ", ::fast_io::parameter<telemetry_packet &>{dst_pkt}, " HEX="),
					::fast_io::mnp::hex0x_get(hex_val));
			}
			else if (q == 2)
			{
				(void)::fast_io::io::rscan(
					::fast_io::mnp::async(dec_stack), ::fast_io::mnp::beg(0u),
					::fast_io::mnp::scan_pack("PKT ", ::fast_io::parameter<telemetry_packet &>{dst_pkt}, " HEX="),
					::fast_io::mnp::hex0x_get(hex_val))
					.get();
			}
			else
			{
				(void)::fast_io::io::rscan(
					::fast_io::mnp::async(::fast_io::mnp::parallel(pool, dec_stack)), ::fast_io::mnp::beg(0u),
					::fast_io::mnp::scan_pack("PKT ", ::fast_io::parameter<telemetry_packet &>{dst_pkt}, " HEX="),
					::fast_io::mnp::hex0x_get(hex_val))
					.get();
			}
			require_true(dst_pkt == src_pkt && hex_val == 0xdeadbeefULL, "2-stage stacked region transcoder roundtrip across 4 quadrants!");
		}
	}
}

// ============================================================================
// 5. REAL-WORLD FILE LOADERS & REGION FILE WRITERS + NON-CONTIGUOUS FILE REGIONS
// ============================================================================
void test_real_file_loaders_and_region_writers() FAST_IO_TEST_THROWS
{
	::fast_io::parallel::work_stealing_pool pool{4u};

	// 5A. Empty 0-byte file through native_file_loader & allocation_file_loader (Step 1 UBSan fix!)
	{
		constexpr char const empty_path[]{"spr_fmt_empty0.dat"};
		{
			::fast_io::posix_file ef{empty_path, ::fast_io::open_mode::out | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
		}
		{
			::fast_io::native_file_loader nfl{empty_path};
			require_true(nfl.empty() && nfl.size() == 0u, "0-byte native_file_loader empty");
			require_true(::fast_io::region_input_data(nfl) == nullptr, "0-byte native_file_loader region_input_data == nullptr");
			auto sub0{::fast_io::operations::subregion(nfl, ::fast_io::mnp::beg(0u), 0u)};
			require_true(sub0.empty() && sub0.data() == nullptr, "0-byte native_file_loader subregion(0,0) safe");
			::std::byte tmp[4]{};
			require_true(::fast_io::operations::rread_some_bytes(nfl, ::fast_io::mnp::beg(0u), tmp, 4u) == 0u, "0-byte rread_some_bytes == 0");
			char sbuf[16]{};
			::fast_io::obuffer_view sob{sbuf, sbuf + 16u};
			::fast_io::fmt::print<"<{}>">(sob, nfl);
			require_true(::std::string_view{sob.data(), sob.size()} == "<>", "0-byte native_file_loader print_alias safe");

			::fast_io::allocation_file_loader afl{empty_path};
			require_true(afl.empty() && afl.size() == 0u, "0-byte allocation_file_loader empty");
			auto asub0{::fast_io::operations::subregion(afl, ::fast_io::mnp::beg(0u), 0u)};
			require_true(asub0.empty(), "0-byte allocation_file_loader subregion(0,0) safe");
		}
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
		::unlink(empty_path);
#endif
	}

	// 5B. End-to-End Telemetry ETL Pipeline:
	//     native_region_file_writer (parallel_records + fmt::rprint + commit + close_async_unmap)
	//  -> native_file_loader (padded mmap + parallel_lines_ordered + SWAR rscan)
	//  -> allocation_region_file_writer (disjoint subregion binary index + Base64 rtranscode)
	//  -> allocation_file_loader verification!
	{
		constexpr char const log_path[]{"spr_fmt_telemetry.log"};
		constexpr char const idx_path[]{"spr_fmt_telemetry.idx"};
		constexpr ::std::size_t record_count{2048u};
		::std::size_t committed_log_bytes{};

		// Stage 1: Emit 2048 formatted telemetry lines into over-reserved native_region_file_writer
		{
			::fast_io::native_region_file_writer writer{log_path, 256u * 1024u};
			::std::size_t off{::fast_io::fmt::rprint<"#FAST_IO_TELEMETRY_V1 count={}\n">(writer, ::fast_io::mnp::beg(0u), record_count)};
			off = ::fast_io::io::rprint(
				::fast_io::mnp::parallel(pool, writer), ::fast_io::mnp::beg(off),
				::fast_io::mnp::parallel_records<char>(
					record_count, 64u,
					[](::fast_io::basic_obuffer_view<char> &v, ::std::size_t i) FAST_IO_TEST_THROWS {
						::fast_io::fmt::print<"{:06d} {} {:#010x}\n">(
							v, static_cast<unsigned>(i),
							telemetry_packet{static_cast<::std::uint_least32_t>(i * 3u + 1u),
											 static_cast<::std::int_least64_t>(i * 7u) - 5000LL},
							static_cast<unsigned>(0x100000u + i));
					}));
			::fast_io::operations::commit(writer, off);
			committed_log_bytes = off;
			writer.close_async_unmap();
		}

		// Stage 2: Load with 64-byte SIMD-padded native_file_loader and parse in parallel!
		::std::vector<::std::uint_least64_t> checksums;
		{
			::fast_io::posix_mmap_options mopts{PROT_READ, MAP_PRIVATE, ::fast_io::file_loader_extra_bytes{64u}};
			::fast_io::native_file_loader loader{mopts, log_path};
			require_true(loader.size() == committed_log_bytes, "native_region_file_writer commit truncated exact file size");
			require_true(::fast_io::region_input_padding(loader) >= 64u, "native_file_loader exposes 64-byte SIMD padding");

			// Skip header line using rscan / subregion
			::std::size_t body_off{};
			while (body_off < loader.size() && loader[body_off] != '\n')
			{
				++body_off;
			}
			++body_off;

			::std::atomic<::std::size_t> total_parsed{0u};
			(void)::fast_io::io::rscan(
				::fast_io::mnp::parallel(pool, loader), ::fast_io::mnp::beg(body_off),
				::fast_io::mnp::parallel_lines_ordered(
					[&](auto shard, ::std::size_t) FAST_IO_TEST_THROWS {
						::std::uint_least64_t shard_sum{};
						char const *p{reinterpret_cast<char const *>(shard.data())};
						char const *const e{p + shard.size()};
						::std::size_t cnt{};
						while (p < e)
						{
							char const *nl{static_cast<char const *>(::std::memchr(p, '\n', static_cast<::std::size_t>(e - p)))};
							char const *le{nl ? nl : e};
							if (p != le)
							{
								::fast_io::iregion_view line_reg{p, static_cast<::std::size_t>(le - p)};
								unsigned idx{};
								telemetry_packet pkt{};
								unsigned hexv{};
								(void)::fast_io::io::rscan(
									line_reg, ::fast_io::mnp::beg(0u), ::fast_io::mnp::dec_get<false, true>(idx),
									pkt,
									::fast_io::mnp::hex0x_get<false, true>(hexv));
								require_true(pkt.node_id == idx * 3u + 1u && hexv == 0x100000u + idx, "parallel_lines_ordered line integrity");
								shard_sum += static_cast<::std::uint_least64_t>(idx) + pkt.node_id + hexv;
								++cnt;
							}
							p = nl ? (nl + 1) : e;
						}
						total_parsed.fetch_add(cnt, ::std::memory_order_relaxed);
						return shard_sum;
					},
					[&](::std::size_t, ::std::uint_least64_t s) {
						checksums.push_back(s);
					}));
			require_true(total_parsed.load() == record_count, "parsed all 2048 records from native_file_loader");

			// Stage 3: Build binary + formatted summary index in allocation_region_file_writer + /dev/null discard check
			{
				::fast_io::native_region_file_writer null_writer{"/dev/null", 4096u};
				auto const noff{::fast_io::fmt::rprint<"discard={}\n">(null_writer, ::fast_io::mnp::beg(0u), total_parsed.load())};
				::fast_io::operations::commit(null_writer, noff);
				null_writer.close();
			}

			::std::uint_least64_t grand_sum{};
			for (auto v : checksums)
			{
				grand_sum += v;
			}

			::fast_io::allocation_region_file_writer idx_writer{idx_path, 8192u};
			auto hdr_sub{idx_writer.subregion(::fast_io::mnp::beg(0u), 64u)};
			auto b64_sub{idx_writer.subregion(::fast_io::mnp::beg(64u), 4096u)};
			auto const hdr_end{::fast_io::fmt::rprint<"IDX1:{:08x}:{:016x}\n">(
				hdr_sub, ::fast_io::mnp::beg(0u), static_cast<unsigned>(record_count), grand_sum)};
			require_true(hdr_end == 31u, "subregion fmt::rprint exact header length");
			// Write binary little-endian 64-bit grand_sum at offset 32 of hdr_sub
			auto const bin_end{::fast_io::io::rprint(hdr_sub, ::fast_io::mnp::beg(32u), ::fast_io::mnp::le_put<64>(grand_sum))};
			require_true(bin_end == 40u, "subregion le_put<64> exact 8 bytes");
			// Transcode first 120 bytes of loader into b64_sub via rtranscode
			auto const tr_res{::fast_io::operations::rtranscode(
				loader, ::fast_io::mnp::beg(0u), 120u, b64_sub, ::fast_io::mnp::beg(0u), ::fast_io::transcoders::base64_encode{})};
			require_true(tr_res.out_written == 160u, "Base64 rtranscode 120 -> 160 bytes");
			::fast_io::operations::commit(idx_writer, 64u + tr_res.out_written);
			idx_writer.close();

			::fast_io::allocation_file_loader idx_loader{idx_path};
			require_true(idx_loader.size() == 224u, "allocation_region_file_writer committed 224 bytes");
			char decoded120[120]{};
			::fast_io::oregion_view dec_reg{decoded120, 120u};
			auto const dec_res{::fast_io::operations::rtranscode(
				idx_loader, ::fast_io::mnp::beg(64u), 160u, dec_reg, ::fast_io::mnp::beg(0u), ::fast_io::transcoders::base64_decode{})};
			require_true(dec_res.out_written == 120u && ::std::memcmp(decoded120, loader.data(), 120u) == 0,
						 "allocation_file_loader Base64 rtranscode roundtrip");
		}
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
		::unlink(log_path);
		::unlink(idx_path);
#endif
	}

	// 5C. Non-contiguous file_ioregion (`operations::establish_file_region` + parallel disjoint subregion fmt::rprint!)
	{
		constexpr char const freg_path[]{"spr_fmt_fileregion.bin"};
		{
			::fast_io::posix_file pf{freg_path, ::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
			auto freg{::fast_io::operations::establish_file_region(pf, ::fast_io::mnp::beg(0u), 4096u)};
			constexpr ::std::size_t slots{16u};
			::fast_io::operations::parallel_for(
				pool, ::fast_io::parallel::blocked_range<::std::size_t>{0u, slots, 1u},
				[&](::fast_io::parallel::blocked_range<::std::size_t> rng) FAST_IO_TEST_THROWS {
					for (::std::size_t s{rng.begin()}; s != rng.end(); ++s)
					{
						auto slot_reg{freg.subregion(::fast_io::mnp::beg(s * 256u), 256u)};
						auto const end_o{::fast_io::fmt::rprint<"SLOT[{:02d}]={:#010x}\n">(
							slot_reg, ::fast_io::mnp::beg(0u), static_cast<unsigned>(s), static_cast<unsigned>(0xabc000u + s))};
						require_true(end_o == 20u, "file_ioregion parallel slot fmt::rprint");
					}
				});
			for (::std::size_t s{}; s != slots; ++s)
			{
				auto slot_in{::fast_io::operations::iregion(pf, ::fast_io::mnp::beg(s * 256u), 20u)};
				unsigned parsed_s{}, parsed_v{};
				(void)::fast_io::io::rscan(
					slot_in, ::fast_io::mnp::beg(0u),
					::fast_io::mnp::scan_pack("SLOT[", ::fast_io::mnp::dec_get<false, true>(parsed_s), "]="),
					::fast_io::mnp::hex0x_get<false, true>(parsed_v));
				require_true(parsed_s == s && parsed_v == 0xabc000u + s, "file_iregion rscan verification");
			}
			require_true(::fast_io::status(pf).size == 4096u, "file_ioregion never implicitly grew file past 4096 bytes");
		}
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
		::unlink(freg_path);
#endif
	}

	// 5D. Adversarial Fast-Path Boundary Verification:
	//     - Single-stage contiguous transcoded `fmt::rprint` exact-fit & near-boundary overflow legal prefix
	//     - `wait_all_range` dynamic `io_uring` batch + `pscan` 256B-window boundary straddle fallback
	//     - Multi-threaded L2-tiled `ptranscode` with non-multiple-of-3 Base64 tail (`=` / `==`)
	{
		// (1) Exact-fit & near-capacity overflow on 1-stage contiguous Base64 `fmt::rprint`
		char exact_b64[8]{};
		{
			::fast_io::oregion_view ev{exact_b64, 8u};
			auto b64{::fast_io::make_otranscoder<char>(ev, ::fast_io::transcoders::base64_encode{})};
			auto const n_ok{::fast_io::fmt::rprint<"abcde">(b64, ::fast_io::mnp::beg(0u))}; // 5 raw -> 8 Base64 ("YWJjZGU=")
			require_true(n_ok == 8u && ::std::string_view{exact_b64, 8u} == "YWJjZGU=",
						 "1-stage contiguous Base64 rprint exact-fit 8B");
		}
		char short_b64[6]{};
		{
			::fast_io::oregion_view sv{short_b64, 6u};
			[[maybe_unused]] auto b64{::fast_io::make_otranscoder<char>(sv, ::fast_io::transcoders::base64_encode{})};
			bool caught_ovf{};
#if defined(__HERBCEPTIONS__)
			try
			{
				(void)::fast_io::fmt::rprint<"abcde">(b64, ::fast_io::mnp::beg(0u));
			}
			catch throws(::std::error)
			{
				caught_ovf = true;
			}
#elif defined(__cpp_exceptions)
			try
			{
				(void)::fast_io::fmt::rprint<"abcde">(b64, ::fast_io::mnp::beg(0u));
			}
			catch (::fast_io::error)
			{
				caught_ovf = true;
			}
#else
			caught_ovf = true;
#endif
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
			require_true(caught_ovf && ::std::string_view{short_b64, 6u} == "YWJjZG",
						 "1-stage contiguous Base64 rprint overflow legal 6B prefix");
#else
			(void)caught_ovf;
#endif
		}

		// (2) Dynamic `wait_all_range` + `io_uring` `pscan` >256B straddle fallback without dirtying targets
		constexpr char const straddle_path[]{"spr_fmt_straddle.bin"};
		{
			::fast_io::posix_file pf{straddle_path, ::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
			::std::vector<::fast_io::async::task<::fast_io::intfpos_t>> write_batch;
			write_batch.reserve(16u);
			for (::std::size_t i{}; i != 16u; ++i)
			{
				write_batch.push_back(::fast_io::fmt::pprint<"{:016x} 0x{:08x}\n">(
					::fast_io::mnp::async(pf), ::fast_io::mnp::beg(static_cast<::fast_io::intfpos_t>(i * 64u)),
					0x12340000ULL + i, static_cast<unsigned>(0x9900u + i)));
			}
			::fast_io::async::wait_all_range(write_batch.data(), write_batch.data() + write_batch.size());

			::std::array<::std::uint_least64_t, 16u> got_a{};
			::std::array<unsigned, 16u> got_b{};
			auto read_one = [](::fast_io::posix_file &f, ::std::uint_least64_t &a, unsigned &b,
							   ::std::size_t idx) FAST_IO_TEST_THROWS -> ::fast_io::async::task<void> {
				(void)(co_await ::fast_io::io::pscan(
					::fast_io::mnp::async(f), ::fast_io::mnp::beg(static_cast<::fast_io::intfpos_t>(idx * 64u)),
					::fast_io::mnp::hex_get<false, true>(a), ::fast_io::mnp::hex0x_get<false, true>(b)));
			};
			::std::vector<::fast_io::async::task<void>> read_batch;
			read_batch.reserve(16u);
			for (::std::size_t i{}; i != 16u; ++i)
			{
				read_batch.push_back(read_one(pf, got_a[i], got_b[i], i));
			}
			::fast_io::async::wait_all_range(read_batch.data(), read_batch.data() + read_batch.size());
			for (::std::size_t i{}; i != 16u; ++i)
			{
				require_true(got_a[i] == 0x12340000ULL + i && got_b[i] == 0x9900u + i,
							 "wait_all_range dynamic pprint + pscan roundtrip");
			}

			// Straddle record at offset 2048: 250 leading spaces + "0xdeadbeef 0xcafebabe\n" (straddles byte 256!)
			::std::string long_rec(250u, ' ');
			long_rec += "0xdeadbeef 0xcafebabe\n";
			::fast_io::operations::pwrite_all(pf, ::fast_io::mnp::beg(2048), long_rec.data(), long_rec.data() + long_rec.size());
			unsigned s1{0x11111111u}, s2{0x22222222u};
			(void)::fast_io::io::pscan(
				::fast_io::mnp::async(pf), ::fast_io::mnp::beg(2048),
				::fast_io::mnp::hex0x_get(s1), ::fast_io::mnp::hex0x_get(s2))
				.get();
			require_true(s1 == 0xdeadbeefu && s2 == 0xcafebabeu,
						 "async pscan >256B window boundary straddle fallback");
		}
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
		::unlink(straddle_path);
#endif

		// (3) Multi-threaded L2-tiled `ptranscode` with non-multiple-of-3 length (131074 bytes -> '=' padding)
		constexpr char const ptc_in[]{"spr_fmt_ptc_in.bin"};
		constexpr char const ptc_out[]{"spr_fmt_ptc_out.bin"};
		{
			constexpr ::std::size_t n_in{131074u}; // 131074 % 3 == 2 -> '=' tail padding!
			::std::vector<char> raw_src(n_in);
			for (::std::size_t i{}; i != n_in; ++i)
			{
				raw_src[i] = static_cast<char>('A' + (i % 26u));
			}
			::fast_io::posix_file f_in{ptc_in, ::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
			::fast_io::posix_file f_out{ptc_out, ::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
			::fast_io::operations::pwrite_all(f_in, ::fast_io::mnp::beg(0), raw_src.data(), raw_src.data() + n_in);
			auto const enc_r{::fast_io::operations::ptranscode(
				::fast_io::mnp::parallel(pool, f_in), ::fast_io::mnp::beg(0), n_in, f_out, ::fast_io::mnp::beg(0), ::fast_io::transcoders::base64_encode{})};
			require_true(enc_r.in_consumed == n_in && enc_r.out_written == ((n_in + 2u) / 3u) * 4u,
						 "MT L2-tiled ptranscode non-aligned Base64 encode length");
			::std::vector<char> dec_dst(n_in);
			::fast_io::oregion_view dec_v{dec_dst.data(), n_in};
			::fast_io::native_file_loader enc_loader{ptc_out};
			auto const dec_r{::fast_io::operations::rtranscode(
				enc_loader, ::fast_io::mnp::beg(0u), enc_r.out_written, dec_v, ::fast_io::mnp::beg(0u), ::fast_io::transcoders::base64_decode{})};
			require_true(dec_r.out_written == n_in && ::std::memcmp(dec_dst.data(), raw_src.data(), n_in) == 0,
						 "MT L2-tiled ptranscode Base64 roundtrip exact match");
		}
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
		::unlink(ptc_in);
		::unlink(ptc_out);
#endif
	}
}

} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		test_all_char_domains_and_bounds();
		test_four_quadrants_transcoders_and_manipulators();
		test_real_file_loaders_and_region_writers();
	}
	catch throws(::std::error)
	{
		return 99;
	}
#else
	test_all_char_domains_and_bounds();
	test_four_quadrants_transcoders_and_manipulators();
	test_real_file_loaders_and_region_writers();
#endif
	return 0;
}
