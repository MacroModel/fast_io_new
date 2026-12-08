/**
 * @file
 * @brief Exhaustive orthogonal composition matrix testing:
 *   - Domain boundaries (Transcoder Decorators ONLY wrap I/O objects; semantic `mnp::pack`/`width`/`cond` ONLY wrap printable/scannable values)
 *   - All 12 `fast_io::io` operations across all 4 Quadrants `(Sync/Async) x (Serial/Parallel)`
 *   - Single-layer & multi-layer stacked transcoders (`utf_wire`, `base64`, `aes_ctr`, `eol`, `gbk`, `latin1`) with inner & outer `mnp::async` x `mnp::parallel*`
 *   - Parallel `itranscoder` -> `otranscoder` / `as_file(blake3)` / `obuffer_view` / `random_output_arena`
 *   - Deep nested semantic `mnp` (`pack`, `scan_pack`, `width`/`left`/`right`/`middle`/`internal`, `cond`, `scan_cond`, `hex0x`, `as_bytes`, `blake3_xof`, `parallel_records`, `parallel_lines*`, `parallel_pipeline`)
 */
#include <atomic>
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
		::fast_io::io::perrln("ORTHOGONAL_MATRIX_FAIL: ", ::fast_io::mnp::os_c_str(msg));
		::fast_io::fast_terminate();
	}
}

struct duplex_mem
{
	::fast_io::ibuffer_view in;
	::fast_io::obuffer_view out;
};
inline auto input_stream_ref_define(duplex_mem &d) noexcept
{
	return ::fast_io::operations::input_stream_ref(d.in);
}
inline auto output_stream_ref_define(duplex_mem &d) noexcept
{
	return ::fast_io::operations::output_stream_ref(d.out);
}

// ============================================================================
// 1. COMPILE-TIME DOMAIN BOUNDARY & INTENT PROPAGATION PROOFS
// ============================================================================
namespace concept_checks
{
using b64_enc = ::fast_io::transcoders::base64_encode;
using b64_dec = ::fast_io::transcoders::base64_decode;
using aes_t = ::fast_io::transcoders::aes_ctr<16>;
using u8_u16_t = ::fast_io::transcoders::utf_wire<char, char16_t, ::fast_io::encoding_scheme::utf, ::fast_io::encoding_scheme::utf_le>;

template <typename H>
concept can_make_otrans = requires(H &&h) { ::fast_io::make_otranscoder(::std::forward<H>(h), b64_enc{}); };
template <typename H>
concept can_make_itrans = requires(H &&h) { ::fast_io::make_itranscoder(::std::forward<H>(h), b64_dec{}); };
template <typename H>
concept can_make_iotrans = requires(H &&h) { ::fast_io::make_iotranscoder(::std::forward<H>(h), b64_dec{}, b64_enc{}); };
template <typename H>
concept can_to_crlf = requires(H &&h) { ::fast_io::io::to_crlf(::std::forward<H>(h)); };
template <typename H>
concept can_to_lf = requires(H &&h) { ::fast_io::io::to_lf(::std::forward<H>(h)); };
template <typename H>
concept can_to_cr = requires(H &&h) { ::fast_io::io::to_cr(::std::forward<H>(h)); };
template <typename H>
concept can_cond_gbk = requires(H &&h) { ::fast_io::cond_utf8_gbk(::std::forward<H>(h)); };
template <typename H>
concept can_cond_gbk_u8 = requires(H &&h) { ::fast_io::cond_gbk_utf8(::std::forward<H>(h)); };

template <typename V>
concept can_pack = requires(V &&v) { ::fast_io::mnp::pack(::std::forward<V>(v)); };
template <typename V>
concept can_scan_pack = requires(V &&v) { ::fast_io::mnp::scan_pack(::std::forward<V>(v)); };
template <typename V>
concept can_scan_cond = requires(V &&v) { ::fast_io::mnp::scan_cond(true, ::std::forward<V>(v), ::fast_io::io_null); };
template <typename V>
concept can_left = requires(V &&v) { ::fast_io::mnp::left(::std::forward<V>(v), 8u); };
template <typename V>
concept can_right = requires(V &&v) { ::fast_io::mnp::right(::std::forward<V>(v), 8u); };
template <typename V>
concept can_middle = requires(V &&v) { ::fast_io::mnp::middle(::std::forward<V>(v), 8u); };
template <typename V>
concept can_internal = requires(V &&v) { ::fast_io::mnp::internal(::std::forward<V>(v), 8u); };
template <typename V>
concept can_width_rt = requires(V &&v) { ::fast_io::mnp::width(::fast_io::mnp::scalar_placement::right, ::std::forward<V>(v), 8u); };
template <typename V>
concept can_mnp_cond = requires(V &&v) { ::fast_io::mnp::cond(true, ::std::forward<V>(v), 0); };

using otrans_t = decltype(::fast_io::make_otranscoder(::std::declval<::fast_io::obuffer_view &>(), b64_enc{}));
using itrans_t = decltype(::fast_io::make_itranscoder(::std::declval<::fast_io::ibuffer_view &>(), b64_dec{}));
using par_obuf_t = decltype(::fast_io::mnp::parallel(::std::declval<::fast_io::obuffer_view &>()));
using async_obuf_t = decltype(::fast_io::mnp::async(::std::declval<::fast_io::obuffer_view &>()));
using async_par_obuf_t = decltype(::fast_io::mnp::async(::fast_io::mnp::parallel(::std::declval<::fast_io::obuffer_view &>())));
using par_async_obuf_t = decltype(::fast_io::mnp::parallel(::fast_io::mnp::async(::std::declval<::fast_io::obuffer_view &>())));
using par_ibuf_t = decltype(::fast_io::mnp::parallel(::std::declval<::fast_io::ibuffer_view &>()));
using async_par_ibuf_t = decltype(::fast_io::mnp::async(::fast_io::mnp::parallel(::std::declval<::fast_io::ibuffer_view &>())));
using par_duplex_t = decltype(::fast_io::mnp::parallel(::std::declval<duplex_mem &>()));
using par_int_t = decltype(::fast_io::mnp::parallel(42));
using pack_int_t = decltype(::fast_io::mnp::pack(1, 2));
using left_int_t = decltype(::fast_io::mnp::left(42, 8u));
using cond_int_t = decltype(::fast_io::mnp::cond(true, 1, 2));

// (A) Transcoder decorators ACCEPT I/O objects + async/parallel wrappers on I/O objects:
static_assert(can_make_otrans<::fast_io::obuffer_view &>);
static_assert(can_make_otrans<par_obuf_t>);
static_assert(can_make_otrans<async_obuf_t>);
static_assert(can_make_otrans<async_par_obuf_t>);
static_assert(can_make_otrans<par_async_obuf_t>);
static_assert(can_make_otrans<otrans_t &>);
static_assert(can_make_itrans<::fast_io::ibuffer_view &>);
static_assert(can_make_itrans<par_ibuf_t>);
static_assert(can_make_itrans<async_par_ibuf_t>);
static_assert(can_make_iotrans<duplex_mem &>);
static_assert(can_make_iotrans<par_duplex_t>);
static_assert(can_to_crlf<::fast_io::obuffer_view &>);
static_assert(can_to_crlf<par_obuf_t>);
static_assert(can_to_crlf<async_par_obuf_t>);
static_assert(can_cond_gbk<::fast_io::obuffer_view &>);
static_assert(can_cond_gbk<par_obuf_t>);
static_assert(can_cond_gbk<async_par_obuf_t>);

// (B) Transcoder decorators REJECT bare values / semantic value mnp (转码装饰器只支持输入输出对象):
static_assert(!can_make_otrans<int>);
static_assert(!can_make_otrans<::std::string_view>);
static_assert(!can_make_otrans<pack_int_t>);
static_assert(!can_make_otrans<left_int_t>);
static_assert(!can_make_otrans<cond_int_t>);
static_assert(!can_make_otrans<par_int_t>);
static_assert(!can_make_itrans<int>);
static_assert(!can_make_itrans<::std::string>);
static_assert(!can_make_itrans<par_int_t>);
static_assert(!can_make_iotrans<int>);
static_assert(!can_make_iotrans<::fast_io::obuffer_view &>);
static_assert(!can_make_iotrans<::fast_io::ibuffer_view &>);
static_assert(!can_to_crlf<int>);
static_assert(!can_to_crlf<pack_int_t>);
static_assert(!can_to_crlf<par_int_t>);
static_assert(!can_to_lf<int>);
static_assert(!can_to_lf<par_int_t>);
static_assert(!can_to_cr<int>);
static_assert(!can_to_cr<pack_int_t>);
static_assert(!can_cond_gbk<int>);
static_assert(!can_cond_gbk<::std::string_view>);
static_assert(!can_cond_gbk<left_int_t>);
static_assert(!can_cond_gbk<par_int_t>);
static_assert(!can_cond_gbk_u8<int>);
static_assert(!can_cond_gbk_u8<par_int_t>);

// (C) Semantic value mnp (`pack`, `scan_pack`, `width`/`left`/`right`/`middle`/`internal`, `cond`)
//     ACCEPT values & nested semantic/parallel/async values:
static_assert(can_pack<int>);
static_assert(can_pack<::std::string_view>);
static_assert(can_pack<pack_int_t>);
static_assert(can_pack<left_int_t>);
static_assert(can_pack<cond_int_t>);
static_assert(can_pack<par_int_t>);
static_assert(can_left<int>);
static_assert(can_left<pack_int_t>);
static_assert(can_left<par_int_t>);
static_assert(can_right<int>);
static_assert(can_middle<::std::string_view>);
static_assert(can_internal<int>);
static_assert(can_width_rt<par_int_t>);
static_assert(can_mnp_cond<int>);
static_assert(can_mnp_cond<par_int_t>);
static_assert(can_scan_pack<int &>);

// (D) Semantic value mnp REJECT pure non-printable I/O devices & transcoders (只支持被输入输出对象):
using par_pfile_t = decltype(::fast_io::mnp::parallel(::std::declval<::fast_io::posix_file &>()));
using async_pfile_t = decltype(::fast_io::mnp::async(::std::declval<::fast_io::posix_file &>()));
static_assert(!can_pack<::fast_io::ibuffer_view &>);
static_assert(!can_pack<::fast_io::posix_file &>);
static_assert(!can_pack<otrans_t &>);
static_assert(!can_pack<itrans_t &>);
static_assert(!can_pack<::fast_io::cache_aligned_numa_buffer &>);
static_assert(!can_pack<par_pfile_t>);
static_assert(!can_pack<async_pfile_t>);
static_assert(!can_left<::fast_io::posix_file &>);
static_assert(!can_right<::fast_io::posix_file &>);
static_assert(!can_middle<otrans_t &>);
static_assert(!can_internal<::fast_io::ibuffer_view &>);
static_assert(!can_width_rt<par_pfile_t>);
static_assert(!can_mnp_cond<::fast_io::posix_file &>);
static_assert(!can_mnp_cond<otrans_t &>);
static_assert(!can_scan_pack<::fast_io::ibuffer_view &>);
static_assert(!can_scan_pack<itrans_t &>);
static_assert(!can_scan_pack<::fast_io::obuffer_view &>);
static_assert(can_scan_cond<int &>);
static_assert(!can_scan_cond<::fast_io::posix_file &>);
static_assert(!can_scan_cond<itrans_t &>);
static_assert(!can_scan_cond<::fast_io::obuffer_view &>);
// Note: `basic_obuffer_view` explicitly defines `print_alias_define` as a readable scatter view, so it IS printable:
static_assert(can_pack<::fast_io::obuffer_view &>);

// (E) Recursive Intent Propagation across Transcoder Stacks & Semantic `mnp` Nodes:
using stacked_inner_par = decltype(::fast_io::make_otranscoder(::std::declval<par_obuf_t>(), b64_enc{}, u8_u16_t{}));
using stacked_inner_ap = decltype(::fast_io::make_otranscoder(::std::declval<async_par_obuf_t>(), b64_enc{}, u8_u16_t{}));
using stacked_inner_pa = decltype(::fast_io::make_otranscoder(::std::declval<par_async_obuf_t>(), b64_enc{}, u8_u16_t{}));
using pack_with_par = decltype(::fast_io::mnp::pack("k=", ::fast_io::mnp::parallel(42)));
using left_with_par = decltype(::fast_io::mnp::left(::fast_io::mnp::parallel(42), 8u));
using cond_with_par = decltype(::fast_io::mnp::cond(true, ::fast_io::mnp::parallel(42), 0));
using pack_with_ap = decltype(::fast_io::mnp::pack("k=", ::fast_io::mnp::async(::fast_io::mnp::parallel(42))));

static_assert(::fast_io::details::has_parallel_intent<stacked_inner_par>);
static_assert(!::fast_io::async::details::has_async_intent<stacked_inner_par>);
static_assert(::fast_io::details::has_parallel_intent<stacked_inner_ap>);
static_assert(::fast_io::async::details::has_async_intent<stacked_inner_ap>);
static_assert(::fast_io::details::has_parallel_intent<stacked_inner_pa>);
static_assert(::fast_io::async::details::has_async_intent<stacked_inner_pa>);
static_assert(::fast_io::details::has_parallel_intent<pack_with_par>);
static_assert(::fast_io::details::has_parallel_intent<left_with_par>);
static_assert(::fast_io::details::has_parallel_intent<cond_with_par>);
static_assert(::fast_io::details::has_parallel_intent<pack_with_ap>);
static_assert(::fast_io::async::details::has_async_intent<pack_with_ap>);
} // namespace concept_checks

// ============================================================================
// 2. TRANSCODER DECORATOR x ASYNC x PARALLEL x MULTI-LAYER STACK MATRIX
// ============================================================================
void test_transcoder_stack_matrix() FAST_IO_TEST_THROWS
{
	::std::string utf8_text;
	utf8_text.reserve(200000u);
	for (unsigned i{}; i != 4200u; ++i)
	{
		utf8_text += "Line ";
		utf8_text += ::std::to_string(i);
		utf8_text += ": 世界 🚀 café\n";
	}
	// Ensure non-block-aligned length to test tail drainage!
	utf8_text += "TAIL_19_BYTES_UTF8!";

	::std::byte key[16]{};
	::std::byte nonce[16]{};
	for (unsigned i{}; i != 16u; ++i)
	{
		key[i] = static_cast<::std::byte>(0x21u + i * 7u);
		nonce[i] = static_cast<::std::byte>(0x80u + i * 3u);
	}
	auto make_aes = [&]() { return ::fast_io::transcoders::aes_ctr<16>{key, nonce}; };
	using u8_to_u16 = ::fast_io::transcoders::utf_wire<char, char16_t, ::fast_io::encoding_scheme::utf, ::fast_io::encoding_scheme::utf_le>;
	using u16_to_u8 = ::fast_io::transcoders::utf_wire<char16_t, char, ::fast_io::encoding_scheme::utf_le, ::fast_io::encoding_scheme::utf>;

	// --- 2A. 2-Layer L1D-Fused S1: base64_encode -> aes_ctr -> obuffer_view ---
	{
		::std::vector<char> ref_buf(utf8_text.size() * 2u + 256u);
		::fast_io::obuffer_view ref_ob{ref_buf.data(), ref_buf.data() + ref_buf.size()};
		{
			auto ot{::fast_io::make_otranscoder(ref_ob, make_aes(), ::fast_io::transcoders::base64_encode{})};
			::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size()));
			ot.finish();
		}
		::std::size_t const ref_n{ref_ob.size()};
		check(ref_n > utf8_text.size(), "S1 ref size");

		auto run_s1_variant = [&](int mode, char const *label) FAST_IO_TEST_THROWS {
			::std::vector<char> out(ref_n + 256u);
			::fast_io::obuffer_view ob{out.data(), out.data() + out.size()};
			if (mode == 0)
			{
				auto ot{::fast_io::make_otranscoder(ob, make_aes(), ::fast_io::transcoders::base64_encode{})};
				::fast_io::io::print(::fast_io::mnp::parallel(ot), ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size()));
				ot.finish();
			}
			else if (mode == 1)
			{
				auto ot{::fast_io::make_otranscoder(::fast_io::mnp::parallel(ob), make_aes(), ::fast_io::transcoders::base64_encode{})};
				::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size()));
				ot.finish();
			}
			else if (mode == 2)
			{
				auto ot{::fast_io::make_otranscoder(ob, make_aes(), ::fast_io::transcoders::base64_encode{})};
				::fast_io::io::print(::fast_io::mnp::async(::fast_io::mnp::parallel(ot)), ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size())).get();
				ot.finish();
			}
			else if (mode == 3)
			{
				auto ot{::fast_io::make_otranscoder(::fast_io::mnp::async(::fast_io::mnp::parallel(ob)), make_aes(), ::fast_io::transcoders::base64_encode{})};
				::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size())).get();
				ot.finish();
			}
			else
			{
				auto ot{::fast_io::make_otranscoder(::fast_io::mnp::parallel(::fast_io::mnp::async(ob)), make_aes(), ::fast_io::transcoders::base64_encode{})};
				::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size())).get();
				ot.finish();
			}
			check(ob.size() == ref_n && ::std::memcmp(out.data(), ref_buf.data(), ref_n) == 0, label);
		};
		run_s1_variant(0, "S1_outer_parallel");
		run_s1_variant(1, "S1_inner_parallel");
		run_s1_variant(2, "S1_outer_async_parallel");
		run_s1_variant(3, "S1_inner_async_parallel");
		run_s1_variant(4, "S1_inner_parallel_async");

		// Parallel stacked itranscoder decode roundtrip (aes_ctr -> base64_decode)!
		::std::vector<char> dec_out(utf8_text.size() + 256u);
		::fast_io::obuffer_view dec_ob{dec_out.data(), dec_out.data() + dec_out.size()};
		::fast_io::ibuffer_view enc_ib{ref_buf.data(), ref_buf.data() + ref_n};
		auto it{::fast_io::make_itranscoder(enc_ib, make_aes(), ::fast_io::transcoders::base64_decode{})};
		auto tx{::fast_io::io::transmit(::fast_io::mnp::async(::fast_io::mnp::parallel(it)), dec_ob).get()};
		check(tx == utf8_text.size() && dec_ob.size() == utf8_text.size() &&
				  ::std::memcmp(dec_out.data(), utf8_text.data(), utf8_text.size()) == 0,
			  "S1_itranscoder_async_parallel_roundtrip");
	}

	// --- 2B. Reverse S1 order: aes_ctr -> base64_encode -> obuffer_view ---
	{
		::std::vector<char> ref_buf(utf8_text.size() * 2u + 256u);
		::fast_io::obuffer_view ref_ob{ref_buf.data(), ref_buf.data() + ref_buf.size()};
		{
			auto ot{::fast_io::make_otranscoder(ref_ob, ::fast_io::transcoders::base64_encode{}, make_aes())};
			::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size()));
			ot.finish();
		}
		::std::vector<char> par_buf(ref_ob.size() + 256u);
		::fast_io::obuffer_view par_ob{par_buf.data(), par_buf.data() + par_buf.size()};
		{
			auto ot{::fast_io::make_otranscoder(::fast_io::mnp::parallel(par_ob), ::fast_io::transcoders::base64_encode{}, make_aes())};
			::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size()));
			ot.finish();
		}
		check(par_ob.size() == ref_ob.size() && ::std::memcmp(par_buf.data(), ref_buf.data(), ref_ob.size()) == 0,
			  "S1_rev_aes_then_b64");
	}

	// --- 2C. 3-Layer Mixed Stack (S2 + S1): utf_wire(u8->u16le) -> base64_encode -> aes_ctr -> obuffer_view ---
	{
		::std::vector<char> ref_buf(utf8_text.size() * 4u + 512u);
		::fast_io::obuffer_view ref_ob{ref_buf.data(), ref_buf.data() + ref_buf.size()};
		{
			auto ot{::fast_io::make_otranscoder(ref_ob, make_aes(), ::fast_io::transcoders::base64_encode{}, u8_to_u16{})};
			::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size()));
			ot.finish();
		}
		::std::size_t const ref_n{ref_ob.size()};

		::std::vector<char> par_buf(ref_n + 512u);
		::fast_io::obuffer_view par_ob{par_buf.data(), par_buf.data() + par_buf.size()};
		{
			auto ot{::fast_io::make_otranscoder(::fast_io::mnp::async(::fast_io::mnp::parallel(par_ob)), make_aes(), ::fast_io::transcoders::base64_encode{}, u8_to_u16{})};
			::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size())).get();
			ot.finish();
		}
		check(par_ob.size() == ref_n && ::std::memcmp(par_buf.data(), ref_buf.data(), ref_n) == 0,
			  "S2_3layer_u8_u16_b64_aes_encode");

		// 3-Layer Parallel Decode Roundtrip + Parallel BLAKE3 Verification via `io::transmit(itrans, otrans/blake3)`!
		::std::vector<char> roundtrip(utf8_text.size() + 256u);
		::fast_io::obuffer_view rt_ob{roundtrip.data(), roundtrip.data() + roundtrip.size()};
		::fast_io::ibuffer_view enc_ib{par_buf.data(), par_buf.data() + ref_n};
		auto it3{::fast_io::make_itranscoder(enc_ib, make_aes(), ::fast_io::transcoders::base64_decode{}, u16_to_u8{})};
		::fast_io::io::transmit(::fast_io::mnp::parallel(it3), rt_ob);
		check(rt_ob.size() == utf8_text.size() && ::std::memcmp(roundtrip.data(), utf8_text.data(), utf8_text.size()) == 0,
			  "S2_3layer_itranscoder_decode_roundtrip");

		// Parallel itranscoder -> parallel::absorbable_sink (`as_file(blake3_context)`)
		::fast_io::blake3_context b3_direct, b3_tx;
		::fast_io::io::print(::fast_io::mnp::parallel(::fast_io::mnp::as_file(b3_direct)),
							 ::fast_io::mnp::as_bytes(utf8_text.data(), utf8_text.size()));
		b3_direct.do_final();
		::fast_io::ibuffer_view enc_ib2{par_buf.data(), par_buf.data() + ref_n};
		auto it3_b{::fast_io::make_itranscoder(enc_ib2, make_aes(), ::fast_io::transcoders::base64_decode{}, u16_to_u8{})};
		::fast_io::io::transmit(::fast_io::mnp::async(::fast_io::mnp::parallel(it3_b)), ::fast_io::mnp::as_file(b3_tx)).get();
		b3_tx.do_final();
		::std::byte d1[32], d2[32];
		b3_direct.read_at(0u, d1, d1 + 32);
		b3_tx.read_at(0u, d2, d2 + 32);
		check(::std::memcmp(d1, d2, 32) == 0, "S2_3layer_itranscoder_to_blake3");
	}

	// --- 2D. EOL + GBK Encoding Stack: to_crlf(cond_utf8_gbk(mnp::parallel(obuf))) ---
	{
		::std::string gbk_src;
		for (unsigned i{}; i != 3000u; ++i)
		{
			gbk_src += "你好世界 fast_io 并行转码 ";
			gbk_src += ::std::to_string(i);
			gbk_src += "\n";
		}
		::std::vector<char> ref_b(gbk_src.size() * 2u + 128u);
		::fast_io::obuffer_view ref_ob{ref_b.data(), ref_b.data() + ref_b.size()};
		{
			auto enc{::fast_io::io::to_crlf(::fast_io::cond_utf8_gbk(ref_ob))};
			::fast_io::io::print(enc, ::fast_io::mnp::as_bytes(gbk_src.data(), gbk_src.size()));
			enc.finish();
		}
		::std::vector<char> par_b(ref_ob.size() + 128u);
		::fast_io::obuffer_view par_ob{par_b.data(), par_b.data() + par_b.size()};
		{
			auto enc{::fast_io::io::to_crlf(::fast_io::cond_utf8_gbk(::fast_io::mnp::parallel(par_ob)))};
			::fast_io::io::print(enc, ::fast_io::mnp::as_bytes(gbk_src.data(), gbk_src.size()));
			enc.finish();
		}
		check(par_ob.size() == ref_ob.size() && ::std::memcmp(par_b.data(), ref_b.data(), ref_ob.size()) == 0,
			  "S2_eol_gbk_stack");
	}
}

// ============================================================================
// 3. ALL 12 `fast_io::io` OPS x 4 QUADRANTS + SEMANTIC `mnp` NESTING MATRIX
// ============================================================================
void test_semantic_mnp_and_four_quadrants() FAST_IO_TEST_THROWS
{
	::fast_io::parallel::affinity_partitioner aff{};
	::std::string big(96000u, 'Z');
	for (::std::size_t i{}; i != big.size(); ++i)
	{
		big[i] = static_cast<char>('A' + (i % 26u));
	}

	// --- 3A. Semantic `mnp::pack` / `mnp::left`/`right`/`middle`/`internal`/`width` / `mnp::cond` with `mnp::parallel` & `mnp::async` ---
	auto expected_complex = [&]() FAST_IO_TEST_THROWS {
		::std::string s;
		::fast_io::ostring_ref_std os{&s};
		::fast_io::io::println(
			os,
			::fast_io::mnp::pack(
				"HDR[",
				::fast_io::mnp::left(::fast_io::mnp::hex0x(0xBEEFu), 10u, '_'), "|",
				::fast_io::mnp::right(42, 6u, '0'), "|",
				::fast_io::mnp::middle("OK", 6u, '*'), "|",
				::fast_io::mnp::internal(-7, 5u, '0'), "|",
				::fast_io::mnp::width(::fast_io::mnp::scalar_placement::left, "RT", 4u, '.'), "|",
				::fast_io::mnp::cond(true, ::fast_io::mnp::pack("T:", 99), "F"), "]"),
			" ",
			::fast_io::mnp::strvw(big));
		return s;
	}();

	// (i) Coalesced parallel print with nested pack/width/cond + big bytes
	{
		::std::string out_s;
		::fast_io::ostring_ref_std os{&out_s};
		::fast_io::io::println(
			::fast_io::mnp::parallel(os),
			::fast_io::mnp::pack(
				"HDR[",
				::fast_io::mnp::left(::fast_io::mnp::hex0x(0xBEEFu), 10u, '_'), "|",
				::fast_io::mnp::right(42, 6u, '0'), "|",
				::fast_io::mnp::middle("OK", 6u, '*'), "|",
				::fast_io::mnp::internal(-7, 5u, '0'), "|",
				::fast_io::mnp::width(::fast_io::mnp::scalar_placement::left, "RT", 4u, '.'), "|",
				::fast_io::mnp::cond(true, ::fast_io::mnp::pack("T:", 99), "F"), "]"),
			" ",
			::fast_io::mnp::as_bytes(big.data(), big.size()));
		check(out_s == expected_complex, "semantic_pack_width_cond_parallel");
	}
	// (ii) Parallel intent nested INSIDE `mnp::pack` & `mnp::left` & `mnp::cond`!
	{
		::std::string out_s;
		::fast_io::ostring_ref_std os{&out_s};
		::fast_io::io::println(
			os,
			::fast_io::mnp::pack(
				"HDR[",
				::fast_io::mnp::left(::fast_io::mnp::parallel(::fast_io::mnp::hex0x(0xBEEFu)), 10u, '_'), "|",
				::fast_io::mnp::right(42, 6u, '0'), "|",
				::fast_io::mnp::middle("OK", 6u, '*'), "|",
				::fast_io::mnp::internal(-7, 5u, '0'), "|",
				::fast_io::mnp::width(::fast_io::mnp::scalar_placement::left, "RT", 4u, '.'), "|",
				::fast_io::mnp::cond(true, ::fast_io::mnp::pack("T:", ::fast_io::mnp::parallel(99)), "F"), "]",
				" ",
				::fast_io::mnp::parallel(::fast_io::mnp::as_bytes(big.data(), big.size()))));
		check(out_s == expected_complex, "parallel_nested_inside_pack_width_cond");
	}
	// (iii) Quadrant (1, 1) Async x Parallel with `mnp::pack` / `mnp::left` / `mnp::cond`!
	{
		::std::string out_s;
		::fast_io::ostring_ref_std os{&out_s};
		::fast_io::io::println(
			::fast_io::mnp::async(::fast_io::mnp::parallel(os)),
			::fast_io::mnp::pack(
				"HDR[",
				::fast_io::mnp::left(::fast_io::mnp::hex0x(0xBEEFu), 10u, '_'), "|",
				::fast_io::mnp::right(42, 6u, '0'), "|",
				::fast_io::mnp::middle("OK", 6u, '*'), "|",
				::fast_io::mnp::internal(-7, 5u, '0'), "|",
				::fast_io::mnp::width(::fast_io::mnp::scalar_placement::left, "RT", 4u, '.'), "|",
				::fast_io::mnp::cond(true, ::fast_io::mnp::pack("T:", 99), "F"), "]"),
			" ",
			::fast_io::mnp::as_bytes(big.data(), big.size()))
			.get();
		check(out_s == expected_complex, "async_parallel_pack_width_cond");
	}

	// --- 3B. `mnp::parallel_records` emitting packed+width+cond records into `obuffer_view` (Sync+Par & Async+Par) ---
	{
		constexpr ::std::size_t n_rec{8000u};
		::std::vector<char> ref_buf(n_rec * 64u);
		::fast_io::obuffer_view ref_ob{ref_buf.data(), ref_buf.data() + ref_buf.size()};
		for (::std::size_t i{}; i != n_rec; ++i)
		{
			::fast_io::io::print(
				ref_ob,
				::fast_io::mnp::pack(
					::fast_io::mnp::left(i, 6u), "|",
					::fast_io::mnp::right(::fast_io::mnp::hex0x(i * 13u), 8u, '0'), "|",
					::fast_io::mnp::cond((i & 1u) == 0u, "E", "O"), "\n"));
		}

		::std::vector<char> par_buf(n_rec * 64u);
		::fast_io::obuffer_view par_ob{par_buf.data(), par_buf.data() + par_buf.size()};
		::fast_io::io::print(
			::fast_io::mnp::async(::fast_io::mnp::parallel_affinity(aff, par_ob)),
			::fast_io::mnp::parallel_records(n_rec, 64u, [](::fast_io::obuffer_view &v, ::std::size_t i) noexcept {
				::fast_io::io::print(
					v,
					::fast_io::mnp::pack(
						::fast_io::mnp::left(i, 6u), "|",
						::fast_io::mnp::right(::fast_io::mnp::hex0x(i * 13u), 8u, '0'), "|",
						::fast_io::mnp::cond((i & 1u) == 0u, "E", "O"), "\n"));
			}))
			.get();
		check(par_ob.size() == ref_ob.size() && ::std::memcmp(par_buf.data(), ref_buf.data(), ref_ob.size()) == 0,
			  "async_parallel_affinity_records_pack_width_cond");
	}

	// --- 3C. All Region `r*` Ops in Quadrant (1, 1): `rfill`, `rwrite_all`, `rrtransmit_all`, `rread_some`, `rprint`, `rprintln`, `rscan` ---
	{
		constexpr ::std::size_t N{262144u};
		::fast_io::cache_aligned_numa_buffer a(N), b(N);
		(void)::fast_io::operations::rfill(::fast_io::mnp::async(::fast_io::mnp::parallel_streaming(a)), ::fast_io::mnp::beg(0u), N, ::std::byte{0x5Au}).get();
		check(a.data()[0] == ::std::byte{0x5Au} && a.data()[N - 1u] == ::std::byte{0x5Au}, "Q11_rfill");

		::fast_io::operations::rwrite_all(::fast_io::mnp::async(::fast_io::mnp::parallel(a)), ::fast_io::mnp::beg(128u), big.data(), big.size()).get();
		(void)::fast_io::io::rrtransmit_all(a, ::fast_io::mnp::beg(128u), ::fast_io::mnp::async(::fast_io::mnp::parallel_streaming(b)), ::fast_io::mnp::beg(128u), big.size()).get();
		::std::string readback(big.size(), '\0');
		auto got{::fast_io::operations::rread_some(::fast_io::mnp::async(::fast_io::mnp::parallel(b)), ::fast_io::mnp::beg(128u), readback.data(), readback.size()).get()};
		check(got == big.size() && readback == big, "Q11_rwrite_rrtransmit_rread");

		::fast_io::cache_aligned_numa_buffer txt(4096u);
		auto off1{::fast_io::io::rprint(::fast_io::mnp::async(::fast_io::mnp::parallel(txt)), ::fast_io::mnp::beg(0u),
										::fast_io::mnp::pack("K=", ::fast_io::mnp::right(77, 4u, '0')))
					  .get()};
		auto off2{::fast_io::io::rprintln(::fast_io::mnp::async(::fast_io::mnp::parallel(txt)), ::fast_io::mnp::beg(off1), " OK").get()};
		check(::std::string_view(reinterpret_cast<char const *>(txt.data()), off2) == "K=0077 OK\n", "Q11_rprint_rprintln");

		// `rscan` Q(1,1) with `parallel_lines` + `scan` Q(0,1) with `scan_pack` & `scan_cond`
		::std::atomic<::std::size_t> line_cnt{0u};
		(void)::fast_io::io::rscan(
			::fast_io::mnp::async(::fast_io::mnp::parallel(::fast_io::byte_iregion_view{txt.data(), off2})),
			::fast_io::mnp::beg(0u),
			::fast_io::mnp::parallel_lines([&](::fast_io::byte_iregion_view v, ::std::size_t) noexcept {
				for (::std::size_t i{}; i != v.size(); ++i)
				{
					if (v.data()[i] == ::std::byte{'\n'})
					{
						line_cnt.fetch_add(1u, ::std::memory_order_relaxed);
					}
				}
			}))
			.get();
		check(line_cnt.load() == 1u, "Q11_rscan_parallel_lines");

		char const scan_src[]{"100 200 300"};
		::fast_io::ibuffer_view scan_ib{scan_src, scan_src + sizeof(scan_src) - 1u};
		int x{}, y{}, z{};
		::fast_io::io::scan(::fast_io::mnp::parallel(scan_ib),
							::fast_io::mnp::scan_pack(x, y, ::fast_io::mnp::scan_cond(true, z, ::fast_io::io_null)));
		check(x == 100 && y == 200 && z == 300, "scan_parallel_scan_pack_cond");
	}
}

// ============================================================================
// 4. EXTENDED I/O OBJECTS (DISK posix_file / native_file_loader / duplex iot /
//    parallel_pipeline / parallel_scatter / parallel_chunks / rtranscode+ptranscode /
//    blake3_xof / aes_ctr_stream / sha256 / concat / to / parse_by_scan)
// ============================================================================
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#endif
void test_extended_objects_and_pipelines() FAST_IO_TEST_THROWS
{
	::std::string payload(131072u, '\0');
	for (::std::size_t i{}; i != payload.size(); ++i)
	{
		payload[i] = static_cast<char>('a' + (i % 26u));
	}

	::std::byte key[16]{};
	::std::byte nonce[16]{};
	for (unsigned i{}; i != 16u; ++i)
	{
		key[i] = static_cast<::std::byte>(0x41u + i * 3u);
		nonce[i] = static_cast<::std::byte>(0x10u + i * 5u);
	}

	// --- 4A. `make_iotranscoder` duplex runtime with `mnp::parallel` & `mnp::async(mnp::parallel(...))` ---
	{
		::std::vector<char> wire(payload.size() * 2u + 128u);
		::fast_io::ibuffer_view dummy_in{payload.data(), payload.data()};
		::fast_io::obuffer_view enc_out{wire.data(), wire.data() + wire.size()};
		duplex_mem dm{dummy_in, enc_out};
		auto iot{::fast_io::make_iotranscoder(::fast_io::mnp::async(::fast_io::mnp::parallel(dm)),
											  ::fast_io::transcoders::base64_decode{},
											  ::fast_io::transcoders::base64_encode{})};
		::fast_io::io::print(iot, ::fast_io::mnp::as_bytes(payload.data(), payload.size())).get();
		iot.output.finish();
		::std::size_t const wire_len{dm.out.size()};
		check(wire_len > payload.size(), "iotranscoder_encode_len");

		::std::vector<char> dec(payload.size() + 128u);
		::fast_io::ibuffer_view dec_in{wire.data(), wire.data() + wire_len};
		::fast_io::obuffer_view dummy_out{dec.data(), dec.data()};
		duplex_mem dm2{dec_in, dummy_out};
		auto iot2{::fast_io::make_iotranscoder(dm2,
											   ::fast_io::transcoders::base64_decode{},
											   ::fast_io::transcoders::base64_encode{})};
		::fast_io::obuffer_view dec_ob{dec.data(), dec.data() + dec.size()};
		::fast_io::io::transmit(::fast_io::mnp::parallel(iot2), dec_ob);
		check(dec_ob.size() == payload.size() && ::std::memcmp(dec.data(), payload.data(), payload.size()) == 0,
			  "iotranscoder_duplex_roundtrip");
	}

	// --- 4B. `::fast_io::operations::rtranscode` across Q(0,0), Q(0,1), Q(1,1) + `mnp::parallel_transcode` ---
	{
		::fast_io::cache_aligned_numa_buffer dst_00(payload.size() * 4u),
			dst_01(payload.size() * 4u), dst_11(payload.size() * 4u);
		::fast_io::byte_iregion_view const pay_in{
			reinterpret_cast<::std::byte const *>(payload.data()), payload.size()};
		::fast_io::transcoders::utf_wire<char, char16_t,
										 ::fast_io::encoding_scheme::utf,
										 ::fast_io::encoding_scheme::utf_le>
			u8_to_u16le{};
		auto r00{::fast_io::operations::rtranscode(pay_in, ::fast_io::mnp::beg(0u), pay_in.size(), dst_00, ::fast_io::mnp::beg(0u), u8_to_u16le)};
		auto r01{::fast_io::operations::rtranscode(pay_in, ::fast_io::mnp::beg(0u), pay_in.size(), ::fast_io::mnp::parallel(dst_01), ::fast_io::mnp::beg(0u), u8_to_u16le)};
		auto r11{::fast_io::operations::rtranscode(
					 pay_in, ::fast_io::mnp::beg(0u), pay_in.size(),
					 ::fast_io::mnp::async(::fast_io::mnp::parallel(dst_11)), ::fast_io::mnp::beg(0u), u8_to_u16le)
					 .get()};
		auto const n00{r00.out_written};
		check(n00 == r01.out_written && n00 == r11.out_written &&
				  ::std::memcmp(dst_00.data(), dst_01.data(), n00) == 0 &&
				  ::std::memcmp(dst_00.data(), dst_11.data(), n00) == 0,
			  "rtranscode_quadrants");

		::std::vector<char> pt_out(payload.size() * 2u + 64u);
		::fast_io::obuffer_view pt_ob{pt_out.data(), pt_out.data() + pt_out.size()};
		::fast_io::io::print(pt_ob, ::fast_io::mnp::parallel_transcode(::fast_io::transcoders::base64_encode{},
																	   ::fast_io::mnp::as_bytes(payload.data(), payload.size())));
		::std::vector<char> ref_b64(payload.size() * 2u + 64u);
		::fast_io::obuffer_view ref_b64_ob{ref_b64.data(), ref_b64.data() + ref_b64.size()};
		{
			auto ot{::fast_io::make_otranscoder(ref_b64_ob, ::fast_io::transcoders::base64_encode{})};
			::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(payload.data(), payload.size()));
			ot.finish();
		}
		check(pt_ob.size() == ref_b64_ob.size() && ::std::memcmp(pt_out.data(), ref_b64.data(), ref_b64_ob.size()) == 0,
			  "mnp_parallel_transcode");
	}

	// --- 4C. `mnp::parallel_pipeline` (3-stage print + stream scan) + `mnp::parallel_scatter` + `mnp::parallel_chunks` ---
	{
		::std::vector<::std::uint64_t> items(2000u);
		for (::std::size_t i{}; i != items.size(); ++i)
		{
			items[i] = i + 1u;
		}
		::std::size_t idx{0u};
		::std::uint64_t pipe_sum{0u};
		char dummy_sink_buf[16]{};
		::fast_io::obuffer_view dummy_out{dummy_sink_buf, dummy_sink_buf + sizeof(dummy_sink_buf)};
		::fast_io::io::print(
			::fast_io::mnp::parallel(dummy_out),
			::fast_io::mnp::parallel_pipeline(
				8u,
				[&](::std::size_t) noexcept -> ::std::optional<::std::uint64_t> {
					if (idx >= items.size())
					{
						return ::std::nullopt;
					}
					return items[idx++];
				},
				[](::std::size_t, ::std::uint64_t v) noexcept -> ::std::uint64_t { return v * 3u; },
				[&](auto &, ::std::size_t, ::std::uint64_t v) noexcept { pipe_sum += v; }));
		check(pipe_sum == 3u * (2000u * 2001u / 2u), "mnp_parallel_pipeline_3stage");

		::std::string lines_txt;
		for (unsigned i{}; i != 500u; ++i)
		{
			lines_txt += "line\n";
		}
		::fast_io::ibuffer_view lines_ib{lines_txt.data(), lines_txt.data() + lines_txt.size()};
		::std::size_t scanned_lines{0u};
		::fast_io::io::scan(
			::fast_io::mnp::parallel(lines_ib),
			::fast_io::mnp::parallel_scan_pipeline(
				8u, 512u,
				[](::fast_io::byte_iregion_view v, ::std::size_t) noexcept -> ::std::size_t {
					::std::size_t c{};
					for (::std::size_t i{}; i != v.size(); ++i)
					{
						if (v.data()[i] == ::std::byte{'\n'})
						{
							++c;
						}
					}
					return c;
				},
				[&](::std::size_t, ::std::size_t c) noexcept { scanned_lines += c; }));
		check(scanned_lines == 500u, "mnp_parallel_scan_pipeline");

		::fast_io::cache_aligned_numa_buffer sc_dst(payload.size());
		::std::vector<::fast_io::mnp::region_copy_spec> regs;
		constexpr ::std::size_t seg{16384u};
		for (::std::size_t off{}; off < payload.size(); off += seg)
		{
			regs.push_back({reinterpret_cast<::std::byte const *>(payload.data() + off), off, seg});
		}
		(void)::fast_io::io::rprint(::fast_io::mnp::parallel(sc_dst), ::fast_io::mnp::beg(0u), ::fast_io::mnp::parallel_scatter(regs.data(), regs.size()));
		check(::std::memcmp(sc_dst.data(), payload.data(), payload.size()) == 0, "mnp_parallel_scatter");

		::std::atomic<::std::size_t> chunk_bytes{0u};
		(void)::fast_io::io::rscan(
			::fast_io::byte_iregion_view{sc_dst.data(), sc_dst.size()}, ::fast_io::mnp::beg(0u),
			::fast_io::mnp::parallel_chunks(16384u, [&](::fast_io::byte_iregion_view v, ::std::size_t, ::std::size_t) noexcept {
				chunk_bytes.fetch_add(v.size(), ::std::memory_order_relaxed);
			}));
		check(chunk_bytes.load() == payload.size(), "mnp_parallel_chunks");
	}

	// --- 4D. `blake3_xof` + `aes_ctr_stream` + `as_file(sha256_context)` + `concat`/`to`/`parse_by_scan` ---
	{
		::fast_io::blake3_context b3;
		::fast_io::io::print(::fast_io::mnp::parallel(::fast_io::mnp::as_file(b3)),
							 ::fast_io::mnp::as_bytes(payload.data(), payload.size()));
		b3.do_final();
		::fast_io::cache_aligned_numa_buffer xof_buf(65536u), aes_buf(65536u);
		(void)::fast_io::io::rrtransmit(::fast_io::mnp::parallel(::fast_io::mnp::blake3_xof(b3, 65536u)), ::fast_io::mnp::beg(0u), xof_buf, ::fast_io::mnp::beg(0u));
		::fast_io::aes_ctx<16> aes_c{key};
		(void)::fast_io::io::rrtransmit(::fast_io::mnp::parallel(::fast_io::mnp::aes_ctr_stream(aes_c, nonce, 65536u)), ::fast_io::mnp::beg(0u), aes_buf, ::fast_io::mnp::beg(0u));
		::std::byte xof_ref[65536];
		b3.read_at(0u, xof_ref, xof_ref + 65536u);
		check(::std::memcmp(xof_buf.data(), xof_ref, 65536u) == 0, "blake3_xof_parallel_transmit");

		::fast_io::sha256_context sha_s, sha_p;
		::fast_io::io::print(::fast_io::mnp::as_file(sha_s), ::fast_io::mnp::as_bytes(aes_buf.data(), aes_buf.size()));
		::fast_io::io::print(::fast_io::mnp::parallel(::fast_io::mnp::as_file(sha_p)),
							 ::fast_io::mnp::as_bytes(aes_buf.data(), aes_buf.size()));
		sha_s.do_final();
		sha_p.do_final();
		check(::fast_io::concat_std(::fast_io::mnp::hash_digest(sha_s)) ==
				  ::fast_io::concat_std(::fast_io::mnp::hash_digest(sha_p)),
			  "sha256_parallel_eq");

		auto s_cat{::fast_io::concat_std(
			::fast_io::mnp::pack("V=", ::fast_io::mnp::right(42, 4u, '0'), ":", ::fast_io::mnp::cond(true, "YES", "NO")))};
		check(s_cat == "V=0042:YES", "concat_pack_width_cond");
		auto parsed_val{::fast_io::to<int>("42")};
		check(parsed_val == 42, "fast_io_to_int");
		int p1{}, p2{};
		char const psrc[]{"77 88"};
		auto pr{::fast_io::io::parse_by_scan(psrc, psrc + 5u, ::fast_io::mnp::scan_pack(p1, ::fast_io::mnp::scan_cond(true, p2)))};
		check(pr.code == ::fast_io::parse_code::ok && p1 == 77 && p2 == 88, "parse_by_scan_pack_cond");
	}

	// --- 4E. Disk `posix_file` + `obuf_file` + `native_file_loader` with Transcoder + `mnp::async(mnp::parallel(...))` ---
#if defined(__linux__) || defined(__unix__) || defined(__APPLE__)
	{
		constexpr char tmp_path[]{"fast_io_ocm_disk_tmp.dat"};
		struct cleanup_guard
		{
			char const *p;
			~cleanup_guard() noexcept
			{
				::unlink(p);
			}
		} guard{tmp_path};
		{
			::fast_io::posix_file pf{tmp_path, ::fast_io::open_mode::out | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc};
			auto ot{::fast_io::make_otranscoder(::fast_io::mnp::async(::fast_io::mnp::parallel(pf)),
												::fast_io::transcoders::base64_encode{})};
			::fast_io::io::print(ot, ::fast_io::mnp::as_bytes(payload.data(), payload.size())).get();
			ot.finish();
		}
		::fast_io::native_file_loader loader{tmp_path};
		::std::vector<char> decoded(payload.size() + 64u);
		::fast_io::obuffer_view dec_ob{decoded.data(), decoded.data() + decoded.size()};
		::fast_io::ibuffer_view load_ib{loader.data(), loader.data() + loader.size()};
		auto it{::fast_io::make_itranscoder(load_ib, ::fast_io::transcoders::base64_decode{})};
		::fast_io::io::transmit(::fast_io::mnp::async(::fast_io::mnp::parallel(it)), dec_ob).get();
		check(dec_ob.size() == payload.size() && ::std::memcmp(decoded.data(), payload.data(), payload.size()) == 0,
			  "disk_posix_file_loader_transcoder_async_parallel");
	}
#endif

	// --- 4F. Mid-Call Pluggable Backend Switching (`mnp::parallel_enter` / `parallel_on`) + Multi-ISA `simd_vqsort`/`simd_timsort` ---
	{
		::std::vector<char> enter_buf(payload.size() * 2u + 128u);
		::fast_io::obuffer_view enter_ob{enter_buf.data(), enter_buf.data() + enter_buf.size()};
		::fast_io::io::print(
			enter_ob,
			::fast_io::mnp::parallel_enter(::fast_io::parallel::fast_io_parallel),
			::fast_io::mnp::as_bytes(payload.data(), payload.size()),
			"::",
			::fast_io::mnp::parallel_enter(::fast_io::parallel::serial_parallel),
			::fast_io::mnp::as_bytes(payload.data(), payload.size()));
		check(enter_ob.size() == payload.size() * 2u + 2u, "mnp_parallel_enter_switch_size");
		check(::std::memcmp(enter_buf.data(), payload.data(), payload.size()) == 0 &&
				  ::std::memcmp(enter_buf.data() + payload.size() + 2u, payload.data(), payload.size()) == 0,
			  "mnp_parallel_enter_switch_eq");

		::std::vector<::std::uint64_t> v_rnd(65536u), v_mostly(65536u);
		for (::std::size_t i{}; i != 65536u; ++i)
		{
			v_rnd[i] = (i * 6364136223846793005ULL + 1442695040888963407ULL);
			v_mostly[i] = (i * 5u) ^ ((i % 64u == 0u) ? 255u : 0u);
		}
		auto ref_rnd{v_rnd};
		auto ref_mostly{v_mostly};
		::std::sort(ref_rnd.begin(), ref_rnd.end());
		::std::sort(ref_mostly.begin(), ref_mostly.end());
		::fast_io::parallel::parallel_sort(v_rnd);
		::fast_io::parallel::parallel_sort(v_mostly);
		check(v_rnd == ref_rnd, "parallel_sort_vqsort_u64");
		check(v_mostly == ref_mostly, "parallel_sort_timsort_u64");
	}
}

} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		test_transcoder_stack_matrix();
		test_semantic_mnp_and_four_quadrants();
		test_extended_objects_and_pipelines();
	}
	catch throws(::std::error)
	{
		return 99;
	}
#else
	test_transcoder_stack_matrix();
	test_semantic_mnp_and_four_quadrants();
	test_extended_objects_and_pipelines();
#endif
	return 0;
}
