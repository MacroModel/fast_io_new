#pragma once

#if (defined(__aarch64__) || defined(__arm64__) || defined(_M_ARM64)) && defined(__ARM_NEON) && \
	(!defined(__BYTE_ORDER__) || (__BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__)) && __has_include(<arm_neon.h>)
#include <arm_neon.h>
#define FAST_IO_BASE64_ARM_SIMD 1

namespace fast_io::transcoders::details
{

inline constexpr struct base64_arm_tables_t
{
	::std::uint8_t enc[64]{};
	::std::uint8_t dec_lo[64]{};
	::std::uint8_t dec_hi[16]{};
} base64_arm_tables = [] {
	base64_arm_tables_t t{};
	for (unsigned i{}; i != 64u; ++i)
	{
		t.enc[i] = static_cast<::std::uint8_t>(base64_alphabet[i]);
	}
	for (unsigned i{}; i != 80u; ++i)
	{
		unsigned const c{43u + i};
		::std::uint8_t val{};
		if (c >= 65u && c <= 90u)
		{
			val = static_cast<::std::uint8_t>((c - 65u) | 0x40u);
		}
		else if (c >= 97u && c <= 122u)
		{
			val = static_cast<::std::uint8_t>((c - 97u + 26u) | 0x40u);
		}
		else if (c >= 48u && c <= 57u)
		{
			val = static_cast<::std::uint8_t>((c - 48u + 52u) | 0x40u);
		}
		else if (c == 43u)
		{
			val = static_cast<::std::uint8_t>(62u | 0x40u);
		}
		else if (c == 47u)
		{
			val = static_cast<::std::uint8_t>(63u | 0x40u);
		}
		if (i < 64u)
		{
			t.dec_lo[i] = val;
		}
		else
		{
			t.dec_hi[i - 64u] = val;
		}
	}
	return t;
}();

/** @brief Encodes four 3-byte quanta (12B -> 16B) without reading past the 12-byte input extent. */
inline void base64_arm_encode_four_lut(uint8x16x4_t const &lut, unsigned char const *src, char *dest) noexcept
{
	::std::uint64_t lo8;
	::std::uint32_t hi4;
	__builtin_memcpy(__builtin_addressof(lo8), src, 8u);
	__builtin_memcpy(__builtin_addressof(hi4), src + 8u, 4u);
	uint64x2_t const raw64{vcombine_u64(vcreate_u64(lo8), vcreate_u64(static_cast<::std::uint64_t>(hi4)))};
	static constexpr ::std::uint8_t shuf_idx[16]{1, 0, 2, 1, 4, 3, 5, 4, 7, 6, 8, 7, 10, 9, 11, 10};
	uint8x16_t const arranged{vqtbl1q_u8(vreinterpretq_u8_u64(raw64), vld1q_u8(shuf_idx))};
	uint32x4_t const w{vreinterpretq_u32_u8(arranged)};
	uint32x4_t const idx32{
		vorrq_u32(vorrq_u32(vandq_u32(vshrq_n_u32(w, 10), vdupq_n_u32(0x0000003fu)),
							vandq_u32(vshlq_n_u32(w, 4), vdupq_n_u32(0x00003f00u))),
				  vorrq_u32(vandq_u32(vshrq_n_u32(w, 6), vdupq_n_u32(0x003f0000u)),
							vandq_u32(vshlq_n_u32(w, 8), vdupq_n_u32(0x3f000000u))))};
	uint8x16_t const encoded{vqtbl4q_u8(lut, vreinterpretq_u8_u32(idx32))};
	vst1q_u8(reinterpret_cast<::std::uint8_t *>(dest), encoded);
}

/** @brief Encodes batches of 16 quanta (48B -> 64B) via NEON ld3 + sli + 64B qtbl4 + st4, then 4-quanta tail. */
inline void base64_arm_encode_blocks(unsigned char const *&src, ::std::size_t &groups, char *&dest) noexcept
{
	uint8x16x4_t const lut{vld1q_u8_x4(base64_arm_tables.enc)};
	uint8x16_t const m3f{vdupq_n_u8(0x3fu)};
	for (; groups >= 16u; groups -= 16u, src += 48, dest += 64)
	{
		uint8x16x3_t const in{vld3q_u8(src)};
		uint8x16_t t1{vshrq_n_u8(in.val[1], 4)};
		uint8x16_t t2{vshrq_n_u8(in.val[2], 6)};
		t1 = vsliq_n_u8(t1, in.val[0], 4);
		t2 = vsliq_n_u8(t2, in.val[1], 2);
		uint8x16x4_t out;
		out.val[0] = vqtbl4q_u8(lut, vshrq_n_u8(in.val[0], 2));
		out.val[1] = vqtbl4q_u8(lut, vandq_u8(t1, m3f));
		out.val[2] = vqtbl4q_u8(lut, vandq_u8(t2, m3f));
		out.val[3] = vqtbl4q_u8(lut, vandq_u8(in.val[2], m3f));
		vst4q_u8(reinterpret_cast<::std::uint8_t *>(dest), out);
	}
	for (; groups >= 4u; groups -= 4u, src += 12, dest += 16)
	{
		base64_arm_encode_four_lut(lut, src, dest);
	}
}

/** @brief Decodes batches of 16 quanta (64B -> 48B) and 4-quanta (16B -> 12B) tails via 80B NEON LUT + ld4/st3. */
inline ::std::size_t base64_arm_decode_blocks(char const *&src, ::std::size_t groups, unsigned char *&dest) noexcept
{
	uint8x16x4_t const lut_lo{vld1q_u8_x4(base64_arm_tables.dec_lo)};
	uint8x16_t const lut_hi{vld1q_u8(base64_arm_tables.dec_hi)};
	uint8x16_t const c43{vdupq_n_u8(43u)};
	uint8x16_t const c107{vdupq_n_u8(107u)};
	uint8x16_t const m3f{vdupq_n_u8(0x3fu)};
	::std::size_t done{};
	for (; groups - done >= 16u; done += 16u, src += 64, dest += 48)
	{
		uint8x16x4_t const in{vld4q_u8(reinterpret_cast<::std::uint8_t const *>(src))};
		uint8x16_t const v0{vorrq_u8(vqtbl4q_u8(lut_lo, vsubq_u8(in.val[0], c43)),
									 vqtbl1q_u8(lut_hi, vsubq_u8(in.val[0], c107)))};
		uint8x16_t const v1{vorrq_u8(vqtbl4q_u8(lut_lo, vsubq_u8(in.val[1], c43)),
									 vqtbl1q_u8(lut_hi, vsubq_u8(in.val[1], c107)))};
		uint8x16_t const v2{vorrq_u8(vqtbl4q_u8(lut_lo, vsubq_u8(in.val[2], c43)),
									 vqtbl1q_u8(lut_hi, vsubq_u8(in.val[2], c107)))};
		uint8x16_t const v3{vorrq_u8(vqtbl4q_u8(lut_lo, vsubq_u8(in.val[3], c43)),
									 vqtbl1q_u8(lut_hi, vsubq_u8(in.val[3], c107)))};
		uint8x16_t const ok{vandq_u8(vandq_u8(v0, v1), vandq_u8(v2, v3))};
		if ((vminvq_u8(ok) & 0x40u) == 0u) [[unlikely]]
		{
			break;
		}
		uint8x16_t const s1{vandq_u8(v1, m3f)};
		uint8x16_t const s2{vandq_u8(v2, m3f)};
		uint8x16x3_t out;
		out.val[0] = vsliq_n_u8(vshrq_n_u8(s1, 4), v0, 2);
		out.val[1] = vsliq_n_u8(vshrq_n_u8(s2, 2), s1, 4);
		out.val[2] = vsliq_n_u8(v3, s2, 6);
		vst3q_u8(dest, out);
	}
	static constexpr ::std::uint8_t pack12_idx[16]{2, 1, 0, 6, 5, 4, 10, 9, 8, 14, 13, 12, 255, 255, 255, 255};
	uint8x16_t const pack12{vld1q_u8(pack12_idx)};
	for (; groups - done >= 4u; done += 4u, src += 16, dest += 12)
	{
		uint8x16_t const in{vld1q_u8(reinterpret_cast<::std::uint8_t const *>(src))};
		uint8x16_t const v{vorrq_u8(vqtbl4q_u8(lut_lo, vsubq_u8(in, c43)),
									vqtbl1q_u8(lut_hi, vsubq_u8(in, c107)))};
		if ((vminvq_u8(v) & 0x40u) == 0u) [[unlikely]]
		{
			break;
		}
		uint32x4_t const s{vreinterpretq_u32_u8(vandq_u8(v, m3f))};
		uint32x4_t const word{
			vorrq_u32(vorrq_u32(vshlq_n_u32(vandq_u32(s, vdupq_n_u32(0x3fu)), 18),
								vshlq_n_u32(vandq_u32(s, vdupq_n_u32(0x3f00u)), 4)),
					  vorrq_u32(vandq_u32(vshrq_n_u32(s, 10), vdupq_n_u32(0xfc0u)),
								vshrq_n_u32(s, 24)))};
		uint8x16_t const packed{vqtbl1q_u8(vreinterpretq_u8_u32(word), pack12)};
		::std::uint64_t const lo8{vgetq_lane_u64(vreinterpretq_u64_u8(packed), 0)};
		::std::uint32_t const hi4{vgetq_lane_u32(vreinterpretq_u32_u8(packed), 2)};
		__builtin_memcpy(dest, __builtin_addressof(lo8), 8u);
		__builtin_memcpy(dest + 8u, __builtin_addressof(hi4), 4u);
	}
	return done;
}

} // namespace fast_io::transcoders::details
#endif
