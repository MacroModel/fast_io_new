#pragma once

#include "isa_kernels.h"
#include "simd_sort.h"

#ifndef FAST_IO_PARALLEL_NOINLINE
#if __has_cpp_attribute(__gnu__::__noinline__)
#define FAST_IO_PARALLEL_NOINLINE [[__gnu__::__noinline__]]
#elif __has_cpp_attribute(msvc::noinline)
#define FAST_IO_PARALLEL_NOINLINE [[msvc::noinline]]
#else
#define FAST_IO_PARALLEL_NOINLINE
#endif
#endif

/*
 * ============================================================================
 * PARALLEL EXECUTION ALGORITHMS, SEMANTIC `mnp::parallel_*` TOPOLOGIES, & UNIFIED `fast_io::io` DISPATCH
 * ============================================================================
 *
 * Architecture:
 *   1. `namespace fast_io::parallel` (non-inline): Thread pools (`work_stealing_pool`, `global_scheduler()`),
 *      tasks (`task_group`, `feeder`, `affinity_partitioner`), and pure CPU algorithms (`parallel_for`,
 *      `parallel_sort`, `parallel_reduce`, `parallel_merge`, `parallel_pipeline`, `parallel_prefix_sum`, ...).
 *   2. `namespace fast_io::manipulators` (`mnp`): Semantic execution-policy & topology manipulators
 *      (`mnp::parallel`, `mnp::parallel_static`, `mnp::parallel_affinity`, `mnp::parallel_numa`,
 *      `mnp::parallel_streaming`, `mnp::parallel_grained`, `mnp::parallel_pipeline`, `mnp::parallel_records`,
 *      `mnp::parallel_range`, `mnp::parallel_scatter`, `mnp::parallel_fill`, `mnp::parallel_lines`,
 *      `mnp::parallel_lines_ordered`, `mnp::parallel_chunks`, `mnp::parallel_feeder_print`, `mnp::parallel_transcode`).
 *   3. `inline namespace io` (`fast_io::io`): Inspects `mnp::parallel*` type intent on stream & random-access
 *      I/O operations (`print`, `println`, `scan`, `transmit`, `print_at`, `scan_at`, `fill_at`, `write_at`,
 *      `read_at`, `transmit_at`) and dispatches across workers with hardware-aware PMD/NT/SIMD kernels!
 */

namespace fast_io
{

/** @brief Copy descriptor for multi-section parallel linker / archive emission (`mold` `copy_chunks` model). */
struct random_copy_spec
{
	::std::byte const *src{};
	::std::size_t dst_offset{};
	::std::size_t len{};
};

namespace details::parallel_io_impl
{

/** @brief Advances `pos` in `[first, last)` to the next UTF-8/UTF-16 code-point boundary (at most 3 steps). */
template <::fast_io::encoding_scheme Scheme, ::std::integral Char>
[[nodiscard]] inline constexpr ::std::size_t align_to_codepoint_boundary(
	Char const *base, ::std::size_t total, ::std::size_t pos) noexcept
{
	if (pos == 0u || pos >= total)
	{
		return pos < total ? pos : total;
	}
	if constexpr (sizeof(Char) == 1u &&
				  (Scheme == ::fast_io::encoding_scheme::utf ||
				   Scheme == ::fast_io::encoding_scheme::utf_ebcdic ||
				   Scheme == ::fast_io::encoding_scheme::execution_charset))
	{
		// UTF-8 continuation bytes match `10xxxxxx` (`(b & 0xC0) == 0x80`).
		for (unsigned step{}; step != 4u && pos < total; ++step)
		{
			unsigned char const b{static_cast<unsigned char>(base[pos])};
			if ((b & 0xC0u) != 0x80u)
			{
				break;
			}
			++pos;
		}
		return pos;
	}
	else if constexpr (sizeof(Char) == 2u)
	{
		// UTF-16 low surrogate in `0xDC00..0xDFFF` (LE or native).
		::std::uint_least16_t u{static_cast<::std::uint_least16_t>(base[pos])};
		if constexpr (Scheme == ::fast_io::encoding_scheme::utf_be && ::std::endian::native == ::std::endian::little)
		{
			u = static_cast<::std::uint_least16_t>((u >> 8u) | (u << 8u));
		}
		else if constexpr (Scheme == ::fast_io::encoding_scheme::utf_le && ::std::endian::native == ::std::endian::big)
		{
			u = static_cast<::std::uint_least16_t>((u >> 8u) | (u << 8u));
		}
		if (u >= 0xDC00u && u <= 0xDFFFu && pos < total)
		{
			++pos;
		}
		return pos;
	}
	else
	{
		return pos;
	}
}

/** @brief Worst-case destination character expansion factor per source unit across UTF schemes. */
template <::std::integral SrcChar, ::std::integral DstChar>
[[nodiscard]] inline constexpr ::std::size_t max_transcode_dst_chars(::std::size_t src_chars) noexcept
{
	if constexpr (sizeof(SrcChar) == 1u && sizeof(DstChar) == 1u)
	{
		return src_chars * 4u + 16u;
	}
	else if constexpr (sizeof(SrcChar) == 1u && sizeof(DstChar) >= 2u)
	{
		return src_chars + 16u;
	}
	else if constexpr (sizeof(SrcChar) == 2u && sizeof(DstChar) == 1u)
	{
		return src_chars * 3u + 16u;
	}
	else if constexpr (sizeof(SrcChar) >= 4u && sizeof(DstChar) == 1u)
	{
		return src_chars * 4u + 16u;
	}
	else if constexpr (sizeof(SrcChar) >= 4u && sizeof(DstChar) == 2u)
	{
		return src_chars * 2u + 16u;
	}
	else
	{
		return src_chars * 2u + 16u;
	}
}

/** @brief Monotone delimiter snap: returns `1 + index of first delim >= pos` (or `total` if none). */
[[nodiscard]] inline ::std::size_t snap_after_delim(
	::std::byte const *base, ::std::size_t total, ::std::size_t pos, ::std::byte delim) noexcept
{
	if (pos == 0u || pos >= total)
	{
		return pos < total ? pos : total;
	}
	void const *found{__builtin_memchr(base + pos, static_cast<int>(static_cast<unsigned char>(delim)), total - pos)};
	return (found != nullptr) ? (static_cast<::std::size_t>(static_cast<::std::byte const *>(found) - base) + 1u) : total;
}

/**
 * @brief RFC-3629 strict UTF-8 validator & exact UTF-16 code-unit counter using Keiser-Lemire branchless AVX2 DFA!
 * @details Validates 32 arbitrary mixed UTF-8 bytes (ASCII/2B/3B/4B) & counts exact UTF-16 code units in ~10 cycles
 *          with ZERO branches, enabling zero-scratch 2-pass direct parallel transcoding with zero slab writes!
 */
[[nodiscard]] inline bool validate_utf8_and_count_u16(
	unsigned char const *p, unsigned char const *const last, ::std::size_t &u16_units_out) noexcept
{
	::std::size_t u16_cnt{};
#if defined(FAST_IO_HAS_X86_NT_STREAM) && defined(__AVX2__)
	if (static_cast<::std::size_t>(last - p) >= 36u)
	{
		// Keiser-Lemire 3-table UTF-8 validation LUTs (100% RFC-3629 exact):
		// TOO_SHORT=0x01, TOO_LONG=0x02, OVERLONG_3=0x04, TOO_LARGE=0x08,
		// SURROGATE=0x10, OVERLONG_2=0x20, TOO_LARGE_1000|OVERLONG_4=0x40, TWO_CONTS=0x80
		__m256i const b1_hi_lut{_mm256_setr_epi8(
			0x02, 0x02, 0x02, 0x02, 0x02, 0x02, 0x02, 0x02,
			static_cast<char>(0x80), static_cast<char>(0x80), static_cast<char>(0x80), static_cast<char>(0x80),
			0x21, 0x01, 0x15, 0x49,
			0x02, 0x02, 0x02, 0x02, 0x02, 0x02, 0x02, 0x02,
			static_cast<char>(0x80), static_cast<char>(0x80), static_cast<char>(0x80), static_cast<char>(0x80),
			0x21, 0x01, 0x15, 0x49)};
		__m256i const b1_lo_lut{_mm256_setr_epi8(
			static_cast<char>(0xE7), static_cast<char>(0xA3), static_cast<char>(0x83), static_cast<char>(0x83),
			static_cast<char>(0x8B), static_cast<char>(0xCB), static_cast<char>(0xCB), static_cast<char>(0xCB),
			static_cast<char>(0xCB), static_cast<char>(0xCB), static_cast<char>(0xCB), static_cast<char>(0xCB),
			static_cast<char>(0xCB), static_cast<char>(0xDB), static_cast<char>(0xCB), static_cast<char>(0xCB),
			static_cast<char>(0xE7), static_cast<char>(0xA3), static_cast<char>(0x83), static_cast<char>(0x83),
			static_cast<char>(0x8B), static_cast<char>(0xCB), static_cast<char>(0xCB), static_cast<char>(0xCB),
			static_cast<char>(0xCB), static_cast<char>(0xCB), static_cast<char>(0xCB), static_cast<char>(0xCB),
			static_cast<char>(0xCB), static_cast<char>(0xDB), static_cast<char>(0xCB), static_cast<char>(0xCB))};
		__m256i const b2_hi_lut{_mm256_setr_epi8(
			0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
			static_cast<char>(0xE6), static_cast<char>(0xAE), static_cast<char>(0xBA), static_cast<char>(0xBA),
			0x01, 0x01, 0x01, 0x01,
			0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
			static_cast<char>(0xE6), static_cast<char>(0xAE), static_cast<char>(0xBA), static_cast<char>(0xBA),
			0x01, 0x01, 0x01, 0x01)};
		__m256i const mask_0f{_mm256_set1_epi8(0x0F)};
		__m256i const c_df{_mm256_set1_epi8(static_cast<char>(0xDF))};
		__m256i const c_ef{_mm256_set1_epi8(static_cast<char>(0xEF))};
		__m256i const c_80{_mm256_set1_epi8(static_cast<char>(0x80))};
		__m256i const c_neg64{_mm256_set1_epi8(static_cast<char>(0xC0))}; // -64 signed: signed v < -64 iff 0x80..0xBF
		__m256i const c_6f{_mm256_set1_epi8(0x6F)};                       // (v ^ 0x80) > 0x6F signed iff 0xF0..0xFF
		__m256i const zero{_mm256_setzero_si256()};

		__m256i prev{zero};
		__m256i err_acc{zero};
		// Stop with >= 4 bytes remaining so we can rewind back to a clean code-point boundary for exact scalar tail.
		unsigned char const *const vec_limit{last - 4u};
		while (static_cast<::std::size_t>(vec_limit - p) >= 32u)
		{
			__m256i const cur{_mm256_loadu_si256(reinterpret_cast<__m256i const *>(p))};
			if (_mm256_movemask_epi8(cur) == 0 && _mm256_movemask_epi8(prev) == 0)
			{
				p += 32u;
				u16_cnt += 32u;
				prev = cur;
				continue;
			}
			// Cross-lane prev1, prev2, prev3 via permute2x128 + alignr
			__m256i const prev_hi_cur_lo{_mm256_permute2x128_si256(prev, cur, 0x21)};
			__m256i const prev1{_mm256_alignr_epi8(cur, prev_hi_cur_lo, 15)};
			__m256i const prev2{_mm256_alignr_epi8(cur, prev_hi_cur_lo, 14)};
			__m256i const prev3{_mm256_alignr_epi8(cur, prev_hi_cur_lo, 13)};

			__m256i const b1_hi{_mm256_shuffle_epi8(b1_hi_lut, _mm256_and_si256(_mm256_srli_epi16(prev1, 4), mask_0f))};
			__m256i const b1_lo{_mm256_shuffle_epi8(b1_lo_lut, _mm256_and_si256(prev1, mask_0f))};
			__m256i const b2_hi{_mm256_shuffle_epi8(b2_hi_lut, _mm256_and_si256(_mm256_srli_epi16(cur, 4), mask_0f))};
			__m256i const sc{_mm256_and_si256(_mm256_and_si256(b1_hi, b1_lo), b2_hi)};

			__m256i const is_3rd{_mm256_subs_epu8(prev2, c_df)};
			__m256i const is_4th{_mm256_subs_epu8(prev3, c_ef)};
			__m256i const must23{_mm256_cmpgt_epi8(_mm256_or_si256(is_3rd, is_4th), zero)};
			__m256i const must23_80{_mm256_and_si256(must23, c_80)};
			err_acc = _mm256_or_si256(err_acc, _mm256_xor_si256(sc, must23_80));

			// Exact UTF-16 unit delta for these 32 bytes: 32 - #(continuation bytes) + #(4-byte leads)
			unsigned const cont_mask{static_cast<unsigned>(_mm256_movemask_epi8(_mm256_cmpgt_epi8(c_neg64, cur)))};
			unsigned const four_mask{static_cast<unsigned>(_mm256_movemask_epi8(_mm256_cmpgt_epi8(_mm256_xor_si256(cur, c_80), c_6f)))};
			u16_cnt += 32u - static_cast<::std::size_t>(__builtin_popcount(cont_mask)) +
					   static_cast<::std::size_t>(__builtin_popcount(four_mask));
			prev = cur;
			p += 32u;
		}
		if (!_mm256_testz_si256(err_acc, err_acc)) [[unlikely]]
		{
			return false;
		}
		// Rewind up to 3 bytes if the last 32-byte chunk ended mid-scalar so the scalar tail validates cleanly!
		if (p > last - 4u || (p != last && (p[-1] & 0x80u) != 0u))
		{
			// Find last non-continuation byte within the last 3 bytes of the processed block
			unsigned rew{};
			while (rew < 3u && (p[-1] & 0xC0u) == 0x80u)
			{
				--p;
				++rew;
			}
			if ((p[-1] & 0x80u) != 0u)
			{
				// Check whether p[-1] is a lead byte whose sequence extends past `p + rew`
				unsigned char const lead{p[-1]};
				unsigned const seq_len{(lead < 0xE0u) ? 2u : ((lead < 0xF0u) ? 3u : 4u)};
				if (rew + 1u < seq_len)
				{
					// Undo this incomplete lead byte and its continuations from `u16_cnt`, then let scalar tail finish it!
					--p;
					// Note: `lead` contributed +1 (or +2 if 4-byte) and each of the `rew` continuations contributed 0!
					u16_cnt -= (seq_len == 4u ? 2u : 1u);
				}
				else
				{
					p += rew;
				}
			}
			else
			{
				p += rew;
			}
		}
	}
#endif
	while (p < last)
	{
		unsigned char const b0{*p};
		if (b0 < 0x80u)
		{
			++p;
			++u16_cnt;
		}
		else if (b0 >= 0xC2u && b0 <= 0xDFu)
		{
			if (static_cast<::std::size_t>(last - p) < 2u || (p[1] & 0xC0u) != 0x80u) [[unlikely]]
			{
				return false;
			}
			p += 2u;
			++u16_cnt;
		}
		else if (b0 >= 0xE0u && b0 <= 0xEFu)
		{
			if (static_cast<::std::size_t>(last - p) < 3u) [[unlikely]]
			{
				return false;
			}
			unsigned char const b1{p[1]};
			unsigned char const b2{p[2]};
			if ((b1 & 0xC0u) != 0x80u || (b2 & 0xC0u) != 0x80u) [[unlikely]]
			{
				return false;
			}
			if ((b0 == 0xE0u && b1 < 0xA0u) || (b0 == 0xEDu && b1 >= 0xA0u)) [[unlikely]]
			{
				return false;
			}
			p += 3u;
			++u16_cnt;
		}
		else if (b0 >= 0xF0u && b0 <= 0xF4u)
		{
			if (static_cast<::std::size_t>(last - p) < 4u) [[unlikely]]
			{
				return false;
			}
			unsigned char const b1{p[1]};
			unsigned char const b2{p[2]};
			unsigned char const b3{p[3]};
			if ((b1 & 0xC0u) != 0x80u || (b2 & 0xC0u) != 0x80u || (b3 & 0xC0u) != 0x80u) [[unlikely]]
			{
				return false;
			}
			if ((b0 == 0xF0u && b1 < 0x90u) || (b0 == 0xF4u && b1 >= 0x90u)) [[unlikely]]
			{
				return false;
			}
			p += 4u;
			u16_cnt += 2u;
		}
		else [[unlikely]]
		{
			return false;
		}
	}
	u16_units_out = u16_cnt;
	return true;
}

template <::fast_io::encoding_scheme DstScheme>
inline ::std::uint_least16_t encode_u16_unit(::std::uint_least16_t v) noexcept
{
	constexpr bool need_swap{
		(DstScheme == ::fast_io::encoding_scheme::utf_be && ::std::endian::native == ::std::endian::little) ||
		(DstScheme == ::fast_io::encoding_scheme::utf_le && ::std::endian::native == ::std::endian::big)};
	if constexpr (need_swap)
	{
		return static_cast<::std::uint_least16_t>((v >> 8u) | (v << 8u));
	}
	else
	{
		return v;
	}
}

/**
 * @brief Zero-bounds-check direct SIMD UTF-8 -> UTF-16 converter for pre-validated UTF-8 spans!
 * @details Uses 32-byte AVX2 `vpmovzxbw` ASCII runs, 12-byte -> 4-char CJK AVX2/SWAR runs, and zero validation branches.
 */
template <::fast_io::encoding_scheme DstScheme>
inline void convert_validated_utf8_to_u16_direct(
	unsigned char const *p, unsigned char const *const last, ::std::byte *dst_bytes) noexcept
{
	auto *out{dst_bytes};
	auto emit16 = [&](::std::uint_least16_t u) noexcept {
		::std::uint_least16_t const encoded{encode_u16_unit<DstScheme>(u)};
		__builtin_memcpy(out, __builtin_addressof(encoded), 2u);
		out += 2u;
	};
#if defined(FAST_IO_HAS_X86_NT_STREAM) && defined(__AVX2__)
	constexpr bool native_le{
		(DstScheme == ::fast_io::encoding_scheme::utf_le || DstScheme == ::fast_io::encoding_scheme::utf) &&
		::std::endian::native == ::std::endian::little};
	if constexpr (native_le)
	{
		__m128i const cjk_shuf_b0{_mm_setr_epi8(0, -1, 3, -1, 6, -1, 9, -1, -1, -1, -1, -1, -1, -1, -1, -1)};
		__m128i const cjk_shuf_b1{_mm_setr_epi8(1, -1, 4, -1, 7, -1, 10, -1, -1, -1, -1, -1, -1, -1, -1, -1)};
		__m128i const cjk_shuf_b2{_mm_setr_epi8(2, -1, 5, -1, 8, -1, 11, -1, -1, -1, -1, -1, -1, -1, -1, -1)};
		__m128i const mask_0f16{_mm_set1_epi16(0x000F)};
		__m128i const mask_3f16{_mm_set1_epi16(0x003F)};
		while (static_cast<::std::size_t>(last - p) >= 16u)
		{
			__m128i const v16{_mm_loadu_si128(reinterpret_cast<__m128i const *>(p))};
			unsigned const mask{static_cast<unsigned>(_mm_movemask_epi8(v16))};
			if (mask == 0u)
			{
				__m256i const wide{_mm256_cvtepu8_epi16(v16)};
				_mm256_storeu_si256(reinterpret_cast<__m256i *>(out), wide);
				p += 16u;
				out += 32u;
				continue;
			}
			// Fast 4-char CJK 3-byte UTF-8 vector decode (12 UTF-8 bytes -> 4 UTF-16LE units in 8 SSE instructions!)
			if ((mask & 0x0FFFu) == 0x0FFFu &&
				((p[0] & 0xF0u) == 0xE0u) && ((p[3] & 0xF0u) == 0xE0u) &&
				((p[6] & 0xF0u) == 0xE0u) && ((p[9] & 0xF0u) == 0xE0u))
			{
				__m128i const b0{_mm_slli_epi16(_mm_and_si128(_mm_shuffle_epi8(v16, cjk_shuf_b0), mask_0f16), 12)};
				__m128i const b1{_mm_slli_epi16(_mm_and_si128(_mm_shuffle_epi8(v16, cjk_shuf_b1), mask_3f16), 6)};
				__m128i const b2{_mm_and_si128(_mm_shuffle_epi8(v16, cjk_shuf_b2), mask_3f16)};
				__m128i const u16x4{_mm_or_si128(_mm_or_si128(b0, b1), b2)};
				_mm_storel_epi64(reinterpret_cast<__m128i *>(out), u16x4);
				p += 12u;
				out += 8u;
				continue;
			}
#if FAST_IO_HAS_BUILTIN(__builtin_ctz)
			unsigned const ascii_run{static_cast<unsigned>(__builtin_ctz(mask))};
			if (ascii_run >= 8u)
			{
				__m128i const wide8{_mm_cvtepu8_epi16(_mm_loadl_epi64(reinterpret_cast<__m128i const *>(p)))};
				_mm_storeu_si128(reinterpret_cast<__m128i *>(out), wide8);
				p += 8u;
				out += 16u;
				continue;
			}
			for (unsigned k{}; k != ascii_run; ++k)
			{
				emit16(static_cast<::std::uint_least16_t>(p[k]));
			}
			p += ascii_run;
#endif
			unsigned char const b0{*p};
			if (b0 < 0x80u)
			{
				emit16(static_cast<::std::uint_least16_t>(b0));
				++p;
			}
			else if (b0 < 0xE0u)
			{
				::std::uint_least16_t const cp{static_cast<::std::uint_least16_t>(
					((static_cast<unsigned>(b0 & 0x1Fu)) << 6u) | static_cast<unsigned>(p[1] & 0x3Fu))};
				emit16(cp);
				p += 2u;
			}
			else if (b0 < 0xF0u)
			{
				::std::uint_least16_t const cp{static_cast<::std::uint_least16_t>(
					((static_cast<unsigned>(b0 & 0x0Fu)) << 12u) |
					((static_cast<unsigned>(p[1] & 0x3Fu)) << 6u) |
					static_cast<unsigned>(p[2] & 0x3Fu))};
				emit16(cp);
				p += 3u;
			}
			else
			{
				::std::uint_least32_t const cp{
					((static_cast<::std::uint_least32_t>(b0 & 0x07u)) << 18u) |
					((static_cast<::std::uint_least32_t>(p[1] & 0x3Fu)) << 12u) |
					((static_cast<::std::uint_least32_t>(p[2] & 0x3Fu)) << 6u) |
					static_cast<::std::uint_least32_t>(p[3] & 0x3Fu)};
				::std::uint_least32_t const adj{cp - 0x10000u};
				emit16(static_cast<::std::uint_least16_t>(0xD800u | (adj >> 10u)));
				emit16(static_cast<::std::uint_least16_t>(0xDC00u | (adj & 0x3FFu)));
				p += 4u;
			}
		}
	}
#endif
	while (p < last)
	{
		unsigned char const b0{*p};
		if (b0 < 0x80u)
		{
			emit16(static_cast<::std::uint_least16_t>(b0));
			++p;
		}
		else if (b0 < 0xE0u)
		{
			::std::uint_least16_t const cp{static_cast<::std::uint_least16_t>(
				((static_cast<unsigned>(b0 & 0x1Fu)) << 6u) | static_cast<unsigned>(p[1] & 0x3Fu))};
			emit16(cp);
			p += 2u;
		}
		else if (b0 < 0xF0u)
		{
			::std::uint_least16_t const cp{static_cast<::std::uint_least16_t>(
				((static_cast<unsigned>(b0 & 0x0Fu)) << 12u) |
				((static_cast<unsigned>(p[1] & 0x3Fu)) << 6u) |
				static_cast<unsigned>(p[2] & 0x3Fu))};
			emit16(cp);
			p += 3u;
		}
		else
		{
			::std::uint_least32_t const cp{
				((static_cast<::std::uint_least32_t>(b0 & 0x07u)) << 18u) |
				((static_cast<::std::uint_least32_t>(p[1] & 0x3Fu)) << 12u) |
				((static_cast<::std::uint_least32_t>(p[2] & 0x3Fu)) << 6u) |
				static_cast<::std::uint_least32_t>(p[3] & 0x3Fu)};
			::std::uint_least32_t const adj{cp - 0x10000u};
			emit16(static_cast<::std::uint_least16_t>(0xD800u | (adj >> 10u)));
			emit16(static_cast<::std::uint_least16_t>(0xDC00u | (adj & 0x3FFu)));
			p += 4u;
		}
	}
}

template <::fast_io::encoding_scheme SrcScheme>
[[nodiscard]] inline ::std::uint_least16_t decode_u16_unit(unsigned char const *p) noexcept
{
	::std::uint_least16_t raw{};
	__builtin_memcpy(__builtin_addressof(raw), p, 2u);
	constexpr bool need_swap{
		(SrcScheme == ::fast_io::encoding_scheme::utf_be && ::std::endian::native == ::std::endian::little) ||
		(SrcScheme == ::fast_io::encoding_scheme::utf_le && ::std::endian::native == ::std::endian::big)};
	if constexpr (need_swap)
	{
		return static_cast<::std::uint_least16_t>((raw >> 8u) | (raw << 8u));
	}
	else
	{
		return raw;
	}
}

/**
 * @brief Multi-ISA SIMD UTF-16 validator + exact UTF-8 byte counter (`AVX2` / `AArch64 NEON` / portable scalar).
 * @details Uses the exact bijection `utf8_bytes = N + #{w >= 0x80} + #{w >= 0x800 && w not in [0xD800, 0xDFFF]}`
 *          while verifying `(hi_mask << 1 | carry_hi) == lo_mask` in 6 SIMD ops per 16 code units!
 */
template <::fast_io::encoding_scheme SrcScheme>
[[nodiscard]] inline bool validate_utf16_and_count_utf8(
	unsigned char const *p, unsigned char const *const last, ::std::size_t &utf8_bytes_out) noexcept
{
	::std::size_t const n_bytes{static_cast<::std::size_t>(last - p)};
	if ((n_bytes & 1u) != 0u) [[unlikely]]
	{
		return false;
	}
	::std::size_t u8_cnt{};
	unsigned carry_hi{0u};
	[[maybe_unused]] constexpr bool native_order{
		SrcScheme == ::fast_io::encoding_scheme::utf ||
		(SrcScheme == ::fast_io::encoding_scheme::utf_le && ::std::endian::native == ::std::endian::little) ||
		(SrcScheme == ::fast_io::encoding_scheme::utf_be && ::std::endian::native == ::std::endian::big)};

#if (defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86)) && defined(__AVX2__)
	if constexpr (native_order)
	{
		__m256i const sign_bias{_mm256_set1_epi16(static_cast<short>(0x8000u))};
		__m256i const thr_7f{_mm256_set1_epi16(static_cast<short>(0x807Fu))};
		__m256i const thr_7ff{_mm256_set1_epi16(static_cast<short>(0x87FFu))};
		__m256i const mask_fc00{_mm256_set1_epi16(static_cast<short>(0xFC00u))};
		__m256i const tag_d800{_mm256_set1_epi16(static_cast<short>(0xD800u))};
		__m256i const tag_dc00{_mm256_set1_epi16(static_cast<short>(0xDC00u))};

		while (static_cast<::std::size_t>(last - p) >= 32u)
		{
			__m256i const v{_mm256_loadu_si256(reinterpret_cast<__m256i const *>(p))};
			__m256i const vb{_mm256_xor_si256(v, sign_bias)};
			__m256i const gt_7f{_mm256_cmpgt_epi16(vb, thr_7f)};
			if (_mm256_testz_si256(gt_7f, gt_7f) && carry_hi == 0u)
			{
				u8_cnt += 16u;
				p += 32u;
				continue;
			}
			__m256i const top6{_mm256_and_si256(v, mask_fc00)};
			__m256i const is_hi{_mm256_cmpeq_epi16(top6, tag_d800)};
			__m256i const is_lo{_mm256_cmpeq_epi16(top6, tag_dc00)};
			// Extract 1-bit-per-lane via high byte of each 16-bit mask (`movemask_epi8` even/odd bits -> mask `0xAAAA`):
			unsigned const hi_m32{static_cast<unsigned>(_mm256_movemask_epi8(is_hi)) & 0xAAAAAAAAu};
			unsigned const lo_m32{static_cast<unsigned>(_mm256_movemask_epi8(is_lo)) & 0xAAAAAAAAu};
			unsigned const expected_lo{((hi_m32 << 2u) | (carry_hi << 1u))};
			if (expected_lo != lo_m32) [[unlikely]]
			{
				return false;
			}
			carry_hi = (hi_m32 >> 31u) & 1u;

			__m256i const gt_7ff{_mm256_cmpgt_epi16(vb, thr_7ff)};
			__m256i const three{_mm256_andnot_si256(_mm256_or_si256(is_hi, is_lo), gt_7ff)};
			unsigned const m2{static_cast<unsigned>(_mm256_movemask_epi8(gt_7f)) & 0xAAAAAAAAu};
			unsigned const m3{static_cast<unsigned>(_mm256_movemask_epi8(three)) & 0xAAAAAAAAu};
			u8_cnt += 16u + static_cast<::std::size_t>(__builtin_popcount(m2)) +
					  static_cast<::std::size_t>(__builtin_popcount(m3));
			p += 32u;
		}
	}
#elif (defined(__aarch64__) || defined(_M_ARM64)) && __has_include(<arm_neon.h>)
	if constexpr (native_order)
	{
		uint16x8_t const thr_7f{vdupq_n_u16(0x007Fu)};
		uint16x8_t const thr_7ff{vdupq_n_u16(0x07FFu)};
		uint16x8_t const mask_fc00{vdupq_n_u16(0xFC00u)};
		uint16x8_t const tag_d800{vdupq_n_u16(0xD800u)};
		uint16x8_t const tag_dc00{vdupq_n_u16(0xDC00u)};
		uint16x8_t const one16{vdupq_n_u16(1u)};
		while (static_cast<::std::size_t>(last - p) >= 16u && carry_hi == 0u)
		{
			uint16x8_t const v{vld1q_u16(reinterpret_cast<::std::uint16_t const *>(p))};
			uint16x8_t const top6{vandq_u16(v, mask_fc00)};
			if (vmaxvq_u16(vorrq_u16(vceqq_u16(top6, tag_d800), vceqq_u16(top6, tag_dc00))) != 0u)
			{
				break;
			}
			uint16x8_t const c2{vandq_u16(vcgtq_u16(v, thr_7f), one16)};
			uint16x8_t const c3{vandq_u16(vcgtq_u16(v, thr_7ff), one16)};
			u8_cnt += 8u + static_cast<::std::size_t>(vaddvq_u16(vaddq_u16(c2, c3)));
			p += 16u;
		}
	}
#endif

	while (p < last)
	{
		::std::uint_least16_t const w{decode_u16_unit<SrcScheme>(p)};
		p += 2u;
		if (carry_hi != 0u)
		{
			if ((w & 0xFC00u) != 0xDC00u) [[unlikely]]
			{
				return false;
			}
			carry_hi = 0u;
			u8_cnt += 2u;
			continue;
		}
		if (w < 0x0080u)
		{
			++u8_cnt;
		}
		else if (w < 0x0800u)
		{
			u8_cnt += 2u;
		}
		else if ((w & 0xFC00u) == 0xD800u)
		{
			carry_hi = 1u;
			u8_cnt += 2u;
		}
		else if ((w & 0xFC00u) == 0xDC00u) [[unlikely]]
		{
			return false;
		}
		else
		{
			u8_cnt += 3u;
		}
	}
	if (carry_hi != 0u) [[unlikely]]
	{
		return false;
	}
	utf8_bytes_out = u8_cnt;
	return true;
}

template <::fast_io::encoding_scheme SrcScheme>
inline void convert_validated_u16_to_utf8_direct(
	unsigned char const *p, unsigned char const *const last, ::std::byte *dst_bytes) noexcept
{
	auto *out{reinterpret_cast<unsigned char *>(dst_bytes)};
	[[maybe_unused]] constexpr bool native_order{
		SrcScheme == ::fast_io::encoding_scheme::utf ||
		(SrcScheme == ::fast_io::encoding_scheme::utf_le && ::std::endian::native == ::std::endian::little) ||
		(SrcScheme == ::fast_io::encoding_scheme::utf_be && ::std::endian::native == ::std::endian::big)};

#if (defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86)) && defined(__AVX2__)
	if constexpr (native_order)
	{
		__m256i const mask_ff80{_mm256_set1_epi16(static_cast<short>(0xFF80u))};
		while (static_cast<::std::size_t>(last - p) >= 32u)
		{
			__m256i const v{_mm256_loadu_si256(reinterpret_cast<__m256i const *>(p))};
			if (_mm256_testz_si256(v, mask_ff80))
			{
				__m128i const lo{_mm256_castsi256_si128(v)};
				__m128i const hi{_mm256_extracti128_si256(v, 1)};
				_mm_storeu_si128(reinterpret_cast<__m128i *>(out), _mm_packus_epi16(lo, hi));
				out += 16u;
				p += 32u;
				continue;
			}
			break;
		}
	}
#endif

	while (p < last)
	{
#if (defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86)) && defined(__AVX2__)
		if constexpr (native_order)
		{
			if (static_cast<::std::size_t>(last - p) >= 32u)
			{
				__m256i const v{_mm256_loadu_si256(reinterpret_cast<__m256i const *>(p))};
				if (_mm256_testz_si256(v, _mm256_set1_epi16(static_cast<short>(0xFF80u))))
				{
					_mm_storeu_si128(reinterpret_cast<__m128i *>(out),
									 _mm_packus_epi16(_mm256_castsi256_si128(v), _mm256_extracti128_si256(v, 1)));
					out += 16u;
					p += 32u;
					continue;
				}
			}
		}
#endif
		::std::uint_least16_t const w{decode_u16_unit<SrcScheme>(p)};
		p += 2u;
		if (w < 0x0080u)
		{
			*out++ = static_cast<unsigned char>(w);
		}
		else if (w < 0x0800u)
		{
			out[0] = static_cast<unsigned char>(0xC0u | (w >> 6u));
			out[1] = static_cast<unsigned char>(0x80u | (w & 0x3Fu));
			out += 2u;
		}
		else if ((w & 0xFC00u) == 0xD800u)
		{
			::std::uint_least16_t const w2{decode_u16_unit<SrcScheme>(p)};
			p += 2u;
			::std::uint_least32_t const cp{
				0x10000u + (((static_cast<::std::uint_least32_t>(w & 0x03FFu)) << 10u) |
							static_cast<::std::uint_least32_t>(w2 & 0x03FFu))};
			out[0] = static_cast<unsigned char>(0xF0u | (cp >> 18u));
			out[1] = static_cast<unsigned char>(0x80u | ((cp >> 12u) & 0x3Fu));
			out[2] = static_cast<unsigned char>(0x80u | ((cp >> 6u) & 0x3Fu));
			out[3] = static_cast<unsigned char>(0x80u | (cp & 0x3Fu));
			out += 4u;
		}
		else
		{
			out[0] = static_cast<unsigned char>(0xE0u | (w >> 12u));
			out[1] = static_cast<unsigned char>(0x80u | ((w >> 6u) & 0x3Fu));
			out[2] = static_cast<unsigned char>(0x80u | (w & 0x3Fu));
			out += 3u;
		}
	}
}

} // namespace details::parallel_io_impl

namespace operations
{

/**
 * @brief Exclusive prefix sum `offsets_out[i] = sum_{j < i} counts[j]`; returns total sum `sum_{j=0}^{n-1} counts[j]`.
 */
template <parallel_scheduler S>
inline constexpr ::std::size_t parallel_prefix_sum(
	S &sched, ::std::size_t const *counts, ::std::size_t *offsets_out, ::std::size_t n) noexcept
{
	if (n == 0u)
	{
		return 0u;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		::std::size_t acc{};
		for (::std::size_t i{}; i != n; ++i)
		{
			offsets_out[i] = acc;
			acc += counts[i];
		}
		return acc;
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || n < 4096u)
	{
		::std::size_t acc{};
		for (::std::size_t i{}; i != n; ++i)
		{
			offsets_out[i] = acc;
			acc += counts[i];
		}
		return acc;
	}
	constexpr ::std::size_t max_tiles{128u};
	::std::size_t const tiles{P < max_tiles ? P : max_tiles};
	::std::size_t const per{(n + tiles - 1u) / tiles};
	::std::size_t tile_sums[max_tiles]{};
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				if (b >= n)
				{
					tile_sums[t] = 0u;
					continue;
				}
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				::std::size_t s{};
				for (::std::size_t i{b}; i != e; ++i)
				{
					s += counts[i];
				}
				tile_sums[t] = s;
			}
		},
		parallel_schedule_kind::static_balanced);
	::std::size_t tile_bases[max_tiles]{};
	::std::size_t total{};
	for (::std::size_t t{}; t != tiles; ++t)
	{
		tile_bases[t] = total;
		total += tile_sums[t];
	}
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				if (b >= n)
				{
					continue;
				}
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				::std::size_t cur{tile_bases[t]};
				for (::std::size_t i{b}; i != e; ++i)
				{
					offsets_out[i] = cur;
					cur += counts[i];
				}
			}
		},
		parallel_schedule_kind::static_balanced);
	return total;
}

} // namespace operations

namespace details
{
struct transcode_parallel_access
{
	template <typename Owner>
	static constexpr Owner &unwrap(::fast_io::basic_transcode_endpoint<Owner> &ep) noexcept
	{
		ep.observe();
		return ep.owner;
	}

	template <typename Owner>
	static constexpr Owner const &peek(::fast_io::basic_transcode_endpoint<Owner> const &ep) noexcept
	{
		return ep.owner;
	}
};
} // namespace details

namespace details::parallel_io_kernels
{

template <typename T>
inline constexpr bool is_stock_otranscoder_v = false;
template <typename... P>
inline constexpr bool is_stock_otranscoder_v<::fast_io::basic_otranscoder<P...>> = true;

template <typename T>
inline constexpr bool is_stock_iotranscoder_v = false;
template <typename... P>
inline constexpr bool is_stock_iotranscoder_v<::fast_io::basic_iotranscoder<P...>> = true;

template <typename T>
inline constexpr bool is_stock_itranscoder_v = false;
template <typename... P>
inline constexpr bool is_stock_itranscoder_v<::fast_io::basic_itranscoder<P...>> = true;

template <typename T>
inline constexpr bool is_pack_t_v = false;
template <typename... Args>
inline constexpr bool is_pack_t_v<::fast_io::manipulators::pack_t<Args...>> = true;

template <typename T>
inline constexpr bool is_scan_pack_t_v = false;
template <typename... Args>
inline constexpr bool is_scan_pack_t_v<::fast_io::manipulators::scan_pack_t<Args...>> = true;

template <typename T>
inline constexpr bool is_condition_t_v = false;
template <typename T1, typename T2>
inline constexpr bool is_condition_t_v<::fast_io::manipulators::condition<T1, T2>> = true;

template <typename T>
inline constexpr bool is_scan_condition_t_v = false;
template <typename T1, typename T2>
inline constexpr bool is_scan_condition_t_v<::fast_io::manipulators::scan_condition<T1, T2>> = true;

template <typename T>
inline constexpr bool is_width_fixed_v = false;
template <::fast_io::manipulators::scalar_placement P, typename Inner>
inline constexpr bool is_width_fixed_v<::fast_io::manipulators::width_t<P, Inner>> = true;

template <typename T>
inline constexpr bool is_width_fixed_ch_v = false;
template <::fast_io::manipulators::scalar_placement P, typename Inner, ::std::integral Ch>
inline constexpr bool is_width_fixed_ch_v<::fast_io::manipulators::width_ch_t<P, Inner, Ch>> = true;

template <typename T>
inline constexpr bool is_width_runtime_v = false;
template <typename Inner>
inline constexpr bool is_width_runtime_v<::fast_io::manipulators::width_runtime_t<Inner>> = true;

template <typename T>
inline constexpr bool is_width_runtime_ch_v = false;
template <typename Inner, ::std::integral Ch>
inline constexpr bool is_width_runtime_ch_v<::fast_io::manipulators::width_runtime_ch_t<Inner, Ch>> = true;

template <typename U>
inline constexpr void merge_one_parallel_option(::fast_io::parallel_io_options &acc, U const &u) noexcept
{
	using clean_t = ::std::remove_cvref_t<U>;
	if constexpr (::fast_io::details::is_parallel_hint_v<clean_t>)
	{
		if (u.options.schedule != ::fast_io::parallel_schedule_kind::work_stealing)
		{
			acc.schedule = u.options.schedule;
		}
		if (u.options.affinity != nullptr)
		{
			acc.affinity = u.options.affinity;
		}
		if (u.options.grain != 0u)
		{
			acc.grain = u.options.grain;
		}
		if (u.options.numa_node != static_cast<::std::size_t>(-1))
		{
			acc.numa_node = u.options.numa_node;
		}
		if (u.options.force_non_temporal)
		{
			acc.force_non_temporal = true;
		}
		merge_one_parallel_option(acc, u.value);
	}
	else if constexpr (::fast_io::async::annotated_operand<U>)
	{
		merge_one_parallel_option(acc, u.get());
	}
	else if constexpr (::fast_io::details::is_positioned_endpoint_v<clean_t>)
	{
		merge_one_parallel_option(acc, u.target);
	}
	else if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_t>)
	{
		merge_one_parallel_option(acc, ::fast_io::details::transcode_parallel_access::peek(u));
	}
	else if constexpr (is_stock_otranscoder_v<clean_t> || is_stock_itranscoder_v<clean_t>)
	{
		merge_one_parallel_option(acc, u.handle.get());
	}
	else if constexpr (is_stock_iotranscoder_v<clean_t>)
	{
		merge_one_parallel_option(acc, u.handle.get());
	}
	else if constexpr (is_pack_t_v<clean_t> || is_scan_pack_t_v<clean_t>)
	{
		[&]<::std::size_t... I>(::std::index_sequence<I...>) noexcept {
			(merge_one_parallel_option(acc, ::fast_io::containers::get<I>(u.storage)), ...);
		}(::std::make_index_sequence<clean_t::size>{});
	}
	else if constexpr (is_condition_t_v<clean_t> || is_scan_condition_t_v<clean_t>)
	{
		merge_one_parallel_option(acc, u.t1);
		merge_one_parallel_option(acc, u.t2);
	}
	else if constexpr (is_width_fixed_v<clean_t> || is_width_fixed_ch_v<clean_t> ||
					   is_width_runtime_v<clean_t> || is_width_runtime_ch_v<clean_t>)
	{
		merge_one_parallel_option(acc, u.reference);
	}
}

template <typename... Args>
[[nodiscard]] inline constexpr ::fast_io::parallel_io_options extract_parallel_options(Args const &...args) noexcept
{
	::fast_io::parallel_io_options opts{};
	(merge_one_parallel_option(opts, args), ...);
	return opts;
}

template <typename First, typename... Rest>
[[nodiscard]] inline constexpr auto *select_first_non_void_raw_ptr(First *f, Rest *...rest) noexcept
{
	if constexpr (!::std::is_void_v<First>)
	{
		return f;
	}
	else if constexpr (sizeof...(Rest) != 0u)
	{
		return select_first_non_void_raw_ptr(rest...);
	}
	else
	{
		return static_cast<void *>(nullptr);
	}
}

template <typename U>
[[nodiscard]] inline constexpr auto *try_get_bound_scheduler_ptr(U const &u) noexcept
{
	using clean_t = ::std::remove_cvref_t<U>;
	if constexpr (::fast_io::details::is_parallel_hint_v<clean_t>)
	{
		if constexpr (::std::is_pointer_v<typename clean_t::scheduler_binding_type>)
		{
			return u.sched_bind;
		}
		else
		{
			return try_get_bound_scheduler_ptr(u.value);
		}
	}
	else if constexpr (::fast_io::async::annotated_operand<U>)
	{
		return try_get_bound_scheduler_ptr(u.get());
	}
	else if constexpr (::fast_io::details::is_positioned_endpoint_v<clean_t>)
	{
		return try_get_bound_scheduler_ptr(u.target);
	}
	else if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_t>)
	{
		return try_get_bound_scheduler_ptr(::fast_io::details::transcode_parallel_access::peek(u));
	}
	else if constexpr (is_stock_otranscoder_v<clean_t> || is_stock_itranscoder_v<clean_t> || is_stock_iotranscoder_v<clean_t>)
	{
		return try_get_bound_scheduler_ptr(u.handle.get());
	}
	else if constexpr (is_pack_t_v<clean_t> || is_scan_pack_t_v<clean_t>)
	{
		if constexpr (clean_t::size == 0u)
		{
			return static_cast<void *>(nullptr);
		}
		else
		{
			return [&]<::std::size_t... I>(::std::index_sequence<I...>) noexcept {
				return select_first_non_void_raw_ptr(try_get_bound_scheduler_ptr(::fast_io::containers::get<I>(u.storage))...);
			}(::std::make_index_sequence<clean_t::size>{});
		}
	}
	else if constexpr (is_condition_t_v<clean_t> || is_scan_condition_t_v<clean_t>)
	{
		return select_first_non_void_raw_ptr(try_get_bound_scheduler_ptr(u.t1), try_get_bound_scheduler_ptr(u.t2));
	}
	else if constexpr (is_width_fixed_v<clean_t> || is_width_fixed_ch_v<clean_t> ||
					   is_width_runtime_v<clean_t> || is_width_runtime_ch_v<clean_t>)
	{
		return try_get_bound_scheduler_ptr(u.reference);
	}
	else
	{
		return static_cast<void *>(nullptr);
	}
}

template <typename U>
consteval bool contains_enter_marker_tree() noexcept
{
	using clean_t = ::std::remove_cvref_t<U>;
	if constexpr (::fast_io::details::is_parallel_enter_marker_v<clean_t>)
	{
		return true;
	}
	else if constexpr (::fast_io::details::is_parallel_hint_v<clean_t>)
	{
		return contains_enter_marker_tree<typename clean_t::operand_type>();
	}
	else if constexpr (::fast_io::async::annotated_operand<clean_t>)
	{
		return contains_enter_marker_tree<decltype(::fast_io::async::details::value_operand(::std::declval<clean_t &>()))>();
	}
	else if constexpr (is_pack_t_v<clean_t> || is_scan_pack_t_v<clean_t>)
	{
		return []<::std::size_t... I>(::std::index_sequence<I...>) consteval {
			return (contains_enter_marker_tree<decltype(::fast_io::containers::get<I>(::std::declval<clean_t &>().storage))>() || ...);
		}(::std::make_index_sequence<clean_t::size>{});
	}
	else if constexpr (is_condition_t_v<clean_t> || is_scan_condition_t_v<clean_t>)
	{
		return contains_enter_marker_tree<typename clean_t::alias_type1>() ||
			   contains_enter_marker_tree<typename clean_t::alias_type2>();
	}
	else
	{
		return false;
	}
}

[[nodiscard]] inline ::fast_io::parallel_executor_ref resolve_default_parallel_executor() noexcept
{
	auto const custom{::fast_io::details::load_global_parallel_backend_ref()};
	if (custom.valid()) [[unlikely]]
	{
		return custom;
	}
	return ::fast_io::make_parallel_executor_ref(::fast_io::global_parallel_scheduler());
}

template <bool AllowSerialStaticRef, typename First, typename... Rest>
[[nodiscard]] inline decltype(auto) select_first_non_void_sched_ptr(First *f, Rest *...rest) noexcept
{
	if constexpr (!::std::is_void_v<First>)
	{
		if constexpr (AllowSerialStaticRef && ::fast_io::deterministic_serial_scheduler<First>)
		{
			return (*f);
		}
		else
		{
			return ::fast_io::make_parallel_executor_ref(*f);
		}
	}
	else if constexpr (sizeof...(Rest) != 0u)
	{
		return select_first_non_void_sched_ptr<AllowSerialStaticRef>(rest...);
	}
	else
	{
		return resolve_default_parallel_executor();
	}
}

template <typename... Args>
[[nodiscard]] inline decltype(auto) extract_parallel_scheduler(Args const &...args) noexcept
{
	constexpr bool allow_serial{!(contains_enter_marker_tree<Args>() || ...)};
	return select_first_non_void_sched_ptr<allow_serial>(try_get_bound_scheduler_ptr(args)...);
}

template <typename Endpoint, typename... Args>
[[nodiscard]] inline decltype(auto) extract_endpoint_parallel_scheduler(Endpoint const &ep, Args const &...args) noexcept
{
	constexpr bool has_enter{(contains_enter_marker_tree<Endpoint>() || (contains_enter_marker_tree<Args>() || ...))};
	auto *const ep_ptr{try_get_bound_scheduler_ptr(ep)};
	using ep_sched_t = ::std::remove_pointer_t<decltype(ep_ptr)>;
	if constexpr (!::std::is_void_v<ep_sched_t>)
	{
		if constexpr (!has_enter && ::fast_io::deterministic_serial_scheduler<ep_sched_t>)
		{
			return (*ep_ptr);
		}
		else
		{
			return ::fast_io::make_parallel_executor_ref(*ep_ptr);
		}
	}
	else if constexpr (!has_enter && sizeof...(Args) == 1u)
	{
		return select_first_non_void_sched_ptr<true>(try_get_bound_scheduler_ptr(args)...);
	}
	else
	{
		return resolve_default_parallel_executor();
	}
}

template <typename Ep>
struct positioned_endpoint_traits;

template <typename T, bool HasLen>
struct positioned_endpoint_traits<::fast_io::basic_positioned_endpoint<T, HasLen>>
{
	using target_type = T;
	static inline constexpr bool has_explicit_length{HasLen};
};

template <typename T>
consteval bool contains_any_hint_wrapper() noexcept
{
	using clean_t = ::std::remove_cvref_t<T>;
	if constexpr (::fast_io::details::is_parallel_hint_v<clean_t> || ::fast_io::async::annotated_operand<clean_t>)
	{
		return true;
	}
	else if constexpr (is_pack_t_v<clean_t> || is_scan_pack_t_v<clean_t>)
	{
		return []<::std::size_t... I>(::std::index_sequence<I...>) consteval {
			return (contains_any_hint_wrapper<decltype(::fast_io::containers::get<I>(::std::declval<clean_t &>().storage))>() || ...);
		}(::std::make_index_sequence<clean_t::size>{});
	}
	else if constexpr (is_condition_t_v<clean_t> || is_scan_condition_t_v<clean_t>)
	{
		return contains_any_hint_wrapper<typename clean_t::alias_type1>() ||
			   contains_any_hint_wrapper<typename clean_t::alias_type2>();
	}
	else if constexpr (is_width_fixed_v<clean_t> || is_width_fixed_ch_v<clean_t> ||
					   is_width_runtime_v<clean_t> || is_width_runtime_ch_v<clean_t>)
	{
		return contains_any_hint_wrapper<decltype(::std::declval<clean_t &>().reference)>();
	}
	else
	{
		return false;
	}
}

template <typename W>
struct width_node_traits;
template <::fast_io::manipulators::scalar_placement P, typename Inner>
struct width_node_traits<::fast_io::manipulators::width_t<P, Inner>>
{
	static inline constexpr ::fast_io::manipulators::scalar_placement placement{P};
};
template <::fast_io::manipulators::scalar_placement P, typename Inner, ::std::integral Ch>
struct width_node_traits<::fast_io::manipulators::width_ch_t<P, Inner, Ch>>
{
	static inline constexpr ::fast_io::manipulators::scalar_placement placement{P};
	using char_type = Ch;
};
template <typename Inner, ::std::integral Ch>
struct width_node_traits<::fast_io::manipulators::width_runtime_ch_t<Inner, Ch>>
{
	using char_type = Ch;
};

template <typename U>
[[nodiscard]] inline constexpr decltype(auto) strip_hints(U &&u) noexcept
{
	using clean_t = ::std::remove_cvref_t<U>;
	if constexpr (::fast_io::details::is_parallel_hint_v<clean_t>)
	{
		return strip_hints(static_cast<U &&>(u).get());
	}
	else if constexpr (::fast_io::async::annotated_operand<U>)
	{
		return strip_hints(::fast_io::async::details::value_operand(static_cast<U &&>(u)));
	}
	else if constexpr (::fast_io::details::is_positioned_endpoint_v<clean_t>)
	{
		using inner_stripped_t = decltype(strip_hints(static_cast<U &&>(u).target));
		constexpr bool has_len{positioned_endpoint_traits<clean_t>::has_explicit_length};
		return ::fast_io::basic_positioned_endpoint<inner_stripped_t, has_len>{
			strip_hints(static_cast<U &&>(u).target), u.offset, u.length};
	}
	else if constexpr (is_pack_t_v<clean_t> && contains_any_hint_wrapper<clean_t>())
	{
		return [&]<::std::size_t... I>(::std::index_sequence<I...>) noexcept {
			return ::fast_io::manipulators::pack(strip_hints(::fast_io::containers::get<I>(static_cast<U &&>(u).storage))...);
		}(::std::make_index_sequence<clean_t::size>{});
	}
	else if constexpr (is_scan_pack_t_v<clean_t> && contains_any_hint_wrapper<clean_t>())
	{
		return [&]<::std::size_t... I>(::std::index_sequence<I...>) noexcept {
			return ::fast_io::manipulators::scan_pack(strip_hints(::fast_io::containers::get<I>(static_cast<U &&>(u).storage))...);
		}(::std::make_index_sequence<clean_t::size>{});
	}
	else if constexpr (is_condition_t_v<clean_t> && contains_any_hint_wrapper<clean_t>())
	{
		return ::fast_io::manipulators::cond(u.pred, strip_hints(static_cast<U &&>(u).t1), strip_hints(static_cast<U &&>(u).t2));
	}
	else if constexpr (is_scan_condition_t_v<clean_t> && contains_any_hint_wrapper<clean_t>())
	{
		return ::fast_io::manipulators::scan_cond(u.pred, strip_hints(static_cast<U &&>(u).t1), strip_hints(static_cast<U &&>(u).t2));
	}
	else if constexpr (is_width_fixed_v<clean_t> && contains_any_hint_wrapper<clean_t>())
	{
		constexpr auto P{width_node_traits<clean_t>::placement};
		if constexpr (P == ::fast_io::manipulators::scalar_placement::left)
		{
			return ::fast_io::manipulators::left(strip_hints(static_cast<U &&>(u).reference), u.width);
		}
		else if constexpr (P == ::fast_io::manipulators::scalar_placement::right)
		{
			return ::fast_io::manipulators::right(strip_hints(static_cast<U &&>(u).reference), u.width);
		}
		else if constexpr (P == ::fast_io::manipulators::scalar_placement::middle)
		{
			return ::fast_io::manipulators::middle(strip_hints(static_cast<U &&>(u).reference), u.width);
		}
		else
		{
			return ::fast_io::manipulators::internal(strip_hints(static_cast<U &&>(u).reference), u.width);
		}
	}
	else if constexpr (is_width_fixed_ch_v<clean_t> && contains_any_hint_wrapper<clean_t>())
	{
		constexpr auto P{width_node_traits<clean_t>::placement};
		if constexpr (P == ::fast_io::manipulators::scalar_placement::left)
		{
			return ::fast_io::manipulators::left(strip_hints(static_cast<U &&>(u).reference), u.width, u.ch);
		}
		else if constexpr (P == ::fast_io::manipulators::scalar_placement::right)
		{
			return ::fast_io::manipulators::right(strip_hints(static_cast<U &&>(u).reference), u.width, u.ch);
		}
		else if constexpr (P == ::fast_io::manipulators::scalar_placement::middle)
		{
			return ::fast_io::manipulators::middle(strip_hints(static_cast<U &&>(u).reference), u.width, u.ch);
		}
		else
		{
			return ::fast_io::manipulators::internal(strip_hints(static_cast<U &&>(u).reference), u.width, u.ch);
		}
	}
	else if constexpr (is_width_runtime_v<clean_t> && contains_any_hint_wrapper<clean_t>())
	{
		return ::fast_io::manipulators::width(u.placement, strip_hints(static_cast<U &&>(u).reference), u.width);
	}
	else if constexpr (is_width_runtime_ch_v<clean_t> && contains_any_hint_wrapper<clean_t>())
	{
		return ::fast_io::manipulators::width(u.placement, strip_hints(static_cast<U &&>(u).reference), u.width, u.ch);
	}
	else
	{
		return static_cast<U &&>(u);
	}
}

template <::fast_io::parallel_scheduler S, typename BodyFn>
inline void run_parallel_range(
	S &sched, ::fast_io::blocked_range<::std::size_t> range, ::fast_io::parallel_io_options const &opts, BodyFn &&body) noexcept
{
	if constexpr (::fast_io::locality_affinity_scheduler<S>)
	{
		if (opts.affinity != nullptr)
		{
			::fast_io::operations::parallel_for(sched, range, ::std::forward<BodyFn>(body), *opts.affinity);
			return;
		}
	}
	::fast_io::operations::parallel_for(sched, range, ::std::forward<BodyFn>(body), opts.schedule);
}

[[nodiscard]] inline ::std::size_t choose_slab_numa_node(
	::std::size_t wid, ::std::size_t total_nodes, ::fast_io::parallel_io_options const &opts) noexcept
{
	if (opts.numa_node != static_cast<::std::size_t>(-1))
	{
		return total_nodes != 0u ? (opts.numa_node % total_nodes) : 0u;
	}
	return total_nodes != 0u ? (wid % total_nodes) : 0u;
}

template <::fast_io::parallel_scheduler S>
[[nodiscard]] inline ::std::size_t scheduler_numa_nodes(S &sched) noexcept
{
	if constexpr (::fast_io::cache_topology_provider<S>)
	{
		auto const n{cache_numa_topology_define(sched).numa_nodes};
		return n != 0u ? n : 1u;
	}
	else
	{
		return 1u;
	}
}

/** @brief Raw byte span wrapper for `mnp::as_bytes(ptr, len)`. */
struct raw_bytes_span
{
	::std::byte const *ptr{};
	::std::size_t len{};
};

template <::std::integral ch_type>
	requires(sizeof(ch_type) == 1u)
[[nodiscard]] inline constexpr ::fast_io::basic_io_scatter_t<ch_type>
print_scatter_define(::fast_io::io_reserve_type_t<ch_type, raw_bytes_span>, raw_bytes_span sp) noexcept
{
	return {reinterpret_cast<ch_type const *>(sp.ptr), sp.len};
}

template <typename T>
inline constexpr bool is_raw_bytes_span_v = ::std::same_as<::std::remove_cvref_t<T>, raw_bytes_span>;

template <typename T>
concept contiguous_byte_or_char_payload =
	is_raw_bytes_span_v<T> ||
	::fast_io::random_input_view<T> ||
	requires(T const &v) {
		{ v.data() };
		{ v.size() } -> ::std::convertible_to<::std::size_t>;
		requires(::std::integral<::std::remove_cvref_t<decltype(*v.data())>> ||
				 ::std::same_as<::std::remove_cvref_t<decltype(*v.data())>, ::std::byte>);
	} ||
	requires(T const &v) {
		{ v.ptr };
		{ v.n } -> ::std::convertible_to<::std::size_t>;
		requires(::std::integral<::std::remove_cvref_t<decltype(*v.ptr)>> ||
				 ::std::same_as<::std::remove_cvref_t<decltype(*v.ptr)>, ::std::byte>);
	};

template <contiguous_byte_or_char_payload T>
[[nodiscard]] inline constexpr raw_bytes_span as_raw_bytes_span(T const &v) noexcept
{
	if constexpr (is_raw_bytes_span_v<T>)
	{
		return v;
	}
	else if constexpr (::fast_io::random_input_view<T>)
	{
		return {::fast_io::random_input_data(v), ::fast_io::random_input_size(v)};
	}
	else if constexpr (requires { v.data(); v.size(); })
	{
		using elem_t = ::std::remove_cvref_t<decltype(*v.data())>;
		return {reinterpret_cast<::std::byte const *>(v.data()), static_cast<::std::size_t>(v.size()) * sizeof(elem_t)};
	}
	else
	{
		using elem_t = ::std::remove_cvref_t<decltype(*v.ptr)>;
		return {reinterpret_cast<::std::byte const *>(v.ptr), static_cast<::std::size_t>(v.n) * sizeof(elem_t)};
	}
}

/** @brief PMD/THP-aligned multi-threaded random-access byte fill (`2 MiB` shard alignment avoids PTE lock contention). */
template <::fast_io::parallel_scheduler S, ::fast_io::random_writable_sink Dst>
inline void random_fill(
	S &sched, Dst &&dst, ::std::size_t offset, ::std::byte byte_val, ::std::size_t count,
	::fast_io::parallel_io_options const &opts = {})
{
	if (count == 0u)
	{
		return;
	}
	if (count < 262144u || scheduler_concurrency_define(sched) <= 1u)
	{
		if (opts.force_non_temporal)
		{
			::fast_io::operations::random_stream_fill_at(::std::forward<Dst>(dst), offset, byte_val, count);
		}
		else
		{
			::fast_io::operations::random_fill_at(::std::forward<Dst>(dst), offset, byte_val, count);
		}
		return;
	}
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		auto const sub{::fast_io::operations::random_subarena(dst, offset, count)};
		auto const pol{::fast_io::random_arena_policy<Dst>()};
		bool const use_nt{opts.force_non_temporal || (!pol.shared_file_mapping && count >= pol.non_temporal_store_threshold)};
		::std::byte *const base{sub.ptr};
		::std::size_t const def_grain{count >= (16u * 1024u * 1024u) ? (2u * 1024u * 1024u) : (256u * 1024u)};
		::std::size_t const grain{opts.grain != 0u ? opts.grain : def_grain};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, count, grain}, opts,
			[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				if (use_nt)
				{
					::fast_io::details::non_temporal_fill_bytes_leaf(base + b, byte_val, e - b);
				}
				else
				{
					::fast_io::freestanding::my_memset(base + b, static_cast<unsigned char>(byte_val), e - b);
				}
			});
	}
	else
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		::std::size_t const grain{opts.grain != 0u ? opts.grain : 262144u};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, count, grain}, opts,
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				::fast_io::operations::random_fill_at(outref, offset + b, byte_val, e - b);
			});
	}
}

/** @brief Cache/L3/PMD-aware multi-threaded random-access copy between any `random_readable_source` and `random_writable_sink`. */
template <::fast_io::parallel_scheduler S, ::fast_io::random_writable_sink Dst, ::fast_io::random_readable_source Src>
inline void random_copy(
	S &sched, Dst &&dst, ::std::size_t dst_offset, Src &&src, ::std::size_t src_offset, ::std::size_t byte_count,
	::fast_io::parallel_io_options const &opts = {})
{
	if (byte_count == 0u)
	{
		return;
	}
	if (byte_count < 262144u || scheduler_concurrency_define(sched) <= 1u)
	{
		if (opts.force_non_temporal && ::fast_io::random_input_view<Src>)
		{
			if constexpr (::fast_io::random_input_view<Src>)
			{
				auto const ssub{::fast_io::operations::random_subview(src, src_offset, byte_count)};
				::fast_io::operations::random_stream_write_at(::std::forward<Dst>(dst), dst_offset, ssub.ptr, byte_count);
				return;
			}
		}
		::fast_io::operations::random_transmit_at(
			::std::forward<Dst>(dst), dst_offset, ::std::forward<Src>(src), src_offset, byte_count);
		return;
	}
	::std::size_t const def_grain{byte_count >= (16u * 1024u * 1024u) ? (2u * 1024u * 1024u) : (256u * 1024u)};
	::std::size_t const grain{opts.grain != 0u ? opts.grain : def_grain};
	if constexpr (::fast_io::random_output_arena<Dst> && ::fast_io::random_input_view<Src>)
	{
		auto const dsub{::fast_io::operations::random_subarena(dst, dst_offset, byte_count)};
		auto const ssub{::fast_io::operations::random_subview(src, src_offset, byte_count)};
		auto const pol{::fast_io::random_arena_policy<Dst>()};
		bool const use_nt{opts.force_non_temporal || (!pol.shared_file_mapping && byte_count >= pol.non_temporal_store_threshold)};
		::std::byte *const dptr{dsub.ptr};
		::std::byte const *const sptr{ssub.ptr};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, byte_count, grain}, opts,
			[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				if (use_nt)
				{
					::fast_io::details::non_temporal_copy_bytes_leaf(dptr + b, sptr + b, e - b);
				}
				else
				{
					::fast_io::details::non_overlapped_copy_n(sptr + b, e - b, dptr + b);
				}
			});
	}
	else if constexpr (::fast_io::random_output_arena<Dst>)
	{
		auto const dsub{::fast_io::operations::random_subarena(dst, dst_offset, byte_count)};
		decltype(auto) inref{::fast_io::operations::input_stream_ref(src)};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, byte_count, grain}, opts,
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				::fast_io::operations::random_read_at(inref, src_offset + b, dsub.ptr + b, e - b);
			});
	}
	else if constexpr (::fast_io::random_input_view<Src>)
	{
		auto const ssub{::fast_io::operations::random_subview(src, src_offset, byte_count)};
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, byte_count, grain}, opts,
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				::fast_io::operations::random_write_at(outref, dst_offset + b, ssub.ptr + b, e - b);
			});
	}
	else
	{
		decltype(auto) inref{::fast_io::operations::input_stream_ref(src)};
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, byte_count, 262144u}, opts,
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				::fast_io::operations::random_transmit_at(outref, dst_offset + b, inref, src_offset + b, e - b);
			});
	}
}

/** @brief Multi-section work-stealing random scatter-gather engine (linker `copy_chunks` model). */
template <::fast_io::parallel_scheduler S, ::fast_io::random_writable_sink Dst>
inline void random_scatter_gather(
	S &sched, Dst &&dst, ::fast_io::random_copy_spec const *specs, ::std::size_t spec_count,
	::fast_io::parallel_io_options const &opts = {})
{
	if (spec_count == 0u)
	{
		return;
	}
	::std::size_t const grain{opts.grain != 0u ? opts.grain : 1u};
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		::std::byte *const dst_base{::fast_io::random_output_data(dst)};
		::std::size_t const dst_total{::fast_io::random_output_size(dst)};
		auto const pol{::fast_io::random_arena_policy<Dst>()};
		bool const allow_nt{opts.force_non_temporal || !pol.shared_file_mapping};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, spec_count, grain}, opts,
			[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				for (::std::size_t i{b}; i != e; ++i)
				{
					auto const &sp{specs[i]};
					if (sp.len == 0u)
					{
						continue;
					}
					::fast_io::details::random_bounds_verify(dst_total, sp.dst_offset, sp.len);
					if (allow_nt && (opts.force_non_temporal || sp.len >= (1u * 1024u * 1024u)))
					{
						::fast_io::details::non_temporal_copy_bytes_leaf(dst_base + sp.dst_offset, sp.src, sp.len);
					}
					else
					{
						::fast_io::details::non_overlapped_copy_n(sp.src, sp.len, dst_base + sp.dst_offset);
					}
				}
			});
	}
	else
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, spec_count, grain}, opts,
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				for (::std::size_t i{b}; i != e; ++i)
				{
					if (specs[i].len != 0u)
					{
						::fast_io::operations::random_write_at(outref, specs[i].dst_offset, specs[i].src, specs[i].len);
					}
				}
			});
	}
}

/** @brief Theorem 16 Two-Pass Variable-Length Parallel Formatter into any `random_writable_sink`. */
template <::std::integral Char = char, ::fast_io::parallel_scheduler S, ::fast_io::random_writable_sink Dst, typename FormatItemFn>
FAST_IO_PARALLEL_NOINLINE inline ::std::size_t random_print_records(
	S &sched, Dst &&dst, ::std::size_t dst_offset, ::std::size_t item_count,
	::std::size_t max_bytes_per_item, FormatItemFn &&format_item,
	::fast_io::parallel_io_options const &opts = {})
{
	if (item_count == 0u)
	{
		if constexpr (::fast_io::random_commit_arena<Dst>)
		{
			::fast_io::operations::random_commit(dst, dst_offset);
		}
		return dst_offset;
	}
	if (::fast_io::operations::scheduler_is_single_threaded(sched) || item_count <= 1u)
	{
		if constexpr (::fast_io::random_output_arena<Dst>)
		{
			::std::size_t const avail{::fast_io::random_output_size(dst)};
			if (dst_offset > avail) [[unlikely]]
			{
				::fast_io::fast_terminate();
			}
			auto view{::fast_io::operations::random_obuffer_slice<Char>(dst, dst_offset, (avail - dst_offset) / sizeof(Char))};
			for (::std::size_t idx{}; idx != item_count; ++idx)
			{
				format_item(view, idx);
			}
			::std::size_t const end_off{dst_offset + view.size() * sizeof(Char)};
			if constexpr (::fast_io::random_commit_arena<Dst>)
			{
				::fast_io::operations::random_commit(dst, end_off);
			}
			return end_off;
		}
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	static constexpr ::std::size_t max_tiles{128u};
	::std::size_t const target_tiles{(P * 4u) < max_tiles ? (P * 4u == 0u ? 1u : P * 4u) : max_tiles};
	::std::size_t const tiles{item_count < target_tiles ? item_count : target_tiles};
	::std::size_t const items_per{(item_count + tiles - 1u) / tiles};

	auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
	::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
	::fast_io::cache_aligned_numa_buffer overflow_slabs[max_tiles];
	::std::byte *slab_ptrs[max_tiles]{};
	::std::size_t lengths[max_tiles]{};
	::std::size_t offsets[max_tiles]{};
	::std::size_t const nodes{scheduler_numa_nodes(sched)};

	run_parallel_range(
		sched, ::fast_io::blocked_range<::std::size_t>{0u, tiles, 1u}, opts,
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t wid) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const ib{t * items_per};
				if (ib >= item_count)
				{
					lengths[t] = 0u;
					continue;
				}
				::std::size_t const ie{(item_count - ib < items_per) ? item_count : (ib + items_per)};
				::std::size_t const cap_bytes{(ie - ib) * max_bytes_per_item + 64u};
				::std::byte *const raw_slab{slab_pool.acquire_slot_buffer(
					slab_lease.owned, t, cap_bytes, choose_slab_numa_node(wid, nodes, opts), overflow_slabs[t])};
				slab_ptrs[t] = raw_slab;
				auto *first_ch{reinterpret_cast<Char *>(raw_slab)};
				::fast_io::basic_obuffer_view<Char> view{first_ch, first_ch + (cap_bytes / sizeof(Char))};
				for (::std::size_t idx{ib}; idx != ie; ++idx)
				{
					format_item(view, idx);
				}
				lengths[t] = view.size() * sizeof(Char);
			}
		});

	::std::size_t const total_bytes{::fast_io::operations::parallel_prefix_sum(sched, lengths, offsets, tiles)};
	if constexpr (::fast_io::random_commit_arena<Dst>)
	{
		::fast_io::operations::random_commit(dst, dst_offset + total_bytes);
	}

	run_parallel_range(
		sched, ::fast_io::blocked_range<::std::size_t>{0u, tiles, 1u}, opts,
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				if (lengths[t] != 0u)
				{
					if (opts.force_non_temporal)
					{
						::fast_io::operations::random_stream_write_at(dst, dst_offset + offsets[t], slab_ptrs[t], lengths[t]);
					}
					else
					{
						::fast_io::operations::random_write_at(dst, dst_offset + offsets[t], slab_ptrs[t], lengths[t]);
					}
				}
			}
		});

	return dst_offset + total_bytes;
}

/** @brief Theorem 17 Bounded-Window Ordered Slab Pipeline for Sequential `output_stream`s! */
template <::std::integral Char = char, ::fast_io::parallel_scheduler S, typename OutStm, typename FormatItemFn>
	requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<OutStm>)
FAST_IO_PARALLEL_NOINLINE inline void stream_print_records(
	S &sched, OutStm &&out_stm, ::std::size_t item_count,
	::std::size_t max_bytes_per_item, FormatItemFn &&format_item,
	::fast_io::parallel_io_options const &opts = {})
{
	if (item_count == 0u)
	{
		return;
	}
	decltype(auto) outref{::fast_io::operations::output_stream_ref(out_stm)};
	using outref_t = ::std::remove_cvref_t<decltype(outref)>;
	if (::fast_io::operations::scheduler_is_single_threaded(sched) || item_count <= 1u)
	{
		if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t> &&
					  ::std::same_as<typename outref_t::output_char_type, Char>)
		{
			if constexpr (requires { format_item(outref, ::std::size_t{0u}); })
			{
				for (::std::size_t idx{}; idx != item_count; ++idx)
				{
					format_item(outref, idx);
				}
				return;
			}
			else if (static_cast<::std::size_t>(obuffer_end(outref) - obuffer_curr(outref)) * sizeof(Char) >=
					 item_count * (max_bytes_per_item == 0u ? 1u : max_bytes_per_item))
			{
				::fast_io::basic_obuffer_view<Char> direct_view{obuffer_curr(outref), obuffer_end(outref)};
				for (::std::size_t idx{}; idx != item_count; ++idx)
				{
					format_item(direct_view, idx);
				}
				obuffer_set_curr(outref, direct_view.curr_ptr);
				return;
			}
		}
		::fast_io::cache_aligned_numa_buffer single_slab(::fast_io::operations::scheduler_optimal_slab_bytes(sched));
		::std::size_t const step{
			max_bytes_per_item >= single_slab.size()
				? 1u
				: (single_slab.size() - 64u) / (max_bytes_per_item == 0u ? 1u : max_bytes_per_item)};
		::std::size_t const safe_step{step == 0u ? 1u : step};
		for (::std::size_t base_i{}; base_i < item_count; base_i += safe_step)
		{
			::std::size_t const end_i{(item_count - base_i < safe_step) ? item_count : (base_i + safe_step)};
			::std::size_t const cap{(end_i - base_i) * max_bytes_per_item + 64u};
			single_slab.resize_uninitialized(cap, 0u);
			auto *first_ch{reinterpret_cast<Char *>(single_slab.data())};
			::fast_io::basic_obuffer_view<Char> view{first_ch, first_ch + (cap / sizeof(Char))};
			for (::std::size_t idx{base_i}; idx != end_i; ++idx)
			{
				format_item(view, idx);
			}
			::std::size_t const bytes{view.size() * sizeof(Char)};
			if (bytes != 0u)
			{
				::fast_io::operations::decay::write_all_bytes_decay(
					outref, single_slab.data(), single_slab.data() + bytes);
			}
		}
		return;
	}
	// Fast path for contiguous immediate `obuffer` (`obuffer_view` / large pre-reserved buffer):
	// delegate straight into `random_print_records` over `random_arena_view` so scatter-copy runs across ALL cores!
	if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
	{
		using out_ch = typename outref_t::output_char_type;
		auto *const ob_cur{obuffer_curr(outref)};
		auto *const ob_end{obuffer_end(outref)};
		::std::size_t const avail_bytes{static_cast<::std::size_t>(ob_end - ob_cur) * sizeof(out_ch)};
		if (max_bytes_per_item != 0u && item_count <= (avail_bytes / max_bytes_per_item))
		{
			::fast_io::random_arena_view arena{reinterpret_cast<::std::byte *>(ob_cur), avail_bytes};
			::std::size_t const written_bytes{
				random_print_records<Char>(sched, arena, 0u, item_count, max_bytes_per_item, ::std::forward<FormatItemFn>(format_item), opts)};
			obuffer_set_curr(outref, ob_cur + (written_bytes / sizeof(out_ch)));
			return;
		}
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	static constexpr ::std::size_t max_window_tiles{64u};
	::std::size_t const win_tiles{(P * 2u) < max_window_tiles ? (P * 2u == 0u ? 1u : P * 2u) : max_window_tiles};
	::std::size_t const target_slab_bytes{
		opts.grain != 0u ? opts.grain : ::fast_io::operations::scheduler_optimal_slab_bytes(sched)};
	::std::size_t const items_per_slab{
		max_bytes_per_item >= target_slab_bytes ? 1u : (target_slab_bytes / (max_bytes_per_item == 0u ? 1u : max_bytes_per_item))};
	::std::size_t const step_items{items_per_slab * win_tiles};
	::std::size_t const nodes{scheduler_numa_nodes(sched)};

	auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
	::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
	::fast_io::cache_aligned_numa_buffer overflow_slabs[max_window_tiles];
	::std::byte *slab_ptrs[max_window_tiles]{};
	::std::size_t lengths[max_window_tiles]{};
	::fast_io::io_scatter_t scatters[max_window_tiles]{};

	for (::std::size_t win_base{}; win_base < item_count; win_base += step_items)
	{
		::std::size_t const win_rem{item_count - win_base};
		::std::size_t const active_items{win_rem < step_items ? win_rem : step_items};
		::std::size_t const active_tiles{(active_items + items_per_slab - 1u) / items_per_slab};

		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, active_tiles, 1u}, opts,
			[&](::std::size_t tb, ::std::size_t te, ::std::size_t wid) noexcept {
				for (::std::size_t t{tb}; t != te; ++t)
				{
					::std::size_t const ib{win_base + t * items_per_slab};
					::std::size_t const lim{win_base + active_items};
					if (ib >= lim)
					{
						lengths[t] = 0u;
						continue;
					}
					::std::size_t const ie{(lim - ib < items_per_slab) ? lim : (ib + items_per_slab)};
					::std::size_t const cap_bytes{(ie - ib) * max_bytes_per_item + 64u};
					::std::byte *const raw_slab{slab_pool.acquire_slot_buffer(
						slab_lease.owned, t, cap_bytes, choose_slab_numa_node(wid, nodes, opts), overflow_slabs[t])};
					slab_ptrs[t] = raw_slab;
					auto *first_ch{reinterpret_cast<Char *>(raw_slab)};
					::fast_io::basic_obuffer_view<Char> view{first_ch, first_ch + (cap_bytes / sizeof(Char))};
					for (::std::size_t idx{ib}; idx != ie; ++idx)
					{
						format_item(view, idx);
					}
					lengths[t] = view.size() * sizeof(Char);
				}
			});

		::std::size_t n_sc{};
		::std::size_t win_total{};
		::std::size_t win_offs[max_window_tiles]{};
		for (::std::size_t t{}; t != active_tiles; ++t)
		{
			win_offs[t] = win_total;
			if (lengths[t] != 0u)
			{
				scatters[n_sc++] = {slab_ptrs[t], lengths[t]};
				win_total += lengths[t];
			}
		}
		if (n_sc != 0u)
		{
			bool did_parallel_obuf{false};
			if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
			{
				using out_ch = typename outref_t::output_char_type;
				auto *const ob_cur{obuffer_curr(outref)};
				auto *const ob_end{obuffer_end(outref)};
				::std::size_t const avail_b{static_cast<::std::size_t>(ob_end - ob_cur) * sizeof(out_ch)};
				if (win_total >= 131072u && win_total <= avail_b && (win_total % sizeof(out_ch)) == 0u)
				{
					auto *const dst_b{reinterpret_cast<::std::byte *>(ob_cur)};
					run_parallel_range(
						sched, ::fast_io::blocked_range<::std::size_t>{0u, active_tiles, 1u}, opts,
						[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
							for (::std::size_t t{tb}; t != te; ++t)
							{
								if (lengths[t] != 0u)
								{
									::fast_io::details::non_overlapped_copy_n(slab_ptrs[t], lengths[t], dst_b + win_offs[t]);
								}
							}
						});
					obuffer_set_curr(outref, ob_cur + (win_total / sizeof(out_ch)));
					did_parallel_obuf = true;
				}
			}
			if (!did_parallel_obuf)
			{
				::fast_io::operations::decay::scatter_write_all_bytes_decay(outref, scatters, n_sc);
			}
		}
	}
}

/** @brief Theorem 28: Zero-serial-scan parallel monotone delimiter-snap scanner over any `random_input_view`. */
template <::fast_io::parallel_scheduler S, ::fast_io::random_input_view Src, typename ShardScanFn>
inline void random_scan_lines(
	S &sched, Src const &src, ShardScanFn &&scan_shard, ::std::byte delim = static_cast<::std::byte>('\n'),
	::fast_io::parallel_io_options const &opts = {})
{
	::std::size_t const total{::fast_io::random_input_size(src)};
	if (total == 0u)
	{
		return;
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || total < 65536u)
	{
		scan_shard(::fast_io::operations::random_subview(src, 0u, total), 0u);
		return;
	}
	static constexpr ::std::size_t max_shards{256u};
	::std::size_t const target_shards{(P * 8u) < max_shards ? (P * 8u) : max_shards};
	::std::size_t const min_chunk{opts.grain != 0u ? opts.grain : 32768u};
	::std::size_t const shards{
		(total / min_chunk) < target_shards ? ((total / min_chunk) == 0u ? 1u : (total / min_chunk)) : target_shards};
	::std::byte const *const base{::fast_io::random_input_data(src)};

	// Zero serial pre-scan on main thread: each worker snaps its own monotone boundaries `[c_s, c_{s+1})` in parallel!
	run_parallel_range(
		sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
		[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
			::std::size_t cur_b{
				sb == 0u ? 0u : ::fast_io::details::parallel_io_impl::snap_after_delim(base, total, (sb * total) / shards, delim)};
			for (::std::size_t s{sb}; s != se; ++s)
			{
				::std::size_t const next_e{
					(s + 1u == shards)
						? total
						: ::fast_io::details::parallel_io_impl::snap_after_delim(base, total, ((s + 1u) * total) / shards, delim)};
				if (cur_b < next_e)
				{
					scan_shard(::fast_io::operations::random_subview_unchecked(src, cur_b, next_e - cur_b), s);
				}
				cur_b = next_e;
			}
		});
}

/** @brief Delimiter-aligned ordered map-commit line scanner with zero-serial boundary snap & cacheline-isolated slots! */
template <::fast_io::parallel_scheduler S, ::fast_io::random_input_view Src, typename ParseShardFn, typename CommitFn>
inline void random_scan_lines_ordered(
	S &sched, Src const &src, ParseShardFn &&parse_shard, CommitFn &&commit_fn,
	::std::byte delim = static_cast<::std::byte>('\n'),
	::fast_io::parallel_io_options const &opts = {})
{
	::std::size_t const total{::fast_io::random_input_size(src)};
	if (total == 0u)
	{
		return;
	}
	using subview_t = decltype(::fast_io::operations::random_subview(src, 0u, total));
	using result_t = decltype(parse_shard(::std::declval<subview_t>(), ::std::size_t{0u}));
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || total < 65536u)
	{
		commit_fn(0u, parse_shard(::fast_io::operations::random_subview(src, 0u, total), 0u));
		return;
	}
	static constexpr ::std::size_t max_shards{128u};
	::std::size_t const target_shards{(P * 4u) < max_shards ? (P * 4u) : max_shards};
	::std::size_t const min_chunk{opts.grain != 0u ? opts.grain : 32768u};
	::std::size_t const shards{
		(total / min_chunk) < target_shards ? ((total / min_chunk) == 0u ? 1u : (total / min_chunk)) : target_shards};
	::std::byte const *const base{::fast_io::random_input_data(src)};
	struct alignas(64) slot_t
	{
		union
		{
			char dummy;
			result_t value;
		};
		bool engaged{};
		constexpr slot_t() noexcept : dummy{}
		{}
		~slot_t()
		{
			if (engaged)
			{
				value.~result_t();
			}
		}
	};
	slot_t results[max_shards]{};
	run_parallel_range(
		sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
		[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
			::std::size_t cur_b{
				sb == 0u ? 0u : ::fast_io::details::parallel_io_impl::snap_after_delim(base, total, (sb * total) / shards, delim)};
			for (::std::size_t s{sb}; s != se; ++s)
			{
				::std::size_t const next_e{
					(s + 1u == shards)
						? total
						: ::fast_io::details::parallel_io_impl::snap_after_delim(base, total, ((s + 1u) * total) / shards, delim)};
				if (cur_b < next_e)
				{
					::new (static_cast<void *>(__builtin_addressof(results[s].value)))
						result_t(parse_shard(::fast_io::operations::random_subview_unchecked(src, cur_b, next_e - cur_b), s));
					results[s].engaged = true;
				}
				cur_b = next_e;
			}
		});
	::std::size_t out_idx{};
	for (::std::size_t s{}; s != shards; ++s)
	{
		if (results[s].engaged)
		{
			commit_fn(out_idx++, ::std::move(results[s].value));
			results[s].value.~result_t();
			results[s].engaged = false;
		}
	}
}

/** @brief Chunked delimiter-aligned parallel line scanner for sequential `input_stream`s! */
template <::fast_io::parallel_scheduler S, typename InStm, typename ShardScanFn>
	requires(::fast_io::operations::defines::has_input_or_io_stream_ref_define<InStm>)
inline void stream_scan_lines(
	S &sched, InStm &&in_stm, ShardScanFn &&scan_shard, ::std::byte delim = static_cast<::std::byte>('\n'),
	::fast_io::parallel_io_options const &opts = {})
{
	decltype(auto) inref{::fast_io::operations::input_stream_ref(in_stm)};
	if constexpr (requires {
					  requires ::fast_io::operations::decay::defines::has_ibuffer_basic_operations<::std::remove_cvref_t<decltype(inref)>>;
					  input_stream_immediate_define(::fast_io::io_type<::std::remove_cvref_t<decltype(inref)>>);
				  })
	{
		auto const *const cb{ibuffer_curr(inref)};
		auto const *const ce{ibuffer_end(inref)};
		::std::size_t const bytes{static_cast<::std::size_t>(ce - cb) * sizeof(*cb)};
		ibuffer_set_curr(inref, ce);
		random_scan_lines(
			sched, ::fast_io::random_const_view{reinterpret_cast<::std::byte const *>(cb), bytes, 0u},
			::std::forward<ShardScanFn>(scan_shard), delim, opts);
		return;
	}
	::std::size_t const win_bytes{
		::fast_io::operations::scheduler_is_single_threaded(sched)
			? ::fast_io::operations::scheduler_optimal_slab_bytes(sched)
			: (::fast_io::operations::scheduler_optimal_slab_bytes(sched) * 8u)};
	::fast_io::cache_aligned_numa_buffer win_buf(win_bytes + 64u);
	::std::size_t carry{};
	for (;;)
	{
		::std::byte *const read_dst{win_buf.data() + carry};
		::std::size_t const cap{win_buf.size() - 64u - carry};
		auto *const got_end{::fast_io::operations::decay::read_some_bytes_decay(inref, read_dst, read_dst + cap)};
		::std::size_t const got{static_cast<::std::size_t>(got_end - read_dst)};
		::std::size_t const avail{carry + got};
		if (avail == 0u)
		{
			break;
		}
		if (got == 0u)
		{
			scan_shard(::fast_io::random_const_view{win_buf.data(), avail, 0u}, 0u);
			break;
		}
		::std::size_t cut{avail};
		while (cut > 0u && win_buf.data()[cut - 1u] != delim)
		{
			--cut;
		}
		if (cut == 0u)
		{
			::std::size_t const next_cap{win_buf.size() * 2u};
			::fast_io::cache_aligned_numa_buffer grown(next_cap);
			__builtin_memcpy(grown.data(), win_buf.data(), avail);
			win_buf = ::std::move(grown);
			carry = avail;
			continue;
		}
		random_scan_lines(sched, ::fast_io::random_const_view{win_buf.data(), cut, 0u}, scan_shard, delim, opts);
		carry = avail - cut;
		if (carry != 0u)
		{
			__builtin_memmove(win_buf.data(), win_buf.data() + cut, carry);
		}
	}
}

/** @brief Chunked delimiter-aligned ORDERED parallel line scanner for sequential `input_stream`s! */
template <::fast_io::parallel_scheduler S, typename InStm, typename ParseShardFn, typename CommitFn>
	requires(::fast_io::operations::defines::has_input_or_io_stream_ref_define<InStm>)
inline void stream_scan_lines_ordered(
	S &sched, InStm &&in_stm, ParseShardFn &&parse_shard, CommitFn &&commit_fn,
	::std::byte delim = static_cast<::std::byte>('\n'),
	::fast_io::parallel_io_options const &opts = {})
{
	decltype(auto) inref{::fast_io::operations::input_stream_ref(in_stm)};
	if constexpr (requires {
					  requires ::fast_io::operations::decay::defines::has_ibuffer_basic_operations<::std::remove_cvref_t<decltype(inref)>>;
					  input_stream_immediate_define(::fast_io::io_type<::std::remove_cvref_t<decltype(inref)>>);
				  })
	{
		auto const *const cb{ibuffer_curr(inref)};
		auto const *const ce{ibuffer_end(inref)};
		::std::size_t const bytes{static_cast<::std::size_t>(ce - cb) * sizeof(*cb)};
		ibuffer_set_curr(inref, ce);
		random_scan_lines_ordered(
			sched, ::fast_io::random_const_view{reinterpret_cast<::std::byte const *>(cb), bytes, 0u},
			::std::forward<ParseShardFn>(parse_shard), ::std::forward<CommitFn>(commit_fn), delim, opts);
		return;
	}
	::std::size_t global_seq{};
	auto wrapped_commit = [&](::std::size_t, auto &&res) {
		commit_fn(global_seq++, ::std::forward<decltype(res)>(res));
	};
	::std::size_t const win_bytes{
		::fast_io::operations::scheduler_is_single_threaded(sched)
			? ::fast_io::operations::scheduler_optimal_slab_bytes(sched)
			: (::fast_io::operations::scheduler_optimal_slab_bytes(sched) * 8u)};
	::fast_io::cache_aligned_numa_buffer win_buf(win_bytes + 64u);
	::std::size_t carry{};
	for (;;)
	{
		::std::byte *const read_dst{win_buf.data() + carry};
		::std::size_t const cap{win_buf.size() - 64u - carry};
		auto *const got_end{::fast_io::operations::decay::read_some_bytes_decay(inref, read_dst, read_dst + cap)};
		::std::size_t const got{static_cast<::std::size_t>(got_end - read_dst)};
		::std::size_t const avail{carry + got};
		if (avail == 0u)
		{
			break;
		}
		if (got == 0u)
		{
			wrapped_commit(0u, parse_shard(::fast_io::random_const_view{win_buf.data(), avail, 0u}, global_seq));
			break;
		}
		::std::size_t cut{avail};
		while (cut > 0u && win_buf.data()[cut - 1u] != delim)
		{
			--cut;
		}
		if (cut == 0u)
		{
			::std::size_t const next_cap{win_buf.size() * 2u};
			::fast_io::cache_aligned_numa_buffer grown(next_cap);
			__builtin_memcpy(grown.data(), win_buf.data(), avail);
			win_buf = ::std::move(grown);
			carry = avail;
			continue;
		}
		random_scan_lines_ordered(
			sched, ::fast_io::random_const_view{win_buf.data(), cut, 0u}, parse_shard, wrapped_commit, delim, opts);
		carry = avail - cut;
		if (carry != 0u)
		{
			__builtin_memmove(win_buf.data(), win_buf.data() + cut, carry);
		}
	}
}

/** @brief Fixed-size binary chunk parallel scanner (`mnp::parallel_chunks`) over random views or streams! */
template <::fast_io::parallel_scheduler S, typename Src, typename ChunkFn>
inline void scan_chunks_parallel(
	S &sched, Src &&src, ::std::size_t chunk_bytes, ChunkFn &&chunk_fn,
	::fast_io::parallel_io_options const &opts = {})
{
	::std::size_t const step{chunk_bytes == 0u ? 65536u : chunk_bytes};
	if constexpr (::fast_io::random_input_view<Src>)
	{
		::std::size_t const total{::fast_io::random_input_size(src)};
		if (total == 0u)
		{
			return;
		}
		::std::size_t const n_chunks{(total + step - 1u) / step};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, n_chunks, 1u}, opts,
			[&](::std::size_t cb, ::std::size_t ce, ::std::size_t) noexcept {
				for (::std::size_t c{cb}; c != ce; ++c)
				{
					::std::size_t const off{c * step};
					::std::size_t const len{(total - off < step) ? (total - off) : step};
					chunk_fn(::fast_io::operations::random_subview_unchecked(src, off, len), c, off);
				}
			});
	}
	else if constexpr (::fast_io::positioned_byte_input_device<Src>)
	{
		decltype(auto) inref{::fast_io::operations::input_stream_ref(src)};
		static constexpr ::std::size_t max_win{32u};
		::std::size_t const P{scheduler_concurrency_define(sched)};
		::std::size_t const win{P == 0u ? 1u : (P < max_win ? P : max_win)};
		auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
		::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
		::fast_io::cache_aligned_numa_buffer overflow_slabs[max_win];
		::std::size_t const nodes{scheduler_numa_nodes(sched)};
		::std::size_t base_chunk{};
		for (;;)
		{
			::std::atomic<bool> any_short{false};
			run_parallel_range(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, win, 1u}, opts,
				[&](::std::size_t wb, ::std::size_t we, ::std::size_t wid) noexcept {
					for (::std::size_t w{wb}; w != we; ++w)
					{
						::std::size_t const c{base_chunk + w};
						::std::size_t const off{c * step};
						::std::byte *const buf{slab_pool.acquire_slot_buffer(
							slab_lease.owned, w, step, choose_slab_numa_node(wid, nodes, opts), overflow_slabs[w])};
						auto *const end_p{::fast_io::operations::decay::pread_some_bytes_decay(
							inref, buf, buf + step, static_cast<::fast_io::intfpos_t>(off))};
						::std::size_t const got{static_cast<::std::size_t>(end_p - buf)};
						if (got != 0u)
						{
							chunk_fn(::fast_io::random_const_view{buf, got, off}, c, off);
						}
						if (got < step)
						{
							any_short.store(true, ::std::memory_order_relaxed);
						}
					}
				});
			if (any_short.load(::std::memory_order_relaxed))
			{
				break;
			}
			base_chunk += win;
		}
	}
	else
	{
		decltype(auto) inref{::fast_io::operations::input_stream_ref(src)};
		static constexpr ::std::size_t max_win{32u};
		::std::size_t const P{scheduler_concurrency_define(sched)};
		::std::size_t const win{P == 0u ? 1u : (P < max_win ? P : max_win)};
		auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
		::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
		::fast_io::cache_aligned_numa_buffer overflow_slabs[max_win];
		::std::byte *ptrs[max_win]{};
		::std::size_t lens[max_win]{};
		::std::size_t offsets[max_win]{};
		::std::size_t base_chunk{};
		::std::size_t running_off{};
		bool eof{};
		while (!eof)
		{
			::std::size_t active{};
			for (; active != win; ++active)
			{
				::std::byte *const buf{slab_pool.acquire_slot_buffer(slab_lease.owned, active, step, 0u, overflow_slabs[active])};
				ptrs[active] = buf;
				offsets[active] = running_off;
				::std::size_t got{};
				while (got < step)
				{
					auto *const p{::fast_io::operations::decay::read_some_bytes_decay(inref, buf + got, buf + step)};
					::std::size_t const r{static_cast<::std::size_t>(p - (buf + got))};
					if (r == 0u)
					{
						eof = true;
						break;
					}
					got += r;
				}
				lens[active] = got;
				running_off += got;
				if (got == 0u)
				{
					break;
				}
				if (eof)
				{
					++active;
					break;
				}
			}
			if (active == 0u)
			{
				break;
			}
			run_parallel_range(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, active, 1u}, opts,
				[&](::std::size_t wb, ::std::size_t we, ::std::size_t) noexcept {
					for (::std::size_t w{wb}; w != we; ++w)
					{
						if (lens[w] != 0u)
						{
							chunk_fn(::fast_io::random_const_view{ptrs[w], lens[w], offsets[w]}, base_chunk + w, offsets[w]);
						}
					}
				});
			base_chunk += active;
		}
	}
}

#ifndef FAST_IO_DISABLE_CODECVT
template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	::fast_io::parallel_scheduler S,
	::fast_io::random_writable_sink Dst,
	::std::integral SrcChar>
FAST_IO_PARALLEL_NOINLINE inline ::std::size_t random_codecvt(
	S &sched, Dst &&dst, ::std::size_t dst_byte_offset, SrcChar const *src_first, SrcChar const *src_last,
	::fast_io::parallel_io_options const &opts = {})
{
	::std::size_t const src_len{static_cast<::std::size_t>(src_last - src_first)};
	if (src_len == 0u)
	{
		if constexpr (::fast_io::random_commit_arena<Dst>)
		{
			::fast_io::operations::random_commit(dst, dst_byte_offset);
		}
		return dst_byte_offset;
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || src_len * sizeof(SrcChar) < 131072u)
	{
		::std::size_t const end_off{
			::fast_io::operations::random_transcode_at<SrcScheme, DstScheme, DstChar>(dst, dst_byte_offset, src_first, src_last)};
		if constexpr (::fast_io::random_commit_arena<Dst>)
		{
			::fast_io::operations::random_commit(dst, end_off);
		}
		return end_off;
	}

	static constexpr ::std::size_t max_shards{128u};
	::std::size_t const shards{(P * 4u) < max_shards ? (P * 4u) : max_shards};
	::std::size_t cuts[max_shards + 1u]{};
	cuts[0] = 0u;
	cuts[shards] = src_len;
	::std::size_t const step{src_len / shards};
	for (::std::size_t s{1u}; s < shards; ++s)
	{
		::std::size_t cand{s * step};
		if (cand < cuts[s - 1u])
		{
			cand = cuts[s - 1u];
		}
		cuts[s] = ::fast_io::details::parallel_io_impl::align_to_codepoint_boundary<SrcScheme>(src_first, src_len, cand);
	}

	// Zero-scratch 2-pass exact-length direct-write fast path for valid UTF-8 -> UTF-16 into `random_output_arena`!
	// Eliminates 100% of temporary slab writes and Pass-2 memcpy (50% less DRAM traffic!).
	if constexpr (::fast_io::random_output_arena<Dst> && sizeof(SrcChar) == 1u && sizeof(DstChar) == 2u &&
				  (SrcScheme == ::fast_io::encoding_scheme::utf ||
				   SrcScheme == ::fast_io::encoding_scheme::execution_charset) &&
				  (DstScheme == ::fast_io::encoding_scheme::utf ||
				   DstScheme == ::fast_io::encoding_scheme::utf_le ||
				   DstScheme == ::fast_io::encoding_scheme::utf_be))
	{
		::std::size_t u16_counts[max_shards]{};
		::std::size_t u16_offs[max_shards]{};
		::std::atomic<bool> all_valid{true};
		auto const *const raw_u8{reinterpret_cast<unsigned char const *>(src_first)};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
			[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
				for (::std::size_t s{sb}; s != se; ++s)
				{
					::std::size_t const b{cuts[s]};
					::std::size_t const e{cuts[s + 1u]};
					if (b >= e)
					{
						u16_counts[s] = 0u;
						continue;
					}
					::std::size_t cnt{};
					if (!::fast_io::details::parallel_io_impl::validate_utf8_and_count_u16(raw_u8 + b, raw_u8 + e, cnt)) [[unlikely]]
					{
						all_valid.store(false, ::std::memory_order_relaxed);
						u16_counts[s] = 0u;
						return;
					}
					u16_counts[s] = cnt;
				}
			});
		if (all_valid.load(::std::memory_order_relaxed)) [[likely]]
		{
			::std::size_t const total_u16{::fast_io::operations::parallel_prefix_sum(sched, u16_counts, u16_offs, shards)};
			::std::size_t const total_bytes{total_u16 * 2u};
			if constexpr (::fast_io::random_commit_arena<Dst>)
			{
				::fast_io::operations::random_commit(dst, dst_byte_offset + total_bytes);
			}
			auto const sub{::fast_io::operations::random_subarena(dst, dst_byte_offset, total_bytes)};
			::std::byte *const dst_base{sub.ptr};
			run_parallel_range(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
				[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
					for (::std::size_t s{sb}; s != se; ++s)
					{
						::std::size_t const b{cuts[s]};
						::std::size_t const e{cuts[s + 1u]};
						if (b < e)
						{
							::fast_io::details::parallel_io_impl::convert_validated_utf8_to_u16_direct<DstScheme>(
								raw_u8 + b, raw_u8 + e, dst_base + u16_offs[s] * 2u);
						}
					}
				});
			return dst_byte_offset + total_bytes;
		}
	}

	auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
	::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
	::fast_io::cache_aligned_numa_buffer overflow_slabs[max_shards];
	::std::byte *slab_ptrs[max_shards]{};
	::std::size_t byte_lengths[max_shards]{};
	::std::size_t byte_offsets[max_shards]{};
	::std::size_t const nodes{scheduler_numa_nodes(sched)};

	run_parallel_range(
		sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
		[&](::std::size_t sb, ::std::size_t se, ::std::size_t wid) noexcept {
			for (::std::size_t s{sb}; s != se; ++s)
			{
				::std::size_t const b{cuts[s]};
				::std::size_t const e{cuts[s + 1u]};
				if (b >= e)
				{
					byte_lengths[s] = 0u;
					continue;
				}
				::std::size_t const max_chars{
					::fast_io::details::parallel_io_impl::max_transcode_dst_chars<SrcChar, DstChar>(e - b)};
				::std::byte *const raw_slab{slab_pool.acquire_slot_buffer(
					slab_lease.owned, s, max_chars * sizeof(DstChar), choose_slab_numa_node(wid, nodes, opts), overflow_slabs[s])};
				slab_ptrs[s] = raw_slab;
				auto *out_b{reinterpret_cast<DstChar *>(raw_slab)};
				auto *out_e{::fast_io::details::codecvt::general_code_cvt_full<SrcScheme, DstScheme>(
					src_first + b, src_first + e, out_b)};
				byte_lengths[s] = static_cast<::std::size_t>(out_e - out_b) * sizeof(DstChar);
			}
		});

	::std::size_t const total_bytes{::fast_io::operations::parallel_prefix_sum(sched, byte_lengths, byte_offsets, shards)};
	if constexpr (::fast_io::random_commit_arena<Dst>)
	{
		::fast_io::operations::random_commit(dst, dst_byte_offset + total_bytes);
	}

	run_parallel_range(
		sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
		[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
			for (::std::size_t s{sb}; s != se; ++s)
			{
				if (byte_lengths[s] != 0u)
				{
					::fast_io::operations::random_write_at(dst, dst_byte_offset + byte_offsets[s], slab_ptrs[s], byte_lengths[s]);
				}
			}
		});

	return dst_byte_offset + total_bytes;
}

template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	::fast_io::parallel_scheduler S,
	typename OutStm,
	::std::integral SrcChar>
	requires(::fast_io::operations::defines::has_output_or_io_stream_ref_define<OutStm>)
FAST_IO_PARALLEL_NOINLINE inline void stream_codecvt(
	S &sched, OutStm &&out_stm, SrcChar const *src_first, SrcChar const *src_last,
	::fast_io::parallel_io_options const &opts = {})
{
	::std::size_t const src_len{static_cast<::std::size_t>(src_last - src_first)};
	if (src_len == 0u)
	{
		return;
	}
	decltype(auto) outref{::fast_io::operations::output_stream_ref(out_stm)};
	::std::size_t const slab_budget{
		opts.grain != 0u ? opts.grain : ::fast_io::operations::scheduler_optimal_slab_bytes(sched)};
	if (::fast_io::operations::scheduler_is_single_threaded(sched) || src_len * sizeof(SrcChar) < 65536u)
	{
		::std::size_t const chunk_chars{(slab_budget / sizeof(SrcChar)) == 0u ? 1024u : (slab_budget / sizeof(SrcChar))};
		::fast_io::cache_aligned_numa_buffer single_buf;
		::std::size_t pos{};
		while (pos < src_len)
		{
			::std::size_t const rem{src_len - pos};
			::std::size_t next{rem <= chunk_chars
								   ? src_len
								   : ::fast_io::details::parallel_io_impl::align_to_codepoint_boundary<SrcScheme>(
										 src_first, src_len, pos + chunk_chars)};
			if (next <= pos)
			{
				next = src_len;
			}
			::std::size_t const max_c{::fast_io::details::parallel_io_impl::max_transcode_dst_chars<SrcChar, DstChar>(next - pos)};
			single_buf.resize_uninitialized(max_c * sizeof(DstChar), 0u);
			auto *ob{reinterpret_cast<DstChar *>(single_buf.data())};
			auto *oe{::fast_io::details::codecvt::general_code_cvt_full<SrcScheme, DstScheme>(src_first + pos, src_first + next, ob)};
			::std::size_t const b_len{static_cast<::std::size_t>(oe - ob) * sizeof(DstChar)};
			if (b_len != 0u)
			{
				::fast_io::operations::decay::write_all_bytes_decay(outref, single_buf.data(), single_buf.data() + b_len);
			}
			pos = next;
		}
		return;
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	static constexpr ::std::size_t max_win_shards{64u};
	::std::size_t const win_shards{(P * 2u) < max_win_shards ? (P * 2u == 0u ? 1u : P * 2u) : max_win_shards};
	::std::size_t const chars_per_shard{(slab_budget / sizeof(SrcChar)) == 0u ? 1024u : (slab_budget / sizeof(SrcChar))};
	::std::size_t const nodes{scheduler_numa_nodes(sched)};

	auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
	::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
	::fast_io::cache_aligned_numa_buffer overflow_slabs[max_win_shards];
	::std::byte *slab_ptrs[max_win_shards]{};
	::std::size_t byte_lengths[max_win_shards]{};
	::fast_io::io_scatter_t scatters[max_win_shards]{};
	::std::size_t cuts[max_win_shards + 1u]{};

	::std::size_t cursor{0u};
	while (cursor < src_len)
	{
		cuts[0] = cursor;
		::std::size_t active_shards{};
		while (active_shards < win_shards && cuts[active_shards] < src_len)
		{
			::std::size_t const prev{cuts[active_shards]};
			::std::size_t const rem{src_len - prev};
			::std::size_t next_pos{rem <= chars_per_shard
									   ? src_len
									   : ::fast_io::details::parallel_io_impl::align_to_codepoint_boundary<SrcScheme>(
											 src_first, src_len, prev + chars_per_shard)};
			if (next_pos <= prev)
			{
				next_pos = src_len;
			}
			cuts[active_shards + 1u] = next_pos;
			++active_shards;
		}
		cursor = cuts[active_shards];

		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, active_shards, 1u}, opts,
			[&](::std::size_t sb, ::std::size_t se, ::std::size_t wid) noexcept {
				for (::std::size_t s{sb}; s != se; ++s)
				{
					::std::size_t const b{cuts[s]};
					::std::size_t const e{cuts[s + 1u]};
					if (b >= e)
					{
						byte_lengths[s] = 0u;
						continue;
					}
					::std::size_t const max_chars{
						::fast_io::details::parallel_io_impl::max_transcode_dst_chars<SrcChar, DstChar>(e - b)};
					::std::byte *const raw_slab{slab_pool.acquire_slot_buffer(
						slab_lease.owned, s, max_chars * sizeof(DstChar), choose_slab_numa_node(wid, nodes, opts), overflow_slabs[s])};
					slab_ptrs[s] = raw_slab;
					auto *out_b{reinterpret_cast<DstChar *>(raw_slab)};
					auto *out_e{::fast_io::details::codecvt::general_code_cvt_full<SrcScheme, DstScheme>(
						src_first + b, src_first + e, out_b)};
					byte_lengths[s] = static_cast<::std::size_t>(out_e - out_b) * sizeof(DstChar);
				}
			});

		::std::size_t n_sc{};
		for (::std::size_t s{}; s != active_shards; ++s)
		{
			if (byte_lengths[s] != 0u)
			{
				scatters[n_sc++] = {slab_ptrs[s], byte_lengths[s]};
			}
		}
		if (n_sc != 0u)
		{
			::fast_io::operations::decay::scatter_write_all_bytes_decay(outref, scatters, n_sc);
		}
	}
}
#endif

/**
 * @brief Emits a seekable `random_sequence_source` (`mnp::blake3_xof`, `mnp::aes_ctr_stream`) across workers into any sink!
 */
template <::fast_io::parallel_scheduler S, typename Dst, ::fast_io::random_sequence_source Gen>
FAST_IO_PARALLEL_NOINLINE inline ::std::size_t emit_random_sequence(
	S &sched, Dst &&dst, ::std::size_t dst_offset, Gen const &gen,
	::fast_io::parallel_io_options const &opts = {})
{
	::std::size_t const total{random_sequence_size_define(gen)};
	if (total == 0u)
	{
		if constexpr (::fast_io::random_commit_arena<Dst>)
		{
			::fast_io::operations::random_commit(dst, dst_offset);
		}
		return 0u;
	}
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		if constexpr (::fast_io::random_commit_arena<Dst>)
		{
			::fast_io::operations::random_commit(dst, dst_offset + total);
		}
		auto const sub{::fast_io::operations::random_subarena(dst, dst_offset, total)};
		::std::byte *const dptr{sub.ptr};
		if (::fast_io::operations::scheduler_is_single_threaded(sched) || total < 32768u)
		{
			random_sequence_read_at_define(gen, 0u, dptr, dptr + total);
			return total;
		}
		::std::size_t const grain{opts.grain != 0u ? opts.grain : (total >= (4u * 1024u * 1024u) ? 262144u : 65536u)};
		auto const pol{::fast_io::random_arena_policy<Dst>()};
		bool const use_nt{opts.force_non_temporal || (!pol.shared_file_mapping && total >= pol.non_temporal_store_threshold)};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, total, grain}, opts,
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				if (use_nt && (e - b) >= 4096u)
				{
					alignas(64)::std::byte l1_stage[4096];
					::std::size_t pos{b};
					while (pos < e)
					{
						::std::size_t const chunk{(e - pos) < sizeof(l1_stage) ? (e - pos) : sizeof(l1_stage)};
						random_sequence_read_at_define(gen, pos, l1_stage, l1_stage + chunk);
						::fast_io::operations::isa_tile_stream_store(dptr + pos, l1_stage, chunk);
						pos += chunk;
					}
					::fast_io::operations::isa_non_temporal_fence();
				}
				else
				{
					random_sequence_read_at_define(gen, b, dptr + b, dptr + e);
				}
			});
		return total;
	}
	else if constexpr (::fast_io::random_writable_sink<Dst>)
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		::std::size_t const grain{opts.grain != 0u ? opts.grain : 65536u};
		static constexpr ::std::size_t max_win{32u};
		::std::size_t const P{scheduler_concurrency_define(sched)};
		::std::size_t const win{P == 0u ? 1u : (P < max_win ? P : max_win)};
		auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
		::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
		::fast_io::cache_aligned_numa_buffer overflow_slabs[max_win];
		::std::size_t const nodes{scheduler_numa_nodes(sched)};
		for (::std::size_t base{}; base < total; base += win * grain)
		{
			::std::size_t const rem{total - base};
			::std::size_t const active{(rem + grain - 1u) / grain < win ? (rem + grain - 1u) / grain : win};
			run_parallel_range(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, active, 1u}, opts,
				[&](::std::size_t sb, ::std::size_t se, ::std::size_t wid) noexcept {
					for (::std::size_t s{sb}; s != se; ++s)
					{
						::std::size_t const off{base + s * grain};
						::std::size_t const len{(total - off < grain) ? (total - off) : grain};
						::std::byte *const buf{slab_pool.acquire_slot_buffer(
							slab_lease.owned, s, len, choose_slab_numa_node(wid, nodes, opts), overflow_slabs[s])};
						random_sequence_read_at_define(gen, off, buf, buf + len);
						::fast_io::operations::random_write_at(outref, dst_offset + off, buf, len);
					}
				});
		}
		return total;
	}
	else
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		using outref_t = ::std::remove_cvref_t<decltype(outref)>;
		if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
		{
			using out_ch = typename outref_t::output_char_type;
			auto *const cur{obuffer_curr(outref)};
			auto *const end{obuffer_end(outref)};
			::std::size_t const avail_bytes{static_cast<::std::size_t>(end - cur) * sizeof(out_ch)};
			if (total % sizeof(out_ch) == 0u && avail_bytes >= total)
			{
				auto *const dptr{reinterpret_cast<::std::byte *>(cur)};
				if (::fast_io::operations::scheduler_is_single_threaded(sched) || total < 32768u)
				{
					random_sequence_read_at_define(gen, 0u, dptr, dptr + total);
				}
				else
				{
					::std::size_t const grain{opts.grain != 0u ? opts.grain : 65536u};
					run_parallel_range(
						sched, ::fast_io::blocked_range<::std::size_t>{0u, total, grain}, opts,
						[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
							random_sequence_read_at_define(gen, b, dptr + b, dptr + e);
						});
				}
				obuffer_set_curr(outref, cur + (total / sizeof(out_ch)));
				return total;
			}
		}
		::std::size_t const slab_bytes{
			opts.grain != 0u ? opts.grain : ::fast_io::operations::scheduler_optimal_slab_bytes(sched)};
		static constexpr ::std::size_t max_win{64u};
		::std::size_t const P{scheduler_concurrency_define(sched)};
		::std::size_t const win{(P * 2u) < max_win ? (P * 2u == 0u ? 1u : P * 2u) : max_win};
		auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
		::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
		::fast_io::cache_aligned_numa_buffer overflow_slabs[max_win];
		::std::byte *ptrs[max_win]{};
		::std::size_t lens[max_win]{};
		::fast_io::io_scatter_t scatters[max_win]{};
		::std::size_t const nodes{scheduler_numa_nodes(sched)};
		for (::std::size_t base{}; base < total; base += win * slab_bytes)
		{
			::std::size_t const rem{total - base};
			::std::size_t const active{(rem + slab_bytes - 1u) / slab_bytes < win ? (rem + slab_bytes - 1u) / slab_bytes : win};
			run_parallel_range(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, active, 1u}, opts,
				[&](::std::size_t sb, ::std::size_t se, ::std::size_t wid) noexcept {
					for (::std::size_t s{sb}; s != se; ++s)
					{
						::std::size_t const off{base + s * slab_bytes};
						::std::size_t const len{(total - off < slab_bytes) ? (total - off) : slab_bytes};
						::std::byte *const buf{slab_pool.acquire_slot_buffer(
							slab_lease.owned, s, len, choose_slab_numa_node(wid, nodes, opts), overflow_slabs[s])};
						ptrs[s] = buf;
						lens[s] = len;
						random_sequence_read_at_define(gen, off, buf, buf + len);
					}
				});
			for (::std::size_t s{}; s != active; ++s)
			{
				scatters[s] = {ptrs[s], lens[s]};
			}
			::fast_io::operations::decay::scatter_write_all_bytes_decay(outref, scatters, active);
		}
		return total;
	}
}

/**
 * @brief Lock-free pool of pre-faulted L3-friendly wave arenas to eliminate per-call `mmap`/`munmap` page faults and TLB shootdowns.
 */
struct persistent_wave_arena_pool
{
	static constexpr ::std::size_t num_slots{6u};
	::std::atomic<::std::uint32_t> in_use{0u};
	::fast_io::cache_aligned_numa_buffer slots[num_slots];

	inline ::std::size_t acquire(::std::size_t needed_bytes)
	{
		::std::uint32_t m{in_use.load(::std::memory_order_relaxed)};
		for (;;)
		{
			::std::uint32_t const free_bits{(~m) & ((static_cast<::std::uint32_t>(1u) << num_slots) - 1u)};
			if (free_bits == 0u)
			{
				return num_slots;
			}
			::std::size_t idx{num_slots};
			for (::std::size_t i{}; i != num_slots; ++i)
			{
				if ((free_bits & (static_cast<::std::uint32_t>(1u) << i)) != 0u)
				{
					idx = i;
					break;
				}
			}
			::std::uint32_t const next{m | (static_cast<::std::uint32_t>(1u) << idx)};
			if (in_use.compare_exchange_weak(m, next, ::std::memory_order_acquire, ::std::memory_order_relaxed))
			{
				if (slots[idx].size() < needed_bytes)
				{
					slots[idx].resize_uninitialized(needed_bytes, 0u);
				}
				return idx;
			}
		}
	}

	inline void release(::std::size_t idx) noexcept
	{
		if (idx < num_slots)
		{
			in_use.fetch_and(~(static_cast<::std::uint32_t>(1u) << idx), ::std::memory_order_release);
		}
	}
};

struct persistent_wave_arena_lease
{
	persistent_wave_arena_pool *pool{};
	::std::size_t slot{persistent_wave_arena_pool::num_slots};
	::fast_io::cache_aligned_numa_buffer fallback;
	::fast_io::cache_aligned_numa_buffer *buf{};

	inline explicit persistent_wave_arena_lease(::std::size_t needed_bytes)
	{
		static persistent_wave_arena_pool g_pool{};
		pool = __builtin_addressof(g_pool);
		slot = pool->acquire(needed_bytes);
		if (slot < persistent_wave_arena_pool::num_slots)
		{
			buf = __builtin_addressof(pool->slots[slot]);
		}
		else
		{
			fallback.resize_uninitialized(needed_bytes, 0u);
			buf = __builtin_addressof(fallback);
		}
	}
	persistent_wave_arena_lease(persistent_wave_arena_lease const &) = delete;
	persistent_wave_arena_lease &operator=(persistent_wave_arena_lease const &) = delete;
	inline ~persistent_wave_arena_lease() noexcept
	{
		if (pool != nullptr)
		{
			pool->release(slot);
		}
	}
	[[nodiscard]] inline ::std::byte *data() noexcept
	{
		return buf->data();
	}
	[[nodiscard]] inline ::std::size_t capacity() const noexcept
	{
		return buf->size();
	}
};

/**
 * @brief Parallelizes any `random_access_transcoder` or `boundary_synchronizable_transcoder` engine directly into `ChildSink`!
 * @return Number of `from_value_type` source units consumed by parallel workers (any trailing partial block is returned to caller).
 */
template <::fast_io::parallel_scheduler S, typename Engine, typename ChildSink>
	requires(::fast_io::random_access_transcoder<Engine> || ::fast_io::boundary_synchronizable_transcoder<Engine>)
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#elif __has_cpp_attribute(msvc::noinline)
[[msvc::noinline]]
#endif
inline ::std::size_t transcode_engine_parallel_units(
	S &sched,
	Engine &eng,
	typename ::std::remove_cvref_t<Engine>::from_value_type const *in_first,
	typename ::std::remove_cvref_t<Engine>::from_value_type const *in_last,
	ChildSink &child_sink,
	::std::size_t dst_byte_offset,
	::std::size_t *produced_bytes_out,
	::fast_io::parallel_io_options const &opts = {},
	bool exact_clean_end = false)
{
	using engine_t = ::std::remove_cvref_t<Engine>;
	using from_t = typename engine_t::from_value_type;
	using to_t = typename engine_t::to_value_type;
	::std::size_t const in_units{static_cast<::std::size_t>(in_last - in_first)};
	if (produced_bytes_out != nullptr)
	{
		*produced_bytes_out = 0u;
	}
	if (in_units == 0u || ::fast_io::operations::scheduler_is_single_threaded(sched) || (in_units * sizeof(from_t) < 32768u))
	{
		return 0u;
	}

	if constexpr (::fast_io::random_access_transcoder<engine_t>)
	{
		if constexpr (requires { { transcode_block_aligned_define(eng) } noexcept -> ::std::same_as<bool>; })
		{
			if (!transcode_block_aligned_define(eng))
			{
				return 0u;
			}
		}
		constexpr auto ratio{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, engine_t>)};
		static_assert(ratio.from_units != 0u && ratio.to_units != 0u);
		::std::size_t n_blocks{in_units / ratio.from_units};
		if constexpr (requires { transcode_keep_final_block_serial_define(::fast_io::io_reserve_type<char, engine_t>); })
		{
			if (!exact_clean_end && n_blocks != 0u && (in_units % ratio.from_units) == 0u)
			{
				--n_blocks;
			}
		}
		if (n_blocks < 16u)
		{
			return 0u;
		}
		::std::size_t const consumed_units{n_blocks * ratio.from_units};
		::std::size_t const out_units{n_blocks * ratio.to_units};
		::std::size_t const out_bytes{out_units * sizeof(to_t)};
		constexpr bool block_noexcept{noexcept(transcode_at_block_define(
			eng, ::std::uint_least64_t{0u}, in_first, in_first, static_cast<to_t *>(nullptr), static_cast<to_t *>(nullptr)))};
		::std::size_t const blocks_per_grain{
			(opts.grain != 0u ? opts.grain : 65536u) / (ratio.from_units * sizeof(from_t)) == 0u
				? 16u
				: ((opts.grain != 0u ? opts.grain : 65536u) / (ratio.from_units * sizeof(from_t)))};

		auto finish_advance = [&]() {
			if constexpr (requires { transcode_advance_blocks_define(eng, ::std::uint_least64_t{0u}); })
			{
				transcode_advance_blocks_define(eng, static_cast<::std::uint_least64_t>(n_blocks));
			}
			if (produced_bytes_out != nullptr)
			{
				*produced_bytes_out = out_bytes;
			}
		};

		// Zero-scratch direct path 1: `ChildSink` is a `random_output_arena`!
		if constexpr (::fast_io::random_output_arena<ChildSink>)
		{
			if constexpr (::fast_io::random_commit_arena<ChildSink>)
			{
				::fast_io::operations::random_commit(child_sink, dst_byte_offset + out_bytes);
			}
			auto const sub{::fast_io::operations::random_subarena(child_sink, dst_byte_offset, out_bytes)};
			auto *const out_base{reinterpret_cast<to_t *>(sub.ptr)};
			::std::atomic<bool> failed{false};
			run_parallel_range(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, n_blocks, blocks_per_grain}, opts,
				[&](::std::size_t bb, ::std::size_t be, ::std::size_t) noexcept {
					if constexpr (block_noexcept)
					{
						transcode_at_block_define(
							eng, static_cast<::std::uint_least64_t>(bb),
							in_first + bb * ratio.from_units, in_first + be * ratio.from_units,
							out_base + bb * ratio.to_units, out_base + be * ratio.to_units);
					}
					else
					{
#if defined(__cpp_exceptions)
						if (failed.load(::std::memory_order_relaxed))
						{
							return;
						}
						try
						{
							transcode_at_block_define(
								eng, static_cast<::std::uint_least64_t>(bb),
								in_first + bb * ratio.from_units, in_first + be * ratio.from_units,
								out_base + bb * ratio.to_units, out_base + be * ratio.to_units);
						}
						catch (...)
						{
							failed.store(true, ::std::memory_order_relaxed);
						}
#else
						transcode_at_block_define(
							eng, static_cast<::std::uint_least64_t>(bb),
							in_first + bb * ratio.from_units, in_first + be * ratio.from_units,
							out_base + bb * ratio.to_units, out_base + be * ratio.to_units);
#endif
					}
				});
			if (failed.load(::std::memory_order_relaxed)) [[unlikely]]
			{
				::fast_io::throw_parse_code(::fast_io::parse_code::invalid);
			}
			finish_advance();
			return consumed_units;
		}
		else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<ChildSink>)
		{
			decltype(auto) outref{::fast_io::operations::output_stream_ref(child_sink)};
			using outref_t = ::std::remove_cvref_t<decltype(outref)>;
			// Zero-scratch direct path 2: `outref` is an immediate obuffer (`obuffer_view`) with sufficient capacity!
			if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
			{
				using out_ch = typename outref_t::output_char_type;
				auto *const cur{obuffer_curr(outref)};
				auto *const end{obuffer_end(outref)};
				::std::size_t const avail_bytes{static_cast<::std::size_t>(end - cur) * sizeof(out_ch)};
				if (out_bytes % sizeof(out_ch) == 0u && avail_bytes >= out_bytes && alignof(out_ch) >= alignof(to_t))
				{
					auto *const out_base{reinterpret_cast<to_t *>(cur)};
					::std::atomic<bool> failed{false};
					run_parallel_range(
						sched, ::fast_io::blocked_range<::std::size_t>{0u, n_blocks, blocks_per_grain}, opts,
						[&](::std::size_t bb, ::std::size_t be, ::std::size_t) noexcept {
							if constexpr (block_noexcept)
							{
								transcode_at_block_define(
									eng, static_cast<::std::uint_least64_t>(bb),
									in_first + bb * ratio.from_units, in_first + be * ratio.from_units,
									out_base + bb * ratio.to_units, out_base + be * ratio.to_units);
							}
							else
							{
#if defined(__cpp_exceptions)
								if (failed.load(::std::memory_order_relaxed))
								{
									return;
								}
								try
								{
									transcode_at_block_define(
										eng, static_cast<::std::uint_least64_t>(bb),
										in_first + bb * ratio.from_units, in_first + be * ratio.from_units,
										out_base + bb * ratio.to_units, out_base + be * ratio.to_units);
								}
								catch (...)
								{
									failed.store(true, ::std::memory_order_relaxed);
								}
#else
								transcode_at_block_define(
									eng, static_cast<::std::uint_least64_t>(bb),
									in_first + bb * ratio.from_units, in_first + be * ratio.from_units,
									out_base + bb * ratio.to_units, out_base + be * ratio.to_units);
#endif
							}
						});
					if (failed.load(::std::memory_order_relaxed)) [[unlikely]]
					{
						::fast_io::throw_parse_code(::fast_io::parse_code::invalid);
					}
					obuffer_set_curr(outref, cur + (out_bytes / sizeof(out_ch)));
					finish_advance();
					return consumed_units;
				}
			}

			// Windowed NUMA slab path for arbitrary sequential streams (`native_file`, pipe, `ostring_ref`, etc.)!
			static constexpr ::std::size_t max_win{64u};
			::std::size_t const P{scheduler_concurrency_define(sched)};
			::std::size_t const win{(P * 2u) < max_win ? (P * 2u == 0u ? 1u : P * 2u) : max_win};
			auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
			::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
			::fast_io::cache_aligned_numa_buffer overflow_slabs[max_win];
			::std::byte *ptrs[max_win]{};
			::std::size_t lens[max_win]{};
			::fast_io::io_scatter_t scatters[max_win]{};
			::std::size_t const nodes{scheduler_numa_nodes(sched)};
			::std::atomic<bool> failed{false};

			for (::std::size_t base_blk{}; base_blk < n_blocks; base_blk += win * blocks_per_grain)
			{
				::std::size_t const rem_blk{n_blocks - base_blk};
				::std::size_t const active{
					(rem_blk + blocks_per_grain - 1u) / blocks_per_grain < win
						? (rem_blk + blocks_per_grain - 1u) / blocks_per_grain
						: win};
				run_parallel_range(
					sched, ::fast_io::blocked_range<::std::size_t>{0u, active, 1u}, opts,
					[&](::std::size_t sb, ::std::size_t se, ::std::size_t wid) noexcept {
						for (::std::size_t s{sb}; s != se; ++s)
						{
							::std::size_t const bb{base_blk + s * blocks_per_grain};
							::std::size_t const cnt{(n_blocks - bb < blocks_per_grain) ? (n_blocks - bb) : blocks_per_grain};
							::std::size_t const bytes{cnt * ratio.to_units * sizeof(to_t)};
							::std::byte *const raw{slab_pool.acquire_slot_buffer(
								slab_lease.owned, s, bytes, choose_slab_numa_node(wid, nodes, opts), overflow_slabs[s])};
							ptrs[s] = raw;
							lens[s] = bytes;
							auto *const ob{reinterpret_cast<to_t *>(raw)};
							if constexpr (block_noexcept)
							{
								transcode_at_block_define(
									eng, static_cast<::std::uint_least64_t>(bb),
									in_first + bb * ratio.from_units, in_first + (bb + cnt) * ratio.from_units,
									ob, ob + cnt * ratio.to_units);
							}
							else
							{
#if defined(__cpp_exceptions)
								if (!failed.load(::std::memory_order_relaxed))
								{
									try
									{
										transcode_at_block_define(
											eng, static_cast<::std::uint_least64_t>(bb),
											in_first + bb * ratio.from_units, in_first + (bb + cnt) * ratio.from_units,
											ob, ob + cnt * ratio.to_units);
									}
									catch (...)
									{
										failed.store(true, ::std::memory_order_relaxed);
									}
								}
#else
								transcode_at_block_define(
									eng, static_cast<::std::uint_least64_t>(bb),
									in_first + bb * ratio.from_units, in_first + (bb + cnt) * ratio.from_units,
									ob, ob + cnt * ratio.to_units);
#endif
							}
						}
					});
				if (failed.load(::std::memory_order_relaxed)) [[unlikely]]
				{
					::fast_io::throw_parse_code(::fast_io::parse_code::invalid);
				}
				for (::std::size_t s{}; s != active; ++s)
				{
					scatters[s] = {ptrs[s], lens[s]};
				}
				::fast_io::operations::decay::scatter_write_all_bytes_decay(outref, scatters, active);
			}
			finish_advance();
			return consumed_units;
		}
		else
		{
			return 0u;
		}
	}
	else
	{
		// `boundary_synchronizable_transcoder`: UTF-8/16/32, UTF8<->GBK, GB18030/Latin1/EBCDIC, LF<->CRLF!
		// Keep final scalar/CRLF boundary clean by syncing up to `in_units`; if last unit could be a trailing CR
		// before future LF on an open stream, caller passes complete chunk or reserves 1 trailing unit when open!
		::std::size_t const safe_end{transcode_sync_boundary_define(eng, in_first, in_last, in_units)};
		(void)safe_end;
		// Reserve last 4 units for serial tail so stateful cross-call trailing lead bytes / CR (`\r` before next `\n`)
		// behave 100% identically to single-threaded streaming!
		if (in_units <= 32u)
		{
			return 0u;
		}
		::std::size_t const usable_limit{
			exact_clean_end
				? in_units
				: transcode_sync_boundary_define(eng, in_first, in_last, in_units - 8u)};
		if (usable_limit < 16u || usable_limit > in_units)
		{
			return 0u;
		}

		::std::size_t const P{scheduler_concurrency_define(sched)};
		::std::size_t const nodes{scheduler_numa_nodes(sched)};

		// Fast path 0: Concept-driven `exact_two_pass_transcoder<engine_t>` (`UTF-8 -> UTF-16`, `UTF-16 -> UTF-8`, etc.)
		// into EITHER `random_output_arena` OR immediate `obuffer` (`obuffer_view`) with ZERO scratch slabs and ZERO `memcpy`!
		if constexpr (::fast_io::exact_two_pass_transcoder<engine_t>)
		{
			::std::byte *direct_dst{};
			::std::size_t direct_cap{};
			bool is_obuf_direct{false};
			if constexpr (::fast_io::random_output_arena<ChildSink>)
			{
				::std::size_t const tot_cap{::fast_io::random_output_size(child_sink)};
				if (dst_byte_offset <= tot_cap)
				{
					direct_dst = ::fast_io::random_output_data(child_sink) + dst_byte_offset;
					direct_cap = tot_cap - dst_byte_offset;
				}
			}
			else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<ChildSink>)
			{
				decltype(auto) outref_chk{::fast_io::operations::output_stream_ref(child_sink)};
				using outref_chk_t = ::std::remove_cvref_t<decltype(outref_chk)>;
				if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_chk_t>)
				{
					using out_ch = typename outref_chk_t::output_char_type;
					auto *const cur{obuffer_curr(outref_chk)};
					auto *const end{obuffer_end(outref_chk)};
					direct_dst = reinterpret_cast<::std::byte *>(cur);
					direct_cap = static_cast<::std::size_t>(end - cur) * sizeof(out_ch);
					is_obuf_direct = true;
				}
			}
			if (direct_dst != nullptr && direct_cap != 0u)
			{
				static constexpr ::std::size_t max_shards{128u};
				::std::size_t const shards{(P * 4u) < max_shards ? (P * 4u == 0u ? 1u : P * 4u) : max_shards};
				::std::size_t cuts[max_shards + 1u]{};
				cuts[0] = 0u;
				cuts[shards] = usable_limit;
				::std::size_t const step{usable_limit / shards};
				for (::std::size_t s{1u}; s < shards; ++s)
				{
					::std::size_t cand{s * step};
					if (cand < cuts[s - 1u])
					{
						cand = cuts[s - 1u];
					}
					::std::size_t synced{transcode_sync_boundary_define(eng, in_first, in_first + usable_limit, cand)};
					cuts[s] = synced <= usable_limit ? synced : usable_limit;
				}
				::std::size_t out_counts[max_shards]{};
				::std::size_t out_offs[max_shards]{};
				::std::atomic<bool> all_valid{true};
				run_parallel_range(
					sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
					[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
						for (::std::size_t s{sb}; s != se; ++s)
						{
							::std::size_t const b{cuts[s]};
							::std::size_t const e{cuts[s + 1u]};
							if (b >= e)
							{
								out_counts[s] = 0u;
								continue;
							}
							::std::size_t cnt{};
							if (!transcode_count_output_bytes_define(eng, in_first + b, in_first + e, cnt)) [[unlikely]]
							{
								all_valid.store(false, ::std::memory_order_relaxed);
								out_counts[s] = 0u;
								return;
							}
							out_counts[s] = cnt;
						}
					});
				if (all_valid.load(::std::memory_order_relaxed)) [[likely]]
				{
					::std::size_t const total_bytes{::fast_io::operations::parallel_prefix_sum(sched, out_counts, out_offs, shards)};
					if (total_bytes <= direct_cap)
					{
						if constexpr (::fast_io::random_commit_arena<ChildSink>)
						{
							::fast_io::operations::random_commit(child_sink, dst_byte_offset + total_bytes);
						}
						run_parallel_range(
							sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
							[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
								for (::std::size_t s{sb}; s != se; ++s)
								{
									::std::size_t const b{cuts[s]};
									::std::size_t const e{cuts[s + 1u]};
									if (b < e)
									{
										transcode_validated_emit_bytes_define(
											eng, in_first + b, in_first + e, direct_dst + out_offs[s]);
									}
								}
							});
						if (is_obuf_direct)
						{
							if constexpr (!::fast_io::random_output_arena<ChildSink> &&
										  ::fast_io::operations::defines::has_output_or_io_stream_ref_define<ChildSink>)
							{
								decltype(auto) outref_adv{::fast_io::operations::output_stream_ref(child_sink)};
								using outref_adv_t = ::std::remove_cvref_t<decltype(outref_adv)>;
								if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_adv_t>)
								{
									using out_ch = typename outref_adv_t::output_char_type;
									obuffer_set_curr(outref_adv, obuffer_curr(outref_adv) + (total_bytes / sizeof(out_ch)));
								}
							}
						}
						if (produced_bytes_out != nullptr)
						{
							*produced_bytes_out = total_bytes;
						}
						return usable_limit;
					}
				}
			}
		}

		if constexpr (::fast_io::random_writable_sink<ChildSink>)
		{
			static constexpr ::std::size_t max_shards{128u};
			::std::size_t const shards{(P * 4u) < max_shards ? (P * 4u == 0u ? 1u : P * 4u) : max_shards};
			::std::size_t cuts[max_shards + 1u]{};
			cuts[0] = 0u;
			cuts[shards] = usable_limit;
			::std::size_t const step{usable_limit / shards};
			for (::std::size_t s{1u}; s < shards; ++s)
			{
				::std::size_t cand{s * step};
				if (cand < cuts[s - 1u])
				{
					cand = cuts[s - 1u];
				}
				::std::size_t synced{transcode_sync_boundary_define(eng, in_first, in_first + usable_limit, cand)};
				cuts[s] = synced <= usable_limit ? synced : usable_limit;
			}
			auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
			::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
			::fast_io::cache_aligned_numa_buffer overflow_slabs[max_shards];
			::std::byte *ptrs[max_shards]{};
			::std::size_t byte_lens[max_shards]{};
			::std::size_t byte_offs[max_shards]{};

			run_parallel_range(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
				[&](::std::size_t sb, ::std::size_t se, ::std::size_t wid) noexcept {
					for (::std::size_t s{sb}; s != se; ++s)
					{
						::std::size_t const b{cuts[s]};
						::std::size_t const e{cuts[s + 1u]};
						if (b >= e)
						{
							byte_lens[s] = 0u;
							continue;
						}
						::std::size_t const max_out{
							transcode_max_expansion_define(::fast_io::io_reserve_type<char, engine_t>, e - b)};
						::std::byte *const raw{slab_pool.acquire_slot_buffer(
							slab_lease.owned, s, max_out * sizeof(to_t), choose_slab_numa_node(wid, nodes, opts), overflow_slabs[s])};
						ptrs[s] = raw;
						auto *const ob{reinterpret_cast<to_t *>(raw)};
						auto *const oe{ob + max_out};
						auto local_eng{transcode_fresh_engine_define(eng)};
#if defined(__cpp_exceptions)
						try
						{
							auto const r1{transcode_process_define(local_eng, in_first + b, in_first + e, ob, oe)};
							auto const r2{transcode_finish_define(local_eng, r1.to_next, oe)};
							byte_lens[s] = static_cast<::std::size_t>(r2.to_next - ob) * sizeof(to_t);
						}
						catch (...)
						{
							byte_lens[s] = 0u;
						}
#else
						auto const r1{transcode_process_define(local_eng, in_first + b, in_first + e, ob, oe)};
						auto const r2{transcode_finish_define(local_eng, r1.to_next, oe)};
						byte_lens[s] = static_cast<::std::size_t>(r2.to_next - ob) * sizeof(to_t);
#endif
					}
				});

			::std::size_t const total_bytes{::fast_io::operations::parallel_prefix_sum(sched, byte_lens, byte_offs, shards)};
			if constexpr (::fast_io::random_commit_arena<ChildSink>)
			{
				::fast_io::operations::random_commit(child_sink, dst_byte_offset + total_bytes);
			}
			run_parallel_range(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
				[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
					for (::std::size_t s{sb}; s != se; ++s)
					{
						if (byte_lens[s] != 0u)
						{
							::fast_io::operations::random_write_at(
								child_sink, dst_byte_offset + byte_offs[s], ptrs[s], byte_lens[s]);
						}
					}
				});
			if (produced_bytes_out != nullptr)
			{
				*produced_bytes_out = total_bytes;
			}
			return usable_limit;
		}
		else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<ChildSink>)
		{
			decltype(auto) outref{::fast_io::operations::output_stream_ref(child_sink)};
			static constexpr ::std::size_t max_win{64u};
			::std::size_t const win{(P * 2u) < max_win ? (P * 2u == 0u ? 1u : P * 2u) : max_win};
			::std::size_t const slab_budget{
				opts.grain != 0u ? opts.grain : ::fast_io::operations::scheduler_optimal_slab_bytes(sched)};
			::std::size_t const units_per{(slab_budget / sizeof(from_t)) < 256u ? 256u : (slab_budget / sizeof(from_t))};

			auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
			::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
			::fast_io::cache_aligned_numa_buffer overflow_slabs[max_win];
			::std::byte *ptrs[max_win]{};
			::std::size_t byte_lens[max_win]{};
			::fast_io::io_scatter_t scatters[max_win]{};
			::std::size_t cuts[max_win + 1u]{};
			::std::size_t total_produced{};

			::std::size_t cursor{};
			while (cursor < usable_limit)
			{
				cuts[0] = cursor;
				::std::size_t active{};
				while (active < win && cuts[active] < usable_limit)
				{
					::std::size_t const prev{cuts[active]};
					::std::size_t const rem{usable_limit - prev};
					::std::size_t next_p{
						rem <= units_per
							? usable_limit
							: transcode_sync_boundary_define(eng, in_first, in_first + usable_limit, prev + units_per)};
					if (next_p <= prev || next_p > usable_limit)
					{
						next_p = usable_limit;
					}
					cuts[active + 1u] = next_p;
					++active;
				}
				cursor = cuts[active];

				run_parallel_range(
					sched, ::fast_io::blocked_range<::std::size_t>{0u, active, 1u}, opts,
					[&](::std::size_t sb, ::std::size_t se, ::std::size_t wid) noexcept {
						for (::std::size_t s{sb}; s != se; ++s)
						{
							::std::size_t const b{cuts[s]};
							::std::size_t const e{cuts[s + 1u]};
							if (b >= e)
							{
								byte_lens[s] = 0u;
								continue;
							}
							::std::size_t const max_out{
								transcode_max_expansion_define(::fast_io::io_reserve_type<char, engine_t>, e - b)};
							::std::byte *const raw{slab_pool.acquire_slot_buffer(
								slab_lease.owned, s, max_out * sizeof(to_t), choose_slab_numa_node(wid, nodes, opts), overflow_slabs[s])};
							ptrs[s] = raw;
							auto *const ob{reinterpret_cast<to_t *>(raw)};
							auto *const oe{ob + max_out};
							auto local_eng{transcode_fresh_engine_define(eng)};
#if defined(__cpp_exceptions)
							try
							{
								auto const r1{transcode_process_define(local_eng, in_first + b, in_first + e, ob, oe)};
								auto const r2{transcode_finish_define(local_eng, r1.to_next, oe)};
								byte_lens[s] = static_cast<::std::size_t>(r2.to_next - ob) * sizeof(to_t);
							}
							catch (...)
							{
								byte_lens[s] = 0u;
							}
#else
							auto const r1{transcode_process_define(local_eng, in_first + b, in_first + e, ob, oe)};
							auto const r2{transcode_finish_define(local_eng, r1.to_next, oe)};
							byte_lens[s] = static_cast<::std::size_t>(r2.to_next - ob) * sizeof(to_t);
#endif
						}
					});

				::std::size_t n_sc{};
				::std::size_t win_total{};
				::std::size_t win_offs[max_win]{};
				for (::std::size_t s{}; s != active; ++s)
				{
					win_offs[s] = win_total;
					if (byte_lens[s] != 0u)
					{
						scatters[n_sc++] = {ptrs[s], byte_lens[s]};
						win_total += byte_lens[s];
						total_produced += byte_lens[s];
					}
				}
				if (n_sc != 0u)
				{
					bool did_par_obuf{false};
					using outref_t = ::std::remove_cvref_t<decltype(outref)>;
					if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
					{
						using out_ch = typename outref_t::output_char_type;
						auto *const cur{obuffer_curr(outref)};
						auto *const end{obuffer_end(outref)};
						::std::size_t const avail_b{static_cast<::std::size_t>(end - cur) * sizeof(out_ch)};
						if (win_total >= 131072u && win_total <= avail_b && (win_total % sizeof(out_ch)) == 0u)
						{
							auto *const dst_b{reinterpret_cast<::std::byte *>(cur)};
							run_parallel_range(
								sched, ::fast_io::blocked_range<::std::size_t>{0u, active, 1u}, opts,
								[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
									for (::std::size_t s{sb}; s != se; ++s)
									{
										if (byte_lens[s] != 0u)
										{
											::fast_io::details::non_overlapped_copy_n(ptrs[s], byte_lens[s], dst_b + win_offs[s]);
										}
									}
								});
							obuffer_set_curr(outref, cur + (win_total / sizeof(out_ch)));
							did_par_obuf = true;
						}
					}
					if (!did_par_obuf)
					{
						::fast_io::operations::decay::scatter_write_all_bytes_decay(outref, scatters, n_sc);
					}
				}
			}
			if (produced_bytes_out != nullptr)
			{
				*produced_bytes_out = total_produced;
			}
			return usable_limit;
		}
		else
		{
			return 0u;
		}
	}
}

template <typename U>
[[nodiscard]] inline constexpr decltype(auto) unwrap_transcoder_child(U &u) noexcept
{
	using clean_t = ::std::remove_cvref_t<U>;
	if constexpr (::fast_io::details::is_parallel_hint_v<clean_t>)
	{
		return unwrap_transcoder_child(u.get());
	}
	else if constexpr (::fast_io::async::annotated_operand<U>)
	{
		return unwrap_transcoder_child(u.get());
	}
	else
	{
		return (u);
	}
}

template <typename T>
consteval bool is_otranscoder_like_fn() noexcept
{
	using clean_t = ::std::remove_cvref_t<T>;
	if constexpr (is_stock_otranscoder_v<clean_t> || is_stock_iotranscoder_v<clean_t>)
	{
		return true;
	}
	else if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_t>)
	{
		using owner_t = ::std::remove_cvref_t<decltype(::fast_io::details::transcode_parallel_access::peek(::std::declval<clean_t const &>()))>;
		return is_stock_otranscoder_v<owner_t> || is_stock_iotranscoder_v<owner_t>;
	}
	else
	{
		return false;
	}
}

template <typename T>
consteval bool is_itranscoder_like_fn() noexcept
{
	using clean_t = ::std::remove_cvref_t<T>;
	if constexpr (is_stock_itranscoder_v<clean_t> || is_stock_iotranscoder_v<clean_t>)
	{
		return true;
	}
	else if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_t>)
	{
		using owner_t = ::std::remove_cvref_t<decltype(::fast_io::details::transcode_parallel_access::peek(::std::declval<clean_t const &>()))>;
		return is_stock_itranscoder_v<owner_t> || is_stock_iotranscoder_v<owner_t>;
	}
	else
	{
		return false;
	}
}

template <typename Adapter>
inline bool otranscoder_adapter_is_clean_open(Adapter &adapter) noexcept
{
	using clean_ad = ::std::remove_cvref_t<Adapter>;
	if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_ad>)
	{
		return otranscoder_adapter_is_clean_open(::fast_io::details::transcode_parallel_access::unwrap(adapter));
	}
	else if constexpr (is_stock_iotranscoder_v<clean_ad>)
	{
		return otranscoder_adapter_is_clean_open(adapter.output);
	}
	else if constexpr (is_stock_otranscoder_v<clean_ad>)
	{
		if (adapter.state != ::fast_io::otranscoder_state::open ||
			adapter.public_buffer.buffer_begin != adapter.public_buffer.buffer_curr ||
			adapter.source_remainder.size != 0u)
		{
			return false;
		}
		if constexpr (clean_ad::assemble_wire_units)
		{
			if (adapter.wire_remainder.size != 0u)
			{
				return false;
			}
		}
		return true;
	}
	else
	{
		return false;
	}
}

template <typename Adapter>
inline constexpr decltype(auto) unwrap_to_stock_otranscoder(Adapter &adapter) noexcept
{
	using clean_ad = ::std::remove_cvref_t<Adapter>;
	if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_ad>)
	{
		return unwrap_to_stock_otranscoder(::fast_io::details::transcode_parallel_access::unwrap(adapter));
	}
	else if constexpr (is_stock_iotranscoder_v<clean_ad>)
	{
		return (adapter.output);
	}
	else
	{
		return (adapter);
	}
}

template <typename Adapter>
inline constexpr decltype(auto) unwrap_to_stock_itranscoder(Adapter &adapter) noexcept
{
	using clean_ad = ::std::remove_cvref_t<Adapter>;
	if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_ad>)
	{
		return unwrap_to_stock_itranscoder(::fast_io::details::transcode_parallel_access::unwrap(adapter));
	}
	else if constexpr (is_stock_iotranscoder_v<clean_ad>)
	{
		return (adapter.input);
	}
	else
	{
		return (adapter);
	}
}

[[nodiscard]] inline constexpr ::std::size_t gcd_size(::std::size_t a, ::std::size_t b) noexcept
{
	while (b != 0u)
	{
		::std::size_t const r{a % b};
		a = b;
		b = r;
	}
	return a;
}

/**
 * @brief Fast Path S1: L1D-cache-fused single-pass 2-stage stacked `random_access_transcoder` -> `random_access_transcoder` -> LeafSink!
 * @details Transforms `Outer` -> stack-resident 16 KiB L1D tile -> `Inner` -> direct offset in `LeafSink`
 *          (with optional dual-tile AVX2 non-temporal streaming for large final output buffers >= 8 MiB)
 *          with ZERO intermediate heap allocation and ZERO cross-core DRAM traffic!
 */
template <::fast_io::parallel_scheduler S, typename OuterEng, typename InnerEng, typename LeafSink>
	requires(::fast_io::random_access_transcoder<OuterEng> && ::fast_io::random_access_transcoder<InnerEng>)
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#elif __has_cpp_attribute(msvc::noinline)
[[msvc::noinline]]
#endif
inline ::std::size_t try_fused_two_stage_random_transcode(
	S &sched, OuterEng &eng1, InnerEng &eng2,
	typename ::std::remove_cvref_t<OuterEng>::from_value_type const *in_first,
	::std::size_t in_units, LeafSink &leaf_sink, ::fast_io::parallel_io_options const &opts,
	::std::size_t dst_byte_offset = 0u,
	::std::size_t *produced_bytes_out = nullptr,
	bool keep_final_superblock = true,
	bool allow_nt_leaf = true)
{
	using e1_t = ::std::remove_cvref_t<OuterEng>;
	using e2_t = ::std::remove_cvref_t<InnerEng>;
	using from1_t = typename e1_t::from_value_type;
	using to1_t = typename e1_t::to_value_type;
	using from2_t = typename e2_t::from_value_type;
	using to2_t = typename e2_t::to_value_type;

	if (produced_bytes_out != nullptr)
	{
		*produced_bytes_out = 0u;
	}
	if constexpr (requires { { transcode_block_aligned_define(eng1) } noexcept -> ::std::same_as<bool>; })
	{
		if (!transcode_block_aligned_define(eng1))
		{
			return 0u;
		}
	}
	if constexpr (requires { { transcode_block_aligned_define(eng2) } noexcept -> ::std::same_as<bool>; })
	{
		if (!transcode_block_aligned_define(eng2))
		{
			return 0u;
		}
	}

	constexpr auto r1{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, e1_t>)};
	constexpr auto r2{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, e2_t>)};
	if constexpr (r1.from_units == 0u || r1.to_units == 0u || r2.from_units == 0u || r2.to_units == 0u)
	{
		return 0u;
	}
	else
	{
		constexpr ::std::size_t t1_b{r1.to_units * sizeof(to1_t)};
		constexpr ::std::size_t f2_b{r2.from_units * sizeof(from2_t)};
		constexpr ::std::size_t g{gcd_size(t1_b, f2_b)};
		constexpr ::std::size_t k1{f2_b / g};
		constexpr ::std::size_t k2{t1_b / g};
		constexpr ::std::size_t in_step_u{k1 * r1.from_units};
		constexpr ::std::size_t mid_step_b{k1 * t1_b};
		constexpr ::std::size_t out_step_u{k2 * r2.to_units};
		constexpr ::std::size_t out_step_b{out_step_u * sizeof(to2_t)};
		constexpr ::std::size_t max_step_b{mid_step_b > out_step_b ? mid_step_b : out_step_b};
		constexpr ::std::size_t tile_cap_b{16384u};
		if constexpr (mid_step_b == 0u || max_step_b > tile_cap_b || (mid_step_b % alignof(to1_t)) != 0u || (mid_step_b % alignof(from2_t)) != 0u)
		{
			return 0u;
		}
		else
		{
			::std::size_t n_super{in_units / in_step_u};
			if constexpr (requires { transcode_keep_final_block_serial_define(::fast_io::io_reserve_type<char, e1_t>); } || requires { transcode_keep_final_block_serial_define(::fast_io::io_reserve_type<char, e2_t>); })
			{
				if (keep_final_superblock && n_super != 0u && (in_units % in_step_u) == 0u)
				{
					--n_super;
				}
			}
			if (n_super == 0u)
			{
				return 0u;
			}
			::std::size_t const out_bytes{n_super * out_step_b};
			::std::byte *direct_dst{};
			bool is_obuf_direct{false};
			if constexpr (::fast_io::random_output_arena<LeafSink>)
			{
				::std::size_t const cap{::fast_io::random_output_size(leaf_sink)};
				if (dst_byte_offset <= cap && out_bytes <= cap - dst_byte_offset)
				{
					direct_dst = ::fast_io::random_output_data(leaf_sink) + dst_byte_offset;
				}
			}
			else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<LeafSink>)
			{
				decltype(auto) outref{::fast_io::operations::output_stream_ref(leaf_sink)};
				using outref_t = ::std::remove_cvref_t<decltype(outref)>;
				if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
				{
					using out_ch = typename outref_t::output_char_type;
					auto *const cur{obuffer_curr(outref)};
					auto *const end{obuffer_end(outref)};
					::std::size_t const avail_b{static_cast<::std::size_t>(end - cur) * sizeof(out_ch)};
					if (dst_byte_offset == 0u && out_bytes <= avail_b && (out_bytes % sizeof(out_ch)) == 0u &&
						(reinterpret_cast<::std::uintptr_t>(cur) % alignof(to2_t)) == 0u)
					{
						direct_dst = reinterpret_cast<::std::byte *>(cur);
						is_obuf_direct = true;
					}
				}
			}
			if (direct_dst == nullptr)
			{
				return 0u;
			}

			constexpr ::std::size_t raw_spt{tile_cap_b / max_step_b};
			constexpr ::std::size_t out_align_k{32u / gcd_size(out_step_b, 32u)};
			constexpr ::std::size_t super_per_tile{
				(raw_spt >= out_align_k) ? ((raw_spt / out_align_k) * out_align_k) : raw_spt};
			constexpr ::std::size_t mid_buf_b{super_per_tile * mid_step_b};
			constexpr ::std::size_t out_buf_b{super_per_tile * out_step_b};
			constexpr bool both_noexcept{
				noexcept(transcode_at_block_define(
					eng1, ::std::uint_least64_t{0u},
					static_cast<from1_t const *>(nullptr), static_cast<from1_t const *>(nullptr),
					static_cast<to1_t *>(nullptr), static_cast<to1_t *>(nullptr))) &&
				noexcept(transcode_at_block_define(
					eng2, ::std::uint_least64_t{0u},
					static_cast<from2_t const *>(nullptr), static_cast<from2_t const *>(nullptr),
					static_cast<to2_t *>(nullptr), static_cast<to2_t *>(nullptr)))};
			::std::size_t const n_tiles{(n_super + super_per_tile - 1u) / super_per_tile};
			::std::size_t const tile_grain{n_tiles >= 64u ? 4u : 1u};
			bool const use_nt{
				allow_nt_leaf && (opts.force_non_temporal || out_bytes >= (8u * 1024u * 1024u)) &&
				((reinterpret_cast<::std::uintptr_t>(direct_dst) & 31u) == 0u) && ((out_buf_b & 31u) == 0u)};
			::std::atomic<bool> failed{false};

			run_parallel_range(
				sched, ::fast_io::blocked_range<::std::size_t>{0u, n_tiles, tile_grain}, opts,
				[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
					alignas(64)::std::byte mid_tile[mid_buf_b];
					alignas(64)::std::byte out_tile[out_buf_b];
					bool did_nt{false};
					for (::std::size_t t{tb}; t != te; ++t)
					{
						::std::size_t const sb{t * super_per_tile};
						::std::size_t const cnt{(n_super - sb < super_per_tile) ? (n_super - sb) : super_per_tile};
						auto const *const src_b{in_first + sb * in_step_u};
						auto const *const src_e{src_b + cnt * in_step_u};
						auto *const mid1_b{reinterpret_cast<to1_t *>(mid_tile)};
						auto *const mid1_e{mid1_b + cnt * k1 * r1.to_units};
						auto const *const mid2_b{reinterpret_cast<from2_t const *>(mid_tile)};
						auto const *const mid2_e{mid2_b + cnt * k2 * r2.from_units};
						::std::byte *const dst_raw{direct_dst + sb * out_step_b};
						::std::size_t const tile_out_b{cnt * out_step_b};
						bool const tile_nt{use_nt && ((tile_out_b & 31u) == 0u)};
						auto *const dst_b{reinterpret_cast<to2_t *>(tile_nt ? out_tile : dst_raw)};
						auto *const dst_e{dst_b + cnt * out_step_u};
						if constexpr (both_noexcept)
						{
							transcode_at_block_define(eng1, static_cast<::std::uint_least64_t>(sb * k1), src_b, src_e, mid1_b, mid1_e);
							transcode_at_block_define(eng2, static_cast<::std::uint_least64_t>(sb * k2), mid2_b, mid2_e, dst_b, dst_e);
						}
						else
						{
#if defined(__cpp_exceptions)
							if (!failed.load(::std::memory_order_relaxed))
							{
								try
								{
									transcode_at_block_define(eng1, static_cast<::std::uint_least64_t>(sb * k1), src_b, src_e, mid1_b, mid1_e);
									transcode_at_block_define(eng2, static_cast<::std::uint_least64_t>(sb * k2), mid2_b, mid2_e, dst_b, dst_e);
								}
								catch (...)
								{
									failed.store(true, ::std::memory_order_relaxed);
									continue;
								}
							}
#else
							transcode_at_block_define(eng1, static_cast<::std::uint_least64_t>(sb * k1), src_b, src_e, mid1_b, mid1_e);
							transcode_at_block_define(eng2, static_cast<::std::uint_least64_t>(sb * k2), mid2_b, mid2_e, dst_b, dst_e);
#endif
						}
						if (tile_nt)
						{
							::fast_io::operations::isa_tile_stream_store(dst_raw, out_tile, tile_out_b);
							did_nt = true;
						}
					}
					if (did_nt)
					{
						::fast_io::operations::isa_non_temporal_fence();
					}
				});

			if (failed.load(::std::memory_order_relaxed)) [[unlikely]]
			{
				::fast_io::throw_parse_code(::fast_io::parse_code::invalid);
			}
			if constexpr (requires { transcode_advance_blocks_define(eng1, ::std::uint_least64_t{0u}); })
			{
				transcode_advance_blocks_define(eng1, static_cast<::std::uint_least64_t>(n_super * k1));
			}
			if constexpr (requires { transcode_advance_blocks_define(eng2, ::std::uint_least64_t{0u}); })
			{
				transcode_advance_blocks_define(eng2, static_cast<::std::uint_least64_t>(n_super * k2));
			}
			if constexpr (::fast_io::random_commit_arena<LeafSink>)
			{
				::fast_io::operations::random_commit(leaf_sink, dst_byte_offset + out_bytes);
			}
			else if (is_obuf_direct)
			{
				if constexpr (!::fast_io::random_output_arena<LeafSink> &&
							  ::fast_io::operations::defines::has_output_or_io_stream_ref_define<LeafSink>)
				{
					decltype(auto) outref{::fast_io::operations::output_stream_ref(leaf_sink)};
					using outref_t = ::std::remove_cvref_t<decltype(outref)>;
					if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
					{
						using out_ch = typename outref_t::output_char_type;
						obuffer_set_curr(outref, obuffer_curr(outref) + (out_bytes / sizeof(out_ch)));
					}
				}
			}
			if (produced_bytes_out != nullptr)
			{
				*produced_bytes_out = out_bytes;
			}
			return n_super * in_step_u;
		}
	}
}

/**
 * @brief Fast Path S1b: L1D-Fused 2-stage `boundary_synchronizable` -> `boundary_synchronizable` -> `LeafSink`!
 * @details Splits input into `<= 128` boundary-synchronized shards; within each shard, runs `eng1 -> 32 KiB L1D tile -> eng2 -> slab[s]`
 *          in a SINGLE parallel pass, then parallel-scatters into `LeafSink` (collapsing 64 barriers down to 2 barriers!).
 */
template <::fast_io::parallel_scheduler S, typename OuterEng, typename InnerEng, typename LeafSink>
	requires(::fast_io::boundary_synchronizable_transcoder<OuterEng> && ::fast_io::boundary_synchronizable_transcoder<InnerEng>)
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#elif __has_cpp_attribute(msvc::noinline)
[[msvc::noinline]]
#endif
inline ::std::size_t try_fused_two_stage_boundary_transcode(
	S &sched, OuterEng &eng1, InnerEng &eng2,
	typename ::std::remove_cvref_t<OuterEng>::from_value_type const *in_first,
	::std::size_t in_units, LeafSink &leaf_sink, ::fast_io::parallel_io_options const &opts,
	bool exact_clean_end = false)
{
	using e1_t = ::std::remove_cvref_t<OuterEng>;
	using e2_t = ::std::remove_cvref_t<InnerEng>;
	using from1_t = typename e1_t::from_value_type;
	using to1_t = typename e1_t::to_value_type;
	using from2_t = typename e2_t::from_value_type;
	using to2_t = typename e2_t::to_value_type;

	if constexpr ((sizeof(to1_t) % sizeof(from2_t)) != 0u || alignof(from2_t) > alignof(to1_t))
	{
		return 0u;
	}
	else
	{
		if (in_units <= 32u || ::fast_io::operations::scheduler_is_single_threaded(sched) || (in_units * sizeof(from1_t) < 32768u))
		{
			return 0u;
		}
		::std::byte *direct_dst{};
		::std::size_t direct_cap{};
		bool is_obuf_direct{false};
		if constexpr (::fast_io::random_output_arena<LeafSink>)
		{
			direct_dst = ::fast_io::random_output_data(leaf_sink);
			direct_cap = ::fast_io::random_output_size(leaf_sink);
		}
		else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<LeafSink>)
		{
			decltype(auto) outref{::fast_io::operations::output_stream_ref(leaf_sink)};
			using outref_t = ::std::remove_cvref_t<decltype(outref)>;
			if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
			{
				using out_ch = typename outref_t::output_char_type;
				auto *const cur{obuffer_curr(outref)};
				auto *const end{obuffer_end(outref)};
				direct_dst = reinterpret_cast<::std::byte *>(cur);
				direct_cap = static_cast<::std::size_t>(end - cur) * sizeof(out_ch);
				is_obuf_direct = true;
			}
		}
		if (direct_dst == nullptr || direct_cap == 0u)
		{
			return 0u;
		}

		::std::size_t const usable_limit{
			exact_clean_end
				? in_units
				: transcode_sync_boundary_define(eng1, in_first, in_first + in_units, in_units - 8u)};
		if (usable_limit < 16u || usable_limit > in_units)
		{
			return 0u;
		}

		::std::size_t const P{scheduler_concurrency_define(sched)};
		::std::size_t const nodes{scheduler_numa_nodes(sched)};
		static constexpr ::std::size_t max_shards{128u};
		::std::size_t const shards{(P * 4u) < max_shards ? (P * 4u == 0u ? 1u : P * 4u) : max_shards};
		::std::size_t cuts[max_shards + 1u]{};
		cuts[0] = 0u;
		cuts[shards] = usable_limit;
		::std::size_t const step{usable_limit / shards};
		for (::std::size_t s{1u}; s < shards; ++s)
		{
			::std::size_t cand{s * step};
			if (cand < cuts[s - 1u])
			{
				cand = cuts[s - 1u];
			}
			::std::size_t synced{transcode_sync_boundary_define(eng1, in_first, in_first + usable_limit, cand)};
			if constexpr (sizeof(from1_t) == 1u)
			{
				// Never split a multi-byte UTF-8 sequence or `\r\n` across shards!
				while (synced < usable_limit && (static_cast<unsigned char>(in_first[synced]) & 0xC0u) == 0x80u)
				{
					++synced;
				}
				if (synced > cuts[s - 1u] && synced < usable_limit &&
					static_cast<unsigned char>(in_first[synced - 1u]) == static_cast<unsigned char>('\r') &&
					static_cast<unsigned char>(in_first[synced]) == static_cast<unsigned char>('\n'))
				{
					++synced;
				}
			}
			cuts[s] = synced <= usable_limit ? synced : usable_limit;
		}

		auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
		::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
		::fast_io::cache_aligned_numa_buffer overflow_slabs[max_shards];
		::std::byte *ptrs[max_shards]{};
		::std::size_t byte_lens[max_shards]{};
		::std::size_t byte_offs[max_shards]{};
		::std::atomic<bool> failed{false};

		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
			[&](::std::size_t sb, ::std::size_t se, ::std::size_t wid) noexcept {
				static constexpr ::std::size_t tile_in_u{8192u / sizeof(from1_t) == 0u ? 1024u : (8192u / sizeof(from1_t))};
				alignas(64)::std::byte l1_mid[32768];
				auto *const mb{reinterpret_cast<to1_t *>(l1_mid)};
				auto *const me{mb + (sizeof(l1_mid) / sizeof(to1_t))};

				for (::std::size_t s{sb}; s != se; ++s)
				{
					::std::size_t const b{cuts[s]};
					::std::size_t const e{cuts[s + 1u]};
					if (b >= e)
					{
						byte_lens[s] = 0u;
						continue;
					}
					::std::size_t const max_mid_u{transcode_max_expansion_define(::fast_io::io_reserve_type<char, e1_t>, e - b)};
					::std::size_t const max_mid_f2{(max_mid_u * sizeof(to1_t)) / sizeof(from2_t) + 8u};
					::std::size_t const max_out_u{transcode_max_expansion_define(::fast_io::io_reserve_type<char, e2_t>, max_mid_f2)};
					::std::byte *const raw{slab_pool.acquire_slot_buffer(
						slab_lease.owned, s, max_out_u * sizeof(to2_t), choose_slab_numa_node(wid, nodes, opts), overflow_slabs[s])};
					ptrs[s] = raw;
					auto *ob{reinterpret_cast<to2_t *>(raw)};
					auto *const oe{ob + max_out_u};
					auto loc1{transcode_fresh_engine_define(eng1)};
					auto loc2{transcode_fresh_engine_define(eng2)};
#if defined(__cpp_exceptions)
					try
#endif
					{
						auto const *p1{in_first + b};
						auto const *const end1{in_first + e};
						while (p1 < end1)
						{
							::std::size_t const step_u{static_cast<::std::size_t>(end1 - p1) < tile_in_u
														   ? static_cast<::std::size_t>(end1 - p1)
														   : tile_in_u};
							auto const r1{transcode_process_define(loc1, p1, p1 + step_u, mb, me)};
							if (r1.from_next == p1 && r1.to_next == mb)
							{
								failed.store(true, ::std::memory_order_relaxed);
								break;
							}
							p1 = r1.from_next;
							::std::size_t const mid_b{static_cast<::std::size_t>(r1.to_next - mb) * sizeof(to1_t)};
							if (mid_b != 0u)
							{
								auto const *p2{reinterpret_cast<from2_t const *>(l1_mid)};
								auto const *const end2{p2 + (mid_b / sizeof(from2_t))};
								auto const r2{transcode_process_define(loc2, p2, end2, ob, oe)};
								if (r2.from_next != end2)
								{
									failed.store(true, ::std::memory_order_relaxed);
									break;
								}
								ob = r2.to_next;
							}
						}
						auto const f1{transcode_finish_define(loc1, mb, me)};
						::std::size_t const f1_b{static_cast<::std::size_t>(f1.to_next - mb) * sizeof(to1_t)};
						if (f1_b != 0u)
						{
							auto const *p2{reinterpret_cast<from2_t const *>(l1_mid)};
							auto const *const end2{p2 + (f1_b / sizeof(from2_t))};
							auto const r2{transcode_process_define(loc2, p2, end2, ob, oe)};
							ob = r2.to_next;
						}
						auto const f2{transcode_finish_define(loc2, ob, oe)};
						ob = f2.to_next;
						byte_lens[s] = static_cast<::std::size_t>(ob - reinterpret_cast<to2_t *>(raw)) * sizeof(to2_t);
					}
#if defined(__cpp_exceptions)
					catch (...)
					{
						failed.store(true, ::std::memory_order_relaxed);
						byte_lens[s] = 0u;
					}
#endif
				}
			});

		if (failed.load(::std::memory_order_relaxed)) [[unlikely]]
		{
			return 0u;
		}
		::std::size_t const total_bytes{::fast_io::operations::parallel_prefix_sum(sched, byte_lens, byte_offs, shards)};
		if (total_bytes > direct_cap)
		{
			return 0u;
		}
		if constexpr (::fast_io::random_commit_arena<LeafSink>)
		{
			::fast_io::operations::random_commit(leaf_sink, total_bytes);
		}
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, shards, 1u}, opts,
			[&](::std::size_t sb, ::std::size_t se, ::std::size_t) noexcept {
				for (::std::size_t s{sb}; s != se; ++s)
				{
					if (byte_lens[s] != 0u)
					{
						::fast_io::details::non_overlapped_copy_n(ptrs[s], byte_lens[s], direct_dst + byte_offs[s]);
					}
				}
			});
		if (is_obuf_direct)
		{
			if constexpr (!::fast_io::random_output_arena<LeafSink> &&
						  ::fast_io::operations::defines::has_output_or_io_stream_ref_define<LeafSink>)
			{
				decltype(auto) outref{::fast_io::operations::output_stream_ref(leaf_sink)};
				using outref_t = ::std::remove_cvref_t<decltype(outref)>;
				if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
				{
					using out_ch = typename outref_t::output_char_type;
					obuffer_set_curr(outref, obuffer_curr(outref) + (total_bytes / sizeof(out_ch)));
				}
			}
		}
		return usable_limit;
	}
}

/**
 * @brief Computes a clean wave-aligned byte prefix for `raw_child` so repeated L3-resident waves leave ZERO carry/tail in `raw_child`!
 */
template <typename ChildAdapter>
inline ::std::size_t align_otranscoder_wave_prefix(ChildAdapter &raw_child, ::std::byte const *buf, ::std::size_t total_bytes) noexcept
{
	if (total_bytes < 32768u)
	{
		return 0u;
	}
	auto &inner_ad{unwrap_to_stock_otranscoder(raw_child)};
	using inner_ad_t = ::std::remove_cvref_t<decltype(inner_ad)>;
	using inner_eng_t = ::std::remove_cvref_t<decltype(*::fast_io::transcode_ref(::std::declval<inner_ad_t &>().transcode_engine).ptr)>;
	using inner_from_t = typename inner_eng_t::from_value_type;
	using inner_to_t = typename inner_eng_t::to_value_type;
	auto &inner_eng{*::fast_io::transcode_ref(inner_ad.transcode_engine).ptr};
	auto &grandchild{unwrap_transcoder_child(inner_ad.handle.get())};
	using grandchild_t = ::std::remove_cvref_t<decltype(grandchild)>;

	if constexpr (::fast_io::random_access_transcoder<inner_eng_t>)
	{
		constexpr auto r1{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, inner_eng_t>)};
		::std::size_t align_b{r1.from_units * sizeof(inner_from_t)};
		if constexpr (is_otranscoder_like_fn<grandchild_t>())
		{
			auto &gc_ad{unwrap_to_stock_otranscoder(grandchild)};
			using gc_ad_t = ::std::remove_cvref_t<decltype(gc_ad)>;
			using gc_eng_t = ::std::remove_cvref_t<decltype(*::fast_io::transcode_ref(::std::declval<gc_ad_t &>().transcode_engine).ptr)>;
			if constexpr (::fast_io::random_access_transcoder<gc_eng_t>)
			{
				constexpr auto r2{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, gc_eng_t>)};
				using gc_from_t = typename gc_eng_t::from_value_type;
				using gc_to_t = typename gc_eng_t::to_value_type;
				constexpr ::std::size_t t1_b{r1.to_units * sizeof(inner_to_t)};
				constexpr ::std::size_t f2_b{r2.from_units * sizeof(gc_from_t)};
				constexpr ::std::size_t g{gcd_size(t1_b, f2_b)};
				constexpr ::std::size_t k1{f2_b / g};
				constexpr ::std::size_t k2{t1_b / g};
				constexpr ::std::size_t out_step_b{k2 * r2.to_units * sizeof(gc_to_t)};
				constexpr ::std::size_t out_align_k{32u / gcd_size(out_step_b, 32u)};
				align_b = k1 * r1.from_units * sizeof(inner_from_t) * out_align_k;
			}
		}
		if (align_b == 0u || align_b > total_bytes)
		{
			return 0u;
		}
		return (total_bytes / align_b) * align_b;
	}
	else if constexpr (::fast_io::boundary_synchronizable_transcoder<inner_eng_t>)
	{
		::std::size_t const total_u{total_bytes / sizeof(inner_from_t)};
		if (total_u <= 32u)
		{
			return 0u;
		}
		auto const *const first{reinterpret_cast<inner_from_t const *>(buf)};
		::std::size_t synced_u{transcode_sync_boundary_define(inner_eng, first, first + total_u, total_u - 8u)};
		if constexpr (sizeof(inner_from_t) == 1u)
		{
			if (synced_u > 1u && static_cast<unsigned char>(buf[synced_u - 1u]) == static_cast<unsigned char>('\r'))
			{
				--synced_u;
			}
		}
		return synced_u * sizeof(inner_from_t);
	}
	else
	{
		return total_bytes;
	}
}

template <::fast_io::parallel_scheduler S, typename Adapter, typename RawPayload>
	requires contiguous_byte_or_char_payload<RawPayload>
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#elif __has_cpp_attribute(msvc::noinline)
[[msvc::noinline]]
#endif
inline bool try_parallel_otranscoder_payload(
	S &sched, Adapter &adapter, RawPayload const &payload, ::fast_io::parallel_io_options const &opts,
	bool exact_clean_end = false)
{
	using clean_ad = ::std::remove_cvref_t<Adapter>;
	if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_ad>)
	{
		return try_parallel_otranscoder_payload(
			sched, ::fast_io::details::transcode_parallel_access::unwrap(adapter), payload, opts, exact_clean_end);
	}
	else if constexpr (is_stock_iotranscoder_v<clean_ad>)
	{
		return try_parallel_otranscoder_payload(sched, adapter.output, payload, opts, exact_clean_end);
	}
	else if constexpr (is_stock_otranscoder_v<clean_ad>)
	{
		using eng_t = ::std::remove_cvref_t<decltype(*::fast_io::transcode_ref(::std::declval<clean_ad &>().transcode_engine).ptr)>;
		using from_t = typename eng_t::from_value_type;
		using to_t = typename eng_t::to_value_type;
		if constexpr ((::fast_io::random_access_transcoder<eng_t> || ::fast_io::boundary_synchronizable_transcoder<eng_t>) &&
					  (sizeof(from_t) == 1u || alignof(::std::byte) <= alignof(from_t)))
		{
			auto span{as_raw_bytes_span(payload)};
			if (span.len < 32768u || (span.len % sizeof(from_t)) != 0u ||
				(reinterpret_cast<::std::uintptr_t>(span.ptr) % alignof(from_t)) != 0u)
			{
				return false;
			}
			adapter.require_open();
			if (adapter.public_buffer.buffer_begin != adapter.public_buffer.buffer_curr ||
				adapter.source_remainder.size != 0u)
			{
				return false;
			}
			if constexpr (clean_ad::assemble_wire_units)
			{
				if (adapter.wire_remainder.size != 0u)
				{
					return false;
				}
			}
			auto &eng{*::fast_io::transcode_ref(adapter.transcode_engine).ptr};
			auto &raw_child{unwrap_transcoder_child(adapter.handle.get())};
			using child_t = ::std::remove_cvref_t<decltype(raw_child)>;

			// If a random-access transcoder has unaligned carry bytes from an earlier call, align it with <= 16 bytes!
			::std::size_t head_bytes{};
			if constexpr (::fast_io::random_access_transcoder<eng_t> &&
						  requires { { transcode_block_aligned_define(eng) } noexcept -> ::std::same_as<bool>; })
			{
				if (!transcode_block_aligned_define(eng))
				{
					constexpr auto ratio{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_t>)};
					::std::size_t const step_b{sizeof(from_t)};
					while (!transcode_block_aligned_define(eng) && head_bytes + step_b <= span.len &&
						   head_bytes < ratio.from_units * sizeof(from_t))
					{
						decltype(auto) ar{::fast_io::operations::output_stream_ref(adapter)};
						::fast_io::operations::decay::write_all_bytes_decay(
							ar, span.ptr + head_bytes, span.ptr + head_bytes + step_b);
						head_bytes += step_b;
					}
					if (adapter.public_buffer.buffer_begin != adapter.public_buffer.buffer_curr)
					{
						adapter.flush_legacy();
					}
				}
			}
			auto const *const from_first{reinterpret_cast<from_t const *>(span.ptr + head_bytes)};
			::std::size_t const rem_units{(span.len - head_bytes) / sizeof(from_t)};

			// Stacked Transcoder Path: child is ITSELF another output transcoder (`make_otranscoder(sink, E_in, E_out, ...)` / `to_crlf(cond<...>(sink))`)!
			if constexpr (is_otranscoder_like_fn<child_t>())
			{
				if (otranscoder_adapter_is_clean_open(raw_child))
				{
					auto &inner_ad{unwrap_to_stock_otranscoder(raw_child)};
					using inner_ad_t = ::std::remove_cvref_t<decltype(inner_ad)>;
					using inner_eng_t = ::std::remove_cvref_t<decltype(*::fast_io::transcode_ref(::std::declval<inner_ad_t &>().transcode_engine).ptr)>;
					if constexpr (::fast_io::random_access_transcoder<inner_eng_t> || ::fast_io::boundary_synchronizable_transcoder<inner_eng_t>)
					{
						auto &inner_eng{*::fast_io::transcode_ref(inner_ad.transcode_engine).ptr};
						auto &grandchild{unwrap_transcoder_child(inner_ad.handle.get())};
						using grandchild_t = ::std::remove_cvref_t<decltype(grandchild)>;

						// Fast Path S1: L1D-cache-fused 2-stage `random_access` -> `random_access` -> leaf sink!
						if constexpr (::fast_io::random_access_transcoder<eng_t> &&
									  ::fast_io::random_access_transcoder<inner_eng_t> &&
									  !is_otranscoder_like_fn<grandchild_t>())
						{
							::std::size_t const fused_u{try_fused_two_stage_random_transcode(
								sched, eng, inner_eng, from_first, rem_units, grandchild, opts, 0u, nullptr, !exact_clean_end, true)};
							if (fused_u != 0u)
							{
								::std::size_t const done_bytes{head_bytes + fused_u * sizeof(from_t)};
								if (done_bytes < span.len)
								{
									decltype(auto) ar{::fast_io::operations::output_stream_ref(adapter)};
									::fast_io::operations::decay::write_all_bytes_decay(ar, span.ptr + done_bytes, span.ptr + span.len);
								}
								return true;
							}
						}

						// Fast Path S1b: L1D-fused 2-stage `boundary_synchronizable` -> `boundary_synchronizable` -> leaf sink (`M6: to_crlf -> gbk`)!
						if constexpr (::fast_io::boundary_synchronizable_transcoder<eng_t> &&
									  ::fast_io::boundary_synchronizable_transcoder<inner_eng_t> &&
									  !is_otranscoder_like_fn<grandchild_t>())
						{
							::std::size_t const fused_u{try_fused_two_stage_boundary_transcode(
								sched, eng, inner_eng, from_first, rem_units, grandchild, opts, exact_clean_end)};
							if (fused_u != 0u)
							{
								::std::size_t const done_bytes{head_bytes + fused_u * sizeof(from_t)};
								if (done_bytes < span.len)
								{
									decltype(auto) ar{::fast_io::operations::output_stream_ref(adapter)};
									::fast_io::operations::decay::write_all_bytes_decay(ar, span.ptr + done_bytes, span.ptr + span.len);
								}
								return true;
							}
						}

						// Fast Path S2: General N-layer parallel stacked pipeline (L3-resident persistent wave arena + aligned carry)!
						::std::size_t const wave_units{2u * 1024u * 1024u / sizeof(from_t)};
						::std::size_t max_mid_bytes{};
						if constexpr (::fast_io::random_access_transcoder<eng_t>)
						{
							constexpr auto r{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_t>)};
							::std::size_t const chunk_u{rem_units < wave_units ? rem_units : wave_units};
							max_mid_bytes = ((chunk_u / r.from_units) + 4u) * r.to_units * sizeof(to_t) + 128u;
						}
						else
						{
							::std::size_t const chunk_u{rem_units < wave_units ? rem_units : wave_units};
							max_mid_bytes = transcode_max_expansion_define(::fast_io::io_reserve_type<char, eng_t>, chunk_u) * sizeof(to_t) + 128u;
						}
						persistent_wave_arena_lease mid_lease{max_mid_bytes + 256u};
						::fast_io::parallel_io_options child_opts{opts};
						if ((rem_units * sizeof(from_t)) >= (8u * 1024u * 1024u))
						{
							child_opts.force_non_temporal = true;
						}
						::std::size_t pos_u{};
						::std::size_t carry_b{};
						while (pos_u < rem_units)
						{
							::std::size_t const rem_left{rem_units - pos_u};
							if (rem_left * sizeof(from_t) < 32768u)
							{
								break;
							}
							::std::size_t const slice_u{rem_left < wave_units ? rem_left : wave_units};
							::fast_io::random_arena_view mid_dst{mid_lease.data() + carry_b, max_mid_bytes};
							::std::size_t produced_b{};
							::std::size_t const used_u{transcode_engine_parallel_units(
								sched, eng, from_first + pos_u, from_first + pos_u + slice_u, mid_dst, 0u, &produced_b, opts, false)};
							if (used_u == 0u)
							{
								break;
							}
							pos_u += used_u;
							::std::size_t const total_mid{carry_b + produced_b};
							::std::size_t const aligned_b{align_otranscoder_wave_prefix(raw_child, mid_lease.data(), total_mid)};
							if (aligned_b != 0u)
							{
								::fast_io::random_const_view mid_view{mid_lease.data(), aligned_b, 0u};
								if (!try_parallel_otranscoder_payload(sched, raw_child, mid_view, child_opts, true))
								{
									decltype(auto) cr{::fast_io::operations::output_stream_ref(raw_child)};
									::fast_io::operations::decay::write_all_bytes_decay(cr, mid_lease.data(), mid_lease.data() + aligned_b);
									if (inner_ad.public_buffer.buffer_begin != inner_ad.public_buffer.buffer_curr)
									{
										inner_ad.flush_legacy();
									}
								}
								carry_b = total_mid - aligned_b;
								if (carry_b != 0u)
								{
									::fast_io::freestanding::my_memmove(mid_lease.data(), mid_lease.data() + aligned_b, carry_b);
								}
							}
							else
							{
								carry_b = total_mid;
								if (carry_b >= 256u)
								{
									decltype(auto) cr{::fast_io::operations::output_stream_ref(raw_child)};
									::fast_io::operations::decay::write_all_bytes_decay(cr, mid_lease.data(), mid_lease.data() + carry_b);
									if (inner_ad.public_buffer.buffer_begin != inner_ad.public_buffer.buffer_curr)
									{
										inner_ad.flush_legacy();
									}
									carry_b = 0u;
								}
							}
						}
						if (carry_b != 0u)
						{
							decltype(auto) cr{::fast_io::operations::output_stream_ref(raw_child)};
							::fast_io::operations::decay::write_all_bytes_decay(cr, mid_lease.data(), mid_lease.data() + carry_b);
						}
						if (pos_u != 0u || head_bytes != 0u)
						{
							::std::size_t const done_bytes{head_bytes + pos_u * sizeof(from_t)};
							if (done_bytes < span.len)
							{
								decltype(auto) ar{::fast_io::operations::output_stream_ref(adapter)};
								::fast_io::operations::decay::write_all_bytes_decay(ar, span.ptr + done_bytes, span.ptr + span.len);
							}
							return true;
						}
					}
				}
				return false;
			}
			else
			{
				::std::size_t const consumed_units{transcode_engine_parallel_units(
					sched, eng, from_first, from_first + rem_units, raw_child, 0u, nullptr, opts, exact_clean_end)};
				if (consumed_units == 0u && head_bytes == 0u)
				{
					return false;
				}
				::std::size_t const done_bytes{head_bytes + consumed_units * sizeof(from_t)};
				if (done_bytes < span.len)
				{
					decltype(auto) ar{::fast_io::operations::output_stream_ref(adapter)};
					::fast_io::operations::decay::write_all_bytes_decay(ar, span.ptr + done_bytes, span.ptr + span.len);
				}
				return true;
			}
		}
		else
		{
			return false;
		}
	}
	else
	{
		return false;
	}
}

template <typename Adapter>
inline bool itranscoder_adapter_is_clean_open(Adapter &adapter) noexcept
{
	using clean_ad = ::std::remove_cvref_t<Adapter>;
	if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_ad>)
	{
		return itranscoder_adapter_is_clean_open(::fast_io::details::transcode_parallel_access::unwrap(adapter));
	}
	else if constexpr (is_stock_iotranscoder_v<clean_ad>)
	{
		return itranscoder_adapter_is_clean_open(adapter.input);
	}
	else if constexpr (is_stock_itranscoder_v<clean_ad>)
	{
		return adapter.state == ::fast_io::itranscoder_state::open &&
			   adapter.public_buffer.buffer_begin == adapter.public_buffer.buffer_curr &&
			   adapter.source_buffer.buffer_begin == adapter.source_buffer.buffer_curr &&
			   adapter.transform_buffer.buffer_begin == adapter.transform_buffer.buffer_curr &&
			   adapter.target_remainder.size == 0u && adapter.byte_boundary_offset == 0u &&
			   !adapter.source_eof && !adapter.engine_finished;
	}
	else
	{
		return false;
	}
}

template <typename Leaf>
inline bool extract_contiguous_itranscoder_leaf(
	Leaf &raw_leaf, ::std::byte const *&src_ptr, ::std::size_t &src_bytes, bool &consume_ibuf) noexcept
{
	using leaf_t = ::std::remove_cvref_t<Leaf>;
	consume_ibuf = false;
	if constexpr (::fast_io::random_input_view<leaf_t>)
	{
		src_ptr = ::fast_io::random_input_data(raw_leaf);
		src_bytes = ::fast_io::random_input_size(raw_leaf);
		return true;
	}
	else if constexpr (::fast_io::operations::defines::has_input_or_io_stream_ref_define<leaf_t>)
	{
		decltype(auto) inref{::fast_io::operations::input_stream_ref(raw_leaf)};
		using inref_t = ::std::remove_cvref_t<decltype(inref)>;
		if constexpr (requires {
						  requires ::fast_io::operations::decay::defines::has_ibuffer_basic_operations<inref_t>;
						  input_stream_immediate_define(::fast_io::io_type<inref_t>);
					  })
		{
			auto const *const cb{ibuffer_curr(inref)};
			auto const *const ce{ibuffer_end(inref)};
			src_ptr = reinterpret_cast<::std::byte const *>(cb);
			src_bytes = static_cast<::std::size_t>(ce - cb) * sizeof(*cb);
			consume_ibuf = true;
			return true;
		}
		else
		{
			return false;
		}
	}
	else
	{
		return false;
	}
}

template <typename Leaf>
inline void consume_contiguous_itranscoder_leaf(Leaf &raw_leaf, bool consume_ibuf) noexcept
{
	if (!consume_ibuf)
	{
		return;
	}
	using leaf_t = ::std::remove_cvref_t<Leaf>;
	if constexpr (!is_itranscoder_like_fn<leaf_t>() && !::fast_io::random_input_view<leaf_t> &&
				  ::fast_io::operations::defines::has_input_or_io_stream_ref_define<leaf_t>)
	{
		decltype(auto) inref{::fast_io::operations::input_stream_ref(raw_leaf)};
		ibuffer_set_curr(inref, ibuffer_end(inref));
	}
}

template <typename Dst>
inline void emit_tail_bytes_to_sink(Dst &dst, ::std::size_t &dst_off, ::std::byte const *data, ::std::size_t len)
{
	if (len == 0u)
	{
		return;
	}
	using clean_dst = ::std::remove_cvref_t<Dst>;
	if constexpr (::fast_io::random_output_arena<clean_dst>)
	{
		::fast_io::details::non_overlapped_copy_n(data, len, ::fast_io::random_output_data(dst) + dst_off);
		dst_off += len;
	}
	else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_dst>)
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		::fast_io::operations::decay::write_all_bytes_decay(outref, data, data + len);
		dst_off += len;
	}
}

template <::fast_io::parallel_scheduler S, typename Dst>
inline void emit_wave_bytes_to_sink(
	S &sched, Dst &dst, ::std::size_t &dst_off, ::std::byte const *data, ::std::size_t len,
	::fast_io::parallel_io_options const &opts)
{
	if (len == 0u)
	{
		return;
	}
	using clean_dst = ::std::remove_cvref_t<Dst>;
	if constexpr (::fast_io::parallel_absorbable_sink<S, clean_dst>)
	{
		parallel_write_all_bytes_define(sched, dst, data, data + len);
		dst_off += len;
	}
	else if constexpr (is_otranscoder_like_fn<clean_dst>())
	{
		::fast_io::random_const_view vw{data, len, 0u};
		if (!try_parallel_otranscoder_payload(sched, dst, vw, opts, true))
		{
			decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
			::fast_io::operations::decay::write_all_bytes_decay(outref, data, data + len);
		}
		dst_off += len;
	}
	else if constexpr (::fast_io::random_output_arena<clean_dst>)
	{
		random_copy(sched, dst, dst_off, ::fast_io::random_const_view{data, len, 0u}, 0u, len, opts);
		dst_off += len;
	}
	else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_dst>)
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		using outref_t = ::std::remove_cvref_t<decltype(outref)>;
		bool wrote_par{false};
		if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
		{
			using out_ch = typename outref_t::output_char_type;
			auto *const cur{obuffer_curr(outref)};
			auto *const end{obuffer_end(outref)};
			::std::size_t const avail_b{static_cast<::std::size_t>(end - cur) * sizeof(out_ch)};
			if (len >= 131072u && len <= avail_b && (len % sizeof(out_ch)) == 0u)
			{
				::fast_io::random_arena_view av{reinterpret_cast<::std::byte *>(cur), len};
				random_copy(sched, av, 0u, ::fast_io::random_const_view{data, len, 0u}, 0u, len, opts);
				obuffer_set_curr(outref, cur + (len / sizeof(out_ch)));
				wrote_par = true;
			}
		}
		if (!wrote_par)
		{
			::fast_io::operations::decay::write_all_bytes_decay(outref, data, data + len);
		}
		dst_off += len;
	}
}

template <typename Dst>
inline consteval bool sink_accepts_direct_parallel_transcode() noexcept
{
	using clean_dst = ::std::remove_cvref_t<Dst>;
	if constexpr (::fast_io::random_output_arena<clean_dst>)
	{
		return true;
	}
	else if constexpr (!is_otranscoder_like_fn<clean_dst>() &&
					   ::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_dst>)
	{
		using outref_t = ::std::remove_cvref_t<decltype(::fast_io::operations::output_stream_ref(::std::declval<clean_dst &>()))>;
		return ::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>;
	}
	else
	{
		return false;
	}
}

template <typename Eng, typename Dst>
inline void drain_single_engine_tail_to_sink(
	Eng &eng,
	typename ::std::remove_cvref_t<Eng>::from_value_type const *tail_p,
	typename ::std::remove_cvref_t<Eng>::from_value_type const *tail_end,
	Dst &dst, ::std::size_t &dst_off, bool call_finish = true)
{
	using eng_t = ::std::remove_cvref_t<Eng>;
	using to_t = typename eng_t::to_value_type;
	alignas(64)::std::byte stage[4096];
	auto *const sb{reinterpret_cast<to_t *>(stage)};
	auto *const se{sb + (sizeof(stage) / sizeof(to_t))};
	while (tail_p != tail_end)
	{
		auto const r{transcode_process_define(eng, tail_p, tail_end, sb, se)};
		::std::size_t const n_b{static_cast<::std::size_t>(r.to_next - sb) * sizeof(to_t)};
		if (n_b != 0u)
		{
			emit_tail_bytes_to_sink(dst, dst_off, stage, n_b);
		}
		if (r.from_next == tail_p && n_b == 0u)
		{
			break;
		}
		tail_p = r.from_next;
	}
	if (call_finish)
	{
		for (;;)
		{
			auto const f{transcode_finish_define(eng, sb, se)};
			::std::size_t const n_b{static_cast<::std::size_t>(f.to_next - sb) * sizeof(to_t)};
			if (n_b != 0u)
			{
				emit_tail_bytes_to_sink(dst, dst_off, stage, n_b);
			}
			if (f.status == ::fast_io::transcode_drain_status::complete)
			{
				break;
			}
		}
	}
}

/**
 * @brief Zero-copy L1D-Fused + L3-Wave parallel `itranscoder` -> `Dst` pipeline!
 * @details Eliminates full-buffer `mmap` page faults, TLB shootdowns, and intermediate DRAM copies for:
 *   - Path I1: 1-layer `itrans<E1>` -> direct `obuffer_view`/`arena` or L3-hot 4 MiB wave -> `as_file(blake3)`/`otranscoder`
 *   - Path I2: 2-layer `random_access -> random_access` (`aes -> b64_dec`) -> L1D-fused direct OR L3-hot wave -> `otranscoder`/`blake3`
 *   - Path I3: 3-layer `random_access -> random_access -> E3` (`aes -> b64_dec -> u16_to_u8`) -> L1D-fused into L3-hot 3 MiB wave -> parallel `E3` direct into `Dst`!
 */
template <::fast_io::parallel_scheduler S, typename Adapter, typename Dst>
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#elif __has_cpp_attribute(msvc::noinline)
[[msvc::noinline]]
#endif
inline bool try_parallel_itranscoder_to_sink(
	S &sched, Adapter &adapter, Dst &dst, ::std::size_t &total_out_bytes,
	::fast_io::parallel_io_options const &opts)
{
	using clean_ad = ::std::remove_cvref_t<Adapter>;
	if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_ad>)
	{
		return try_parallel_itranscoder_to_sink(
			sched, ::fast_io::details::transcode_parallel_access::unwrap(adapter), dst, total_out_bytes, opts);
	}
	else if constexpr (is_stock_iotranscoder_v<clean_ad>)
	{
		return try_parallel_itranscoder_to_sink(sched, adapter.input, dst, total_out_bytes, opts);
	}
	else if constexpr (is_stock_itranscoder_v<clean_ad>)
	{
		if (!itranscoder_adapter_is_clean_open(adapter))
		{
			return false;
		}
		auto &eng_out{*::fast_io::transcode_ref(adapter.transcode_engine).ptr};
		using eng_out_t = ::std::remove_cvref_t<decltype(eng_out)>;
		auto &child1{unwrap_transcoder_child(adapter.handle.get())};
		using child1_t = ::std::remove_cvref_t<decltype(child1)>;

		// === Path I1: Single-layer `itrans<E1>(LeafSrc)` -> `Dst` ===
		if constexpr (!is_itranscoder_like_fn<child1_t>())
		{
			using from1_t = typename eng_out_t::from_value_type;
			using to1_t = typename eng_out_t::to_value_type;
			if constexpr ((::fast_io::random_access_transcoder<eng_out_t> || ::fast_io::boundary_synchronizable_transcoder<eng_out_t>) &&
						  (sizeof(from1_t) == 1u || alignof(::std::byte) <= alignof(from1_t)))
			{
				::std::byte const *src_ptr{};
				::std::size_t src_bytes{};
				bool consume_ibuf{false};
				if (!extract_contiguous_itranscoder_leaf(child1, src_ptr, src_bytes, consume_ibuf) ||
					src_bytes < 32768u || (src_bytes % sizeof(from1_t)) != 0u ||
					(reinterpret_cast<::std::uintptr_t>(src_ptr) % alignof(from1_t)) != 0u)
				{
					return false;
				}
				if constexpr (::fast_io::random_access_transcoder<eng_out_t> &&
							  requires { { transcode_block_aligned_define(eng_out) } noexcept -> ::std::same_as<bool>; })
				{
					if (!transcode_block_aligned_define(eng_out))
					{
						return false;
					}
				}
				auto const *const in_first{reinterpret_cast<from1_t const *>(src_ptr)};
				::std::size_t const in_units{src_bytes / sizeof(from1_t)};
				::std::size_t dst_off{};

				if constexpr (::fast_io::parallel_transcode_absorbable_sink<S, eng_out_t, ::std::remove_cvref_t<Dst>>)
				{
					// Zero-Memory-Traffic L1D-Fused `random_access_transcoder -> Merkle sink` (`M5: aes_ctr -> blake3`)!
					::std::size_t const used_u{parallel_absorb_random_transcode_define(
						sched, eng_out, in_first, in_units, dst, opts)};
					if (used_u == 0u)
					{
						return false;
					}
					constexpr auto r{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_out_t>)};
					dst_off = (used_u / r.from_units) * r.to_units * sizeof(to1_t);
					drain_single_engine_tail_to_sink(eng_out, in_first + used_u, in_first + in_units, dst, dst_off);
				}
				else if constexpr (sink_accepts_direct_parallel_transcode<Dst>() && !::fast_io::parallel_absorbable_sink<S, ::std::remove_cvref_t<Dst>>)
				{
					::std::size_t par_b{};
					::std::size_t const used_u{transcode_engine_parallel_units(
						sched, eng_out, in_first, in_first + in_units, dst, 0u, &par_b, opts, false)};
					if (used_u == 0u)
					{
						return false;
					}
					dst_off = par_b;
					drain_single_engine_tail_to_sink(eng_out, in_first + used_u, in_first + in_units, dst, dst_off);
				}
				else
				{
					// L3-Hot 4 MiB Persistent Wave Streaming (`M5: aes -> blake3`, or `itrans -> otrans`)!
					::std::size_t wave_u{4u * 1024u * 1024u / sizeof(from1_t)};
					::std::size_t max_wave_out{};
					if constexpr (::fast_io::random_access_transcoder<eng_out_t>)
					{
						constexpr auto r{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_out_t>)};
						wave_u = (wave_u / r.from_units) * r.from_units;
						if (wave_u == 0u)
						{
							return false;
						}
						max_wave_out = ((wave_u / r.from_units) + 4u) * r.to_units * sizeof(to1_t) + 128u;
					}
					else
					{
						max_wave_out = transcode_max_expansion_define(::fast_io::io_reserve_type<char, eng_out_t>, wave_u) * sizeof(to1_t) + 128u;
					}
					persistent_wave_arena_lease wave_lease{max_wave_out};
					::fast_io::parallel_io_options sink_opts{opts};
					if (src_bytes >= (8u * 1024u * 1024u))
					{
						sink_opts.force_non_temporal = true;
					}
					::std::size_t pos_u{};
					while (pos_u < in_units)
					{
						::std::size_t const rem_u{in_units - pos_u};
						if (rem_u * sizeof(from1_t) < 32768u)
						{
							break;
						}
						::std::size_t const slice_u{rem_u < wave_u ? rem_u : wave_u};
						bool const is_last{pos_u + slice_u == in_units};
						::fast_io::random_arena_view wv{wave_lease.data(), max_wave_out};
						::std::size_t prod_b{};
						::std::size_t const used_u{transcode_engine_parallel_units(
							sched, eng_out, in_first + pos_u, in_first + pos_u + slice_u, wv, 0u, &prod_b, opts,
							::fast_io::random_access_transcoder<eng_out_t> ? !is_last : false)};
						if (used_u == 0u)
						{
							break;
						}
						pos_u += used_u;
						emit_wave_bytes_to_sink(sched, dst, dst_off, wave_lease.data(), prod_b, sink_opts);
					}
					if (pos_u == 0u)
					{
						return false;
					}
					drain_single_engine_tail_to_sink(eng_out, in_first + pos_u, in_first + in_units, dst, dst_off);
				}

				if constexpr (::fast_io::random_commit_arena<::std::remove_cvref_t<Dst>>)
				{
					::fast_io::operations::random_commit(dst, dst_off);
				}
				consume_contiguous_itranscoder_leaf(child1, consume_ibuf);
				adapter.source_eof = true;
				adapter.engine_finished = true;
				total_out_bytes = dst_off;
				return true;
			}
			return false;
		}
		else
		{
			if (!itranscoder_adapter_is_clean_open(child1))
			{
				return false;
			}
			auto &ad_mid{unwrap_to_stock_itranscoder(child1)};
			auto &eng_mid{*::fast_io::transcode_ref(ad_mid.transcode_engine).ptr};
			using eng_mid_t = ::std::remove_cvref_t<decltype(eng_mid)>;
			auto &child2{unwrap_transcoder_child(ad_mid.handle.get())};
			using child2_t = ::std::remove_cvref_t<decltype(child2)>;

			// === Path I2: 2-layer `random_access -> random_access` (`E1 = eng_mid`, `E2 = eng_out`, e.g. `M4: aes -> b64_dec`) ===
			if constexpr (!is_itranscoder_like_fn<child2_t>() &&
						  ::fast_io::random_access_transcoder<eng_mid_t> &&
						  ::fast_io::random_access_transcoder<eng_out_t>)
			{
				using from1_t = typename eng_mid_t::from_value_type;
				using to1_t = typename eng_mid_t::to_value_type;
				using from2_t = typename eng_out_t::from_value_type;
				using to2_t = typename eng_out_t::to_value_type;
				if constexpr (sizeof(from1_t) == 1u || alignof(::std::byte) <= alignof(from1_t))
				{
					::std::byte const *src_ptr{};
					::std::size_t src_bytes{};
					bool consume_ibuf{false};
					if (!extract_contiguous_itranscoder_leaf(child2, src_ptr, src_bytes, consume_ibuf) ||
						src_bytes < 32768u || (src_bytes % sizeof(from1_t)) != 0u ||
						(reinterpret_cast<::std::uintptr_t>(src_ptr) % alignof(from1_t)) != 0u)
					{
						return false;
					}
					constexpr auto r1{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_mid_t>)};
					constexpr auto r2{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_out_t>)};
					constexpr ::std::size_t t1_b{r1.to_units * sizeof(to1_t)};
					constexpr ::std::size_t f2_b{r2.from_units * sizeof(from2_t)};
					constexpr ::std::size_t g{gcd_size(t1_b, f2_b)};
					constexpr ::std::size_t k1{f2_b / g};
					constexpr ::std::size_t k2{t1_b / g};
					constexpr ::std::size_t in_step_u{k1 * r1.from_units};
					constexpr ::std::size_t out_step_b{k2 * r2.to_units * sizeof(to2_t)};
					auto const *const in_first{reinterpret_cast<from1_t const *>(src_ptr)};
					::std::size_t const in_units{src_bytes / sizeof(from1_t)};
					::std::size_t dst_off{};
					::std::size_t consumed_u{};

					if constexpr (sink_accepts_direct_parallel_transcode<Dst>() && !::fast_io::parallel_absorbable_sink<S, ::std::remove_cvref_t<Dst>>)
					{
						::std::size_t par_b{};
						consumed_u = try_fused_two_stage_random_transcode(
							sched, eng_mid, eng_out, in_first, in_units, dst, opts, 0u, &par_b, true, true);
						if (consumed_u == 0u)
						{
							return false;
						}
						dst_off = par_b;
					}
					else
					{
						// L3-Hot 4 MiB Wave -> L1D-Fused `E1 -> E2` -> persistent 3 MiB arena -> `Dst` (`M4` / `blake3`)!
						::std::size_t n_super{in_units / in_step_u};
						if constexpr (requires { transcode_keep_final_block_serial_define(::fast_io::io_reserve_type<char, eng_mid_t>); } || requires { transcode_keep_final_block_serial_define(::fast_io::io_reserve_type<char, eng_out_t>); })
						{
							if (n_super != 0u && (in_units % in_step_u) == 0u)
							{
								--n_super;
							}
						}
						if (n_super == 0u)
						{
							return false;
						}
						::std::size_t wave_super{(4u * 1024u * 1024u) / (in_step_u * sizeof(from1_t))};
						constexpr ::std::size_t out_align_k{24u / gcd_size(out_step_b, 24u)};
						constexpr ::std::size_t align32_k{32u / gcd_size(out_step_b, 32u)};
						constexpr ::std::size_t combined_k{(out_align_k * align32_k) / gcd_size(out_align_k, align32_k)};
						if (wave_super >= combined_k)
						{
							wave_super = (wave_super / combined_k) * combined_k;
						}
						if (wave_super == 0u)
						{
							wave_super = 1u;
						}
						::std::size_t const wave_out_cap{wave_super * out_step_b + 256u};
						persistent_wave_arena_lease wave_lease{wave_out_cap};
						::fast_io::parallel_io_options sink_opts{opts};
						if (src_bytes >= (8u * 1024u * 1024u))
						{
							sink_opts.force_non_temporal = true;
						}
						::std::size_t sb{};
						while (sb < n_super)
						{
							::std::size_t const cnt{(n_super - sb < wave_super) ? (n_super - sb) : wave_super};
							::fast_io::random_arena_view wv{wave_lease.data(), cnt * out_step_b};
							::std::size_t prod_b{};
							::std::size_t const fu{try_fused_two_stage_random_transcode(
								sched, eng_mid, eng_out, in_first + sb * in_step_u, cnt * in_step_u, wv, opts,
								0u, &prod_b, false, false)};
							if (fu == 0u)
							{
								break;
							}
							sb += fu / in_step_u;
							emit_wave_bytes_to_sink(sched, dst, dst_off, wave_lease.data(), prod_b, sink_opts);
						}
						if (sb == 0u)
						{
							return false;
						}
						consumed_u = sb * in_step_u;
					}

					// Serially drain the tiny final <= 16B tail through `eng_mid -> eng_out -> dst`!
					alignas(64)::std::byte tail_mid[512];
					auto *const mb{reinterpret_cast<to1_t *>(tail_mid)};
					auto *const me{mb + (sizeof(tail_mid) / sizeof(to1_t))};
					auto *mp{mb};
					auto const *tp{in_first + consumed_u};
					auto const *const tend{in_first + in_units};
					while (tp != tend)
					{
						auto const r{transcode_process_define(eng_mid, tp, tend, mp, me)};
						mp = r.to_next;
						if (r.from_next == tp)
						{
							break;
						}
						tp = r.from_next;
					}
					auto const f1{transcode_finish_define(eng_mid, mp, me)};
					mp = f1.to_next;
					::std::size_t const tail_mid_b{static_cast<::std::size_t>(mp - mb) * sizeof(to1_t)};
					auto const *const f2_b_ptr{reinterpret_cast<from2_t const *>(tail_mid)};
					drain_single_engine_tail_to_sink(eng_out, f2_b_ptr, f2_b_ptr + (tail_mid_b / sizeof(from2_t)), dst, dst_off);

					if constexpr (::fast_io::random_commit_arena<::std::remove_cvref_t<Dst>>)
					{
						::fast_io::operations::random_commit(dst, dst_off);
					}
					consume_contiguous_itranscoder_leaf(child2, consume_ibuf);
					ad_mid.source_eof = true;
					ad_mid.engine_finished = true;
					adapter.source_eof = true;
					adapter.engine_finished = true;
					total_out_bytes = dst_off;
					return true;
				}
			}
			// === Path I3: 3-layer `random_access -> random_access -> E3` (`M3: aes -> b64_dec -> u16_to_u8`) ===
			else if constexpr (is_itranscoder_like_fn<child2_t>() &&
							   ::fast_io::random_access_transcoder<eng_mid_t> &&
							   (::fast_io::boundary_synchronizable_transcoder<eng_out_t> || ::fast_io::random_access_transcoder<eng_out_t>))
			{
				if (!itranscoder_adapter_is_clean_open(child2))
				{
					return false;
				}
				auto &ad_in{unwrap_to_stock_itranscoder(child2)};
				auto &eng_in{*::fast_io::transcode_ref(ad_in.transcode_engine).ptr};
				using eng_in_t = ::std::remove_cvref_t<decltype(eng_in)>;
				auto &child3{unwrap_transcoder_child(ad_in.handle.get())};
				using child3_t = ::std::remove_cvref_t<decltype(child3)>;
				if constexpr (!is_itranscoder_like_fn<child3_t>() && ::fast_io::random_access_transcoder<eng_in_t>)
				{
					using from1_t = typename eng_in_t::from_value_type;
					using to1_t = typename eng_in_t::to_value_type;
					using from2_t = typename eng_mid_t::from_value_type;
					using to2_t = typename eng_mid_t::to_value_type;
					using from3_t = typename eng_out_t::from_value_type;
					using to3_t = typename eng_out_t::to_value_type;
					if constexpr ((sizeof(from1_t) == 1u || alignof(::std::byte) <= alignof(from1_t)) &&
								  (sizeof(from3_t) == 1u || alignof(::std::byte) <= alignof(from3_t)))
					{
						::std::byte const *src_ptr{};
						::std::size_t src_bytes{};
						bool consume_ibuf{false};
						if (!extract_contiguous_itranscoder_leaf(child3, src_ptr, src_bytes, consume_ibuf) ||
							src_bytes < 32768u || (src_bytes % sizeof(from1_t)) != 0u ||
							(reinterpret_cast<::std::uintptr_t>(src_ptr) % alignof(from1_t)) != 0u)
						{
							return false;
						}
						constexpr auto r1{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_in_t>)};
						constexpr auto r2{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_mid_t>)};
						constexpr ::std::size_t t1_b{r1.to_units * sizeof(to1_t)};
						constexpr ::std::size_t f2_b{r2.from_units * sizeof(from2_t)};
						constexpr ::std::size_t g{gcd_size(t1_b, f2_b)};
						constexpr ::std::size_t k1{f2_b / g};
						constexpr ::std::size_t k2{t1_b / g};
						constexpr ::std::size_t in_step_u{k1 * r1.from_units};
						constexpr ::std::size_t mid_out_b{k2 * r2.to_units * sizeof(to2_t)};
						auto const *const in_first{reinterpret_cast<from1_t const *>(src_ptr)};
						::std::size_t const in_units{src_bytes / sizeof(from1_t)};

						::std::size_t n_super{in_units / in_step_u};
						if constexpr (requires { transcode_keep_final_block_serial_define(::fast_io::io_reserve_type<char, eng_in_t>); } || requires { transcode_keep_final_block_serial_define(::fast_io::io_reserve_type<char, eng_mid_t>); })
						{
							if (n_super != 0u && (in_units % in_step_u) == 0u)
							{
								--n_super;
							}
						}
						if (n_super == 0u)
						{
							return false;
						}
						::std::size_t wave_super{(16u * 1024u * 1024u) / (in_step_u * sizeof(from1_t))};
						if (wave_super == 0u)
						{
							wave_super = 1u;
						}
						::std::size_t const mid_cap{wave_super * mid_out_b + 512u};
						persistent_wave_arena_lease mid_lease{mid_cap};
						::std::size_t sb{};
						::std::size_t carry_b{};
						::std::size_t dst_off{};

						while (sb < n_super)
						{
							::std::size_t const cnt{(n_super - sb < wave_super) ? (n_super - sb) : wave_super};
							::fast_io::random_arena_view mv{mid_lease.data() + carry_b, cnt * mid_out_b};
							::std::size_t prod_mid_b{};
							::std::size_t const fu{try_fused_two_stage_random_transcode(
								sched, eng_in, eng_mid, in_first + sb * in_step_u, cnt * in_step_u, mv, opts,
								0u, &prod_mid_b, false, false)};
							if (fu == 0u)
							{
								break;
							}
							sb += fu / in_step_u;
							::std::size_t const total_mid{carry_b + prod_mid_b};
							::std::size_t const total_mid_u{total_mid / sizeof(from3_t)};
							::std::size_t aligned_u{};
							if constexpr (::fast_io::random_access_transcoder<eng_out_t>)
							{
								constexpr auto r3{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_out_t>)};
								aligned_u = (total_mid_u / r3.from_units) * r3.from_units;
							}
							else if (total_mid_u > 32u)
							{
								auto const *const f3{reinterpret_cast<from3_t const *>(mid_lease.data())};
								aligned_u = transcode_sync_boundary_define(eng_out, f3, f3 + total_mid_u, total_mid_u - 8u);
							}
							::std::size_t const aligned_b{aligned_u * sizeof(from3_t)};
							if (aligned_b >= 32768u)
							{
								auto const *const f3{reinterpret_cast<from3_t const *>(mid_lease.data())};
								if constexpr (sink_accepts_direct_parallel_transcode<Dst>() &&
											  !::fast_io::parallel_absorbable_sink<S, ::std::remove_cvref_t<Dst>>)
								{
									::std::size_t prod_out_b{};
									::std::size_t const u3{transcode_engine_parallel_units(
										sched, eng_out, f3, f3 + aligned_u, dst,
										::fast_io::random_output_arena<::std::remove_cvref_t<Dst>> ? dst_off : 0u,
										&prod_out_b, opts, true)};
									if (u3 == aligned_u)
									{
										dst_off += prod_out_b;
									}
									else
									{
										dst_off += prod_out_b;
										drain_single_engine_tail_to_sink(eng_out, f3 + u3, f3 + aligned_u, dst, dst_off, false);
									}
								}
								else
								{
									::std::size_t out_cap{};
									if constexpr (::fast_io::random_access_transcoder<eng_out_t>)
									{
										constexpr auto r3{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_out_t>)};
										out_cap = ((aligned_u / r3.from_units) + 4u) * r3.to_units * sizeof(to3_t) + 128u;
									}
									else
									{
										out_cap = transcode_max_expansion_define(::fast_io::io_reserve_type<char, eng_out_t>, aligned_u) * sizeof(to3_t) + 128u;
									}
									persistent_wave_arena_lease out_lease{out_cap};
									::fast_io::random_arena_view ov{out_lease.data(), out_cap};
									::std::size_t prod_out_b{};
									::std::size_t const u3{transcode_engine_parallel_units(
										sched, eng_out, f3, f3 + aligned_u, ov, 0u, &prod_out_b, opts, true)};
									if (u3 != 0u)
									{
										emit_wave_bytes_to_sink(sched, dst, dst_off, out_lease.data(), prod_out_b, opts);
									}
									if (u3 < aligned_u)
									{
										drain_single_engine_tail_to_sink(eng_out, f3 + u3, f3 + aligned_u, dst, dst_off, false);
									}
								}
								carry_b = total_mid - aligned_b;
								if (carry_b != 0u)
								{
									::fast_io::freestanding::my_memmove(mid_lease.data(), mid_lease.data() + aligned_b, carry_b);
								}
							}
							else
							{
								carry_b = total_mid;
							}
						}
						if (sb == 0u)
						{
							return false;
						}
						// Serially drain remaining <= 16B through `eng_in -> eng_mid` appended at `mid_lease[carry_b..]`, then `eng_out -> dst`!
						alignas(64)::std::byte tail_s1[512];
						auto *const s1b{reinterpret_cast<to1_t *>(tail_s1)};
						auto *const s1e{s1b + (sizeof(tail_s1) / sizeof(to1_t))};
						auto *s1p{s1b};
						auto const *tp{in_first + sb * in_step_u};
						auto const *const tend{in_first + in_units};
						while (tp != tend)
						{
							auto const r{transcode_process_define(eng_in, tp, tend, s1p, s1e)};
							s1p = r.to_next;
							if (r.from_next == tp)
							{
								break;
							}
							tp = r.from_next;
						}
						s1p = transcode_finish_define(eng_in, s1p, s1e).to_next;
						::std::size_t const s1_b{static_cast<::std::size_t>(s1p - s1b) * sizeof(to1_t)};

						auto const *f2p{reinterpret_cast<from2_t const *>(tail_s1)};
						auto const *const f2end{f2p + (s1_b / sizeof(from2_t))};
						auto *s2p{reinterpret_cast<to2_t *>(mid_lease.data() + carry_b)};
						auto *const s2end{reinterpret_cast<to2_t *>(mid_lease.data() + mid_cap)};
						while (f2p != f2end)
						{
							auto const r{transcode_process_define(eng_mid, f2p, f2end, s2p, s2end)};
							s2p = r.to_next;
							if (r.from_next == f2p)
							{
								break;
							}
							f2p = r.from_next;
						}
						s2p = transcode_finish_define(eng_mid, s2p, s2end).to_next;
						::std::size_t const final_mid_b{static_cast<::std::size_t>(reinterpret_cast<::std::byte *>(s2p) - mid_lease.data())};
						auto const *const f3_tail{reinterpret_cast<from3_t const *>(mid_lease.data())};
						drain_single_engine_tail_to_sink(eng_out, f3_tail, f3_tail + (final_mid_b / sizeof(from3_t)), dst, dst_off);

						if constexpr (::fast_io::random_commit_arena<::std::remove_cvref_t<Dst>>)
						{
							::fast_io::operations::random_commit(dst, dst_off);
						}
						consume_contiguous_itranscoder_leaf(child3, consume_ibuf);
						ad_in.source_eof = true;
						ad_in.engine_finished = true;
						ad_mid.source_eof = true;
						ad_mid.engine_finished = true;
						adapter.source_eof = true;
						adapter.engine_finished = true;
						total_out_bytes = dst_off;
						return true;
					}
				}
			}
			return false;
		}
	}
	else
	{
		return false;
	}
}

/** @brief Recursively decodes a single or stacked `basic_itranscoder` over a contiguous source in parallel! */
template <::fast_io::parallel_scheduler S, typename Adapter>
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#elif __has_cpp_attribute(msvc::noinline)
[[msvc::noinline]]
#endif
inline bool try_parallel_itranscoder_decode_to_arena(
	S &sched, Adapter &adapter, ::fast_io::cache_aligned_numa_buffer &out_arena, ::std::size_t &out_bytes,
	::fast_io::parallel_io_options const &opts)
{
	using clean_ad = ::std::remove_cvref_t<Adapter>;
	if constexpr (::fast_io::details::is_private_transcode_endpoint<clean_ad>)
	{
		return try_parallel_itranscoder_decode_to_arena(
			sched, ::fast_io::details::transcode_parallel_access::unwrap(adapter), out_arena, out_bytes, opts);
	}
	else if constexpr (is_stock_iotranscoder_v<clean_ad>)
	{
		return try_parallel_itranscoder_decode_to_arena(sched, adapter.input, out_arena, out_bytes, opts);
	}
	else if constexpr (is_stock_itranscoder_v<clean_ad>)
	{
		using eng_t = ::std::remove_cvref_t<decltype(*::fast_io::transcode_ref(::std::declval<clean_ad &>().transcode_engine).ptr)>;
		using from_t = typename eng_t::from_value_type;
		using to_t = typename eng_t::to_value_type;
		if constexpr (!((::fast_io::random_access_transcoder<eng_t> || ::fast_io::boundary_synchronizable_transcoder<eng_t>) &&
						(sizeof(from_t) == 1u || alignof(::std::byte) <= alignof(from_t))))
		{
			return false;
		}
		else
		{
			if (adapter.state != ::fast_io::itranscoder_state::open ||
				adapter.public_buffer.buffer_begin != adapter.public_buffer.buffer_curr ||
				adapter.source_buffer.buffer_begin != adapter.source_buffer.buffer_curr ||
				adapter.transform_buffer.buffer_begin != adapter.transform_buffer.buffer_curr ||
				adapter.target_remainder.size != 0u || adapter.byte_boundary_offset != 0u ||
				adapter.source_eof || adapter.engine_finished)
			{
				return false;
			}

			auto &raw_child{unwrap_transcoder_child(adapter.handle.get())};
			using child_t = ::std::remove_cvref_t<decltype(raw_child)>;
			::std::byte const *src_ptr{};
			::std::size_t src_bytes{};
			::fast_io::cache_aligned_numa_buffer inner_buf;
			bool consume_ibuf{false};

			if constexpr (is_itranscoder_like_fn<child_t>())
			{
				if (!try_parallel_itranscoder_decode_to_arena(sched, raw_child, inner_buf, src_bytes, opts))
				{
					return false;
				}
				src_ptr = inner_buf.data();
			}
			else if constexpr (::fast_io::random_input_view<child_t>)
			{
				src_ptr = ::fast_io::random_input_data(raw_child);
				src_bytes = ::fast_io::random_input_size(raw_child);
			}
			else if constexpr (::fast_io::operations::defines::has_input_or_io_stream_ref_define<child_t>)
			{
				decltype(auto) inref{::fast_io::operations::input_stream_ref(raw_child)};
				using inref_t = ::std::remove_cvref_t<decltype(inref)>;
				if constexpr (requires {
								  requires ::fast_io::operations::decay::defines::has_ibuffer_basic_operations<inref_t>;
								  input_stream_immediate_define(::fast_io::io_type<inref_t>);
							  })
				{
					auto const *const cb{ibuffer_curr(inref)};
					auto const *const ce{ibuffer_end(inref)};
					src_ptr = reinterpret_cast<::std::byte const *>(cb);
					src_bytes = static_cast<::std::size_t>(ce - cb) * sizeof(*cb);
					consume_ibuf = true;
				}
				else
				{
					return false;
				}
			}
			else
			{
				return false;
			}

			if (src_bytes < 32768u || (src_bytes % sizeof(from_t)) != 0u ||
				(reinterpret_cast<::std::uintptr_t>(src_ptr) % alignof(from_t)) != 0u)
			{
				return false;
			}

			auto &eng{*::fast_io::transcode_ref(adapter.transcode_engine).ptr};
			if constexpr (::fast_io::random_access_transcoder<eng_t> &&
						  requires { { transcode_block_aligned_define(eng) } noexcept -> ::std::same_as<bool>; })
			{
				if (!transcode_block_aligned_define(eng))
				{
					return false;
				}
			}

			::std::size_t const in_units{src_bytes / sizeof(from_t)};
			::std::size_t cap_bytes{};
			if constexpr (::fast_io::random_access_transcoder<eng_t>)
			{
				constexpr auto r{transcode_random_block_sizes_define(::fast_io::io_reserve_type<char, eng_t>)};
				cap_bytes = ((in_units / r.from_units) + 4u) * r.to_units * sizeof(to_t) + 64u;
			}
			else
			{
				cap_bytes = transcode_max_expansion_define(::fast_io::io_reserve_type<char, eng_t>, in_units) * sizeof(to_t) + 64u;
			}
			out_arena = ::fast_io::cache_aligned_numa_buffer(cap_bytes);
			auto const *const from_first{reinterpret_cast<from_t const *>(src_ptr)};
			::std::size_t par_produced_b{};
			::std::size_t const consumed_u{transcode_engine_parallel_units(
				sched, eng, from_first, from_first + in_units, out_arena, 0u, &par_produced_b, opts)};
			if (consumed_u == 0u)
			{
				return false;
			}

			// Serially drain the tiny trailing units (< 32 units) + terminal `transcode_finish_define`!
			auto const *tail_p{from_first + consumed_u};
			auto const *const tail_end{from_first + in_units};
			auto *out_p{reinterpret_cast<to_t *>(out_arena.data() + par_produced_b)};
			auto *const out_end{reinterpret_cast<to_t *>(out_arena.data() + cap_bytes)};
			while (tail_p != tail_end)
			{
				auto const r{transcode_process_define(eng, tail_p, tail_end, out_p, out_end)};
				tail_p = r.from_next;
				out_p = r.to_next;
				if (r.status == ::fast_io::transcode_step_status::need_output)
				{
					return false;
				}
			}
			for (;;)
			{
				auto const f{transcode_finish_define(eng, out_p, out_end)};
				out_p = f.to_next;
				if (f.status == ::fast_io::transcode_drain_status::complete)
				{
					break;
				}
				return false;
			}

			if (consume_ibuf)
			{
				if constexpr (!is_itranscoder_like_fn<child_t>() && !::fast_io::random_input_view<child_t> &&
							  ::fast_io::operations::defines::has_input_or_io_stream_ref_define<child_t>)
				{
					decltype(auto) inref{::fast_io::operations::input_stream_ref(raw_child)};
					ibuffer_set_curr(inref, ibuffer_end(inref));
				}
			}
			adapter.source_eof = true;
			adapter.engine_finished = true;
			out_bytes = static_cast<::std::size_t>(reinterpret_cast<::std::byte *>(out_p) - out_arena.data());
			return true;
		}
	}
	else
	{
		return false;
	}
}

/** @brief Theorem 22 Cross-Domain Parallel Transmit (`in` FIRST, `out` SECOND — matching `io::transmit(in, out)`!). */
template <::fast_io::parallel_scheduler S, typename In, typename Out>
FAST_IO_PARALLEL_NOINLINE inline ::std::uintmax_t transmit_parallel(
	S &sched, In &&in, Out &&out, ::fast_io::parallel_io_options const &opts = {})
{
	using clean_in = ::std::remove_cvref_t<In>;
	using clean_out = ::std::remove_cvref_t<Out>;

	// 1. Seekable random sequence generator (`mnp::blake3_xof`, `mnp::aes_ctr_stream`) -> any sink!
	if constexpr (::fast_io::random_sequence_source<clean_in>)
	{
		if constexpr (::fast_io::parallel_absorbable_sink<S, clean_out>)
		{
			::std::size_t const total{random_sequence_size_define(in)};
			static constexpr ::std::size_t max_win{32u};
			::std::size_t const slab_sz{65536u};
			::std::size_t const P{scheduler_concurrency_define(sched)};
			::std::size_t const win{P == 0u ? 1u : (P < max_win ? P : max_win)};
			auto &slab_pool{::fast_io::details::scheduler_os::global_persistent_slab_pool()};
			::fast_io::details::scheduler_os::persistent_slab_lease slab_lease{slab_pool};
			::fast_io::cache_aligned_numa_buffer overflow_slabs[max_win];
			::std::size_t const chunk_win{win * slab_sz};
			::fast_io::cache_aligned_numa_buffer contig(chunk_win);
			for (::std::size_t base{}; base < total; base += chunk_win)
			{
				::std::size_t const len{(total - base < chunk_win) ? (total - base) : chunk_win};
				(void)slab_lease;
				(void)overflow_slabs;
				run_parallel_range(
					sched, ::fast_io::blocked_range<::std::size_t>{0u, len, slab_sz}, opts,
					[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
						random_sequence_read_at_define(in, base + b, contig.data() + b, contig.data() + e);
					});
				parallel_write_all_bytes_define(sched, out, contig.data(), contig.data() + len);
			}
			return total;
		}
		else if constexpr (::fast_io::details::is_positioned_endpoint_v<clean_out>)
		{
			return emit_random_sequence(sched, out.target, out.offset, in, opts);
		}
		else
		{
			return emit_random_sequence(sched, ::std::forward<Out>(out), 0u, in, opts);
		}
	}
	// 2. Positioned `mnp::at(src, s_off, len)` -> `mnp::at(dst, d_off)` or `dst`!
	else if constexpr (::fast_io::details::is_positioned_endpoint_v<clean_in> &&
					   ::fast_io::details::is_positioned_endpoint_v<clean_out>)
	{
		::std::size_t len{in.length};
		if (len == 0u && ::fast_io::random_input_view<decltype(in.target)>)
		{
			if constexpr (::fast_io::random_input_view<decltype(in.target)>)
			{
				::std::size_t const tot{::fast_io::random_input_size(in.target)};
				len = in.offset < tot ? (tot - in.offset) : 0u;
			}
		}
		random_copy(sched, out.target, out.offset, in.target, in.offset, len, opts);
		return len;
	}
	// 3. Contiguous / `random_input_view` / `ibuffer_view` -> `parallel_absorbable_sink` (`as_file(blake3_context)`)!
	else if constexpr (::fast_io::parallel_absorbable_sink<S, clean_out> && ::fast_io::random_input_view<clean_in>)
	{
		::std::byte const *const p{::fast_io::random_input_data(in)};
		::std::size_t const n{::fast_io::random_input_size(in)};
		parallel_write_all_bytes_define(sched, out, p, p + n);
		return n;
	}
	// 4. `random_input_view` -> parallelizable `basic_otranscoder` / `basic_transcode_endpoint`!
	else if constexpr (::fast_io::random_input_view<clean_in> &&
					   (is_stock_otranscoder_v<clean_out> || is_stock_iotranscoder_v<clean_out> ||
						::fast_io::details::is_private_transcode_endpoint<clean_out>))
	{
		::std::size_t const n{::fast_io::random_input_size(in)};
		if (!try_parallel_otranscoder_payload(sched, out, in, opts))
		{
			decltype(auto) ar{::fast_io::operations::output_stream_ref(out)};
			::std::byte const *const p{::fast_io::random_input_data(in)};
			::fast_io::operations::decay::write_all_bytes_decay(ar, p, p + n);
		}
		if constexpr (!::std::is_lvalue_reference_v<Out> && ::fast_io::temporary_output_finish_enabled<clean_out>)
		{
			out.finish();
		}
		return n;
	}
	// 5. `random_input_view` -> `random_output_arena`!
	else if constexpr (::fast_io::random_input_view<clean_in> && ::fast_io::random_output_arena<clean_out>)
	{
		::std::size_t const n_in{::fast_io::random_input_size(in)};
		::std::size_t const n_out{::fast_io::random_output_size(out)};
		::std::size_t const n{n_in < n_out ? n_in : n_out};
		random_copy(sched, out, 0u, in, 0u, n, opts);
		if constexpr (::fast_io::random_commit_arena<clean_out>)
		{
			::fast_io::operations::random_commit(out, n);
		}
		return n;
	}
	// 6. `random_input_view` -> `positioned_byte_output_device`!
	else if constexpr (::fast_io::random_input_view<clean_in> && ::fast_io::positioned_byte_output_device<clean_out> &&
					   !::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
	{
		::std::size_t const n{::fast_io::random_input_size(in)};
		random_copy(sched, out, 0u, in, 0u, n, opts);
		return n;
	}
	// 7. `random_input_view` -> sequential `output_stream` (with parallel `obuffer_view` fast path)!
	else if constexpr (::fast_io::random_input_view<clean_in> &&
					   ::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(out)};
		::std::byte const *const base{::fast_io::random_input_data(in)};
		::std::size_t const total{::fast_io::random_input_size(in)};
		bool wrote_parallel{false};
		using outref_t = ::std::remove_cvref_t<decltype(outref)>;
		if constexpr (::fast_io::operations::decay::defines::has_obuffer_basic_operations<outref_t>)
		{
			using out_ch = typename outref_t::output_char_type;
			auto *const cur{obuffer_curr(outref)};
			auto *const end{obuffer_end(outref)};
			::std::size_t const avail_b{static_cast<::std::size_t>(end - cur) * sizeof(out_ch)};
			if (total >= 131072u && total <= avail_b && (total % sizeof(out_ch)) == 0u)
			{
				::fast_io::random_arena_view av{reinterpret_cast<::std::byte *>(cur), total};
				random_copy(sched, av, 0u, in, 0u, total, opts);
				obuffer_set_curr(outref, cur + (total / sizeof(out_ch)));
				wrote_parallel = true;
			}
		}
		if (!wrote_parallel && total != 0u)
		{
			::fast_io::operations::decay::write_all_bytes_decay(outref, base, base + total);
		}
		if constexpr (!::std::is_lvalue_reference_v<Out> && ::fast_io::temporary_output_finish_enabled<clean_out>)
		{
			out.finish();
		}
		return total;
	}
	// 8. `positioned_byte_input_device` -> `random_output_arena`!
	else if constexpr (::fast_io::positioned_byte_input_device<clean_in> && ::fast_io::random_output_arena<clean_out>)
	{
		::std::size_t const cap{::fast_io::random_output_size(out)};
		if (cap == 0u)
		{
			return 0u;
		}
		decltype(auto) inref{::fast_io::operations::input_stream_ref(in)};
		if (::fast_io::operations::scheduler_is_single_threaded(sched) || cap < 262144u)
		{
			auto *const end_p{::fast_io::operations::decay::pread_some_bytes_decay(
				inref, ::fast_io::random_output_data(out), ::fast_io::random_output_data(out) + cap, 0)};
			::std::size_t const got{static_cast<::std::size_t>(end_p - ::fast_io::random_output_data(out))};
			if constexpr (::fast_io::random_commit_arena<clean_out>)
			{
				::fast_io::operations::random_commit(out, got);
			}
			return got;
		}
		::std::byte *const dptr{::fast_io::random_output_data(out)};
		::std::atomic<::std::size_t> max_end{0u};
		::std::size_t const grain{opts.grain != 0u ? opts.grain : 262144u};
		run_parallel_range(
			sched, ::fast_io::blocked_range<::std::size_t>{0u, cap, grain}, opts,
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				auto *const p{::fast_io::operations::decay::pread_some_bytes_decay(
					inref, dptr + b, dptr + e, static_cast<::fast_io::intfpos_t>(b))};
				::std::size_t const local_end{b + static_cast<::std::size_t>(p - (dptr + b))};
				::std::size_t cur{max_end.load(::std::memory_order_relaxed)};
				while (local_end > cur &&
					   !max_end.compare_exchange_weak(cur, local_end, ::std::memory_order_relaxed, ::std::memory_order_relaxed))
				{
				}
			});
		::std::size_t const total{max_end.load(::std::memory_order_relaxed)};
		if constexpr (::fast_io::random_commit_arena<clean_out>)
		{
			::fast_io::operations::random_commit(out, total);
		}
		return total;
	}
	// 8b. Parallel single or stacked `basic_itranscoder` / `basic_transcode_endpoint` -> ANY output (zero-copy L1D-fused / L3-wave fast path + general fallback)!
	else if constexpr (is_itranscoder_like_fn<clean_in>())
	{
		using in_ch = typename clean_in::input_char_type;
		::std::size_t direct_bytes{};
		if (try_parallel_itranscoder_to_sink(sched, in, out, direct_bytes, opts))
		{
			if constexpr (!::std::is_lvalue_reference_v<Out> && ::fast_io::temporary_output_finish_enabled<clean_out>)
			{
				out.finish();
			}
			return direct_bytes / sizeof(in_ch);
		}
		::fast_io::cache_aligned_numa_buffer decoded_buf;
		::std::size_t decoded_bytes{};
		if (try_parallel_itranscoder_decode_to_arena(sched, in, decoded_buf, decoded_bytes, opts))
		{
			auto const tx_bytes{transmit_parallel(
				sched, ::fast_io::random_const_view{decoded_buf.data(), decoded_bytes, 0u},
				::std::forward<Out>(out), opts)};
			return tx_bytes / sizeof(in_ch);
		}
		auto const res{::fast_io::operations::transmit_until_eof(::std::forward<Out>(out), ::std::forward<In>(in))};
		return res.transmitted;
	}
	// 9. Immediate `ibuffer_view` -> parallelizable `basic_otranscoder` or `parallel_absorbable_sink` or `random_output_arena` or `obuffer_view`!
	else if constexpr (::fast_io::operations::defines::has_input_or_io_stream_ref_define<clean_in>)
	{
		decltype(auto) inref{::fast_io::operations::input_stream_ref(in)};
		if constexpr (requires {
						  requires ::fast_io::operations::decay::defines::has_ibuffer_basic_operations<::std::remove_cvref_t<decltype(inref)>>;
						  input_stream_immediate_define(::fast_io::io_type<::std::remove_cvref_t<decltype(inref)>>);
					  })
		{
			auto const *const cb{ibuffer_curr(inref)};
			auto const *const ce{ibuffer_end(inref)};
			::std::size_t const bytes{static_cast<::std::size_t>(ce - cb) * sizeof(*cb)};
			using in_ch = ::std::remove_cvref_t<decltype(*cb)>;
			if constexpr (::fast_io::parallel_absorbable_sink<S, clean_out> ||
						  is_otranscoder_like_fn<clean_out>() ||
						  ::fast_io::random_output_arena<clean_out> ||
						  ::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
			{
				if (bytes >= 32768u)
				{
					ibuffer_set_curr(inref, ce);
					auto const tx_bytes{transmit_parallel(
						sched, ::fast_io::random_const_view{reinterpret_cast<::std::byte const *>(cb), bytes, 0u},
						::std::forward<Out>(out), opts)};
					return tx_bytes / sizeof(in_ch);
				}
			}
		}
		auto const res{::fast_io::operations::transmit_until_eof(::std::forward<Out>(out), ::std::forward<In>(in))};
		return res.transmitted;
	}
	else
	{
		auto const res{::fast_io::operations::transmit_until_eof(::std::forward<Out>(out), ::std::forward<In>(in))};
		return res.transmitted;
	}
}

} // namespace details::parallel_io_kernels

namespace details::parallel_sort_impl
{
using ::fast_io::operations::parallel_for;
using ::fast_io::operations::parallel_reduce;

template <typename RandomIt, typename Compare>
inline constexpr void insertion_sort_leaf(RandomIt first, RandomIt last, Compare &comp) noexcept
{
	if (first == last)
	{
		return;
	}
	for (RandomIt i{first + 1}; i != last; ++i)
	{
		auto key{::std::move(*i)};
		RandomIt j{i};
		while (j != first && comp(key, *(j - 1)))
		{
			*j = ::std::move(*(j - 1));
			--j;
		}
		*j = ::std::move(key);
	}
}

template <typename T>
inline constexpr void adhoc_swap(T &x, T &y) noexcept
{
	T tmp{::std::move(x)};
	x = ::std::move(y);
	y = ::std::move(tmp);
}

template <typename RandomIt, typename Compare>
inline constexpr void sift_down_heap(
	RandomIt first, ::std::ptrdiff_t start, ::std::ptrdiff_t count, Compare &comp) noexcept
{
	::std::ptrdiff_t root{start};
	while (2 * root + 1 < count)
	{
		::std::ptrdiff_t child{2 * root + 1};
		if (child + 1 < count && comp(*(first + child), *(first + child + 1)))
		{
			++child;
		}
		if (!comp(*(first + root), *(first + child)))
		{
			return;
		}
		::fast_io::details::parallel_sort_impl::adhoc_swap(*(first + root), *(first + child));
		root = child;
	}
}

template <typename RandomIt, typename Compare>
inline constexpr void heapsort_leaf(RandomIt first, RandomIt last, Compare &comp) noexcept
{
	::std::ptrdiff_t const n{last - first};
	if (n < 2)
	{
		return;
	}
	for (::std::ptrdiff_t start{(n - 2) / 2}; start >= 0; --start)
	{
		sift_down_heap(first, start, n, comp);
	}
	for (::std::ptrdiff_t end{n - 1}; end > 0; --end)
	{
		::fast_io::details::parallel_sort_impl::adhoc_swap(*first, *(first + end));
		sift_down_heap(first, 0, end, comp);
	}
}

template <typename RandomIt, typename Compare>
inline constexpr void sort3_iter(RandomIt a, RandomIt b, RandomIt c, Compare &comp) noexcept
{
	if (comp(*b, *a))
	{
		adhoc_swap(*a, *b);
	}
	if (comp(*c, *b))
	{
		adhoc_swap(*b, *c);
		if (comp(*b, *a))
		{
			adhoc_swap(*a, *b);
		}
	}
}

template <typename RandomIt, typename Compare>
inline constexpr void pdq_serial_loop(
	RandomIt first, RandomIt last, Compare &comp, int bad_allowed) noexcept
{
	for (;;)
	{
		::std::ptrdiff_t const n{last - first};
		if (n <= 24)
		{
			insertion_sort_leaf(first, last, comp);
			return;
		}
		if (bad_allowed <= 0)
		{
			heapsort_leaf(first, last, comp);
			return;
		}
		::std::ptrdiff_t const half{n / 2};
		if (n > 128)
		{
			::std::ptrdiff_t const s{n / 8};
			sort3_iter(first, first + s, first + 2 * s, comp);
			sort3_iter(first + half - s, first + half, first + half + s, comp);
			sort3_iter(last - 1 - 2 * s, last - 1 - s, last - 1, comp);
			sort3_iter(first + s, first + half, last - 1 - s, comp);
			::fast_io::details::parallel_sort_impl::adhoc_swap(*first, *(first + half));
		}
		else
		{
			sort3_iter(first + half, first, last - 1, comp);
		}

		auto pivot{::std::move(*first)};
		RandomIt j{first};
		bool did_block_partition{false};
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
		if !consteval
#else
		if (!::std::is_constant_evaluated())
#endif
		{
			if (n > 192)
			{
				// Branchless BlockQuicksort (Edelkamp & Weiss, block_size = 64): eliminates 50% branch mispredictions!
				constexpr unsigned block_sz{64u};
				unsigned char off_l[block_sz];
				unsigned char off_r[block_sz];
				unsigned num_l{};
				unsigned start_l{};
				unsigned num_r{};
				unsigned start_r{};
				RandomIt l{first + 1};
				RandomIt r{last};

				while (static_cast<::std::size_t>(r - l) >= static_cast<::std::size_t>(2u * block_sz))
				{
					if (num_l == 0u)
					{
						start_l = 0u;
						for (unsigned k{}; k != block_sz; ++k)
						{
							off_l[num_l] = static_cast<unsigned char>(k);
							num_l += static_cast<unsigned>(!comp(*(l + static_cast<::std::ptrdiff_t>(k)), pivot));
						}
					}
					if (num_r == 0u)
					{
						start_r = 0u;
						for (unsigned k{}; k != block_sz; ++k)
						{
							off_r[num_r] = static_cast<unsigned char>(k + 1u);
							num_r += static_cast<unsigned>(comp(*(r - static_cast<::std::ptrdiff_t>(k + 1u)), pivot));
						}
					}
					unsigned const sw{num_l < num_r ? num_l : num_r};
					for (unsigned s{}; s != sw; ++s)
					{
						::fast_io::details::parallel_sort_impl::adhoc_swap(
							*(l + static_cast<::std::ptrdiff_t>(off_l[start_l + s])),
							*(r - static_cast<::std::ptrdiff_t>(off_r[start_r + s])));
					}
					num_l -= sw;
					start_l += sw;
					num_r -= sw;
					start_r += sw;
					if (num_l == 0u)
					{
						l += static_cast<::std::ptrdiff_t>(block_sz);
					}
					if (num_r == 0u)
					{
						r -= static_cast<::std::ptrdiff_t>(block_sz);
					}
				}
				while (l < r)
				{
					if (comp(*l, pivot))
					{
						++l;
						continue;
					}
					--r;
					if (!comp(*r, pivot))
					{
						continue;
					}
					::fast_io::details::parallel_sort_impl::adhoc_swap(*l, *r);
					++l;
				}
				j = l - 1;
				*first = ::std::move(*j);
				*j = ::std::move(pivot);
				did_block_partition = true;
			}
		}
		if (!did_block_partition)
		{
			RandomIt i{first};
			j = last;
			for (;;)
			{
				do
				{
					++i;
				} while (i < j && comp(*i, pivot));
				do
				{
					--j;
				} while (comp(pivot, *j));
				if (i >= j)
				{
					break;
				}
				::fast_io::details::parallel_sort_impl::adhoc_swap(*i, *j);
			}
			*first = ::std::move(*j);
			*(j) = ::std::move(pivot);
		}

		::std::ptrdiff_t const l_size{j - first};
		::std::ptrdiff_t const r_size{last - (j + 1)};
		if (l_size < n / 8 || r_size < n / 8)
		{
			--bad_allowed;
		}
		if (l_size < r_size)
		{
			pdq_serial_loop(first, j, comp, bad_allowed);
			first = j + 1;
			// Skip elements equal to pivot on right partition (solves Dutch-National-Flag all-equal inputs in O(N)!)
			while (first != last && !comp(*(j), *first))
			{
				++first;
			}
		}
		else
		{
			RandomIt r_first{j + 1};
			while (r_first != last && !comp(*(j), *r_first))
			{
				++r_first;
			}
			pdq_serial_loop(r_first, last, comp, bad_allowed);
			last = j;
		}
	}
}

template <typename S, typename LeftFn, typename RightFn>
inline void scheduler_fork_join_dispatch(S &sched, LeftFn &&left_fn, RightFn &&right_fn) noexcept
{
	if constexpr (requires { sched.fork_join_two(left_fn, right_fn); })
	{
		sched.fork_join_two(::std::forward<LeftFn>(left_fn), ::std::forward<RightFn>(right_fn));
	}
	else
	{
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, 2u, 1u},
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				for (::std::size_t idx{b}; idx != e; ++idx)
				{
					if (idx == 0u)
					{
						left_fn();
					}
					else
					{
						right_fn();
					}
				}
			},
			parallel_schedule_kind::work_stealing);
	}
}

#if (__cplusplus > 202302L) && defined(__cpp_pack_indexing) && __cpp_pack_indexing >= 202311L
template <::std::size_t Begin, ::std::size_t End, typename S, typename... Fns>
inline void parallel_invoke_pack_tree(S &sched, Fns &...fns) noexcept
{
	if constexpr (End - Begin == 0u)
	{
	}
	else if constexpr (End - Begin == 1u)
	{
		(fns...[Begin])();
	}
	else
	{
		constexpr ::std::size_t Mid{Begin + (End - Begin) / 2u};
		scheduler_fork_join_dispatch(
			sched,
			[&]() noexcept { parallel_invoke_pack_tree<Begin, Mid>(sched, fns...); },
			[&]() noexcept { parallel_invoke_pack_tree<Mid, End>(sched, fns...); });
	}
}
#else
template <typename S, typename Fn0>
inline void parallel_invoke_fallback(S &, Fn0 &f0) noexcept
{
	f0();
}

template <typename S, typename Fn0, typename Fn1, typename... Rest>
inline void parallel_invoke_fallback(S &sched, Fn0 &f0, Fn1 &f1, Rest &...rest) noexcept
{
	scheduler_fork_join_dispatch(
		sched,
		[&]() noexcept { f0(); },
		[&]() noexcept { parallel_invoke_fallback(sched, f1, rest...); });
}
#endif

template <typename T>
concept radix_sortable_scalar =
	((::std::integral<T> && !::std::same_as<::std::remove_cv_t<T>, bool>) ||
	 (::std::floating_point<T> && (sizeof(T) == 4u || sizeof(T) == 8u) && ::std::numeric_limits<T>::is_iec559));

template <radix_sortable_scalar T>
struct radix_key_traits;

template <radix_sortable_scalar T>
	requires(::std::integral<T>)
struct radix_key_traits<T>
{
	using raw_t = ::std::remove_cv_t<T>;
	using key_type = ::std::make_unsigned_t<raw_t>;

	[[nodiscard]] static inline constexpr key_type to_key(raw_t v) noexcept
	{
		if constexpr (::std::is_signed_v<raw_t>)
		{
			constexpr key_type sign_mask{static_cast<key_type>(key_type{1u} << (sizeof(key_type) * 8u - 1u))};
			return static_cast<key_type>(static_cast<key_type>(v) ^ sign_mask);
		}
		else
		{
			return static_cast<key_type>(v);
		}
	}
};

template <radix_sortable_scalar T>
	requires(::std::floating_point<T>)
struct radix_key_traits<T>
{
	using raw_t = ::std::remove_cv_t<T>;
	using key_type = ::std::conditional_t<sizeof(raw_t) == 4u, ::std::uint_least32_t, ::std::uint_least64_t>;

	[[nodiscard]] static inline constexpr key_type to_key(raw_t v) noexcept
	{
		key_type u{};
		__builtin_memcpy(__builtin_addressof(u), __builtin_addressof(v), sizeof(raw_t));
		constexpr unsigned bits{sizeof(raw_t) * 8u};
		constexpr key_type sign_mask{static_cast<key_type>(key_type{1u} << (bits - 1u))};
		// Bijective IEEE-754 order-preserving map: negative floats invert all bits; non-negative flip sign bit!
		return (u & sign_mask) != key_type{0u} ? static_cast<key_type>(~u) : static_cast<key_type>(u ^ sign_mask);
	}
};

struct persistent_sort_scratch_pool
{
	static constexpr ::std::size_t max_retained_bytes{64u * 1024u * 1024u};
	::std::atomic<bool> in_use{false};
	cache_aligned_numa_buffer retained{};
};

inline persistent_sort_scratch_pool &shared_sort_scratch_pool() noexcept
{
	static persistent_sort_scratch_pool instance{};
	return instance;
}

struct sort_scratch_lease
{
	persistent_sort_scratch_pool *pool{};
	cache_aligned_numa_buffer fallback{};
	::std::byte *ptr{};

	inline explicit sort_scratch_lease(::std::size_t needed_bytes) noexcept
	{
		auto &p{shared_sort_scratch_pool()};
		if (needed_bytes <= persistent_sort_scratch_pool::max_retained_bytes &&
			!p.in_use.exchange(true, ::std::memory_order_acquire))
		{
			pool = __builtin_addressof(p);
			if (p.retained.size() < needed_bytes)
			{
				constexpr ::std::size_t align_step{2u * 1024u * 1024u};
				::std::size_t const rounded{(needed_bytes + align_step - 1u) & ~(align_step - 1u)};
				p.retained = cache_aligned_numa_buffer(rounded);
			}
			ptr = p.retained.data();
			return;
		}
		fallback = cache_aligned_numa_buffer(needed_bytes);
		ptr = fallback.data();
	}

	inline ~sort_scratch_lease()
	{
		if (pool != nullptr)
		{
			pool->in_use.store(false, ::std::memory_order_release);
		}
	}
};

template <parallel_scheduler S, ::std::random_access_iterator RandomIt, typename Compare>
inline bool try_parallel_superscalar_sample_sort(
	S &sched, RandomIt first, RandomIt last, Compare &comp) noexcept;

template <bool Ascending = true, typename S, radix_sortable_scalar T>
FAST_IO_PARALLEL_NOINLINE void parallel_radix_pdq_sort_contiguous(S &sched, T *first, T *last) noexcept;

/**
 * @brief Exact O(log N) monotone Co-Rank split of sorted `a[0..na)` and `b[0..nb)` at output rank `diag`.
 * @details Guarantees `ia + ib == diag`, `a[0..ia) <= b[ib..nb)`, and `b[0..ib) < a[ia..na)` under arbitrary duplicates.
 */
template <typename U>
[[nodiscard]] inline constexpr ::std::size_t corank_split_u(
	U const *a, ::std::size_t na, U const *b, ::std::size_t nb, ::std::size_t diag) noexcept
{
	::std::size_t lo{diag > nb ? (diag - nb) : 0u};
	::std::size_t hi{diag < na ? diag : na};
	while (lo < hi)
	{
		::std::size_t const ia{lo + ((hi - lo) >> 1u)};
		::std::size_t const ib{diag - ia};
		if (ib > 0u && !(b[ib - 1u] < a[ia]))
		{
			lo = ia + 1u;
		}
		else
		{
			hi = ia;
		}
	}
	return lo;
}

template <typename U>
inline void dispatch_isa_merge_lo_u(
	U const *a, ::std::size_t na, U const *b, ::std::size_t nb, U *dst) noexcept
{
	if constexpr (sizeof(U) == 8u)
	{
		isa_simd_merge_lo_u64_define(
			::fast_io::active_isa_simd,
			reinterpret_cast<::std::uint_least64_t const *>(a), na,
			reinterpret_cast<::std::uint_least64_t const *>(b), nb,
			reinterpret_cast<::std::uint_least64_t *>(dst));
	}
	else
	{
		isa_simd_merge_lo_u32_define(
			::fast_io::active_isa_simd,
			reinterpret_cast<::std::uint_least32_t const *>(a), na,
			reinterpret_cast<::std::uint_least32_t const *>(b), nb,
			reinterpret_cast<::std::uint_least32_t *>(dst));
	}
}

/**
 * @brief Parallel Multi-ISA `simd_timsort` + Log-Depth Co-Rank SIMD Merge Tree (`parallel_simd_timsort_contiguous`).
 * @details
 *   1. Already-sorted / locally-perturbed tiles finish in **0 global merge passes** (`u_first[b_t - 1] <= u_first[b_t]`).
 *   2. Strictly-reversed input finishes in **1 parallel SIMD reverse pass** (`O(N/P)` at memory bandwidth!).
 *   3. Multi-run / mostly-sorted input merges only overlapping suffixes/prefixes via SIMD Bitonic Merge + Vector Gallop
 *      and parallel Co-Rank sharding across all `P` workers!
 */
template <bool Ascending = true, typename S, simd_sortable_value T>
FAST_IO_PARALLEL_NOINLINE inline bool parallel_simd_timsort_contiguous(S &sched, T *first, T *last) noexcept
{
	::std::size_t const n{static_cast<::std::size_t>(last - first)};
	if (n <= 1u)
	{
		return true;
	}
	if constexpr (sizeof(T) == 1u && ::std::integral<T>)
	{
		parallel_radix_pdq_sort_contiguous<Ascending>(sched, first, last);
		return true;
	}
	else if constexpr (sizeof(T) == 2u)
	{
		return false;
	}
	else
	{
		using U = ::std::conditional_t<sizeof(T) == 4u, ::std::uint_least32_t, ::std::uint_least64_t>;
		constexpr unsigned bits{sizeof(U) * 8u};
		constexpr U sign_bit{static_cast<U>(U{1u} << (bits - 1u))};
		constexpr U all_ones{~static_cast<U>(0u)};
		auto *const u_first{reinterpret_cast<U *>(first)};

		if constexpr (::std::floating_point<T>)
		{
			constexpr U exp_mask{sizeof(U) == 4u ? static_cast<U>(0x7F800000u) : static_cast<U>(0x7FF0000000000000ULL)};
			constexpr U mant_mask{sizeof(U) == 4u ? static_cast<U>(0x007FFFFFu) : static_cast<U>(0x000FFFFFFFFFFFFFULL)};
			bool const has_nan{parallel_reduce(
				sched, blocked_range<::std::size_t>{0u, n, 16384u}, false,
				[=](::std::size_t b, ::std::size_t e, bool acc) noexcept -> bool {
					if (acc)
					{
						return true;
					}
					for (::std::size_t i{b}; i != e; ++i)
					{
						U const u{u_first[i]};
						if (((u & exp_mask) == exp_mask) && ((u & mant_mask) != U{0u}))
						{
							return true;
						}
					}
					return false;
				},
				[](bool a, bool b) noexcept -> bool { return a || b; })};
			if (has_nan)
			{
				return false;
			}
			parallel_for(
				sched, blocked_range<::std::size_t>{0u, n, 16384u},
				[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
					for (::std::size_t i{b}; i != e; ++i)
					{
						U const u{u_first[i]};
						U const m{static_cast<U>((U{0u} - (u >> (bits - 1u))) | sign_bit)};
						U k{static_cast<U>(u ^ m)};
						if constexpr (!Ascending)
						{
							k = static_cast<U>(~k);
						}
						u_first[i] = k;
					}
				},
				parallel_schedule_kind::static_balanced);
		}
		else
		{
			constexpr U xor_mask{(::std::is_signed_v<T> ? sign_bit : U{0u}) ^ (Ascending ? U{0u} : all_ones)};
			if constexpr (xor_mask != U{0u})
			{
				parallel_for(
					sched, blocked_range<::std::size_t>{0u, n, 16384u},
					[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
						for (::std::size_t i{b}; i != e; ++i)
						{
							u_first[i] ^= xor_mask;
						}
					},
					parallel_schedule_kind::static_balanced);
			}
		}

		auto restore_keys = [&]() noexcept {
			if constexpr (::std::floating_point<T>)
			{
				parallel_for(
					sched, blocked_range<::std::size_t>{0u, n, 16384u},
					[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
						for (::std::size_t i{b}; i != e; ++i)
						{
							U x{u_first[i]};
							if constexpr (!Ascending)
							{
								x = static_cast<U>(~x);
							}
							U const inv_m{static_cast<U>(((x >> (bits - 1u)) - U{1u}) | sign_bit)};
							u_first[i] = static_cast<U>(x ^ inv_m);
						}
					},
					parallel_schedule_kind::static_balanced);
			}
			else
			{
				constexpr U xor_mask{(::std::is_signed_v<T> ? sign_bit : U{0u}) ^ (Ascending ? U{0u} : all_ones)};
				if constexpr (xor_mask != U{0u})
				{
					parallel_for(
						sched, blocked_range<::std::size_t>{0u, n, 16384u},
						[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
							for (::std::size_t i{b}; i != e; ++i)
							{
								u_first[i] ^= xor_mask;
							}
						},
						parallel_schedule_kind::static_balanced);
				}
			}
		};

		// Check fast strictly-descending whole-array case (`u_first[0] > u_first[1]` & `u_first[n-2] > u_first[n-1]`)!
		if (u_first[1u] < u_first[0u] && u_first[n - 1u] < u_first[n - 2u])
		{
			bool const all_desc{parallel_reduce(
				sched, blocked_range<::std::size_t>{0u, n - 1u, 16384u}, true,
				[=](::std::size_t b, ::std::size_t e, bool acc) noexcept -> bool {
					if (!acc)
					{
						return false;
					}
					for (::std::size_t i{b}; i != e; ++i)
					{
						if (!(u_first[i + 1u] < u_first[i]))
						{
							return false;
						}
					}
					return true;
				},
				[](bool a, bool b) noexcept -> bool { return a && b; })};
			if (all_desc)
			{
				::std::size_t const half_n{n >> 1u};
				parallel_for(
					sched, blocked_range<::std::size_t>{0u, half_n, 8192u},
					[=](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
						for (::std::size_t i{b}; i != e; ++i)
						{
							U const tmp{u_first[i]};
							u_first[i] = u_first[n - 1u - i];
							u_first[n - 1u - i] = tmp;
						}
					},
					parallel_schedule_kind::static_balanced);
				restore_keys();
				return true;
			}
		}

		::std::size_t const P{scheduler_concurrency_define(sched)};
		// Choose `tiles` as an EVEN power of 2 (`4` or `16`) so `log2(tiles) in {2, 4}` is EVEN:
		// Ping-Pong Co-Rank Merge (`u_first -> tmp_u -> ... -> u_first`) lands directly back in `u_first` with ZERO `memcpy` passes!
		::std::size_t const tiles{(n >= 131072u && P >= 8u) ? 16u : 4u};
		::std::size_t const per{(n + tiles - 1u) / tiles};

		sort_scratch_lease lease{n * sizeof(U)};
		if (lease.ptr == nullptr) [[unlikely]]
		{
			restore_keys();
			return false;
		}
		U *const tmp_u{reinterpret_cast<U *>(lease.ptr)};

		// Phase 1: Per-tile Multi-ISA `simd_timsort` (already-sorted tiles finish in 1 SIMD scan = 0 writes!)
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, tiles, 1u},
			[=](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
				for (::std::size_t t{tb}; t != te; ++t)
				{
					::std::size_t const b{t * per};
					if (b >= n)
					{
						continue;
					}
					::std::size_t const e{(n - b < per) ? n : (b + per)};
					if constexpr (sizeof(U) == 8u)
					{
						isa_simd_timsort_u64_define(
							::fast_io::active_isa_simd,
							reinterpret_cast<::std::uint_least64_t *>(u_first + b),
							reinterpret_cast<::std::uint_least64_t *>(u_first + e),
							reinterpret_cast<::std::uint_least64_t *>(tmp_u + b),
							e - b);
					}
					else
					{
						isa_simd_timsort_u32_define(
							::fast_io::active_isa_simd,
							reinterpret_cast<::std::uint_least32_t *>(u_first + b),
							reinterpret_cast<::std::uint_least32_t *>(u_first + e),
							reinterpret_cast<::std::uint_least32_t *>(tmp_u + b),
							e - b);
					}
				}
			},
			parallel_schedule_kind::work_stealing);

		// Phase 2: O(T) boundary check — if all tile boundaries are ordered, 0 global merge passes needed!
		bool all_boundaries_ordered{true};
		for (::std::size_t t{1u}; t < tiles; ++t)
		{
			::std::size_t const b{t * per};
			if (b < n && (u_first[b] < u_first[b - 1u]))
			{
				all_boundaries_ordered = false;
				break;
			}
		}
		if (all_boundaries_ordered)
		{
			restore_keys();
			return true;
		}

		// Phase 3: Even-Depth Zero-Copy-Back Ping-Pong Parallel Co-Rank + Multi-ISA Bitonic/Galloping Merge!
		// `tiles` is `4` (2 levels) or `16` (4 levels), so `src_buf <-> dst_buf` finishes back in `u_first` automatically!
		U *src_buf{u_first};
		U *dst_buf{tmp_u};
		for (::std::size_t width{1u}; width < tiles; width <<= 1u)
		{
			::std::size_t const span{width * per};
			::std::size_t const num_pairs{tiles / (width << 1u)};
			::std::size_t K{(P * 2u + num_pairs - 1u) / num_pairs};
			if (K == 0u)
			{
				K = 1u;
			}
			if (K > 64u)
			{
				K = 64u;
			}
			::std::size_t const total_tasks{num_pairs * K};
			U const *const s_ptr{src_buf};
			U *const d_ptr{dst_buf};

			parallel_for(
				sched, blocked_range<::std::size_t>{0u, total_tasks, 1u},
				[=](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
					for (::std::size_t tid{tb}; tid != te; ++tid)
					{
						::std::size_t const p{tid / K};
						::std::size_t const s{tid % K};
						::std::size_t const lo{p * (span << 1u)};
						if (lo >= n)
						{
							continue;
						}
						::std::size_t const hi{(n - lo < (span << 1u)) ? n : (lo + (span << 1u))};
						::std::size_t const total_m{hi - lo};
						::std::size_t const m_per{(total_m + K - 1u) / K};
						::std::size_t const d0{s * m_per};
						if (d0 >= total_m)
						{
							continue;
						}
						::std::size_t const d1{(total_m - d0 < m_per) ? total_m : (d0 + m_per)};
						::std::size_t const mid{lo + span};

						// If unpaired tail OR already ordered across `mid`: pure parallel streaming copy!
						if (mid >= hi || !(s_ptr[mid] < s_ptr[mid - 1u]))
						{
							__builtin_memcpy(d_ptr + lo + d0, s_ptr + lo + d0, (d1 - d0) * sizeof(U));
							continue;
						}
						::std::size_t const na{mid - lo};
						::std::size_t const nb{hi - mid};
						::std::size_t const ia0{corank_split_u(s_ptr + lo, na, s_ptr + mid, nb, d0)};
						::std::size_t const ia1{corank_split_u(s_ptr + lo, na, s_ptr + mid, nb, d1)};
						::std::size_t const ib0{d0 - ia0};
						::std::size_t const ib1{d1 - ia1};
						dispatch_isa_merge_lo_u(
							s_ptr + lo + ia0, ia1 - ia0,
							s_ptr + mid + ib0, ib1 - ib0,
							d_ptr + lo + d0);
					}
				},
				parallel_schedule_kind::work_stealing);

			U *const swap_tmp{src_buf};
			src_buf = dst_buf;
			dst_buf = swap_tmp;
		}

		restore_keys();
		return true;
	}
}

template <bool Ascending, typename S, radix_sortable_scalar T>
FAST_IO_PARALLEL_NOINLINE void parallel_radix_pdq_sort_contiguous(S &sched, T *first, T *last) noexcept
{
	::std::size_t const n{static_cast<::std::size_t>(last - first)};
	if (n <= 1u)
	{
		return;
	}
	if constexpr (sizeof(T) == 1u && ::std::integral<T>)
	{
		// O(N/P) 1-pass parallel 256-bucket counting sort (`0` scratch heap!)
		::std::size_t const P{scheduler_concurrency_define(sched)};
		constexpr ::std::size_t max_t{64u};
		::std::size_t const tiles{(P < max_t) ? (P == 0u ? 1u : P) : max_t};
		::std::size_t const per{(n + tiles - 1u) / tiles};
		alignas(64)::std::size_t hists[max_t][256]{};
		constexpr unsigned mask{(::std::is_signed_v<T> ? 0x80u : 0x00u) ^ (Ascending ? 0x00u : 0xFFu)};
		auto *hp = hists;
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, tiles, 1u},
			[=](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
				for (::std::size_t t{tb}; t != te; ++t)
				{
					::std::size_t const b{t * per};
					if (b >= n)
					{
						continue;
					}
					::std::size_t const e{(n - b < per) ? n : (b + per)};
					for (::std::size_t i{b}; i != e; ++i)
					{
						++hp[t][static_cast<unsigned>(static_cast<unsigned char>(first[i])) ^ mask];
					}
				}
			},
			parallel_schedule_kind::static_balanced);
		::std::size_t bkt_off[257]{};
		::std::size_t acc{};
		for (unsigned k{}; k != 256u; ++k)
		{
			bkt_off[k] = acc;
			for (::std::size_t t{}; t != tiles; ++t)
			{
				acc += hists[t][k];
			}
		}
		bkt_off[256] = acc;
		auto const *bo = bkt_off;
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, 256u, 4u},
			[=](::std::size_t kb, ::std::size_t ke, ::std::size_t) noexcept {
				for (::std::size_t k{kb}; k != ke; ++k)
				{
					::std::size_t const cnt{bo[k + 1u] - bo[k]};
					if (cnt != 0u)
					{
						__builtin_memset(first + bo[k], static_cast<int>(static_cast<unsigned char>(k ^ mask)), cnt);
					}
				}
			},
			parallel_schedule_kind::work_stealing);
		return;
	}

	using traits = radix_key_traits<T>;
	using U = typename traits::key_type;
	auto to_key = [](T v) constexpr noexcept -> U {
		U const k{traits::to_key(v)};
		if constexpr (Ascending)
		{
			return k;
		}
		else
		{
			return static_cast<U>(~k);
		}
	};

	U const ref_key{to_key(first[0])};
	constexpr unsigned top_shift{static_cast<unsigned>((sizeof(U) - 1u) * 8u)};
	U sample_diff{0u};
	{
		::std::size_t const stride{n >= 64u ? (n >> 6u) : 1u};
		for (::std::size_t idx{stride}; idx < n; idx += stride)
		{
			sample_diff |= static_cast<U>(to_key(first[idx]) ^ ref_key);
		}
	}
	unsigned shift{top_shift};
	if ((sample_diff >> top_shift) == U{0u})
	{
		U const diff_bits{parallel_reduce(
			sched, blocked_range<::std::size_t>{0u, n, 16384u}, U{0u},
			[=](::std::size_t b, ::std::size_t e, U acc) noexcept -> U {
				for (::std::size_t i{b}; i != e; ++i)
				{
					acc |= static_cast<U>(to_key(first[i]) ^ ref_key);
				}
				return acc;
			},
			[](U a, U b) noexcept -> U { return static_cast<U>(a | b); })};
		if (diff_bits == U{0u})
		{
			return; // All N elements are identical: sorted in 1 SIMD pass!
		}
		unsigned highest_bit{};
		for (U tmp{diff_bits}; (tmp >> 1u) != U{0u}; tmp >>= 1u)
		{
			++highest_bit;
		}
		shift = (highest_bit / 8u) * 8u;
	}

	::std::size_t const P{scheduler_concurrency_define(sched)};
	constexpr ::std::size_t max_tiles{64u};
	::std::size_t const tiles{(P * 2u) < max_tiles ? (P * 2u == 0u ? 1u : P * 2u) : max_tiles};
	::std::size_t const per{(n + tiles - 1u) / tiles};

	::std::size_t const scratch_bytes{n * sizeof(T)};
	::std::size_t const aligned_hist_off{(scratch_bytes + 63u) & ~static_cast<::std::size_t>(63u)};
	::std::size_t const hist_bytes{tiles * 256u * sizeof(::std::size_t)};
	sort_scratch_lease lease{aligned_hist_off + hist_bytes};
	T *const tmp_ptr{reinterpret_cast<T *>(lease.ptr)};
	auto *const hists{reinterpret_cast<::std::size_t *>(lease.ptr + aligned_hist_off)};
	::fast_io::freestanding::my_memset(hists, 0, hist_bytes);

	// Phase 1: 4x-unrolled parallel histogram pass (breaks load-to-store forwarding dependency chains!)
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[=](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				if (b >= n)
				{
					continue;
				}
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				::std::size_t *const h{hists + t * 256u};
				::std::size_t i{b};
				for (; i + 4u <= e; i += 4u)
				{
					unsigned const b0{static_cast<unsigned>((to_key(first[i + 0u]) >> shift) & U{0xFFu})};
					unsigned const b1{static_cast<unsigned>((to_key(first[i + 1u]) >> shift) & U{0xFFu})};
					unsigned const b2{static_cast<unsigned>((to_key(first[i + 2u]) >> shift) & U{0xFFu})};
					unsigned const b3{static_cast<unsigned>((to_key(first[i + 3u]) >> shift) & U{0xFFu})};
					++h[b0];
					++h[b1];
					++h[b2];
					++h[b3];
				}
				for (; i != e; ++i)
				{
					++h[static_cast<unsigned>((to_key(first[i]) >> shift) & U{0xFFu})];
				}
			}
		},
		parallel_schedule_kind::static_balanced);

	::std::size_t bucket_bounds[257]{};
	::std::size_t running{};
	for (::std::size_t bkt{}; bkt != 256u; ++bkt)
	{
		bucket_bounds[bkt] = running;
		for (::std::size_t t{}; t != tiles; ++t)
		{
			::std::size_t const c{hists[t * 256u + bkt]};
			hists[t * 256u + bkt] = running;
			running += c;
		}
	}
	bucket_bounds[256] = running;

	// Phase 2: Parallel 64-byte L1D Software Write-Combining Scatter into `tmp_ptr`
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[=](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				if (b >= n)
				{
					continue;
				}
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				::std::size_t local_off[256];
				__builtin_memcpy(local_off, hists + t * 256u, sizeof(local_off));
				constexpr ::std::size_t wc_cap{(64u / sizeof(T)) >= 4u ? (64u / sizeof(T)) : 4u};
				alignas(64) T wc_buf[256][wc_cap];
				unsigned char wc_cnt[256]{};
				for (::std::size_t i{b}; i != e; ++i)
				{
					T const val{first[i]};
					unsigned const bkt{static_cast<unsigned>((to_key(val) >> shift) & U{0xFFu})};
					unsigned const pos{wc_cnt[bkt]};
					wc_buf[bkt][pos] = val;
					if (pos + 1u == wc_cap)
					{
						__builtin_memcpy(tmp_ptr + local_off[bkt], wc_buf[bkt], wc_cap * sizeof(T));
						local_off[bkt] += wc_cap;
						wc_cnt[bkt] = 0u;
					}
					else
					{
						wc_cnt[bkt] = static_cast<unsigned char>(pos + 1u);
					}
				}
				for (::std::size_t bkt{}; bkt != 256u; ++bkt)
				{
					unsigned const rem_c{wc_cnt[bkt]};
					if (rem_c != 0u)
					{
						__builtin_memcpy(tmp_ptr + local_off[bkt], wc_buf[bkt], rem_c * sizeof(T));
					}
				}
			}
		},
		parallel_schedule_kind::static_balanced);

	// Phase 3: Parallel L1-DTLB-resident 64-bucket sub-scatter + Multi-ISA `simd_vqsort` leaf networks!
	auto const *const bounds_ptr{bucket_bounds};
	::std::size_t const heavy_thresh{(n / 4u) > 131072u ? (n / 4u) : 131072u};
	using fallback_cmp_t = ::std::conditional_t<Ascending, ::std::less<T>, ::std::greater<T>>;

	parallel_for(
		sched, blocked_range<::std::size_t>{0u, 256u, 1u},
		[=](::std::size_t bb, ::std::size_t be, ::std::size_t) noexcept {
			fallback_cmp_t fb_cmp{};
			for (::std::size_t bkt{bb}; bkt != be; ++bkt)
			{
				::std::size_t const b_lo{bounds_ptr[bkt]};
				::std::size_t const b_hi{bounds_ptr[bkt + 1u]};
				::std::size_t const b_len{b_hi - b_lo};
				if (b_len == 0u)
				{
					continue;
				}
				if (shift == 0u || b_len == 1u)
				{
					__builtin_memcpy(first + b_lo, tmp_ptr + b_lo, b_len * sizeof(T));
					continue;
				}
				if (b_len > heavy_thresh)
				{
					// Defer skewed mega-bucket so all P workers process it cooperatively after this loop!
					__builtin_memcpy(first + b_lo, tmp_ptr + b_lo, b_len * sizeof(T));
					continue;
				}
				if (b_len >= 2048u && shift >= 6u)
				{
					// 64-bucket (`6-bit`) L1-DTLB-resident scatter directly into `first + b_lo` (`0` DTLB thrashing!)
					unsigned const shift2{shift - 6u};
					::std::size_t sub_cnt[64]{};
					for (::std::size_t i{b_lo}; i != b_hi; ++i)
					{
						++sub_cnt[static_cast<unsigned>((to_key(tmp_ptr[i]) >> shift2) & U{0x3Fu})];
					}
					::std::size_t sub_bounds[65];
					::std::size_t sub_off[64];
					::std::size_t s_acc{b_lo};
					for (::std::size_t sb{}; sb != 64u; ++sb)
					{
						sub_bounds[sb] = s_acc;
						sub_off[sb] = s_acc;
						s_acc += sub_cnt[sb];
					}
					sub_bounds[64] = s_acc;
					for (::std::size_t i{b_lo}; i != b_hi; ++i)
					{
						T const v{tmp_ptr[i]};
						unsigned const sb{static_cast<unsigned>((to_key(v) >> shift2) & U{0x3Fu})};
						first[sub_off[sb]++] = v;
					}
					if (shift2 != 0u)
					{
						for (::std::size_t sb{}; sb != 64u; ++sb)
						{
							::std::size_t const sl{sub_bounds[sb]};
							::std::size_t const sh{sub_bounds[sb + 1u]};
							if (sh - sl > 1u)
							{
								if (!::fast_io::details::simd_sort_bijection::dispatch_typed_simd_sort<false, Ascending>(
										::fast_io::active_isa_simd, first + sl, first + sh))
								{
									pdq_serial_loop(first + sl, first + sh, fb_cmp, 32);
								}
							}
						}
					}
				}
				else
				{
					__builtin_memcpy(first + b_lo, tmp_ptr + b_lo, b_len * sizeof(T));
					if (!::fast_io::details::simd_sort_bijection::dispatch_typed_simd_sort<false, Ascending>(
							::fast_io::active_isa_simd, first + b_lo, first + b_hi))
					{
						pdq_serial_loop(first + b_lo, first + b_hi, fb_cmp, 48);
					}
				}
			}
		},
		parallel_schedule_kind::work_stealing);

	// Finish any skewed mega-bucket (`b_len > heavy_thresh`) cooperatively!
	for (::std::size_t bkt{}; bkt != 256u; ++bkt)
	{
		::std::size_t const b_lo{bucket_bounds[bkt]};
		::std::size_t const b_hi{bucket_bounds[bkt + 1u]};
		if (b_hi - b_lo > heavy_thresh && shift != 0u)
		{
			// Mask out already-sorted top byte via recursive sample/vqsort on `[first + b_lo, first + b_hi)`!
			fallback_cmp_t fb_cmp{};
			if (!try_parallel_superscalar_sample_sort(sched, first + b_lo, first + b_hi, fb_cmp))
			{
				if (!::fast_io::details::simd_sort_bijection::dispatch_typed_simd_sort<false, Ascending>(
						::fast_io::active_isa_simd, first + b_lo, first + b_hi))
				{
					pdq_serial_loop(first + b_lo, first + b_hi, fb_cmp, 48);
				}
			}
		}
	}
}

template <typename RandomIt>
inline constexpr void build_eytzinger_splitter_tree(
	RandomIt *tree, RandomIt const *sorted_samples, ::std::size_t oversample_step,
	::std::size_t node, ::std::size_t lo, ::std::size_t hi) noexcept
{
	if (lo >= hi)
	{
		return;
	}
	::std::size_t const mid{lo + (hi - lo) / 2u};
	tree[node] = sorted_samples[(mid + 1u) * oversample_step - (oversample_step / 2u)];
	build_eytzinger_splitter_tree(tree, sorted_samples, oversample_step, 2u * node, lo, mid);
	build_eytzinger_splitter_tree(tree, sorted_samples, oversample_step, 2u * node + 1u, mid + 1u, hi);
}

/**
 * @brief 64-Bucket Parallel Super-Scalar Sample Sort (IPS4o-inspired 6-level L1-contiguous branchless classifier
 *        + 64-byte Software Write-Combining Scatter + Branchless Block-PDQSort leaf buckets).
 * @details Fits 100% inside the 64-entry L1 DTLB (`0` DTLB thrashing!), eliminates pointer indirection in the
 *          splitter tree (`value_t tree_vals[64]` = 1 KiB in L1D), and reuses `shared_sort_scratch_pool()`.
 */
template <parallel_scheduler S, ::std::random_access_iterator RandomIt, typename Compare>
inline bool try_parallel_superscalar_sample_sort(
	S &sched, RandomIt first, RandomIt last, Compare &comp) noexcept
{
	using value_t = ::std::iter_value_t<RandomIt>;
	if constexpr (!::std::is_nothrow_move_constructible_v<value_t> || !::std::is_nothrow_move_assignable_v<value_t>)
	{
		return false;
	}
	else
	{
		::std::size_t const n{static_cast<::std::size_t>(last - first)};
		if (n < 32768u)
		{
			return false;
		}
		static constexpr ::std::size_t num_buckets{128u};
		static constexpr ::std::size_t oversample{8u};
		static constexpr ::std::size_t num_samples{num_buckets * oversample}; // 1024

		RandomIt samples[num_samples];
		::std::size_t const step{n / num_samples};
		for (::std::size_t i{}; i != num_samples; ++i)
		{
			samples[i] = first + static_cast<::std::ptrdiff_t>(i * step);
		}
		auto iter_cmp = [&](RandomIt const &a, RandomIt const &b) noexcept -> bool {
			return comp(*a, *b);
		};
		pdq_serial_loop(samples, samples + num_samples, iter_cmp, 32);

		if (!comp(*samples[0], *samples[num_samples - 1u]))
		{
			return false;
		}

		RandomIt tree_iters[num_buckets];
		tree_iters[0] = samples[0];
		build_eytzinger_splitter_tree(tree_iters, samples, oversample, 1u, 0u, num_buckets - 1u);

		static constexpr bool inline_splitter_values{
			::std::is_trivially_copyable_v<value_t> && sizeof(value_t) <= 64u};
		using splitter_storage_t = ::std::conditional_t<inline_splitter_values, value_t, RandomIt>;
		alignas(64) splitter_storage_t tree[num_buckets];
		if constexpr (inline_splitter_values)
		{
			for (::std::size_t k{}; k != num_buckets; ++k)
			{
				tree[k] = *tree_iters[k];
			}
		}
		else
		{
			for (::std::size_t k{}; k != num_buckets; ++k)
			{
				tree[k] = tree_iters[k];
			}
		}

		::std::size_t const P{scheduler_concurrency_define(sched)};
		static constexpr ::std::size_t max_tiles{64u};
		::std::size_t const tiles{(P * 2u) < max_tiles ? ((P * 2u == 0u) ? 1u : (P * 2u)) : max_tiles};
		::std::size_t const per{(n + tiles - 1u) / tiles};

		::std::size_t const tmp_bytes{(n * sizeof(value_t) + 63u) & ~static_cast<::std::size_t>(63u)};
		::std::size_t const ids_bytes{(n + 63u) & ~static_cast<::std::size_t>(63u)};
		::std::size_t const hist_bytes{tiles * num_buckets * sizeof(::std::size_t)};
		sort_scratch_lease lease{tmp_bytes + ids_bytes + hist_bytes};
		if (lease.ptr == nullptr) [[unlikely]]
		{
			return false;
		}
		auto *const tmp_ptr{reinterpret_cast<value_t *>(lease.ptr)};
		auto *const bkt_ids{reinterpret_cast<unsigned char *>(lease.ptr + tmp_bytes)};
		auto *const hists_ptr{reinterpret_cast<::std::size_t *>(lease.ptr + tmp_bytes + ids_bytes)};
		::fast_io::freestanding::my_memset(hists_ptr, 0, hist_bytes);

		// Phase 1: 100% Parallel 6-level L1-contiguous branchless Eytzinger classification!
		auto const *const tree_ptr{tree};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, tiles, 1u},
			[&comp, first, n, per, tree_ptr, bkt_ids, hists_ptr](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
				for (::std::size_t t{tb}; t != te; ++t)
				{
					::std::size_t const b{t * per};
					if (b >= n)
					{
						continue;
					}
					::std::size_t const e{(n - b < per) ? n : (b + per)};
					::std::size_t local_cnt[num_buckets]{};
					for (::std::size_t i{b}; i != e; ++i)
					{
						auto const &val{*(first + static_cast<::std::ptrdiff_t>(i))};
						::std::size_t idx{1u};
						if constexpr (inline_splitter_values)
						{
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, tree_ptr[idx]));
						}
						else
						{
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, *tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, *tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, *tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, *tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, *tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, *tree_ptr[idx]));
							idx = (idx << 1u) + static_cast<::std::size_t>(!comp(val, *tree_ptr[idx]));
						}
						unsigned const bkt{static_cast<unsigned>(idx - num_buckets)};
						bkt_ids[i] = static_cast<unsigned char>(bkt);
						++local_cnt[bkt];
					}
					__builtin_memcpy(hists_ptr + t * num_buckets, local_cnt, sizeof(local_cnt));
				}
			},
			parallel_schedule_kind::work_stealing);

		// Phase 2: Exact prefix sum of 64 * tiles matrix in L1 cache
		::std::size_t bucket_bounds[num_buckets + 1u]{};
		::std::size_t running{};
		for (::std::size_t bkt{}; bkt != num_buckets; ++bkt)
		{
			bucket_bounds[bkt] = running;
			for (::std::size_t t{}; t != tiles; ++t)
			{
				::std::size_t const c{hists_ptr[t * num_buckets + bkt]};
				hists_ptr[t * num_buckets + bkt] = running;
				running += c;
			}
		}
		bucket_bounds[num_buckets] = running;

		// Phase 3: 100% Parallel L1 Software Write-Combining Scatter into `tmp_ptr` (0 comparator calls, 0 DTLB thrashing!)
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, tiles, 1u},
			[first, n, per, bkt_ids, hists_ptr, tmp_ptr](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
				for (::std::size_t t{tb}; t != te; ++t)
				{
					::std::size_t const b{t * per};
					if (b >= n)
					{
						continue;
					}
					::std::size_t const e{(n - b < per) ? n : (b + per)};
					::std::size_t local_off[num_buckets];
					__builtin_memcpy(local_off, hists_ptr + t * num_buckets, sizeof(local_off));

					if constexpr (::std::is_trivially_copyable_v<value_t> &&
								  ::std::contiguous_iterator<RandomIt> && sizeof(value_t) <= 32u)
					{
						static constexpr ::std::size_t wc_cap{(64u / sizeof(value_t)) >= 2u ? (64u / sizeof(value_t)) : 2u};
						alignas(64) value_t wc_buf[num_buckets][wc_cap];
						unsigned char wc_cnt[num_buckets]{};
						auto const *const src_ptr{::std::to_address(first)};
						for (::std::size_t i{b}; i != e; ++i)
						{
							unsigned const bkt{bkt_ids[i]};
							unsigned const pos{wc_cnt[bkt]};
							wc_buf[bkt][pos] = src_ptr[i];
							if (pos + 1u == wc_cap)
							{
								__builtin_memcpy(tmp_ptr + local_off[bkt], wc_buf[bkt], wc_cap * sizeof(value_t));
								local_off[bkt] += wc_cap;
								wc_cnt[bkt] = 0u;
							}
							else
							{
								wc_cnt[bkt] = static_cast<unsigned char>(pos + 1u);
							}
						}
						for (::std::size_t bkt{}; bkt != num_buckets; ++bkt)
						{
							unsigned const rem_c{wc_cnt[bkt]};
							if (rem_c != 0u)
							{
								__builtin_memcpy(tmp_ptr + local_off[bkt], wc_buf[bkt], rem_c * sizeof(value_t));
							}
						}
					}
					else
					{
						for (::std::size_t i{b}; i != e; ++i)
						{
							unsigned const bkt{bkt_ids[i]};
							::std::size_t const dst_idx{local_off[bkt]++};
							::new (static_cast<void *>(tmp_ptr + dst_idx))
								value_t(::std::move(*(first + static_cast<::std::ptrdiff_t>(i))));
						}
					}
				}
			},
			parallel_schedule_kind::work_stealing);

		// Phase 4: Parallel L2-local PDQSort of disjoint buckets + recursive parallel fallback on heavy duplicate buckets!
		auto const *const bounds_ptr{bucket_bounds};
		::std::size_t const heavy_thresh{(n / 4u) > 16384u ? (n / 4u) : 16384u};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, num_buckets, 1u},
			[&comp, first, tmp_ptr, bounds_ptr, heavy_thresh](::std::size_t bb, ::std::size_t be, ::std::size_t) noexcept {
				for (::std::size_t bkt{bb}; bkt != be; ++bkt)
				{
					::std::size_t const b_lo{bounds_ptr[bkt]};
					::std::size_t const b_hi{bounds_ptr[bkt + 1u]};
					::std::size_t const b_len{b_hi - b_lo};
					if (b_len == 0u)
					{
						continue;
					}
					if (b_len > 1u && b_len <= heavy_thresh)
					{
						if constexpr (simd_sortable_value<value_t> &&
									  ::fast_io::details::simd_sort_bijection::is_ascending_cmp_v<Compare, value_t>)
						{
							if (!::fast_io::details::simd_sort_bijection::dispatch_typed_simd_sort<false, true>(
									::fast_io::active_isa_simd, tmp_ptr + b_lo, tmp_ptr + b_hi))
							{
								pdq_serial_loop(tmp_ptr + b_lo, tmp_ptr + b_hi, comp, 48);
							}
						}
						else if constexpr (simd_sortable_value<value_t> &&
										   ::fast_io::details::simd_sort_bijection::is_descending_cmp_v<Compare, value_t>)
						{
							if (!::fast_io::details::simd_sort_bijection::dispatch_typed_simd_sort<false, false>(
									::fast_io::active_isa_simd, tmp_ptr + b_lo, tmp_ptr + b_hi))
							{
								pdq_serial_loop(tmp_ptr + b_lo, tmp_ptr + b_hi, comp, 48);
							}
						}
						else
						{
							pdq_serial_loop(tmp_ptr + b_lo, tmp_ptr + b_hi, comp, 48);
						}
					}
					if constexpr (::std::is_trivially_copyable_v<value_t> && ::std::contiguous_iterator<RandomIt>)
					{
						__builtin_memcpy(::std::to_address(first) + b_lo, tmp_ptr + b_lo, b_len * sizeof(value_t));
					}
					else
					{
						for (::std::size_t i{b_lo}; i != b_hi; ++i)
						{
							*(first + static_cast<::std::ptrdiff_t>(i)) = ::std::move(tmp_ptr[i]);
							if constexpr (!::std::is_trivially_destructible_v<value_t>)
							{
								tmp_ptr[i].~value_t();
							}
						}
					}
				}
			},
			parallel_schedule_kind::work_stealing);

		// Any skewed/duplicate-heavy bucket (> max(16384, n/4)) finishes via equal-pivot-skipping parallel sort
		for (::std::size_t bkt{}; bkt != num_buckets; ++bkt)
		{
			::std::size_t const b_lo{bucket_bounds[bkt]};
			::std::size_t const b_hi{bucket_bounds[bkt + 1u]};
			if (b_hi - b_lo > heavy_thresh)
			{
				::std::ptrdiff_t const sub_n{static_cast<::std::ptrdiff_t>(b_hi - b_lo)};
				pdq_serial_loop(
					first + static_cast<::std::ptrdiff_t>(b_lo),
					first + static_cast<::std::ptrdiff_t>(b_lo) + sub_n,
					comp, 48);
			}
		}
		return true;
	}
}

/*
 * ============================================================================
 * LOCK-FREE SHARDED SLAB ALLOCATOR FOR ZERO-MALLOC `parallel_task_group` NODES
 * ============================================================================
 */
struct alignas(hardware_destructive_interference_align) pooled_task_node_slot
{
	::std::atomic<bool> in_use{false};
	alignas(::std::max_align_t) unsigned char storage[192];
};

struct global_task_node_slab
{
	static constexpr ::std::size_t num_slots{4096u};
	pooled_task_node_slot slots[num_slots]{};

	[[nodiscard]] inline pooled_task_node_slot *try_acquire(::std::size_t hint) noexcept
	{
		::std::size_t const start{((hint ^ (hint >> 7u)) * 37u) & (num_slots - 1u)};
		for (::std::size_t probe{}; probe != 32u; ++probe)
		{
			auto &s{slots[(start + probe) & (num_slots - 1u)]};
			if (!s.in_use.load(::std::memory_order_relaxed) &&
				!s.in_use.exchange(true, ::std::memory_order_acquire))
			{
				return __builtin_addressof(s);
			}
		}
		return nullptr;
	}

	inline void release(pooled_task_node_slot *s) noexcept
	{
		s->in_use.store(false, ::std::memory_order_release);
	}
};

inline global_task_node_slab &shared_task_node_slab() noexcept
{
	static global_task_node_slab instance{};
	return instance;
}

} // namespace details::parallel_sort_impl

/**
 * @brief Zero-Heap-Contention Structured Task Group (`basic_parallel_task_group` / `parallel_task_group`).
 * @details Allocates task closures <= 160B from a lock-free cacheline-isolated 2048-slot slab (`0` `malloc`/`delete`!)
 *          and joins via `parallel_wait_define` work-helping across BOTH task deques and active `parallel_for` rings!
 */
template <work_stealing_scheduler S = native_parallel_scheduler>
class basic_parallel_task_group
{
	S *sched_ptr{};
	parallel_wait_token token{};

	struct task_envelope_base
	{
		parallel_wait_token *tok{};
		details::parallel_sort_impl::pooled_task_node_slot *slab_slot{};
		void (*invoke_and_free)(task_envelope_base *) noexcept {};
	};

public:
	inline explicit basic_parallel_task_group(S &s) noexcept : sched_ptr(__builtin_addressof(s))
	{
	}

	inline basic_parallel_task_group() noexcept
		requires(::std::same_as<S, native_parallel_scheduler>)
		: sched_ptr(__builtin_addressof(::fast_io::global_parallel_scheduler()))
	{
	}

	basic_parallel_task_group(basic_parallel_task_group const &) = delete;
	basic_parallel_task_group &operator=(basic_parallel_task_group const &) = delete;

	template <typename Fn>
		requires(::std::invocable<::std::decay_t<Fn> &>)
	inline void run(Fn &&fn)
	{
		using F = ::std::decay_t<Fn>;
		if (::fast_io::operations::scheduler_is_single_threaded(*sched_ptr))
		{
			fn();
			return;
		}
		struct envelope final : task_envelope_base
		{
			F func;
			explicit envelope(F &&f_in) noexcept(::std::is_nothrow_move_constructible_v<F>)
				: func(::std::move(f_in))
			{
			}
		};

		token.pending.fetch_add(1u, ::std::memory_order_relaxed);
		envelope *env{};
		if constexpr (sizeof(envelope) <= sizeof(details::parallel_sort_impl::pooled_task_node_slot::storage) &&
					  alignof(envelope) <= alignof(::std::max_align_t))
		{
			::std::size_t const tok_hash{
				static_cast<::std::size_t>(reinterpret_cast<::std::uintptr_t>(__builtin_addressof(token)) >> 5u)};
			auto *slot{details::parallel_sort_impl::shared_task_node_slab().try_acquire(
				(scheduler_worker_index_define(*sched_ptr) << 4u) ^ tok_hash ^
				token.pending.load(::std::memory_order_relaxed))};
			if (slot != nullptr) [[likely]]
			{
				env = ::new (static_cast<void *>(slot->storage)) envelope(::std::forward<Fn>(fn));
				env->tok = __builtin_addressof(token);
				env->slab_slot = slot;
				env->invoke_and_free = [](task_envelope_base *base) noexcept {
					auto *self{static_cast<envelope *>(base)};
					auto *t{self->tok};
					auto *sl{self->slab_slot};
					self->func();
					self->~envelope();
					details::parallel_sort_impl::shared_task_node_slab().release(sl);
					t->pending.fetch_sub(1u, ::std::memory_order_release);
				};
				::fast_io::operations::schedule_task(
					*sched_ptr,
					[](void *raw, ::std::size_t) noexcept {
						auto *b{static_cast<task_envelope_base *>(raw)};
						b->invoke_and_free(b);
					},
					env);
				return;
			}
		}

		env = new envelope(::std::forward<Fn>(fn));
		env->tok = __builtin_addressof(token);
		env->slab_slot = nullptr;
		env->invoke_and_free = [](task_envelope_base *base) noexcept {
			auto *self{static_cast<envelope *>(base)};
			auto *t{self->tok};
			self->func();
			delete self;
			t->pending.fetch_sub(1u, ::std::memory_order_release);
		};
		::fast_io::operations::schedule_task(
			*sched_ptr,
			[](void *raw, ::std::size_t) noexcept {
				auto *b{static_cast<task_envelope_base *>(raw)};
				b->invoke_and_free(b);
			},
			env);
	}

	inline void wait() noexcept
	{
		if (token.pending.load(::std::memory_order_acquire) != 0u)
		{
			::fast_io::operations::parallel_wait(*sched_ptr, token);
		}
	}

	inline ~basic_parallel_task_group()
	{
		wait();
	}
};

using parallel_task_group = basic_parallel_task_group<native_parallel_scheduler>;

/**
 * @brief Pointer-converged zero-vtable worklist feeder for dynamic graph/BFS `parallel_for_each`!
 * @details Replaces `oneTBB` virtual `tbb::feeder<Item>` with a 16-byte `(ctx, fn_ptr)` pair backed
 *          by a 64-element per-worker C++ stack buffer and batched zero-malloc slab task stealing.
 */
template <typename Item>
class parallel_feeder
{
	void *ctx_ptr{};
	void (*add_fn)(void *, Item &&) noexcept {};

public:
	inline constexpr parallel_feeder(void *c, void (*f)(void *, Item &&) noexcept) noexcept
		: ctx_ptr(c), add_fn(f)
	{
	}

	template <typename U>
		requires ::std::constructible_from<Item, U &&>
	inline void add(U &&val) const noexcept
	{
		Item tmp(::std::forward<U>(val));
		add_fn(ctx_ptr, ::std::move(tmp));
	}
};

namespace operations
{

/**
 * @brief Fork-join `parallel_invoke(sched, f0, f1, ...)` using C++26 Pack Indexing (`fns...[I]`) & Chase-Lev deques!
 */
template <parallel_scheduler S, typename... Fns>
	requires((::std::invocable<Fns &> && ...))
inline constexpr void parallel_invoke(S &sched, Fns &&...fns) noexcept
{
	if constexpr (sizeof...(Fns) == 0u)
	{
		return;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		(fns(), ...);
		return;
	}
	if (scheduler_concurrency_define(sched) <= 1u)
	{
		(fns(), ...);
		return;
	}
#if (__cplusplus > 202302L) && defined(__cpp_pack_indexing) && __cpp_pack_indexing >= 202311L
	::fast_io::details::parallel_sort_impl::parallel_invoke_pack_tree<0u, sizeof...(Fns)>(sched, fns...);
#else
	::fast_io::details::parallel_sort_impl::parallel_invoke_fallback(sched, fns...);
#endif
}

/**
 * @brief Explicit Parallel Multi-ISA Vectorized TimSort (`parallel_timsort`: optimal for mostly-sorted / multi-run data).
 */
template <parallel_scheduler S, ::std::random_access_iterator RandomIt, typename Compare = ::std::less<>>
inline constexpr void parallel_timsort(S &sched, RandomIt first, RandomIt last, Compare comp = {}) noexcept
{
	::std::ptrdiff_t const total{last - first};
	if (total <= 1)
	{
		return;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		::fast_io::details::parallel_sort_impl::pdq_serial_loop(first, last, comp, 64);
		return;
	}
	using value_t = ::std::iter_value_t<RandomIt>;
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || total < 16384)
	{
		if constexpr (::std::contiguous_iterator<RandomIt> && simd_sortable_value<value_t>)
		{
			simd_timsort(first, last, comp);
			return;
		}
		::fast_io::details::parallel_sort_impl::pdq_serial_loop(first, last, comp, 64);
		return;
	}
	if constexpr (::std::contiguous_iterator<RandomIt> && simd_sortable_value<value_t>)
	{
		if constexpr (::fast_io::details::simd_sort_bijection::is_ascending_cmp_v<Compare, value_t>)
		{
			if (::fast_io::details::parallel_sort_impl::parallel_simd_timsort_contiguous<true>(
					sched, ::std::to_address(first), ::std::to_address(last)))
			{
				return;
			}
		}
		else if constexpr (::fast_io::details::simd_sort_bijection::is_descending_cmp_v<Compare, value_t>)
		{
			if (::fast_io::details::parallel_sort_impl::parallel_simd_timsort_contiguous<false>(
					sched, ::std::to_address(first), ::std::to_address(last)))
			{
				return;
			}
		}
	}
	if (::fast_io::details::parallel_sort_impl::try_parallel_superscalar_sample_sort(sched, first, last, comp))
	{
		return;
	}
	::fast_io::details::parallel_sort_impl::pdq_serial_loop(first, last, comp, 64);
}

template <::std::random_access_iterator RandomIt, typename Compare = ::std::less<>>
inline void parallel_timsort(RandomIt first, RandomIt last, Compare comp = {}) noexcept
{
	parallel_timsort(::fast_io::global_parallel_scheduler(), first, last, ::std::move(comp));
}

template <parallel_scheduler S, ::std::ranges::random_access_range Rng, typename Compare = ::std::less<>>
	requires(!::std::random_access_iterator<::std::remove_cvref_t<Rng>>)
inline constexpr void parallel_timsort(S &sched, Rng &&rng, Compare comp = {}) noexcept
{
	parallel_timsort(sched, ::std::ranges::begin(rng), ::std::ranges::end(rng), ::std::move(comp));
}

template <::std::ranges::random_access_range Rng, typename Compare = ::std::less<>>
	requires(!::std::random_access_iterator<::std::remove_cvref_t<Rng>> && !parallel_scheduler<::std::remove_cvref_t<Rng>>)
inline void parallel_timsort(Rng &&rng, Compare comp = {}) noexcept
{
	parallel_timsort(::fast_io::global_parallel_scheduler(), ::std::ranges::begin(rng), ::std::ranges::end(rng), ::std::move(comp));
}

/**
 * @brief Explicit Parallel Multi-ISA Vectorized Quicksort / Radix-vQSort (`parallel_qsort`: optimal for random / unsorted data).
 */
template <parallel_scheduler S, ::std::random_access_iterator RandomIt, typename Compare = ::std::less<>>
inline constexpr void parallel_qsort(S &sched, RandomIt first, RandomIt last, Compare comp = {}) noexcept
{
	::std::ptrdiff_t const total{last - first};
	if (total <= 1)
	{
		return;
	}
	int max_bad{};
	for (::std::size_t u{static_cast<::std::size_t>(total)}; u > 0u; u >>= 1u)
	{
		++max_bad;
	}
	max_bad *= 2;
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		::fast_io::details::parallel_sort_impl::pdq_serial_loop(first, last, comp, max_bad);
		return;
	}
	using value_t = ::std::iter_value_t<RandomIt>;
	::std::size_t const P{scheduler_concurrency_define(sched)};
	::std::ptrdiff_t const min_par_grain{
		static_cast<::std::ptrdiff_t>((static_cast<::std::size_t>(total) / (16u * (P != 0u ? P : 1u))) > 1024u
										  ? (static_cast<::std::size_t>(total) / (16u * (P != 0u ? P : 1u)))
										  : 1024u)};
	if (P <= 1u || total <= min_par_grain)
	{
		if constexpr (::std::contiguous_iterator<RandomIt> && simd_sortable_value<value_t>)
		{
			if constexpr (::fast_io::details::simd_sort_bijection::is_ascending_cmp_v<Compare, value_t>)
			{
				if (::fast_io::details::simd_sort_bijection::dispatch_typed_simd_sort<false, true>(
						::fast_io::active_isa_simd, ::std::to_address(first), ::std::to_address(last)))
				{
					return;
				}
			}
			else if constexpr (::fast_io::details::simd_sort_bijection::is_descending_cmp_v<Compare, value_t>)
			{
				if (::fast_io::details::simd_sort_bijection::dispatch_typed_simd_sort<false, false>(
						::fast_io::active_isa_simd, ::std::to_address(first), ::std::to_address(last)))
				{
					return;
				}
			}
		}
		::fast_io::details::parallel_sort_impl::pdq_serial_loop(first, last, comp, max_bad);
		return;
	}
	if constexpr (::std::contiguous_iterator<RandomIt> &&
				  ::fast_io::details::parallel_sort_impl::radix_sortable_scalar<value_t> &&
				  (::fast_io::details::simd_sort_bijection::is_ascending_cmp_v<Compare, value_t> ||
				   ::fast_io::details::simd_sort_bijection::is_descending_cmp_v<Compare, value_t>))
	{
		static constexpr bool asc{::fast_io::details::simd_sort_bijection::is_ascending_cmp_v<Compare, value_t>};
		if (total >= 32768)
		{
			if constexpr (::std::floating_point<value_t>)
			{
				auto *const raw_p{::std::to_address(first)};
				bool const has_nan{parallel_reduce(
					sched, blocked_range<::std::size_t>{0u, static_cast<::std::size_t>(total), 16384u}, false,
					[=](::std::size_t b, ::std::size_t e, bool acc) noexcept -> bool {
						if (acc)
						{
							return true;
						}
						for (::std::size_t i{b}; i != e; ++i)
						{
							if (raw_p[i] != raw_p[i])
							{
								return true;
							}
						}
						return false;
					},
					[](bool a, bool b) noexcept -> bool { return a || b; })};
				if (!has_nan)
				{
					::fast_io::details::parallel_sort_impl::parallel_radix_pdq_sort_contiguous<asc>(
						sched, raw_p, ::std::to_address(last));
					return;
				}
			}
			else
			{
				::fast_io::details::parallel_sort_impl::parallel_radix_pdq_sort_contiguous<asc>(
					sched, ::std::to_address(first), ::std::to_address(last));
				return;
			}
		}
	}

	if (total >= 16384 &&
		::fast_io::details::parallel_sort_impl::try_parallel_superscalar_sample_sort(sched, first, last, comp))
	{
		return;
	}

#if (__cplusplus >= 202302L) && defined(__cpp_explicit_this_parameter) && __cpp_explicit_this_parameter >= 202110L
	auto divide_and_conquer = [&](this auto const &self, RandomIt lo, RandomIt hi, int bad_rem, int par_depth) noexcept -> void {
		::std::ptrdiff_t const n{hi - lo};
		if (n <= min_par_grain || par_depth <= 0 || bad_rem <= 0)
		{
			if constexpr (::std::contiguous_iterator<RandomIt> && simd_sortable_value<value_t> &&
						  (::fast_io::details::simd_sort_bijection::is_ascending_cmp_v<Compare, value_t> ||
						   ::fast_io::details::simd_sort_bijection::is_descending_cmp_v<Compare, value_t>))
			{
				static constexpr bool asc{::fast_io::details::simd_sort_bijection::is_ascending_cmp_v<Compare, value_t>};
				if (::fast_io::details::simd_sort_bijection::dispatch_typed_simd_sort<false, asc>(
						::fast_io::active_isa_simd, ::std::to_address(lo), ::std::to_address(hi)))
				{
					return;
				}
			}
			::fast_io::details::parallel_sort_impl::pdq_serial_loop(lo, hi, comp, bad_rem);
			return;
		}
		::std::ptrdiff_t const half{n / 2};
		::std::ptrdiff_t const s{n / 8};
		::fast_io::details::parallel_sort_impl::sort3_iter(lo, lo + s, lo + 2 * s, comp);
		::fast_io::details::parallel_sort_impl::sort3_iter(lo + half - s, lo + half, lo + half + s, comp);
		::fast_io::details::parallel_sort_impl::sort3_iter(hi - 1 - 2 * s, hi - 1 - s, hi - 1, comp);
		::fast_io::details::parallel_sort_impl::sort3_iter(lo + s, lo + half, hi - 1 - s, comp);
		::fast_io::details::parallel_sort_impl::adhoc_swap(*lo, *(lo + half));

		auto pivot{::std::move(*lo)};
		RandomIt i{lo};
		RandomIt j{hi};
		for (;;)
		{
			do
			{
				++i;
			} while (i < j && comp(*i, pivot));
			do
			{
				--j;
			} while (comp(pivot, *j));
			if (i >= j)
			{
				break;
			}
			::fast_io::details::parallel_sort_impl::adhoc_swap(*i, *j);
		}
		*lo = ::std::move(*j);
		*j = ::std::move(pivot);

		RandomIt r_lo{j + 1};
		while (r_lo != hi && !comp(*j, *r_lo))
		{
			++r_lo;
		}
		int const next_bad{((j - lo) < n / 8 || (hi - r_lo) < n / 8) ? (bad_rem - 1) : bad_rem};
		::fast_io::details::parallel_sort_impl::scheduler_fork_join_dispatch(
			sched,
			[&]() noexcept { self(lo, j, next_bad, par_depth - 1); },
			[&]() noexcept { self(r_lo, hi, next_bad, par_depth - 1); });
	};
	divide_and_conquer(first, last, max_bad, 10);
#else
	struct sort_runner
	{
		S &sched_ref;
		Compare &comp_ref;
		::std::ptrdiff_t grain;
		void run(RandomIt lo, RandomIt hi, int bad_rem, int par_depth) const noexcept
		{
			::std::ptrdiff_t const n{hi - lo};
			if (n <= grain || par_depth <= 0 || bad_rem <= 0)
			{
				::fast_io::details::parallel_sort_impl::pdq_serial_loop(lo, hi, comp_ref, bad_rem);
				return;
			}
			::std::ptrdiff_t const half{n / 2};
			::std::ptrdiff_t const s{n / 8};
			::fast_io::details::parallel_sort_impl::sort3_iter(lo, lo + s, lo + 2 * s, comp_ref);
			::fast_io::details::parallel_sort_impl::sort3_iter(lo + half - s, lo + half, lo + half + s, comp_ref);
			::fast_io::details::parallel_sort_impl::sort3_iter(hi - 1 - 2 * s, hi - 1 - s, hi - 1, comp_ref);
			::fast_io::details::parallel_sort_impl::sort3_iter(lo + s, lo + half, hi - 1 - s, comp_ref);
			::fast_io::details::parallel_sort_impl::adhoc_swap(*lo, *(lo + half));

			auto pivot{::std::move(*lo)};
			RandomIt i{lo};
			RandomIt j{hi};
			for (;;)
			{
				do
				{
					++i;
				} while (i < j && comp_ref(*i, pivot));
				do
				{
					--j;
				} while (comp_ref(pivot, *j));
				if (i >= j)
				{
					break;
				}
				::fast_io::details::parallel_sort_impl::adhoc_swap(*i, *j);
			}
			*lo = ::std::move(*j);
			*j = ::std::move(pivot);

			RandomIt r_lo{j + 1};
			while (r_lo != hi && !comp_ref(*j, *r_lo))
			{
				++r_lo;
			}
			int const next_bad{((j - lo) < n / 8 || (hi - r_lo) < n / 8) ? (bad_rem - 1) : bad_rem};
			::fast_io::details::parallel_sort_impl::scheduler_fork_join_dispatch(
				sched_ref,
				[&]() noexcept { run(lo, j, next_bad, par_depth - 1); },
				[&]() noexcept { run(r_lo, hi, next_bad, par_depth - 1); });
		}
	};
	sort_runner{sched, comp, min_par_grain}.run(first, last, max_bad, 10);
#endif
}

template <::std::random_access_iterator RandomIt, typename Compare = ::std::less<>>
inline void parallel_qsort(RandomIt first, RandomIt last, Compare comp = {}) noexcept
{
	parallel_qsort(::fast_io::global_parallel_scheduler(), first, last, ::std::move(comp));
}

template <parallel_scheduler S, ::std::ranges::random_access_range Rng, typename Compare = ::std::less<>>
	requires(!::std::random_access_iterator<::std::remove_cvref_t<Rng>>)
inline constexpr void parallel_qsort(S &sched, Rng &&rng, Compare comp = {}) noexcept
{
	parallel_qsort(sched, ::std::ranges::begin(rng), ::std::ranges::end(rng), ::std::move(comp));
}

template <::std::ranges::random_access_range Rng, typename Compare = ::std::less<>>
	requires(!::std::random_access_iterator<::std::remove_cvref_t<Rng>> && !parallel_scheduler<::std::remove_cvref_t<Rng>>)
inline void parallel_qsort(Rng &&rng, Compare comp = {}) noexcept
{
	parallel_qsort(::fast_io::global_parallel_scheduler(), ::std::ranges::begin(rng), ::std::ranges::end(rng), ::std::move(comp));
}

/**
 * @brief Auto-Adaptive Multi-ISA Parallel Sort (`parallel_sort`):
 *        Uses O(1) 64-pair strided presortedness probing to dispatch structured / mostly-sorted / reversed data
 *        to `parallel_timsort` (`simd_timsort`) and random / unsorted data to `parallel_qsort` (`radix` + `simd_vqsort`)!
 */
template <parallel_scheduler S, ::std::random_access_iterator RandomIt, typename Compare = ::std::less<>>
inline constexpr void parallel_sort(S &sched, RandomIt first, RandomIt last, Compare comp = {}) noexcept
{
	::std::ptrdiff_t const total{last - first};
	if (total <= 1)
	{
		return;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		::fast_io::details::parallel_sort_impl::pdq_serial_loop(first, last, comp, 64);
		return;
	}
	using value_t = ::std::iter_value_t<RandomIt>;
	if constexpr (::std::contiguous_iterator<RandomIt> && simd_sortable_value<value_t> && sizeof(value_t) >= 4u &&
				  (::fast_io::details::simd_sort_bijection::is_ascending_cmp_v<Compare, value_t> ||
				   ::fast_io::details::simd_sort_bijection::is_descending_cmp_v<Compare, value_t>))
	{
		if (total >= 256)
		{
			// O(1) 64-pair strided presortedness probe (< 120 ns):
			::std::size_t const un{static_cast<::std::size_t>(total)};
			::std::size_t const stride{(un - 2u) >> 6u};
			if (stride > 0u)
			{
				unsigned inv{};
				for (unsigned k{}; k != 64u; ++k)
				{
					::std::size_t const idx{static_cast<::std::size_t>(k) * stride};
					inv += static_cast<unsigned>(comp(*(first + static_cast<::std::ptrdiff_t>(idx + 1u)),
													  *(first + static_cast<::std::ptrdiff_t>(idx))));
				}
				if (inv <= 10u || inv >= 54u)
				{
					parallel_timsort(sched, first, last, ::std::move(comp));
					return;
				}
			}
		}
	}
	parallel_qsort(sched, first, last, ::std::move(comp));
}

template <::std::random_access_iterator RandomIt, typename Compare = ::std::less<>>
inline void parallel_sort(RandomIt first, RandomIt last, Compare comp = {}) noexcept
{
	parallel_sort(::fast_io::global_parallel_scheduler(), first, last, ::std::move(comp));
}

template <parallel_scheduler S, ::std::ranges::random_access_range Rng, typename Compare = ::std::less<>>
	requires(!::std::random_access_iterator<::std::remove_cvref_t<Rng>>)
inline constexpr void parallel_sort(S &sched, Rng &&rng, Compare comp = {}) noexcept
{
	parallel_sort(sched, ::std::ranges::begin(rng), ::std::ranges::end(rng), ::std::move(comp));
}

template <::std::ranges::random_access_range Rng, typename Compare = ::std::less<>>
	requires(!::std::random_access_iterator<::std::remove_cvref_t<Rng>> && !parallel_scheduler<::std::remove_cvref_t<Rng>>)
inline void parallel_sort(Rng &&rng, Compare comp = {}) noexcept
{
	parallel_sort(::fast_io::global_parallel_scheduler(), ::std::ranges::begin(rng), ::std::ranges::end(rng), ::std::move(comp));
}

template <typename Body>
inline void parallel_for(
	blocked_range<::std::size_t> range, Body &&body,
	parallel_schedule_kind kind = parallel_schedule_kind::work_stealing) noexcept
{
	parallel_for(::fast_io::global_parallel_scheduler(), range, ::std::forward<Body>(body), kind);
}

template <typename Body>
inline void parallel_for(
	blocked_range<::std::size_t> range, Body &&body, parallel_affinity_partitioner &aff) noexcept
{
	parallel_for(::fast_io::global_parallel_scheduler(), range, ::std::forward<Body>(body), aff);
}

template <::std::integral Index, typename Body>
	requires(::std::invocable<Body &, Index>)
inline void parallel_for(Index first, Index last, Body &&body) noexcept
{
	parallel_for(::fast_io::global_parallel_scheduler(), first, last, ::std::forward<Body>(body));
}

template <::std::integral Index, typename Body>
	requires(::std::invocable<Body &, Index>)
inline void parallel_for(Index first, Index last, Body &&body, parallel_affinity_partitioner &aff) noexcept
{
	parallel_for(::fast_io::global_parallel_scheduler(), first, last, ::std::forward<Body>(body), aff);
}

/** @brief Recursive work-stealing `parallel_for` for arbitrary `splittable_parallel_range` domains. */
template <parallel_scheduler S, splittable_parallel_range Rng, typename Body>
	requires(!::std::same_as<::std::remove_cvref_t<Rng>, blocked_range<::std::size_t>> &&
			 ::std::invocable<Body &, ::std::remove_cvref_t<Rng> const &>)
inline void parallel_for(S &sched, Rng range, Body &&body) noexcept
{
	if (range.empty())
	{
		return;
	}
	if (scheduler_is_single_threaded(sched) || !range.is_divisible())
	{
		body(range);
		return;
	}
	auto rec = [&](auto &self, ::std::remove_cvref_t<Rng> sub, int depth) noexcept -> void {
		if (depth <= 0 || !sub.is_divisible())
		{
			body(sub);
			return;
		}
		auto right{sub.split()};
		::fast_io::details::parallel_sort_impl::scheduler_fork_join_dispatch(
			sched,
			[&]() noexcept { self(self, ::std::move(sub), depth - 1); },
			[&]() noexcept { self(self, ::std::move(right), depth - 1); });
	};
	rec(rec, ::std::move(range), 6);
}

/**
 * @brief High-speed `parallel_for_each` over random-access or general forward/input ranges!
 */
template <parallel_scheduler S, ::std::ranges::input_range Rng, typename Body>
	requires(::std::invocable<Body &, ::std::ranges::range_reference_t<Rng>>)
inline void parallel_for_each(S &sched, Rng &&rng, Body &&body)
{
	if constexpr (::std::ranges::random_access_range<Rng> && ::std::ranges::sized_range<Rng>)
	{
		auto it{::std::ranges::begin(rng)};
		::std::size_t const n{static_cast<::std::size_t>(::std::ranges::size(rng))};
		if (n == 0u)
		{
			return;
		}
		if (scheduler_is_single_threaded(sched) || n == 1u)
		{
			for (::std::size_t i{}; i != n; ++i)
			{
				body(*(it + static_cast<::std::ptrdiff_t>(i)));
			}
			return;
		}
		::std::size_t const P{scheduler_concurrency_define(sched)};
		::std::size_t const grain{(n / (P * 4u)) > 1u ? (n / (P * 4u)) : 1u};
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, n, grain},
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				for (::std::size_t k{b}; k != e; ++k)
				{
					body(*(it + static_cast<::std::ptrdiff_t>(k)));
				}
			},
			parallel_schedule_kind::work_stealing);
	}
	else
	{
		if (scheduler_is_single_threaded(sched))
		{
			for (auto &&elem : rng)
			{
				body(elem);
			}
			return;
		}
		if constexpr (work_stealing_scheduler<S>)
		{
			basic_parallel_task_group<S> tg{sched};
			for (auto it{::std::ranges::begin(rng)}, last_it{::std::ranges::end(rng)}; it != last_it; ++it)
			{
				auto *elem_ptr{__builtin_addressof(*it)};
				tg.run([&body, elem_ptr]() noexcept { body(*elem_ptr); });
			}
			tg.wait();
		}
		else
		{
			for (auto &&elem : rng)
			{
				body(elem);
			}
		}
	}
}

template <::std::ranges::input_range Rng, typename Body>
	requires(!parallel_scheduler<::std::remove_cvref_t<Rng>> &&
			 ::std::invocable<Body &, ::std::ranges::range_reference_t<Rng>>)
inline void parallel_for_each(Rng &&rng, Body &&body)
{
	parallel_for_each(::fast_io::global_parallel_scheduler(), ::std::forward<Rng>(rng), ::std::forward<Body>(body));
}

/**
 * @brief Dynamic worklist `parallel_for_each(sched, rng, [&](Item x, parallel_feeder<Item>& feeder) { ... })`!
 * @details Uses a 64-item stack LIFO buffer per worker frame (`0` vtable calls, `0` atomics on local push/pop)
 *          and exports 4-item batches into the zero-malloc task-group slab whenever `local_count >= 8`.
 */
template <work_stealing_scheduler S, ::std::ranges::input_range Rng, typename Body>
	requires(::std::invocable<
				 Body &,
				 ::std::ranges::range_value_t<Rng> &,
				 ::fast_io::parallel_feeder<::std::ranges::range_value_t<Rng>> &> &&
			 ::std::is_nothrow_move_constructible_v<::std::ranges::range_value_t<Rng>>)
inline void parallel_for_each(S &sched, Rng &&rng, Body &&body)
{
	using item_t = ::std::ranges::range_value_t<Rng>;
	if (scheduler_is_single_threaded(sched))
	{
		struct serial_queue
		{
			item_t stack_buf[256]{};
			::std::size_t len{};
			Body *b_ptr{};
			void push_one(item_t &&v) noexcept
			{
				if (len < 256u)
				{
					stack_buf[len++] = ::std::move(v);
				}
				else
				{
					::fast_io::parallel_feeder<item_t> fd{this, +[](void *raw, item_t &&x) noexcept {
															  static_cast<serial_queue *>(raw)->push_one(::std::move(x));
														  }};
					(*b_ptr)(v, fd);
				}
			}
		} sq{{}, 0u, __builtin_addressof(body)};
		::fast_io::parallel_feeder<item_t> fd{
			__builtin_addressof(sq),
			+[](void *raw, item_t &&x) noexcept {
				static_cast<serial_queue *>(raw)->push_one(::std::move(x));
			}};
		for (auto &&elem : rng)
		{
			item_t cur(elem);
			body(cur, fd);
			while (sq.len != 0u)
			{
				item_t nxt(::std::move(sq.stack_buf[--sq.len]));
				body(nxt, fd);
			}
		}
		return;
	}

	basic_parallel_task_group<S> tg{sched};
	struct worklist_driver
	{
		basic_parallel_task_group<S> *tg_ptr{};
		Body *body_ptr{};

		struct local_frame
		{
			worklist_driver const *drv{};
			item_t buf[64]{};
			::std::size_t n{};

			void spawn_batch_4() noexcept
			{
				struct batch4
				{
					worklist_driver const *d{};
					item_t items[4];
				};
				batch4 b4{
					drv,
					{::std::move(buf[n - 4u]), ::std::move(buf[n - 3u]),
					 ::std::move(buf[n - 2u]), ::std::move(buf[n - 1u])}};
				n -= 4u;
				drv->tg_ptr->run([b = ::std::move(b4)]() mutable noexcept {
					b.d->run_batch(b.items, 4u);
				});
			}

			void add_item(item_t &&v) noexcept
			{
				if (n == 64u) [[unlikely]]
				{
					spawn_batch_4();
				}
				buf[n++] = ::std::move(v);
			}
		};

		void run_batch(item_t *initial, ::std::size_t init_n) const noexcept
		{
			local_frame frame{this, {}, 0u};
			for (::std::size_t i{}; i != init_n; ++i)
			{
				frame.buf[frame.n++] = ::std::move(initial[i]);
			}
			::fast_io::parallel_feeder<item_t> fd{
				__builtin_addressof(frame),
				+[](void *raw, item_t &&x) noexcept {
					static_cast<local_frame *>(raw)->add_item(::std::move(x));
				}};
			while (frame.n != 0u)
			{
				while (frame.n >= 8u)
				{
					frame.spawn_batch_4();
				}
				item_t cur(::std::move(frame.buf[--frame.n]));
				(*body_ptr)(cur, fd);
			}
		}
	} drv{__builtin_addressof(tg), __builtin_addressof(body)};

	item_t seed_batch[8]{};
	::std::size_t seed_n{};
	for (auto &&elem : rng)
	{
		seed_batch[seed_n++] = elem;
		if (seed_n == 4u)
		{
			struct seed4
			{
				worklist_driver const *d{};
				item_t items[4];
			} s4{__builtin_addressof(drv),
				 {::std::move(seed_batch[0]), ::std::move(seed_batch[1]),
				  ::std::move(seed_batch[2]), ::std::move(seed_batch[3])}};
			seed_n = 0u;
			tg.run([s = ::std::move(s4)]() mutable noexcept {
				s.d->run_batch(s.items, 4u);
			});
		}
	}
	if (seed_n != 0u)
	{
		drv.run_batch(seed_batch, seed_n);
	}
	tg.wait();
}

template <::std::ranges::input_range Rng, typename Body>
	requires(!parallel_scheduler<::std::remove_cvref_t<Rng>> &&
			 ::std::invocable<
				 Body &,
				 ::std::ranges::range_value_t<Rng> &,
				 ::fast_io::parallel_feeder<::std::ranges::range_value_t<Rng>> &>)
inline void parallel_for_each(Rng &&rng, Body &&body)
{
	parallel_for_each(::fast_io::global_parallel_scheduler(), ::std::forward<Rng>(rng), ::std::forward<Body>(body));
}

template <typename FirstFn, typename... RestFns>
	requires(!parallel_scheduler<::std::remove_cvref_t<FirstFn>> &&
			 ::std::invocable<FirstFn &> && (::std::invocable<RestFns &> && ...))
inline void parallel_invoke(FirstFn &&first_fn, RestFns &&...rest_fns) noexcept
{
	parallel_invoke(
		::fast_io::global_parallel_scheduler(),
		::std::forward<FirstFn>(first_fn),
		::std::forward<RestFns>(rest_fns)...);
}

template <typename Value, typename MapRangeFn, typename CombineFn>
[[nodiscard]] inline Value parallel_reduce(
	blocked_range<::std::size_t> range, Value identity, MapRangeFn &&map_fn, CombineFn &&combine_fn,
	parallel_schedule_kind kind = parallel_schedule_kind::work_stealing) noexcept
{
	return parallel_reduce(
		::fast_io::global_parallel_scheduler(), range, ::std::move(identity),
		::std::forward<MapRangeFn>(map_fn), ::std::forward<CombineFn>(combine_fn), kind);
}

/**
 * @brief Parallel transform-reduce (`reduce(first, last, init, reduce_op, transform_op)`), with 1-pass single-thread bypass.
 */
template <parallel_scheduler S, ::std::random_access_iterator RandomIt, typename T, typename ReduceOp, typename TransformOp>
[[nodiscard]] inline constexpr T parallel_transform_reduce(
	S &sched, RandomIt first, RandomIt last, T init, ReduceOp reduce_op, TransformOp transform_op) noexcept
{
	::std::size_t const n{static_cast<::std::size_t>(last - first)};
	if (n == 0u)
	{
		return init;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		for (::std::size_t i{}; i != n; ++i)
		{
			init = reduce_op(::std::move(init), transform_op(*(first + static_cast<::std::ptrdiff_t>(i))));
		}
		return init;
	}
	if (scheduler_is_single_threaded(sched) || n < 8192u)
	{
		for (::std::size_t i{}; i != n; ++i)
		{
			init = reduce_op(::std::move(init), transform_op(*(first + static_cast<::std::ptrdiff_t>(i))));
		}
		return init;
	}
	T const par_res{parallel_reduce(
		sched, blocked_range<::std::size_t>{0u, n, 4096u}, T{},
		[&](::std::size_t b, ::std::size_t e, T acc) noexcept -> T {
			if (b == e)
			{
				return acc;
			}
			T local{transform_op(*(first + static_cast<::std::ptrdiff_t>(b)))};
			for (::std::size_t i{b + 1u}; i != e; ++i)
			{
				local = reduce_op(::std::move(local), transform_op(*(first + static_cast<::std::ptrdiff_t>(i))));
			}
			return reduce_op(::std::move(acc), ::std::move(local));
		},
		reduce_op)};
	return reduce_op(::std::move(init), ::std::move(par_res));
}

template <::std::random_access_iterator RandomIt, typename T, typename ReduceOp, typename TransformOp>
[[nodiscard]] inline T parallel_transform_reduce(
	RandomIt first, RandomIt last, T init, ReduceOp reduce_op, TransformOp transform_op) noexcept
{
	return parallel_transform_reduce(
		::fast_io::global_parallel_scheduler(), first, last, ::std::move(init),
		::std::move(reduce_op), ::std::move(transform_op));
}

/**
 * @brief Cache-line-isolated 2-pass generalized parallel exclusive scan (`in-place` & `out-of-place` safe).
 */
template <
	parallel_scheduler S, ::std::random_access_iterator InIt,
	::std::random_access_iterator OutIt, typename T, typename BinaryOp = ::std::plus<>>
inline constexpr OutIt parallel_exclusive_scan(
	S &sched, InIt first, InIt last, OutIt d_first, T init, BinaryOp binary_op = {}) noexcept
{
	::std::size_t const n{static_cast<::std::size_t>(last - first)};
	if (n == 0u)
	{
		return d_first;
	}
	auto serial_exec = [&]() constexpr noexcept -> OutIt {
		T acc{::std::move(init)};
		for (::std::size_t i{}; i != n; ++i)
		{
			auto cur{*(first + static_cast<::std::ptrdiff_t>(i))};
			*(d_first + static_cast<::std::ptrdiff_t>(i)) = acc;
			acc = binary_op(::std::move(acc), ::std::move(cur));
		}
		return d_first + static_cast<::std::ptrdiff_t>(n);
	};
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		return serial_exec();
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || n < 16384u)
	{
		return serial_exec();
	}
	constexpr ::std::size_t max_tiles{64u};
	::std::size_t const tiles{(P * 2u) < max_tiles ? (P * 2u) : max_tiles};
	::std::size_t const per{(n + tiles - 1u) / tiles};
	::std::size_t const active_tiles{(n + per - 1u) / per};
	struct alignas(::fast_io::hardware_destructive_interference_align) aligned_slot
	{
		T val{};
	};
	aligned_slot sums[max_tiles]{};
	aligned_slot prefixes[max_tiles]{};
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, active_tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				T local{static_cast<T>(*(first + static_cast<::std::ptrdiff_t>(b)))};
				for (::std::size_t i{b + 1u}; i != e; ++i)
				{
					local = binary_op(::std::move(local), *(first + static_cast<::std::ptrdiff_t>(i)));
				}
				sums[t].val = ::std::move(local);
			}
		},
		parallel_schedule_kind::static_balanced);
	T running{::std::move(init)};
	for (::std::size_t t{}; t != active_tiles; ++t)
	{
		prefixes[t].val = running;
		running = binary_op(::std::move(running), sums[t].val);
	}
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, active_tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				T acc{prefixes[t].val};
				for (::std::size_t i{b}; i != e; ++i)
				{
					auto cur{*(first + static_cast<::std::ptrdiff_t>(i))};
					*(d_first + static_cast<::std::ptrdiff_t>(i)) = acc;
					acc = binary_op(::std::move(acc), ::std::move(cur));
				}
			}
		},
		parallel_schedule_kind::static_balanced);
	return d_first + static_cast<::std::ptrdiff_t>(n);
}

template <::std::random_access_iterator InIt, ::std::random_access_iterator OutIt, typename T, typename BinaryOp = ::std::plus<>>
inline OutIt parallel_exclusive_scan(InIt first, InIt last, OutIt d_first, T init, BinaryOp binary_op = {}) noexcept
{
	return parallel_exclusive_scan(
		::fast_io::global_parallel_scheduler(), first, last, d_first, ::std::move(init), ::std::move(binary_op));
}

/**
 * @brief Cache-line-isolated 2-pass generalized parallel inclusive scan (`in-place` & `out-of-place` safe).
 */
template <
	parallel_scheduler S, ::std::random_access_iterator InIt,
	::std::random_access_iterator OutIt, typename BinaryOp = ::std::plus<>>
inline constexpr OutIt parallel_inclusive_scan(
	S &sched, InIt first, InIt last, OutIt d_first, BinaryOp binary_op = {}) noexcept
{
	using T = ::std::iter_value_t<InIt>;
	::std::size_t const n{static_cast<::std::size_t>(last - first)};
	if (n == 0u)
	{
		return d_first;
	}
	auto serial_exec = [&]() constexpr noexcept -> OutIt {
		T acc{*(first)};
		*(d_first) = acc;
		for (::std::size_t i{1u}; i != n; ++i)
		{
			acc = binary_op(::std::move(acc), *(first + static_cast<::std::ptrdiff_t>(i)));
			*(d_first + static_cast<::std::ptrdiff_t>(i)) = acc;
		}
		return d_first + static_cast<::std::ptrdiff_t>(n);
	};
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		return serial_exec();
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || n < 16384u)
	{
		return serial_exec();
	}
	constexpr ::std::size_t max_tiles{64u};
	::std::size_t const tiles{(P * 2u) < max_tiles ? (P * 2u) : max_tiles};
	::std::size_t const per{(n + tiles - 1u) / tiles};
	::std::size_t const active_tiles{(n + per - 1u) / per};
	struct alignas(::fast_io::hardware_destructive_interference_align) aligned_slot
	{
		T val{};
	};
	aligned_slot sums[max_tiles]{};
	aligned_slot prefixes[max_tiles]{};
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, active_tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				T local{*(first + static_cast<::std::ptrdiff_t>(b))};
				for (::std::size_t i{b + 1u}; i != e; ++i)
				{
					local = binary_op(::std::move(local), *(first + static_cast<::std::ptrdiff_t>(i)));
				}
				sums[t].val = ::std::move(local);
			}
		},
		parallel_schedule_kind::static_balanced);
	T running{sums[0].val};
	for (::std::size_t t{1u}; t != active_tiles; ++t)
	{
		prefixes[t].val = running;
		running = binary_op(::std::move(running), sums[t].val);
	}
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, active_tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const b{t * per};
				::std::size_t const e{(n - b < per) ? n : (b + per)};
				if (t == 0u)
				{
					T acc{*(first + static_cast<::std::ptrdiff_t>(b))};
					*(d_first + static_cast<::std::ptrdiff_t>(b)) = acc;
					for (::std::size_t i{b + 1u}; i != e; ++i)
					{
						acc = binary_op(::std::move(acc), *(first + static_cast<::std::ptrdiff_t>(i)));
						*(d_first + static_cast<::std::ptrdiff_t>(i)) = acc;
					}
				}
				else
				{
					T acc{prefixes[t].val};
					for (::std::size_t i{b}; i != e; ++i)
					{
						acc = binary_op(::std::move(acc), *(first + static_cast<::std::ptrdiff_t>(i)));
						*(d_first + static_cast<::std::ptrdiff_t>(i)) = acc;
					}
				}
			}
		},
		parallel_schedule_kind::static_balanced);
	return d_first + static_cast<::std::ptrdiff_t>(n);
}

template <::std::random_access_iterator InIt, ::std::random_access_iterator OutIt, typename BinaryOp = ::std::plus<>>
inline OutIt parallel_inclusive_scan(InIt first, InIt last, OutIt d_first, BinaryOp binary_op = {}) noexcept
{
	return parallel_inclusive_scan(
		::fast_io::global_parallel_scheduler(), first, last, d_first, ::std::move(binary_op));
}

/**
 * @brief Speculative work-stealing `parallel_find_first`: deterministically returns the EXACT lowest matching iterator!
 */
template <parallel_scheduler S, ::std::random_access_iterator RandomIt, typename Pred>
[[nodiscard]] inline constexpr RandomIt parallel_find_first(S &sched, RandomIt first, RandomIt last, Pred pred) noexcept
{
	::std::size_t const n{static_cast<::std::size_t>(last - first)};
	if (n == 0u)
	{
		return last;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		for (::std::size_t i{}; i != n; ++i)
		{
			if (pred(*(first + static_cast<::std::ptrdiff_t>(i))))
			{
				return first + static_cast<::std::ptrdiff_t>(i);
			}
		}
		return last;
	}
	if (scheduler_is_single_threaded(sched) || n < 4096u)
	{
		for (::std::size_t i{}; i != n; ++i)
		{
			if (pred(*(first + static_cast<::std::ptrdiff_t>(i))))
			{
				return first + static_cast<::std::ptrdiff_t>(i);
			}
		}
		return last;
	}
	::std::atomic<::std::size_t> best_idx{n};
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, n, 1024u},
		[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
			::std::size_t cur_best{best_idx.load(::std::memory_order_relaxed)};
			if (b >= cur_best)
			{
				return;
			}
			::std::size_t const limit{e < cur_best ? e : cur_best};
			for (::std::size_t i{b}; i != limit; ++i)
			{
				if (i >= best_idx.load(::std::memory_order_relaxed))
				{
					return;
				}
				if (pred(*(first + static_cast<::std::ptrdiff_t>(i))))
				{
					::std::size_t prev{best_idx.load(::std::memory_order_relaxed)};
					while (i < prev &&
						   !best_idx.compare_exchange_weak(
							   prev, i, ::std::memory_order_relaxed, ::std::memory_order_relaxed))
					{
					}
					return;
				}
			}
		},
		parallel_schedule_kind::work_stealing);
	return first + static_cast<::std::ptrdiff_t>(best_idx.load(::std::memory_order_relaxed));
}

template <::std::random_access_iterator RandomIt, typename Pred>
[[nodiscard]] inline RandomIt parallel_find_first(RandomIt first, RandomIt last, Pred pred) noexcept
{
	return parallel_find_first(::fast_io::global_parallel_scheduler(), first, last, ::std::move(pred));
}

/**
 * @brief Exact Diagonal Co-Rank Parallel Merge (`O((N + M)/P + log(N + M))` span, stable, zero lock contention).
 */
template <
	parallel_scheduler S,
	::std::random_access_iterator It1, ::std::random_access_iterator It2,
	::std::random_access_iterator OutIt, typename Compare = ::std::less<>>
inline constexpr OutIt parallel_merge(
	S &sched, It1 first1, It1 last1, It2 first2, It2 last2, OutIt d_first, Compare comp = {}) noexcept
{
	::std::size_t const n1{static_cast<::std::size_t>(last1 - first1)};
	::std::size_t const n2{static_cast<::std::size_t>(last2 - first2)};
	::std::size_t const total{n1 + n2};
	auto serial_merge_seg = [&](::std::size_t a_lo, ::std::size_t a_hi, ::std::size_t b_lo, ::std::size_t b_hi, ::std::size_t out_lo) constexpr noexcept {
		::std::size_t ia{a_lo};
		::std::size_t ib{b_lo};
		::std::size_t io{out_lo};
		while (ia != a_hi && ib != b_hi)
		{
			if (comp(*(first2 + static_cast<::std::ptrdiff_t>(ib)), *(first1 + static_cast<::std::ptrdiff_t>(ia))))
			{
				*(d_first + static_cast<::std::ptrdiff_t>(io++)) = *(first2 + static_cast<::std::ptrdiff_t>(ib++));
			}
			else
			{
				*(d_first + static_cast<::std::ptrdiff_t>(io++)) = *(first1 + static_cast<::std::ptrdiff_t>(ia++));
			}
		}
		while (ia != a_hi)
		{
			*(d_first + static_cast<::std::ptrdiff_t>(io++)) = *(first1 + static_cast<::std::ptrdiff_t>(ia++));
		}
		while (ib != b_hi)
		{
			*(d_first + static_cast<::std::ptrdiff_t>(io++)) = *(first2 + static_cast<::std::ptrdiff_t>(ib++));
		}
	};
	if (total == 0u)
	{
		return d_first;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		serial_merge_seg(0u, n1, 0u, n2, 0u);
		return d_first + static_cast<::std::ptrdiff_t>(total);
	}
	::std::size_t const P{scheduler_concurrency_define(sched)};
	if (P <= 1u || total < 16384u)
	{
		serial_merge_seg(0u, n1, 0u, n2, 0u);
		return d_first + static_cast<::std::ptrdiff_t>(total);
	}
	auto co_rank = [&](::std::size_t diag_k) noexcept -> ::std::size_t {
		::std::size_t lo{diag_k > n2 ? (diag_k - n2) : 0u};
		::std::size_t hi{diag_k < n1 ? diag_k : n1};
		while (lo < hi)
		{
			::std::size_t const mid{lo + (hi - lo) / 2u};
			::std::size_t const j_prev{diag_k - 1u - mid};
			if (!comp(*(first2 + static_cast<::std::ptrdiff_t>(j_prev)), *(first1 + static_cast<::std::ptrdiff_t>(mid))))
			{
				lo = mid + 1u;
			}
			else
			{
				hi = mid;
			}
		}
		return lo;
	};
	constexpr ::std::size_t max_tiles{64u};
	::std::size_t const tiles{(P * 4u) < max_tiles ? (P * 4u) : max_tiles};
	parallel_for(
		sched, blocked_range<::std::size_t>{0u, tiles, 1u},
		[&](::std::size_t tb, ::std::size_t te, ::std::size_t) noexcept {
			for (::std::size_t t{tb}; t != te; ++t)
			{
				::std::size_t const k0{(t * total) / tiles};
				::std::size_t const k1{((t + 1u) * total) / tiles};
				if (k0 == k1)
				{
					continue;
				}
				::std::size_t const i0{co_rank(k0)};
				::std::size_t const i1{co_rank(k1)};
				serial_merge_seg(i0, i1, k0 - i0, k1 - i1, k0);
			}
		},
		parallel_schedule_kind::work_stealing);
	return d_first + static_cast<::std::ptrdiff_t>(total);
}

template <
	::std::random_access_iterator It1, ::std::random_access_iterator It2,
	::std::random_access_iterator OutIt, typename Compare = ::std::less<>>
inline OutIt parallel_merge(It1 first1, It1 last1, It2 first2, It2 last2, OutIt d_first, Compare comp = {}) noexcept
{
	return parallel_merge(
		::fast_io::global_parallel_scheduler(), first1, last1, first2, last2, d_first, ::std::move(comp));
}

/**
 * @brief Bounded-token 3-stage FIFO streaming `parallel_pipeline` (`Serial Input -> Parallel Transform -> Ordered Output`).
 * @details Preserves strict FIFO sequence ordering at `output_stage` while saturating workers on `transform_stage`,
 *          and bypasses intermediate token arrays completely in single-thread mode!
 */
template <parallel_scheduler S, typename InputStage, typename TransformStage, typename OutputStage>
FAST_IO_PARALLEL_NOINLINE inline ::std::size_t parallel_pipeline(
	S &sched, ::std::size_t max_in_flight, InputStage &&input_stage,
	TransformStage &&transform_stage, OutputStage &&output_stage)
{
	using opt_in_t = ::std::remove_cvref_t<decltype(input_stage(::std::size_t{0u}))>;
	using in_t = ::std::remove_cvref_t<decltype(*::std::declval<opt_in_t &>())>;
	using out_t = ::std::remove_cvref_t<decltype(transform_stage(::std::size_t{0u}, ::std::declval<in_t>()))>;

	if (scheduler_is_single_threaded(sched) || max_in_flight <= 1u)
	{
		::std::size_t seq{};
		for (;; ++seq)
		{
			auto item{input_stage(seq)};
			if (!static_cast<bool>(item))
			{
				break;
			}
			output_stage(seq, transform_stage(seq, ::std::move(*item)));
		}
		return seq;
	}

	if constexpr (requires(S &sc, ::fast_io::parallel_range_leaf_fn lf, void *c) {
					  sc.finish_async_range(sc.start_async_range(::std::size_t{0u}, ::std::size_t{1u}, ::std::size_t{1u}, lf, c));
				  })
	{
		// Double-Buffered Ping-Pong Asynchronous Range Pipeline:
		// Overlaps 100% of `(output_stage(prev_buf) + input_stage(next_buf))` on the caller thread
		// WITH `start_async_range(transform_stage(cur_buf))` across all background workers!
		// ZERO spin-loop CAS storms, ZERO per-token heap allocations, strict `<= max_in_flight` token bound!
		struct alignas(::fast_io::hardware_destructive_interference_align) raw_slot_t
		{
			union
			{
				char dummy;
				out_t value;
			};
			bool engaged{};
			constexpr raw_slot_t() noexcept : dummy{}
			{}
			~raw_slot_t()
			{
				reset();
			}
			inline void emplace(out_t &&v) noexcept(::std::is_nothrow_move_constructible_v<out_t>)
			{
				reset();
				::new (static_cast<void *>(__builtin_addressof(value))) out_t(::std::move(v));
				engaged = true;
			}
			inline void reset() noexcept
			{
				if (engaged)
				{
					value.~out_t();
					engaged = false;
				}
			}
		};

		::std::size_t const half_win{(max_in_flight / 2u) > 64u ? 64u : ((max_in_flight / 2u) == 0u ? 1u : (max_in_flight / 2u))};
		struct ping_pong_buf
		{
			opt_in_t in_slots[64]{};
			raw_slot_t out_slots[64]{};
			::std::size_t base_seq{};
			::std::size_t count{};
		};
		ping_pong_buf bufs[2]{};

		struct xform_ctx_t
		{
			ping_pong_buf *buf{};
			::std::remove_reference_t<TransformStage> *xform{};
		};
		auto const xform_leaf = +[](void *raw, ::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
			auto *c{static_cast<xform_ctx_t *>(raw)};
			auto &bf{*c->buf};
			auto &xf{*c->xform};
			for (::std::size_t k{b}; k != e; ++k)
			{
				bf.out_slots[k].emplace(xf(bf.base_seq + k, ::std::move(*bf.in_slots[k])));
				bf.in_slots[k] = opt_in_t{};
			}
		};

		::std::size_t seq{};
		bool reached_eof{};
		auto fill_buf = [&](ping_pong_buf &bf) {
			bf.base_seq = seq;
			bf.count = 0u;
			while (!reached_eof && bf.count != half_win)
			{
				bf.in_slots[bf.count] = input_stage(seq);
				if (!static_cast<bool>(bf.in_slots[bf.count]))
				{
					reached_eof = true;
					break;
				}
				++bf.count;
				++seq;
			}
		};
		auto drain_buf = [&](ping_pong_buf &bf) {
			for (::std::size_t k{}; k != bf.count; ++k)
			{
				output_stage(bf.base_seq + k, ::std::move(bf.out_slots[k].value));
				bf.out_slots[k].reset();
			}
			bf.count = 0u;
		};

		fill_buf(bufs[0]);
		if (bufs[0].count == 0u)
		{
			return 0u;
		}

		xform_ctx_t ctxs[2]{
			{__builtin_addressof(bufs[0]), __builtin_addressof(transform_stage)},
			{__builtin_addressof(bufs[1]), __builtin_addressof(transform_stage)}};
		auto active_handle{sched.start_async_range(0u, bufs[0].count, 1u, xform_leaf, __builtin_addressof(ctxs[0]))};
		unsigned cur_idx{0u};

		struct async_range_guard
		{
			S &sc;
			decltype(active_handle) &h;
			~async_range_guard()
			{
				if (h.rs != nullptr)
				{
					sc.finish_async_range(h);
					h = {};
				}
			}
		} guard{sched, active_handle};

		for (;;)
		{
			unsigned const next_idx{cur_idx ^ 1u};
			// While workers transform `bufs[cur_idx]` in parallel, caller fills `bufs[next_idx]`!
			if (!reached_eof)
			{
				fill_buf(bufs[next_idx]);
			}
			else
			{
				bufs[next_idx].count = 0u;
			}
			// Wait for `bufs[cur_idx]` (often already done!) and immediately launch `bufs[next_idx]`!
			sched.finish_async_range(active_handle);
			active_handle = {};
			if (bufs[next_idx].count != 0u)
			{
				active_handle = sched.start_async_range(
					0u, bufs[next_idx].count, 1u, xform_leaf, __builtin_addressof(ctxs[next_idx]));
				// While workers transform `bufs[next_idx]`, caller drains `bufs[cur_idx]` in strict FIFO order!
				drain_buf(bufs[cur_idx]);
				cur_idx = next_idx;
			}
			else
			{
				drain_buf(bufs[cur_idx]);
				break;
			}
		}
		return seq;
	}

	struct alignas(::fast_io::hardware_destructive_interference_align) raw_out_slot_t
	{
		union
		{
			char dummy;
			out_t value;
		};
		bool engaged{};
		constexpr raw_out_slot_t() noexcept : dummy{}
		{}
		~raw_out_slot_t()
		{
			reset();
		}
		inline void emplace(out_t &&v) noexcept(::std::is_nothrow_move_constructible_v<out_t>)
		{
			reset();
			::new (static_cast<void *>(__builtin_addressof(value))) out_t(::std::move(v));
			engaged = true;
		}
		inline void reset() noexcept
		{
			if (engaged)
			{
				value.~out_t();
				engaged = false;
			}
		}
	};

	::std::size_t const win{max_in_flight > 128u ? 128u : max_in_flight};
	opt_in_t in_slots[128]{};
	raw_out_slot_t out_slots[128]{};

	::std::size_t seq{};
	bool reached_eof{};
	while (!reached_eof)
	{
		::std::size_t batch_n{};
		::std::size_t const base_seq{seq};
		for (; batch_n != win; ++batch_n)
		{
			in_slots[batch_n] = input_stage(seq);
			if (!static_cast<bool>(in_slots[batch_n]))
			{
				reached_eof = true;
				break;
			}
			++seq;
		}
		if (batch_n == 0u)
		{
			break;
		}
		parallel_for(
			sched, blocked_range<::std::size_t>{0u, batch_n, 1u},
			[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
				for (::std::size_t k{b}; k != e; ++k)
				{
					out_slots[k].emplace(transform_stage(base_seq + k, ::std::move(*in_slots[k])));
					in_slots[k] = opt_in_t{};
				}
			},
			parallel_schedule_kind::work_stealing);
		for (::std::size_t k{}; k != batch_n; ++k)
		{
			output_stage(base_seq + k, ::std::move(out_slots[k].value));
			out_slots[k].reset();
		}
	}
	return seq;
}

template <typename InputStage, typename TransformStage, typename OutputStage>
inline ::std::size_t parallel_pipeline(
	::std::size_t max_in_flight, InputStage &&input_stage,
	TransformStage &&transform_stage, OutputStage &&output_stage)
{
	return parallel_pipeline(
		::fast_io::global_parallel_scheduler(), max_in_flight,
		::std::forward<InputStage>(input_stage),
		::std::forward<TransformStage>(transform_stage),
		::std::forward<OutputStage>(output_stage));
}

struct parallel_for_each_fn
{
	template <typename... Args>
		requires requires(Args &&...args) { parallel_for_each(::std::forward<Args>(args)...); }
	FAST_IO_STATIC_CALL_OPERATOR inline void operator()(Args &&...args) FAST_IO_STATIC_CALL_CONST
	{
		parallel_for_each(::std::forward<Args>(args)...);
	}
};
inline constexpr parallel_for_each_fn parallel_for_each_cpo{};

struct parallel_sort_fn
{
	template <typename... Args>
		requires requires(Args &&...args) { parallel_sort(::std::forward<Args>(args)...); }
	FAST_IO_STATIC_CALL_OPERATOR inline constexpr void operator()(Args &&...args) FAST_IO_STATIC_CALL_CONST noexcept
	{
		parallel_sort(::std::forward<Args>(args)...);
	}
};
inline constexpr parallel_sort_fn parallel_sort_cpo{};

struct parallel_invoke_fn
{
	template <typename... Args>
		requires requires(Args &&...args) { parallel_invoke(::std::forward<Args>(args)...); }
	FAST_IO_STATIC_CALL_OPERATOR inline constexpr void operator()(Args &&...args) FAST_IO_STATIC_CALL_CONST noexcept
	{
		parallel_invoke(::std::forward<Args>(args)...);
	}
};
inline constexpr parallel_invoke_fn parallel_invoke_cpo{};

struct parallel_merge_fn
{
	template <typename... Args>
		requires requires(Args &&...args) { parallel_merge(::std::forward<Args>(args)...); }
	FAST_IO_STATIC_CALL_OPERATOR inline constexpr decltype(auto) operator()(Args &&...args) FAST_IO_STATIC_CALL_CONST noexcept
	{
		return parallel_merge(::std::forward<Args>(args)...);
	}
};
inline constexpr parallel_merge_fn parallel_merge_cpo{};

struct parallel_transform_reduce_fn
{
	template <typename... Args>
		requires requires(Args &&...args) { parallel_transform_reduce(::std::forward<Args>(args)...); }
	[[nodiscard]] FAST_IO_STATIC_CALL_OPERATOR inline constexpr decltype(auto) operator()(Args &&...args) FAST_IO_STATIC_CALL_CONST noexcept
	{
		return parallel_transform_reduce(::std::forward<Args>(args)...);
	}
};
inline constexpr parallel_transform_reduce_fn parallel_transform_reduce_cpo{};

} // namespace operations

/*
 * ============================================================================
 * SEMANTIC `fast_io::manipulators` (`mnp::parallel_*`) TOPOLOGY DESCRIPTORS
 * ============================================================================
 */

enum class parallel_filter_mode : ::std::uint_least8_t
{
	serial_in_order = 0u,
	serial_out_of_order = 1u,
	parallel = 2u
};

template <parallel_filter_mode Mode, typename Fn>
struct basic_parallel_filter_stage
{
	static inline constexpr parallel_filter_mode filter_mode{Mode};
	Fn fn;
};

template <::std::integral Char, typename FormatFn>
struct basic_parallel_records_descriptor
{
	using char_type = Char;
	::std::size_t item_count{};
	::std::size_t max_bytes_per_item{};
	FormatFn format_fn;
};

template <::std::integral Char, typename RandomIt, typename FormatElemFn>
struct basic_parallel_range_descriptor
{
	using char_type = Char;
	RandomIt first;
	RandomIt last;
	::std::size_t max_bytes_per_item{};
	FormatElemFn format_fn;
};

struct basic_parallel_scatter_descriptor
{
	::fast_io::random_copy_spec const *specs{};
	::std::size_t count{};
};

struct basic_parallel_fill_descriptor
{
	::std::byte byte_val{};
	::std::size_t count{};
};

template <typename ShardScanFn>
struct basic_parallel_lines_descriptor
{
	ShardScanFn scan_fn;
	::std::byte delim{static_cast<::std::byte>('\n')};
};

template <typename ParseShardFn, typename CommitOrderedFn>
struct basic_parallel_lines_ordered_descriptor
{
	ParseShardFn parse_fn;
	CommitOrderedFn commit_fn;
	::std::byte delim{static_cast<::std::byte>('\n')};
};

template <typename ChunkFn>
struct basic_parallel_chunks_descriptor
{
	::std::size_t chunk_bytes{};
	ChunkFn chunk_fn;
};

template <typename Item, ::std::integral Char, typename SeedRng, typename BodyFn>
struct basic_parallel_feeder_print_descriptor
{
	using item_type = Item;
	using char_type = Char;
	SeedRng seeds;
	::std::size_t max_bytes_per_item{};
	BodyFn body_fn;
};

template <typename Engine, typename Payload>
struct basic_parallel_transcode_descriptor
{
	Engine engine;
	Payload payload;
};

template <typename InputStage, typename TransformStage, typename OutputStage>
struct basic_parallel_pipeline_3stage_descriptor
{
	::std::size_t max_in_flight{};
	InputStage input_stage;
	TransformStage transform_stage;
	OutputStage output_stage;
};

template <typename InputStage, typename TransformStage>
struct basic_parallel_pipeline_emit_descriptor
{
	::std::size_t max_in_flight{};
	InputStage input_stage;
	TransformStage transform_stage;
};

template <typename ParseShardFn, typename CommitStageFn>
struct basic_parallel_scan_pipeline_descriptor
{
	::std::size_t max_in_flight{};
	::std::size_t chunk_bytes{};
	ParseShardFn parse_fn;
	CommitStageFn commit_fn;
	::std::byte delim{static_cast<::std::byte>('\n')};
};

namespace details
{
template <::std::integral Char, typename FormatFn>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_records_descriptor<Char, FormatFn>> = true;

template <::std::integral Char, typename RandomIt, typename FormatElemFn>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_range_descriptor<Char, RandomIt, FormatElemFn>> = true;

template <>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_scatter_descriptor> = true;

template <>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_fill_descriptor> = true;

template <typename ShardScanFn>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_lines_descriptor<ShardScanFn>> = true;

template <typename ParseShardFn, typename CommitOrderedFn>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_lines_ordered_descriptor<ParseShardFn, CommitOrderedFn>> = true;

template <typename ChunkFn>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_chunks_descriptor<ChunkFn>> = true;

template <typename Item, ::std::integral Char, typename SeedRng, typename BodyFn>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_feeder_print_descriptor<Item, Char, SeedRng, BodyFn>> = true;

template <typename Engine, typename Payload>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_transcode_descriptor<Engine, Payload>> = true;

template <typename InputStage, typename TransformStage, typename OutputStage>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_pipeline_3stage_descriptor<InputStage, TransformStage, OutputStage>> = true;

template <typename InputStage, typename TransformStage>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_pipeline_emit_descriptor<InputStage, TransformStage>> = true;

template <typename ParseShardFn, typename CommitStageFn>
inline constexpr bool is_parallel_descriptor_v<basic_parallel_scan_pipeline_descriptor<ParseShardFn, CommitStageFn>> = true;
} // namespace details

namespace manipulators
{

[[nodiscard]] inline constexpr ::fast_io::details::parallel_io_kernels::raw_bytes_span
as_bytes(void const *ptr, ::std::size_t byte_len) noexcept
{
	return {static_cast<::std::byte const *>(ptr), byte_len};
}

[[nodiscard]] inline constexpr basic_parallel_fill_descriptor
parallel_fill(::std::byte byte_val, ::std::size_t count) noexcept
{
	return {byte_val, count};
}

[[nodiscard]] inline constexpr basic_parallel_scatter_descriptor
parallel_scatter(::fast_io::random_copy_spec const *specs, ::std::size_t count) noexcept
{
	return {specs, count};
}

template <::std::ranges::contiguous_range Rng>
	requires(::std::same_as<::std::remove_cvref_t<::std::ranges::range_value_t<Rng>>, ::fast_io::random_copy_spec>)
[[nodiscard]] inline constexpr basic_parallel_scatter_descriptor
parallel_scatter(Rng const &rng) noexcept
{
	return {::std::ranges::data(rng), ::std::ranges::size(rng)};
}

template <::std::integral Char = char, typename FormatFn>
[[nodiscard]] inline constexpr basic_parallel_records_descriptor<Char, ::std::remove_cvref_t<FormatFn>>
parallel_records(::std::size_t item_count, ::std::size_t max_bytes_per_item, FormatFn &&fn) noexcept
{
	return {item_count, max_bytes_per_item, ::std::forward<FormatFn>(fn)};
}

template <::std::integral Char = char, ::std::random_access_iterator RandomIt, typename FormatElemFn>
[[nodiscard]] inline constexpr basic_parallel_range_descriptor<Char, RandomIt, ::std::remove_cvref_t<FormatElemFn>>
parallel_range(RandomIt first, RandomIt last, ::std::size_t max_bytes_per_item, FormatElemFn &&fn) noexcept
{
	return {first, last, max_bytes_per_item, ::std::forward<FormatElemFn>(fn)};
}

template <::std::integral Char = char, ::std::ranges::random_access_range Rng, typename FormatElemFn>
[[nodiscard]] inline constexpr auto
parallel_range(Rng &&rng, ::std::size_t max_bytes_per_item, FormatElemFn &&fn) noexcept
{
	auto b{::std::ranges::begin(rng)};
	auto e{::std::ranges::end(rng)};
	return basic_parallel_range_descriptor<Char, decltype(b), ::std::remove_cvref_t<FormatElemFn>>{
		b, e, max_bytes_per_item, ::std::forward<FormatElemFn>(fn)};
}

template <typename Fn>
[[nodiscard]] inline constexpr basic_parallel_filter_stage<parallel_filter_mode::serial_in_order, ::std::remove_cvref_t<Fn>>
serial_in_order(Fn &&fn) noexcept
{
	return {::std::forward<Fn>(fn)};
}

template <typename Fn>
[[nodiscard]] inline constexpr basic_parallel_filter_stage<parallel_filter_mode::serial_out_of_order, ::std::remove_cvref_t<Fn>>
serial_out_of_order(Fn &&fn) noexcept
{
	return {::std::forward<Fn>(fn)};
}

template <typename Fn>
[[nodiscard]] inline constexpr basic_parallel_filter_stage<parallel_filter_mode::parallel, ::std::remove_cvref_t<Fn>>
parallel_stage(Fn &&fn) noexcept
{
	return {::std::forward<Fn>(fn)};
}

namespace details
{
template <typename Stage>
[[nodiscard]] inline constexpr decltype(auto) unwrap_filter_fn(Stage &&st) noexcept
{
	if constexpr (requires { st.fn; })
	{
		return (::std::forward<Stage>(st).fn);
	}
	else
	{
		return ::std::forward<Stage>(st);
	}
}

template <typename F, typename G>
[[nodiscard]] inline constexpr auto compose_parallel_stages(F &&f, G &&g) noexcept
{
	return [f_fn = ::std::forward<F>(f), g_fn = ::std::forward<G>(g)](::std::size_t seq, auto &&tok) mutable {
		return g_fn(seq, f_fn(seq, ::std::forward<decltype(tok)>(tok)));
	};
}
} // namespace details

/** @brief 2-stage ordered print-emitting pipeline: `input_stage(seq) -> optional<T>`, `transform_stage(seq, T) -> Printable`! */
template <typename InputStage, typename TransformStage>
	requires(!::std::integral<::std::remove_cvref_t<InputStage>>)
[[nodiscard]] inline constexpr auto
parallel_pipeline(::std::size_t max_in_flight, InputStage &&in_st, TransformStage &&xform_st) noexcept
{
	auto in_f{details::unwrap_filter_fn(::std::forward<InputStage>(in_st))};
	auto xf_f{details::unwrap_filter_fn(::std::forward<TransformStage>(xform_st))};
	return basic_parallel_pipeline_emit_descriptor<::std::remove_cvref_t<decltype(in_f)>, ::std::remove_cvref_t<decltype(xf_f)>>{
		max_in_flight, ::std::move(in_f), ::std::move(xf_f)};
}

/** @brief 3-stage explicit TBB-style pipeline (`input_stage`, `transform_stage`, `output_stage`)! */
template <typename InputStage, typename TransformStage, typename OutputStage>
	requires(!::std::integral<::std::remove_cvref_t<InputStage>>)
[[nodiscard]] inline constexpr auto
parallel_pipeline(::std::size_t max_in_flight, InputStage &&in_st, TransformStage &&xform_st, OutputStage &&out_st) noexcept
{
	auto in_f{details::unwrap_filter_fn(::std::forward<InputStage>(in_st))};
	auto xf_f{details::unwrap_filter_fn(::std::forward<TransformStage>(xform_st))};
	auto out_f{details::unwrap_filter_fn(::std::forward<OutputStage>(out_st))};
	return basic_parallel_pipeline_3stage_descriptor<
		::std::remove_cvref_t<decltype(in_f)>,
		::std::remove_cvref_t<decltype(xf_f)>,
		::std::remove_cvref_t<decltype(out_f)>>{
		max_in_flight, ::std::move(in_f), ::std::move(xf_f), ::std::move(out_f)};
}

/** @brief 4+ stage composable filter chain (`in_st`, `xform1`, `xform2`, ..., `out_st`)! */
template <typename InputStage, typename Xform1, typename Xform2, typename Stage4, typename... MoreStages>
	requires(!::std::integral<::std::remove_cvref_t<InputStage>>)
[[nodiscard]] inline constexpr auto
parallel_pipeline(
	::std::size_t max_in_flight, InputStage &&in_st, Xform1 &&xf1, Xform2 &&xf2,
	Stage4 &&st4, MoreStages &&...more) noexcept
{
	auto fused{details::compose_parallel_stages(
		details::unwrap_filter_fn(::std::forward<Xform1>(xf1)),
		details::unwrap_filter_fn(::std::forward<Xform2>(xf2)))};
	return parallel_pipeline(
		max_in_flight,
		::std::forward<InputStage>(in_st),
		::std::move(fused),
		::std::forward<Stage4>(st4),
		::std::forward<MoreStages>(more)...);
}

/** @brief Stream-scanning TBB-style pipeline for `io::scan(in, mnp::parallel_pipeline(max_tokens, chunk_bytes, parse_fn, commit_fn))`! */
template <typename ParseShardFn, typename CommitStageFn>
[[nodiscard]] inline constexpr basic_parallel_scan_pipeline_descriptor<
	::std::remove_cvref_t<ParseShardFn>, ::std::remove_cvref_t<CommitStageFn>>
parallel_pipeline(
	::std::size_t max_in_flight, ::std::size_t chunk_bytes,
	ParseShardFn &&parse_fn, CommitStageFn &&commit_fn,
	::std::byte delim = static_cast<::std::byte>('\n')) noexcept
{
	return {max_in_flight, chunk_bytes, ::std::forward<ParseShardFn>(parse_fn), ::std::forward<CommitStageFn>(commit_fn), delim};
}

template <typename ShardScanFn>
[[nodiscard]] inline constexpr basic_parallel_lines_descriptor<::std::remove_cvref_t<ShardScanFn>>
parallel_lines(ShardScanFn &&scan_fn, ::std::byte delim = static_cast<::std::byte>('\n')) noexcept
{
	return {::std::forward<ShardScanFn>(scan_fn), delim};
}

template <typename ParseShardFn, typename CommitOrderedFn>
[[nodiscard]] inline constexpr basic_parallel_lines_ordered_descriptor<
	::std::remove_cvref_t<ParseShardFn>, ::std::remove_cvref_t<CommitOrderedFn>>
parallel_lines_ordered(
	ParseShardFn &&parse_fn, CommitOrderedFn &&commit_fn,
	::std::byte delim = static_cast<::std::byte>('\n')) noexcept
{
	return {::std::forward<ParseShardFn>(parse_fn), ::std::forward<CommitOrderedFn>(commit_fn), delim};
}

template <typename ChunkFn>
[[nodiscard]] inline constexpr basic_parallel_chunks_descriptor<::std::remove_cvref_t<ChunkFn>>
parallel_chunks(::std::size_t chunk_bytes, ChunkFn &&chunk_fn) noexcept
{
	return {chunk_bytes, ::std::forward<ChunkFn>(chunk_fn)};
}

template <typename Item, ::std::integral Char = char, ::std::ranges::input_range SeedRng, typename BodyFn>
[[nodiscard]] inline constexpr basic_parallel_feeder_print_descriptor<
	Item, Char, ::std::remove_cvref_t<SeedRng>, ::std::remove_cvref_t<BodyFn>>
parallel_feeder_print(SeedRng &&seeds, ::std::size_t max_bytes_per_item, BodyFn &&body_fn) noexcept
{
	return {::std::forward<SeedRng>(seeds), max_bytes_per_item, ::std::forward<BodyFn>(body_fn)};
}

template <typename Engine, typename Payload>
[[nodiscard]] inline constexpr basic_parallel_transcode_descriptor<::std::remove_cvref_t<Engine>, Payload>
parallel_transcode(Engine &&engine, Payload &&payload) noexcept
{
	return {::std::forward<Engine>(engine), ::std::forward<Payload>(payload)};
}

} // namespace manipulators

namespace details::parallel_io_kernels
{

template <typename T>
inline constexpr bool is_code_cvt_manip_v = false;
#ifndef FAST_IO_DISABLE_CODECVT
template <::fast_io::encoding_scheme SrcScheme, ::fast_io::encoding_scheme DstScheme, ::std::integral Char>
inline constexpr bool is_code_cvt_manip_v<::fast_io::manipulators::code_cvt_t<SrcScheme, DstScheme, Char>> = true;
#endif

template <typename S, typename CleanOut, typename RawArg>
consteval bool arg_needs_parallel_dispatch() noexcept
{
	using clean_arg = ::std::remove_cvref_t<RawArg>;
	if constexpr (::fast_io::details::is_parallel_enter_marker_v<clean_arg>)
	{
		return true;
	}
	else if constexpr (::fast_io::details::is_parallel_hint_v<clean_arg> || ::fast_io::async::annotated_operand<clean_arg>)
	{
		return arg_needs_parallel_dispatch<S, CleanOut, decltype(strip_hints(::std::declval<RawArg>()))>();
	}
	else if constexpr (::fast_io::details::is_parallel_descriptor_v<clean_arg> ||
					   ::fast_io::random_sequence_source<clean_arg> ||
					   is_raw_bytes_span_v<clean_arg> ||
					   ::fast_io::random_input_view<clean_arg>)
	{
		return true;
	}
#ifndef FAST_IO_DISABLE_CODECVT
	else if constexpr (is_code_cvt_manip_v<clean_arg>)
	{
		return true;
	}
#endif
	else if constexpr ((::fast_io::parallel_absorbable_sink<S, CleanOut> ||
						is_otranscoder_like_fn<CleanOut>() ||
						::fast_io::random_writable_sink<CleanOut>) &&
					   contiguous_byte_or_char_payload<clean_arg>)
	{
		return true;
	}
	else if constexpr (is_pack_t_v<clean_arg>)
	{
		return []<::std::size_t... I>(::std::index_sequence<I...>) consteval {
			return (arg_needs_parallel_dispatch<S, CleanOut, decltype(::fast_io::containers::get<I>(::std::declval<clean_arg &>().storage))>() || ...);
		}(::std::make_index_sequence<clean_arg::size>{});
	}
	else if constexpr (is_condition_t_v<clean_arg>)
	{
		return arg_needs_parallel_dispatch<S, CleanOut, typename clean_arg::alias_type1>() ||
			   arg_needs_parallel_dispatch<S, CleanOut, typename clean_arg::alias_type2>();
	}
	else
	{
		return false;
	}
}

template <bool Line, ::std::integral DefaultChar = char, ::fast_io::parallel_scheduler S, typename RawOut, typename RawArg>
FAST_IO_PARALLEL_NOINLINE inline ::std::size_t dispatch_single_parallel_print_item(
	S &sched, RawOut &&out, ::std::size_t dst_offset, bool is_positioned, RawArg &&arg,
	::fast_io::parallel_io_options const &opts)
{
	using clean_out = ::std::remove_cvref_t<RawOut>;
	using clean_arg = ::std::remove_cvref_t<RawArg>;
	constexpr bool pure_random_out{
		::fast_io::random_writable_sink<clean_out> &&
		!::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>};
	bool const use_random_out{
		pure_random_out || (::fast_io::random_writable_sink<clean_out> && is_positioned)};

	// 0.enter: Argument-stream / global backend switcher `mnp::parallel_enter(backend)` / `mnp::parallel_global_enter(backend)`!
	if constexpr (::fast_io::details::is_parallel_enter_marker_v<clean_arg>)
	{
		auto const next_ref{::fast_io::make_parallel_executor_ref(*arg.backend_ptr)};
		if constexpr (clean_arg::persist_global)
		{
			if constexpr (clean_arg::resets_native_default)
			{
				::fast_io::details::clear_global_parallel_backend_ref();
			}
			else
			{
				::fast_io::details::set_global_parallel_backend_ref(next_ref);
			}
		}
		if constexpr (::std::same_as<::std::remove_cvref_t<S>, ::fast_io::parallel_executor_ref>)
		{
			sched = next_ref;
		}
		if constexpr (Line)
		{
			if constexpr (::fast_io::random_writable_sink<clean_out>)
			{
				if (use_random_out)
				{
					return ::fast_io::operations::random_println_at<DefaultChar>(out, dst_offset);
				}
			}
			if constexpr (::fast_io::parallel_absorbable_sink<S, clean_out>)
			{
				::std::byte const nl{static_cast<::std::byte>('\n')};
				parallel_write_all_bytes_define(sched, out, __builtin_addressof(nl), __builtin_addressof(nl) + 1u);
				return dst_offset + 1u;
			}
			else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
			{
				::fast_io::operations::print_freestanding<true>(out);
			}
		}
		return dst_offset;
	}
	// 0.hint: Scoped per-argument scheduler/options override `mnp::parallel_on(backend, x)` / `mnp::parallel_streaming(x)`!
	else if constexpr (::fast_io::details::is_parallel_hint_v<clean_arg> || ::fast_io::async::annotated_operand<clean_arg>)
	{
		::fast_io::parallel_io_options item_opts{opts};
		merge_one_parallel_option(item_opts, arg);
		auto *const bound_p{try_get_bound_scheduler_ptr(arg)};
		using bound_sched_t = ::std::remove_pointer_t<decltype(bound_p)>;
		if constexpr (!::std::is_void_v<bound_sched_t>)
		{
			auto item_exec{::fast_io::make_parallel_executor_ref(*bound_p)};
			return dispatch_single_parallel_print_item<Line, DefaultChar>(
				item_exec, ::std::forward<RawOut>(out), dst_offset, is_positioned,
				strip_hints(::std::forward<RawArg>(arg)), item_opts);
		}
		else
		{
			return dispatch_single_parallel_print_item<Line, DefaultChar>(
				sched, ::std::forward<RawOut>(out), dst_offset, is_positioned,
				strip_hints(::std::forward<RawArg>(arg)), item_opts);
		}
	}
	// 0a. Semantic `mnp::pack(...)` containing any parallelizable payload/descriptor: flatten in order!
	else if constexpr (is_pack_t_v<clean_arg> && arg_needs_parallel_dispatch<S, clean_out, clean_arg>())
	{
		::std::size_t cur{dst_offset};
		[&]<::std::size_t... I>(::std::index_sequence<I...>) {
			((cur = dispatch_single_parallel_print_item<false, DefaultChar>(
				  sched, out, cur, is_positioned, ::fast_io::containers::get<I>(static_cast<RawArg &&>(arg).storage), opts)),
			 ...);
		}(::std::make_index_sequence<clean_arg::size>{});
		if constexpr (Line)
		{
			if constexpr (::fast_io::random_writable_sink<clean_out>)
			{
				if (use_random_out)
				{
					return ::fast_io::operations::random_println_at<DefaultChar>(out, cur);
				}
			}
			if constexpr (::fast_io::parallel_absorbable_sink<S, clean_out>)
			{
				::std::byte const nl{static_cast<::std::byte>('\n')};
				parallel_write_all_bytes_define(sched, out, __builtin_addressof(nl), __builtin_addressof(nl) + 1u);
				++cur;
			}
			else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
			{
				::fast_io::operations::print_freestanding<true>(out);
			}
		}
		return cur;
	}
	// 0b. Semantic `mnp::cond(pred, t1, t2)` containing any parallelizable branch!
	else if constexpr (is_condition_t_v<clean_arg> && arg_needs_parallel_dispatch<S, clean_out, clean_arg>())
	{
		if (arg.pred)
		{
			return dispatch_single_parallel_print_item<Line, DefaultChar>(
				sched, ::std::forward<RawOut>(out), dst_offset, is_positioned, static_cast<RawArg &&>(arg).t1, opts);
		}
		return dispatch_single_parallel_print_item<Line, DefaultChar>(
			sched, ::std::forward<RawOut>(out), dst_offset, is_positioned, static_cast<RawArg &&>(arg).t2, opts);
	}
	// 1. `mnp::parallel_fill(byte_val, count)`
	else if constexpr (::std::same_as<clean_arg, ::fast_io::basic_parallel_fill_descriptor>)
	{
		if constexpr (::fast_io::random_writable_sink<clean_out>)
		{
			if (use_random_out)
			{
				random_fill(sched, out, dst_offset, arg.byte_val, arg.count, opts);
				if constexpr (::fast_io::random_commit_arena<clean_out>)
				{
					::fast_io::operations::random_commit(out, dst_offset + arg.count);
				}
				return dst_offset + arg.count;
			}
		}
		if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
		{
			decltype(auto) outref{::fast_io::operations::output_stream_ref(out)};
			::fast_io::cache_aligned_numa_buffer slab(65536u);
			__builtin_memset(slab.data(), static_cast<int>(static_cast<unsigned char>(arg.byte_val)), 65536u);
			::std::size_t rem{arg.count};
			while (rem != 0u)
			{
				::std::size_t const chunk{rem < 65536u ? rem : 65536u};
				::fast_io::operations::decay::write_all_bytes_decay(outref, slab.data(), slab.data() + chunk);
				rem -= chunk;
			}
		}
		return dst_offset + arg.count;
	}
	// 2. `mnp::parallel_scatter(specs, count)`
	else if constexpr (::std::same_as<clean_arg, ::fast_io::basic_parallel_scatter_descriptor>)
	{
		random_scatter_gather(sched, ::std::forward<RawOut>(out), arg.specs, arg.count, opts);
		return dst_offset;
	}
	// 3. `mnp::parallel_records<Char>(count, max_bytes, fn)`
	else if constexpr (requires {
						   typename clean_arg::char_type;
						   arg.item_count;
						   arg.max_bytes_per_item;
						   arg.format_fn;
					   })
	{
		using rec_ch = typename clean_arg::char_type;
		if constexpr (::fast_io::random_writable_sink<clean_out>)
		{
			if (use_random_out)
			{
				return random_print_records<rec_ch>(
					sched, ::std::forward<RawOut>(out), dst_offset, arg.item_count, arg.max_bytes_per_item, arg.format_fn, opts);
			}
		}
		if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
		{
			stream_print_records<rec_ch>(
				sched, ::std::forward<RawOut>(out), arg.item_count, arg.max_bytes_per_item, arg.format_fn, opts);
		}
		return dst_offset;
	}
	// 4. `mnp::parallel_range<Char>(first, last, max_bytes, fn)`
	else if constexpr (requires {
						   typename clean_arg::char_type;
						   arg.first;
						   arg.last;
						   arg.max_bytes_per_item;
						   arg.format_fn;
					   })
	{
		using rec_ch = typename clean_arg::char_type;
		::std::size_t const n{static_cast<::std::size_t>(arg.last - arg.first)};
		auto idx_fn = [&](auto &view, ::std::size_t idx) {
			arg.format_fn(view, *(arg.first + static_cast<::std::ptrdiff_t>(idx)), idx);
		};
		auto idx_fn_2arg = [&](auto &view, ::std::size_t idx) {
			arg.format_fn(view, *(arg.first + static_cast<::std::ptrdiff_t>(idx)));
		};
		if constexpr (requires(::fast_io::basic_obuffer_view<rec_ch> &v) { arg.format_fn(v, *arg.first, ::std::size_t{0u}); })
		{
			if constexpr (::fast_io::random_writable_sink<clean_out>)
			{
				if (use_random_out)
				{
					return random_print_records<rec_ch>(
						sched, ::std::forward<RawOut>(out), dst_offset, n, arg.max_bytes_per_item, idx_fn, opts);
				}
			}
			if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
			{
				stream_print_records<rec_ch>(
					sched, ::std::forward<RawOut>(out), n, arg.max_bytes_per_item, idx_fn, opts);
			}
			return dst_offset;
		}
		else
		{
			if constexpr (::fast_io::random_writable_sink<clean_out>)
			{
				if (use_random_out)
				{
					return random_print_records<rec_ch>(
						sched, ::std::forward<RawOut>(out), dst_offset, n, arg.max_bytes_per_item, idx_fn_2arg, opts);
				}
			}
			if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
			{
				stream_print_records<rec_ch>(
					sched, ::std::forward<RawOut>(out), n, arg.max_bytes_per_item, idx_fn_2arg, opts);
			}
			return dst_offset;
		}
	}
	// 5. `mnp::parallel_pipeline(max_in_flight, in_fn, xform_fn [, out_fn])`
	else if constexpr (requires {
						   arg.max_in_flight;
						   arg.input_stage;
						   arg.transform_stage;
						   arg.output_stage;
					   })
	{
		::std::size_t cur_off{dst_offset};
		::fast_io::operations::parallel_pipeline(
			sched, arg.max_in_flight, arg.input_stage, arg.transform_stage,
			[&](::std::size_t seq, auto &&tok) {
				if constexpr (requires { arg.output_stage(out, seq, ::std::forward<decltype(tok)>(tok)); })
				{
					arg.output_stage(out, seq, ::std::forward<decltype(tok)>(tok));
				}
				else
				{
					(void)cur_off;
					arg.output_stage(seq, ::std::forward<decltype(tok)>(tok));
				}
			});
		return cur_off;
	}
	else if constexpr (requires {
						   arg.max_in_flight;
						   arg.input_stage;
						   arg.transform_stage;
					   })
	{
		::std::size_t cur_off{dst_offset};
		::fast_io::operations::parallel_pipeline(
			sched, arg.max_in_flight, arg.input_stage, arg.transform_stage,
			[&](::std::size_t, auto &&tok) {
				if constexpr (::fast_io::random_writable_sink<clean_out>)
				{
					cur_off = ::fast_io::operations::random_print_at<DefaultChar>(
						out, cur_off, ::std::forward<decltype(tok)>(tok));
				}
				else
				{
					::fast_io::operations::print_freestanding<false>(out, ::std::forward<decltype(tok)>(tok));
				}
			});
		if constexpr (Line)
		{
			if constexpr (::fast_io::random_writable_sink<clean_out>)
			{
				cur_off = ::fast_io::operations::random_println_at<DefaultChar>(out, cur_off);
			}
			else
			{
				::fast_io::operations::print_freestanding<true>(out);
			}
		}
		if constexpr (::fast_io::random_commit_arena<clean_out>)
		{
			::fast_io::operations::random_commit(out, cur_off);
		}
		return cur_off;
	}
	// 6. `mnp::parallel_feeder_print<Item, Char>(seeds, max_bytes, body_fn)`
	else if constexpr (requires {
						   typename clean_arg::item_type;
						   typename clean_arg::char_type;
						   arg.seeds;
						   arg.body_fn;
					   })
	{
		using item_t = typename clean_arg::item_type;
		using rec_ch = typename clean_arg::char_type;
		::std::size_t const cap_per{(arg.max_bytes_per_item == 0u ? 128u : arg.max_bytes_per_item) + 16u};
		// Thread-safe atomic append slab collector for dynamic feeder discoveries:
		::std::size_t const arena_cap{16u * 1024u * 1024u};
		::fast_io::cache_aligned_numa_buffer collect_buf(arena_cap);
		::std::atomic<::std::size_t> cursor{0u};
		::fast_io::operations::parallel_for_each(
			sched, arg.seeds,
			[&](item_t item, ::fast_io::parallel_feeder<item_t> &feeder) noexcept {
				char local_tmp[1024];
				if (cap_per <= sizeof(local_tmp))
				{
					auto *fb{reinterpret_cast<rec_ch *>(local_tmp)};
					::fast_io::basic_obuffer_view<rec_ch> v{fb, fb + (sizeof(local_tmp) / sizeof(rec_ch))};
					arg.body_fn(v, item, feeder);
					::std::size_t const bytes{v.size() * sizeof(rec_ch)};
					if (bytes != 0u)
					{
						::std::size_t const pos{cursor.fetch_add(bytes, ::std::memory_order_relaxed)};
						if (pos + bytes <= arena_cap)
						{
							__builtin_memcpy(collect_buf.data() + pos, local_tmp, bytes);
						}
					}
				}
				else
				{
					::fast_io::cache_aligned_numa_buffer dyn_tmp(cap_per);
					auto *fb{reinterpret_cast<rec_ch *>(dyn_tmp.data())};
					::fast_io::basic_obuffer_view<rec_ch> v{fb, fb + (cap_per / sizeof(rec_ch))};
					arg.body_fn(v, item, feeder);
					::std::size_t const bytes{v.size() * sizeof(rec_ch)};
					if (bytes != 0u)
					{
						::std::size_t const pos{cursor.fetch_add(bytes, ::std::memory_order_relaxed)};
						if (pos + bytes <= arena_cap)
						{
							__builtin_memcpy(collect_buf.data() + pos, dyn_tmp.data(), bytes);
						}
					}
				}
			});
		::std::size_t const written{cursor.load(::std::memory_order_relaxed) <= arena_cap ? cursor.load(::std::memory_order_relaxed) : arena_cap};
		if constexpr (::fast_io::random_writable_sink<clean_out>)
		{
			if (written != 0u)
			{
				random_copy(
					sched, out, dst_offset,
					::fast_io::random_const_view{collect_buf.data(), written, 0u}, 0u, written, opts);
			}
			if constexpr (::fast_io::random_commit_arena<clean_out>)
			{
				::fast_io::operations::random_commit(out, dst_offset + written);
			}
			return dst_offset + written;
		}
		else
		{
			if (written != 0u)
			{
				decltype(auto) outref{::fast_io::operations::output_stream_ref(out)};
				::fast_io::operations::decay::write_all_bytes_decay(
					outref, collect_buf.data(), collect_buf.data() + written);
			}
			return dst_offset + written;
		}
	}
	// 7. `mnp::parallel_transcode(engine, payload)` inline transcoder descriptor!
	else if constexpr (requires {
						   arg.engine;
						   arg.payload;
					   })
	{
		auto otrans{::fast_io::make_otranscoder(::fast_io::operations::output_stream_ref(out), ::std::move(arg.engine))};
		if (!try_parallel_otranscoder_payload(sched, otrans, arg.payload, opts))
		{
			auto span{as_raw_bytes_span(arg.payload)};
			decltype(auto) ar{::fast_io::operations::output_stream_ref(otrans)};
			::fast_io::operations::decay::write_all_bytes_decay(ar, span.ptr, span.ptr + span.len);
		}
		otrans.finish();
		if constexpr (Line && ::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
		{
			::fast_io::operations::print_freestanding<true>(out);
		}
		return dst_offset;
	}
	// 8. `random_sequence_source` (`mnp::blake3_xof`, `mnp::aes_ctr_stream`)
	else if constexpr (::fast_io::random_sequence_source<clean_arg>)
	{
		if constexpr (::fast_io::parallel_absorbable_sink<S, clean_out>)
		{
			auto const total{static_cast<::std::size_t>(transmit_parallel(sched, arg, out, opts))};
			return dst_offset + total;
		}
		else
		{
			::std::size_t const written{emit_random_sequence(sched, out, dst_offset, arg, opts)};
			return dst_offset + written;
		}
	}
#ifndef FAST_IO_DISABLE_CODECVT
	// 9. `mnp::code_cvt<SrcScheme, DstScheme>(str)`
	else if constexpr (is_code_cvt_manip_v<clean_arg>)
	{
		auto const *first{arg.reference.ptr};
		auto const *last{first + arg.reference.n};
		if constexpr (::fast_io::random_writable_sink<clean_out>)
		{
			if (use_random_out)
			{
				::std::size_t end_off{random_codecvt<clean_arg::src_encoding, clean_arg::dst_encoding, DefaultChar>(
					sched, out, dst_offset, first, last, opts)};
				if constexpr (Line)
				{
					end_off = ::fast_io::operations::random_println_at<DefaultChar>(out, end_off);
				}
				return end_off;
			}
		}
		if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
		{
			using outref_t = ::std::remove_cvref_t<decltype(::fast_io::operations::output_stream_ref(out))>;
			using dst_ch = typename outref_t::output_char_type;
			stream_codecvt<clean_arg::src_encoding, clean_arg::dst_encoding, dst_ch>(sched, out, first, last, opts);
			if constexpr (Line)
			{
				::fast_io::operations::print_freestanding<true>(out);
			}
		}
		return dst_offset;
	}
#endif
	// 10. `parallel_absorbable_sink` (`as_file(blake3_context)`) with contiguous byte/char payload!
	else if constexpr (::fast_io::parallel_absorbable_sink<S, clean_out> && contiguous_byte_or_char_payload<clean_arg>)
	{
		auto const span{as_raw_bytes_span(arg)};
		parallel_write_all_bytes_define(sched, out, span.ptr, span.ptr + span.len);
		if constexpr (Line)
		{
			::std::byte const nl{static_cast<::std::byte>('\n')};
			parallel_write_all_bytes_define(sched, out, __builtin_addressof(nl), __builtin_addressof(nl) + 1u);
			return dst_offset + span.len + 1u;
		}
		return dst_offset + span.len;
	}
	// 11. Parallelizable `basic_otranscoder` / `basic_iotranscoder` / `basic_transcode_endpoint`!
	else if constexpr ((is_stock_otranscoder_v<clean_out> || is_stock_iotranscoder_v<clean_out> ||
						::fast_io::details::is_private_transcode_endpoint<clean_out>) &&
					   contiguous_byte_or_char_payload<clean_arg>)
	{
		if (!try_parallel_otranscoder_payload(sched, out, arg, opts))
		{
			if constexpr (is_raw_bytes_span_v<clean_arg>)
			{
				decltype(auto) ar{::fast_io::operations::output_stream_ref(out)};
				::fast_io::operations::decay::write_all_bytes_decay(ar, arg.ptr, arg.ptr + arg.len);
			}
			else
			{
				::fast_io::operations::print_freestanding<false>(out, ::std::forward<RawArg>(arg));
			}
		}
		if constexpr (Line)
		{
			::fast_io::operations::print_freestanding<true>(out);
		}
		return dst_offset;
	}
	// 12. Contiguous byte/char payload into `random_writable_sink`!
	else if constexpr (::fast_io::random_writable_sink<clean_out> && contiguous_byte_or_char_payload<clean_arg>)
	{
		if (use_random_out)
		{
			auto const span{as_raw_bytes_span(arg)};
			random_copy(
				sched, out, dst_offset,
				::fast_io::random_const_view{span.ptr, span.len, 0u}, 0u, span.len, opts);
			::std::size_t end_off{dst_offset + span.len};
			if constexpr (Line)
			{
				::std::byte const nl{static_cast<::std::byte>('\n')};
				::fast_io::operations::random_write_at(out, end_off, __builtin_addressof(nl), 1u);
				++end_off;
			}
			if constexpr (::fast_io::random_commit_arena<clean_out>)
			{
				::fast_io::operations::random_commit(out, end_off);
			}
			return end_off;
		}
		else if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
		{
			auto const span{as_raw_bytes_span(arg)};
			decltype(auto) outref{::fast_io::operations::output_stream_ref(out)};
			if (span.len != 0u)
			{
				::fast_io::operations::decay::write_all_bytes_decay(outref, span.ptr, span.ptr + span.len);
			}
			if constexpr (Line)
			{
				::fast_io::operations::print_freestanding<true>(out);
			}
			return dst_offset + span.len;
		}
		else
		{
			return Line
					   ? ::fast_io::operations::random_println_at<DefaultChar>(out, dst_offset, strip_hints(::std::forward<RawArg>(arg)))
					   : ::fast_io::operations::random_print_at<DefaultChar>(out, dst_offset, strip_hints(::std::forward<RawArg>(arg)));
		}
	}
	// 13. `raw_bytes_span` into sequential `output_stream`
	else if constexpr (is_raw_bytes_span_v<clean_arg> &&
					   ::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(out)};
		if (arg.len != 0u)
		{
			::fast_io::operations::decay::write_all_bytes_decay(outref, arg.ptr, arg.ptr + arg.len);
		}
		if constexpr (Line)
		{
			::fast_io::operations::print_freestanding<true>(out);
		}
		return dst_offset + arg.len;
	}
	// 14. General fallback to `random_print_at` or `print_freestanding`
	else if constexpr (::fast_io::random_writable_sink<clean_out>)
	{
		if constexpr (::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
		{
			if (!use_random_out)
			{
				::fast_io::operations::print_freestanding<Line>(out, strip_hints(::std::forward<RawArg>(arg)));
				return dst_offset;
			}
		}
		return Line
				   ? ::fast_io::operations::random_println_at<DefaultChar>(out, dst_offset, strip_hints(::std::forward<RawArg>(arg)))
				   : ::fast_io::operations::random_print_at<DefaultChar>(out, dst_offset, strip_hints(::std::forward<RawArg>(arg)));
	}
	else
	{
		::fast_io::operations::print_freestanding<Line>(out, strip_hints(::std::forward<RawArg>(arg)));
		return dst_offset;
	}
}

template <bool Line, ::std::integral DefaultChar = char, ::fast_io::parallel_scheduler S, typename RawOut, typename... RawArgs>
inline auto execute_parallel_print(
	S &sched, RawOut &&out, ::fast_io::parallel_io_options const &opts, RawArgs &&...args)
{
	using clean_out = ::std::remove_cvref_t<RawOut>;
	if constexpr (::fast_io::details::is_positioned_endpoint_v<clean_out>)
	{
		::std::size_t cur{out.offset};
		if constexpr (sizeof...(RawArgs) == 0u)
		{
			if constexpr (Line)
			{
				cur = ::fast_io::operations::random_println_at<DefaultChar>(out.target, cur);
			}
			return cur;
		}
		else if constexpr (sizeof...(RawArgs) == 1u)
		{
			return dispatch_single_parallel_print_item<Line, DefaultChar>(
				sched, out.target, cur, true, ::std::forward<RawArgs>(args)..., opts);
		}
		else
		{
			((cur = dispatch_single_parallel_print_item<false, DefaultChar>(
				  sched, out.target, cur, true, ::std::forward<RawArgs>(args), opts)),
			 ...);
			if constexpr (Line)
			{
				cur = ::fast_io::operations::random_println_at<DefaultChar>(out.target, cur);
			}
			return cur;
		}
	}
	else if constexpr (::fast_io::random_writable_sink<clean_out> &&
					   !::fast_io::operations::defines::has_output_or_io_stream_ref_define<clean_out>)
	{
		::std::size_t cur{0u};
		if constexpr (sizeof...(RawArgs) == 0u)
		{
			if constexpr (Line)
			{
				cur = ::fast_io::operations::random_println_at<DefaultChar>(out, cur);
			}
			return cur;
		}
		else if constexpr (sizeof...(RawArgs) == 1u)
		{
			return dispatch_single_parallel_print_item<Line, DefaultChar>(
				sched, ::std::forward<RawOut>(out), 0u, true, ::std::forward<RawArgs>(args)..., opts);
		}
		else
		{
			((cur = dispatch_single_parallel_print_item<false, DefaultChar>(
				  sched, out, cur, true, ::std::forward<RawArgs>(args), opts)),
			 ...);
			if constexpr (Line)
			{
				cur = ::fast_io::operations::random_println_at<DefaultChar>(out, cur);
			}
			return cur;
		}
	}
	else
	{
		if constexpr (sizeof...(RawArgs) == 0u)
		{
			if constexpr (Line)
			{
				::fast_io::operations::print_freestanding<true>(out);
			}
		}
		else if constexpr (!(arg_needs_parallel_dispatch<S, clean_out, RawArgs>() || ...))
		{
			// Coalesced single-pass print: preserves 1 lock, 1 reserve, and full scatter fusion for `mnp::pack`/`mnp::left`/`mnp::cond`!
			::fast_io::operations::print_freestanding<Line>(out, strip_hints(::std::forward<RawArgs>(args))...);
		}
		else if constexpr (sizeof...(RawArgs) == 1u)
		{
			dispatch_single_parallel_print_item<Line, DefaultChar>(
				sched, out, 0u, false, ::std::forward<RawArgs>(args)..., opts);
		}
		else
		{
			(dispatch_single_parallel_print_item<false, DefaultChar>(
				 sched, out, 0u, false, ::std::forward<RawArgs>(args), opts),
			 ...);
			if constexpr (Line)
			{
				::fast_io::operations::print_freestanding<true>(out);
			}
		}
		if constexpr (!::std::is_lvalue_reference_v<RawOut> && ::fast_io::temporary_output_finish_enabled<clean_out>)
		{
			out.finish();
		}
	}
}

template <::fast_io::parallel_scheduler S, typename RawIn, typename RawArg>
FAST_IO_PARALLEL_NOINLINE inline ::std::size_t dispatch_single_parallel_scan_item(
	S &sched, RawIn &&in, ::std::size_t src_offset, RawArg &&arg,
	::fast_io::parallel_io_options const &opts)
{
	using clean_in = ::std::remove_cvref_t<RawIn>;
	using clean_arg = ::std::remove_cvref_t<RawArg>;

	// 0.enter: Argument-stream / global backend switcher `mnp::parallel_enter` / `mnp::parallel_global_enter`!
	if constexpr (::fast_io::details::is_parallel_enter_marker_v<clean_arg>)
	{
		auto const next_ref{::fast_io::make_parallel_executor_ref(*arg.backend_ptr)};
		if constexpr (clean_arg::persist_global)
		{
			if constexpr (clean_arg::resets_native_default)
			{
				::fast_io::details::clear_global_parallel_backend_ref();
			}
			else
			{
				::fast_io::details::set_global_parallel_backend_ref(next_ref);
			}
		}
		if constexpr (::std::same_as<::std::remove_cvref_t<S>, ::fast_io::parallel_executor_ref>)
		{
			sched = next_ref;
		}
		return src_offset;
	}
	// 0.hint: Scoped per-argument scheduler/options override `mnp::parallel_on(backend, x)`!
	else if constexpr (::fast_io::details::is_parallel_hint_v<clean_arg> || ::fast_io::async::annotated_operand<clean_arg>)
	{
		::fast_io::parallel_io_options item_opts{opts};
		merge_one_parallel_option(item_opts, arg);
		auto *const bound_p{try_get_bound_scheduler_ptr(arg)};
		using bound_sched_t = ::std::remove_pointer_t<decltype(bound_p)>;
		if constexpr (!::std::is_void_v<bound_sched_t>)
		{
			auto item_exec{::fast_io::make_parallel_executor_ref(*bound_p)};
			return dispatch_single_parallel_scan_item(
				item_exec, ::std::forward<RawIn>(in), src_offset, strip_hints(::std::forward<RawArg>(arg)), item_opts);
		}
		else
		{
			return dispatch_single_parallel_scan_item(
				sched, ::std::forward<RawIn>(in), src_offset, strip_hints(::std::forward<RawArg>(arg)), item_opts);
		}
	}
	// 1. `mnp::parallel_lines(scan_fn [, delim])`
	else if constexpr (requires { arg.scan_fn; arg.delim; })
	{
		if constexpr (::fast_io::random_input_view<clean_in>)
		{
			::std::size_t const tot{::fast_io::random_input_size(in)};
			::std::size_t const rem{src_offset < tot ? (tot - src_offset) : 0u};
			random_scan_lines(
				sched, ::fast_io::operations::random_subview(in, src_offset, rem), arg.scan_fn, arg.delim, opts);
			return tot;
		}
		else
		{
			stream_scan_lines(sched, ::std::forward<RawIn>(in), arg.scan_fn, arg.delim, opts);
			return src_offset;
		}
	}
	// 2. `mnp::parallel_lines_ordered(parse_fn, commit_fn [, delim])`
	else if constexpr (requires { arg.parse_fn; arg.commit_fn; arg.delim; } && !requires { arg.max_in_flight; })
	{
		if constexpr (::fast_io::random_input_view<clean_in>)
		{
			::std::size_t const tot{::fast_io::random_input_size(in)};
			::std::size_t const rem{src_offset < tot ? (tot - src_offset) : 0u};
			random_scan_lines_ordered(
				sched, ::fast_io::operations::random_subview(in, src_offset, rem),
				arg.parse_fn, arg.commit_fn, arg.delim, opts);
			return tot;
		}
		else
		{
			stream_scan_lines_ordered(
				sched, ::std::forward<RawIn>(in), arg.parse_fn, arg.commit_fn, arg.delim, opts);
			return src_offset;
		}
	}
	// 3. `mnp::parallel_pipeline(max_in_flight, chunk_bytes, parse_fn, commit_fn [, delim])`
	else if constexpr (requires { arg.max_in_flight; arg.chunk_bytes; arg.parse_fn; arg.commit_fn; arg.delim; })
	{
		::fast_io::parallel_io_options pipe_opts{opts};
		if (arg.chunk_bytes != 0u)
		{
			pipe_opts.grain = arg.chunk_bytes;
		}
		if constexpr (::fast_io::random_input_view<clean_in>)
		{
			::std::size_t const tot{::fast_io::random_input_size(in)};
			::std::size_t const rem{src_offset < tot ? (tot - src_offset) : 0u};
			random_scan_lines_ordered(
				sched, ::fast_io::operations::random_subview(in, src_offset, rem),
				arg.parse_fn, arg.commit_fn, arg.delim, pipe_opts);
			return tot;
		}
		else
		{
			stream_scan_lines_ordered(
				sched, ::std::forward<RawIn>(in), arg.parse_fn, arg.commit_fn, arg.delim, pipe_opts);
			return src_offset;
		}
	}
	// 4. `mnp::parallel_chunks(chunk_bytes, chunk_fn)`
	else if constexpr (requires { arg.chunk_bytes; arg.chunk_fn; })
	{
		if constexpr (::fast_io::random_input_view<clean_in>)
		{
			::std::size_t const tot{::fast_io::random_input_size(in)};
			::std::size_t const rem{src_offset < tot ? (tot - src_offset) : 0u};
			scan_chunks_parallel(
				sched, ::fast_io::operations::random_subview(in, src_offset, rem), arg.chunk_bytes, arg.chunk_fn, opts);
			return tot;
		}
		else
		{
			scan_chunks_parallel(sched, ::std::forward<RawIn>(in), arg.chunk_bytes, arg.chunk_fn, opts);
			return src_offset;
		}
	}
	else if constexpr (::fast_io::random_readable_source<clean_in>)
	{
		return ::fast_io::operations::random_scan_at<char>(in, src_offset, strip_hints(::std::forward<RawArg>(arg)));
	}
	else
	{
		::fast_io::operations::scan_explicit(in, strip_hints(::std::forward<RawArg>(arg)));
		return src_offset;
	}
}

template <::fast_io::parallel_scheduler S, typename RawIn, typename... RawArgs>
inline auto execute_parallel_scan(
	S &sched, RawIn &&in, ::fast_io::parallel_io_options const &opts, RawArgs &&...args)
{
	using clean_in = ::std::remove_cvref_t<RawIn>;
	if constexpr (::fast_io::details::is_positioned_endpoint_v<clean_in>)
	{
		::std::size_t cur{in.offset};
		((cur = dispatch_single_parallel_scan_item(sched, in.target, cur, ::std::forward<RawArgs>(args), opts)), ...);
		return cur;
	}
	else if constexpr (::fast_io::random_readable_source<clean_in> &&
					   !::fast_io::operations::defines::has_input_or_io_stream_ref_define<clean_in>)
	{
		::std::size_t cur{0u};
		((cur = dispatch_single_parallel_scan_item(sched, in, cur, ::std::forward<RawArgs>(args), opts)), ...);
		return cur;
	}
	else
	{
		(dispatch_single_parallel_scan_item(sched, in, 0u, ::std::forward<RawArgs>(args), opts), ...);
	}
}

template <typename O>
consteval bool is_parallel_output_endpoint() noexcept
{
	using stripped_t = ::std::remove_cvref_t<decltype(strip_hints(::std::declval<O>()))>;
	return ::fast_io::details::is_positioned_endpoint_v<stripped_t> ||
		   ::fast_io::random_writable_sink<stripped_t> ||
		   ::fast_io::parallel_absorbable_sink<::fast_io::parallel_executor_ref, stripped_t> ||
		   is_stock_otranscoder_v<stripped_t> ||
		   is_stock_iotranscoder_v<stripped_t> ||
		   ::fast_io::details::is_private_transcode_endpoint<stripped_t> ||
		   ::fast_io::operations::defines::has_output_or_io_stream_ref_define<stripped_t>;
}

} // namespace details::parallel_io_kernels

/*
 * ============================================================================
 * UNIFIED `fast_io::io` QUADRANT (0, 1): SYNCHRONOUS PARALLEL I/O OVERLOADS
 * ============================================================================
 */
inline namespace io
{

template <typename Dst>
	requires(!::fast_io::async::details::has_async_intent<Dst> && ::fast_io::has_parallel_intent<Dst>)
inline void fill_at(Dst &&dst, ::std::size_t offset, ::std::byte byte_val, ::std::size_t count)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	::fast_io::details::parallel_io_kernels::random_fill(
		sched, ::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst)),
		offset, byte_val, count, opts);
}

template <typename Dst>
	requires(!::fast_io::async::details::has_async_intent<Dst> && ::fast_io::has_parallel_intent<Dst>)
inline void random_fill_at(Dst &&dst, ::std::size_t offset, ::std::byte byte_val, ::std::size_t count)
{
	::fast_io::io::fill_at(::std::forward<Dst>(dst), offset, byte_val, count);
}

template <typename Dst>
	requires(!::fast_io::async::details::has_async_intent<Dst> && ::fast_io::has_parallel_intent<Dst>)
inline void write_at(Dst &&dst, ::std::size_t offset, void const *src, ::std::size_t count)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	::fast_io::details::parallel_io_kernels::random_copy(
		sched, ::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst)),
		offset, ::fast_io::random_const_view{static_cast<::std::byte const *>(src), count, 0u}, 0u, count, opts);
}

template <typename Dst>
	requires(!::fast_io::async::details::has_async_intent<Dst> && ::fast_io::has_parallel_intent<Dst>)
inline void random_write_at(Dst &&dst, ::std::size_t offset, void const *src, ::std::size_t count)
{
	::fast_io::io::write_at(::std::forward<Dst>(dst), offset, src, count);
}

template <typename Src>
	requires(!::fast_io::async::details::has_async_intent<Src> && ::fast_io::has_parallel_intent<Src>)
inline ::std::size_t read_at(Src &&src, ::std::size_t offset, void *dst, ::std::size_t count)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(src)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(src)};
	::fast_io::details::parallel_io_kernels::random_copy(
		sched, ::fast_io::random_arena_view{static_cast<::std::byte *>(dst), count}, 0u,
		::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Src>(src)), offset, count, opts);
	return count;
}

template <typename Src>
	requires(!::fast_io::async::details::has_async_intent<Src> && ::fast_io::has_parallel_intent<Src>)
inline ::std::size_t random_read_at(Src &&src, ::std::size_t offset, void *dst, ::std::size_t count)
{
	return ::fast_io::io::read_at(::std::forward<Src>(src), offset, dst, count);
}

template <typename Dst, typename Src>
	requires(!::fast_io::async::details::has_async_intent<Dst, Src> && ::fast_io::has_parallel_intent<Dst, Src>)
inline void transmit_at(Dst &&dst, ::std::size_t dst_offset, Src &&src, ::std::size_t src_offset, ::std::size_t byte_count)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst, src)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst, src)};
	::fast_io::details::parallel_io_kernels::random_copy(
		sched,
		::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst)), dst_offset,
		::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Src>(src)), src_offset,
		byte_count, opts);
}

template <typename Dst, typename Src>
	requires(!::fast_io::async::details::has_async_intent<Dst, Src> && ::fast_io::has_parallel_intent<Dst, Src>)
inline void random_transmit_at(
	Dst &&dst, ::std::size_t dst_offset, Src &&src, ::std::size_t src_offset, ::std::size_t byte_count)
{
	::fast_io::io::transmit_at(::std::forward<Dst>(dst), dst_offset, ::std::forward<Src>(src), src_offset, byte_count);
}

template <::std::integral Char = char, typename Dst, typename... Args>
	requires(!::fast_io::async::details::has_async_intent<Dst, Args...> && ::fast_io::has_parallel_intent<Dst, Args...>)
inline ::std::size_t print_at(Dst &&dst, ::std::size_t offset, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(dst, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	decltype(auto) raw_dst{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))};
	return ::fast_io::details::parallel_io_kernels::execute_parallel_print<false, Char>(
		sched,
		::fast_io::manipulators::at(raw_dst, offset),
		opts,
		::std::forward<Args>(args)...);
}

template <::std::integral Char = char, typename Dst, typename... Args>
	requires(!::fast_io::async::details::has_async_intent<Dst, Args...> && ::fast_io::has_parallel_intent<Dst, Args...>)
inline ::std::size_t random_print_at(Dst &&dst, ::std::size_t offset, Args &&...args)
{
	return ::fast_io::io::print_at<Char>(::std::forward<Dst>(dst), offset, ::std::forward<Args>(args)...);
}

template <::std::integral Char = char, typename Dst, typename... Args>
	requires(!::fast_io::async::details::has_async_intent<Dst, Args...> && ::fast_io::has_parallel_intent<Dst, Args...>)
inline ::std::size_t println_at(Dst &&dst, ::std::size_t offset, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(dst, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	decltype(auto) raw_dst{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst))};
	return ::fast_io::details::parallel_io_kernels::execute_parallel_print<true, Char>(
		sched,
		::fast_io::manipulators::at(raw_dst, offset),
		opts,
		::std::forward<Args>(args)...);
}

template <::std::integral Char = char, typename Dst, typename... Args>
	requires(!::fast_io::async::details::has_async_intent<Dst, Args...> && ::fast_io::has_parallel_intent<Dst, Args...>)
inline ::std::size_t random_println_at(Dst &&dst, ::std::size_t offset, Args &&...args)
{
	return ::fast_io::io::println_at<Char>(::std::forward<Dst>(dst), offset, ::std::forward<Args>(args)...);
}

template <::std::integral Char = char, typename Src, typename... Args>
	requires(!::fast_io::async::details::has_async_intent<Src, Args...> && ::fast_io::has_parallel_intent<Src, Args...>)
inline ::std::size_t scan_at(Src &&src, ::std::size_t offset, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(src, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(src)};
	decltype(auto) raw_src{::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Src>(src))};
	return ::fast_io::details::parallel_io_kernels::execute_parallel_scan(
		sched,
		::fast_io::manipulators::at(raw_src, offset),
		opts,
		::std::forward<Args>(args)...);
}

template <::std::integral Char = char, typename Src, typename... Args>
	requires(!::fast_io::async::details::has_async_intent<Src, Args...> && ::fast_io::has_parallel_intent<Src, Args...>)
inline ::std::size_t random_scan_at(Src &&src, ::std::size_t offset, Args &&...args)
{
	return ::fast_io::io::scan_at<Char>(::std::forward<Src>(src), offset, ::std::forward<Args>(args)...);
}

#ifndef FAST_IO_DISABLE_CODECVT
template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	::std::integral SrcChar,
	typename Dst>
	requires(!::fast_io::async::details::has_async_intent<Dst> && ::fast_io::has_parallel_intent<Dst>)
inline ::std::size_t transcode_at(
	Dst &&dst, ::std::size_t dst_byte_offset, SrcChar const *src_first, SrcChar const *src_last)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(dst)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(dst)};
	return ::fast_io::details::parallel_io_kernels::random_codecvt<SrcScheme, DstScheme, DstChar>(
		sched, ::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<Dst>(dst)),
		dst_byte_offset, src_first, src_last, opts);
}

template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	::std::integral SrcChar,
	typename Dst>
	requires(!::fast_io::async::details::has_async_intent<Dst> && ::fast_io::has_parallel_intent<Dst>)
inline ::std::size_t random_transcode_at(
	Dst &&dst, ::std::size_t dst_byte_offset, SrcChar const *src_first, SrcChar const *src_last)
{
	return ::fast_io::io::transcode_at<SrcScheme, DstScheme, DstChar>(
		::std::forward<Dst>(dst), dst_byte_offset, src_first, src_last);
}
#endif

template <typename O, typename... Args>
	requires(!::fast_io::async::details::has_async_intent<O, Args...> &&
			 ::fast_io::has_parallel_intent<O, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_output_endpoint<O>())
inline auto print(O &&out, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(out, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(out)};
	return ::fast_io::details::parallel_io_kernels::execute_parallel_print<false, char>(
		sched,
		::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<O>(out)),
		opts,
		::std::forward<Args>(args)...);
}

template <typename O, typename... Args>
	requires(!::fast_io::async::details::has_async_intent<O, Args...> &&
			 ::fast_io::has_parallel_intent<O, Args...> &&
			 ::fast_io::details::parallel_io_kernels::is_parallel_output_endpoint<O>())
inline auto println(O &&out, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(out, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(out)};
	return ::fast_io::details::parallel_io_kernels::execute_parallel_print<true, char>(
		sched,
		::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<O>(out)),
		opts,
		::std::forward<Args>(args)...);
}

template <typename I, typename... Args>
	requires(!::fast_io::async::details::has_async_intent<I, Args...> && ::fast_io::has_parallel_intent<I, Args...>)
inline auto scan(I &&in, Args &&...args)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_endpoint_parallel_scheduler(in, args...)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in)};
	return ::fast_io::details::parallel_io_kernels::execute_parallel_scan(
		sched,
		::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<I>(in)),
		opts,
		::std::forward<Args>(args)...);
}

template <typename I, typename O>
	requires(!::fast_io::async::details::has_async_intent<I, O> && ::fast_io::has_parallel_intent<I, O>)
inline ::std::uintmax_t transmit(I &&in, O &&out)
{
	decltype(auto) sched{::fast_io::details::parallel_io_kernels::extract_parallel_scheduler(in, out)};
	auto const opts{::fast_io::details::parallel_io_kernels::extract_parallel_options(in, out)};
	return ::fast_io::details::parallel_io_kernels::transmit_parallel(
		sched,
		::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<I>(in)),
		::fast_io::details::parallel_io_kernels::strip_hints(::std::forward<O>(out)),
		opts);
}

} // namespace io

/*
 * ============================================================================
 * NON-INLINE `namespace fast_io::parallel`: SCHEDULERS, TASKS, & CPU ALGORITHMS
 * ============================================================================
 */
namespace parallel
{
using affinity_partitioner = ::fast_io::parallel_affinity_partitioner;
template <typename Item>
using feeder = ::fast_io::parallel_feeder<Item>;
using task_group = ::fast_io::parallel_task_group;
using work_stealing_pool = ::fast_io::native_work_stealing_pool;

[[nodiscard]] inline ::fast_io::native_work_stealing_pool &global_scheduler() noexcept
{
	return ::fast_io::global_parallel_scheduler();
}

using ::fast_io::basic_parallel_task_group;
using ::fast_io::parallel_affinity_partitioner;
using ::fast_io::parallel_feeder;
using ::fast_io::parallel_task_group;
using ::fast_io::operations::parallel_exclusive_scan;
using ::fast_io::operations::parallel_find_first;
using ::fast_io::operations::parallel_for;
using ::fast_io::operations::parallel_for_cpo;
using ::fast_io::operations::parallel_for_each;
using ::fast_io::operations::parallel_for_each_cpo;
using ::fast_io::operations::parallel_inclusive_scan;
using ::fast_io::operations::parallel_invoke;
using ::fast_io::operations::parallel_invoke_cpo;
using ::fast_io::operations::parallel_merge;
using ::fast_io::operations::parallel_merge_cpo;
using ::fast_io::operations::parallel_pipeline;
using ::fast_io::operations::parallel_prefix_sum;
using ::fast_io::operations::parallel_qsort;
using ::fast_io::operations::parallel_reduce;
using ::fast_io::operations::parallel_reduce_cpo;
using ::fast_io::operations::parallel_sort;
using ::fast_io::operations::parallel_sort_cpo;
using ::fast_io::operations::parallel_timsort;
using ::fast_io::operations::parallel_transform_reduce;
using ::fast_io::operations::parallel_transform_reduce_cpo;
using ::fast_io::operations::simd_timsort;
using ::fast_io::operations::simd_vqsort;
} // namespace parallel

} // namespace fast_io
