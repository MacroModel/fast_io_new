#pragma once

#ifdef FAST_IO_BLAKE_VECTOR

#include "../details/word_matrix.h"

namespace fast_io::details
{

#ifdef FAST_IO_DETAIL_CRYPTO_VECTOR256
using blake3_lanes = blake_u32x8;
inline constexpr ::std::size_t blake3_parallel_chunks{8};

/** @brief Transposes eight little-endian lanes between chunk order and word order. */
inline void blake3_transpose(blake_u32x8 *a) noexcept
{
	crypto_transpose_words<8>(a);
}

#else
using blake3_lanes = blake_u32x4;
inline constexpr ::std::size_t blake3_parallel_chunks{4};
#endif

/** @brief Transposes four lanes between chunk order and word order. */
inline void blake3_transpose(blake_u32x4 *a) noexcept
{
	auto const lo01{__builtin_shufflevector(a[0], a[1], 0, 4, 1, 5)};
	auto const lo23{__builtin_shufflevector(a[2], a[3], 0, 4, 1, 5)};
	auto const hi01{__builtin_shufflevector(a[0], a[1], 2, 6, 3, 7)};
	auto const hi23{__builtin_shufflevector(a[2], a[3], 2, 6, 3, 7)};
	a[0] = __builtin_shufflevector(lo01, lo23, 0, 1, 4, 5);
	a[1] = __builtin_shufflevector(lo01, lo23, 2, 3, 6, 7);
	a[2] = __builtin_shufflevector(hi01, hi23, 0, 1, 4, 5);
	a[3] = __builtin_shufflevector(hi01, hi23, 2, 3, 6, 7);
}

#ifdef FAST_IO_DETAIL_CRYPTO_VECTOR512
using blake3_lanes_wide [[gnu::vector_size(64)]] = ::std::uint32_t;
inline constexpr ::std::size_t blake3_full_width{16};

/** @brief Transposes sixteen lanes without reading a partial chunk. */
inline void blake3_transpose(blake3_lanes_wide *a) noexcept
{
	crypto_transpose_words<16>(a);
}
#else
inline constexpr ::std::size_t blake3_full_width{blake3_parallel_chunks};
#endif

// The assembly consumes eight-byte pointers and uses the sixteen AVX2 registers.
#if defined(FAST_IO_DETAIL_BLAKE3_AVX2_PAIR) && defined(__x86_64__) && __SIZEOF_POINTER__ == 8 && \
	!defined(__AVX512VL__) &&                                                                     \
	(defined(__GNUC__) || defined(__clang__)) && !defined(_MSC_VER)
#define FAST_IO_DETAIL_BLAKE3_AVX2_EIGHT
#include "blake3_avx2_eight.h"
#endif

/** @brief Absorbs one scheduled round on independent BLAKE3 chunks. */
template <::std::size_t Round, typename V>
inline void blake3_vector_round(V (&v)[16], V const (&m)[16]) noexcept
{
	blake_independent_round<32, 16, 12, 8, 7>(v, m, blake3_schedule[Round]);
}

#ifdef FAST_IO_BLAKE_WIDE256
/**
 * @brief Generates 8 contiguous 64-byte BLAKE3 XOF output blocks (`512` bytes) in parallel via 8-lane SIMD!
 * @details All 8 lanes share identical root `cv`, `words[0..15]`, `used`, and `flags | blake3_root`,
 *          requiring ZERO input transposition — only counters `[block .. block + 7]` vary across lanes.
 */
template <bool Secret>
#if defined(__AVX2__) && defined(__GNUC__) && !defined(__clang__) && \
	defined(__OPTIMIZE__) && !defined(__OPTIMIZE_SIZE__)
[[gnu::flatten]]
#endif
inline void blake3_xof_eight_blocks(
	blake3_node const &node, ::std::uint64_t block, ::std::byte *out) noexcept
{
	using V = blake_u32x8;
	V m[16];
	for (unsigned i{}; i != 16u; ++i)
	{
		m[i] = V{} + node.words[i];
	}
	V v[16];
	for (unsigned i{}; i != 8u; ++i)
	{
		v[i] = V{} + node.cv.lane[i];
	}
	for (unsigned i{}; i != 4u; ++i)
	{
		v[i + 8u] = V{} + blake_iv32[i];
	}
	V lows{}, highs{};
	for (unsigned lane{}; lane != 8u; ++lane)
	{
		::std::uint64_t const ctr{block + lane};
		lows[lane] = static_cast<::std::uint32_t>(ctr);
		highs[lane] = static_cast<::std::uint32_t>(ctr >> 32u);
	}
	v[12] = lows;
	v[13] = highs;
	v[14] = V{} + node.used;
	v[15] = V{} + (node.flags | blake3_root);

	blake3_vector_round<0>(v, m);
	blake3_vector_round<1>(v, m);
	blake3_vector_round<2>(v, m);
	blake3_vector_round<3>(v, m);
	blake3_vector_round<4>(v, m);
	blake3_vector_round<5>(v, m);
	blake3_vector_round<6>(v, m);

	V lo_w[8], hi_w[8];
	for (unsigned i{}; i != 8u; ++i)
	{
		lo_w[i] = v[i] ^ v[i + 8u];
		hi_w[i] = v[i + 8u] ^ (V{} + node.cv.lane[i]);
	}
	crypto_transpose_words<8>(lo_w);
	crypto_transpose_words<8>(hi_w);
	for (unsigned lane{}; lane != 8u; ++lane)
	{
		crypto_copy_bytes(out + lane * 64u, reinterpret_cast<::std::byte const *>(__builtin_addressof(lo_w[lane])), 32u);
		crypto_copy_bytes(out + lane * 64u + 32u, reinterpret_cast<::std::byte const *>(__builtin_addressof(hi_w[lane])), 32u);
	}
	if constexpr (Secret)
	{
		::fast_io::secure_clear(v, sizeof(v));
		::fast_io::secure_clear(m, sizeof(m));
		::fast_io::secure_clear(lo_w, sizeof(lo_w));
		::fast_io::secure_clear(hi_w, sizeof(hi_w));
	}
}
#endif

/**
 * @brief Hashes complete consecutive chunks into independent chaining values.
 * @details Each lane has its own counter. For a partial batch, unused lanes
 * reread the first complete chunk and the caller discards their results.
 * A sixteen-lane call receives a complete batch. Other batch sizes use
 * the narrower target and its supported lane rotations.
 * Input word assembly includes endian normalization before transposition.
 * Flattening the speed-optimized GCC AVX2 kernel keeps the seven fixed
 * schedules visible when compiling the message gathers.
 */
template <bool Secret, ::std::size_t lanes = blake3_parallel_chunks>
#if defined(__AVX2__) && defined(__GNUC__) && !defined(__clang__) && \
	defined(__OPTIMIZE__) && !defined(__OPTIMIZE_SIZE__)
[[gnu::flatten]]
#endif
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#elif defined(_MSC_VER) && !defined(__clang__) && __has_cpp_attribute(msvc::noinline)
[[msvc::noinline]]
#endif
inline void blake3_hash_chunks(::std::byte const *input, blake3_cv const &key, ::std::uint64_t counter,
							   ::std::uint32_t flags, blake3_cv *out, ::std::size_t count) noexcept
{
#ifdef FAST_IO_DETAIL_BLAKE3_AVX2_EIGHT
	if constexpr (!Secret && lanes == 8u)
	{
		::std::byte const *chunks[8];
		for (unsigned i{}; i != 8u; ++i)
		{
			chunks[i] = input + (i < count ? i * blake3_chunk_bytes : 0u);
		}
		blake3_avx2_eight(chunks, key, counter, flags, out);
		return;
	}
#endif
#ifdef FAST_IO_DETAIL_CRYPTO_VECTOR512
	using V = ::std::conditional_t<lanes == 16, blake3_lanes_wide, blake3_lanes>;
#else
	using V = blake3_lanes;
#endif
	static_assert(sizeof(blake3_cv) == 32);
	V cv[lanes > 8 ? lanes : 8], lows{}, highs{};
	for (unsigned i{}; i != 8; ++i)
	{
		cv[i] = V{} + key.lane[i];
	}
	::std::byte const *chunks[lanes];
	for (unsigned i{}; i != lanes; ++i)
	{
		if constexpr (lanes == 16)
		{
			chunks[i] = input + i * blake3_chunk_bytes;
		}
		else
		{
			chunks[i] = input + (i < count ? i * blake3_chunk_bytes : 0);
		}
		lows[i] = static_cast<::std::uint32_t>(counter + i);
		highs[i] = static_cast<::std::uint32_t>((counter + i) >> 32u);
	}
	V m[16], v[16];
	for (unsigned block{}; block != 16; ++block)
	{
		for (unsigned group{}; group != 16; group += lanes)
		{
			for (unsigned i{}; i != lanes; ++i)
			{
				auto const in{chunks[i] + block * blake3_block_bytes + 4u * group};
				if constexpr (::std::endian::native == ::std::endian::little)
				{
					crypto_copy_bytes(reinterpret_cast<::std::byte *>(&m[group + i]), in, sizeof(V));
				}
				else
				{
					for (unsigned j{}; j != lanes; ++j)
					{
						m[group + i][j] = crypto_load_le<::std::uint32_t>(in + 4u * j);
					}
				}
			}
			blake3_transpose(m + group);
		}
		for (unsigned i{}; i != 8; ++i)
		{
			v[i] = cv[i];
		}
		for (unsigned i{}; i != 4; ++i)
		{
			v[i + 8] = V{} + blake_iv32[i];
		}
		v[12] = lows;
		v[13] = highs;
		v[14] = V{} + 64u;
		v[15] = V{} + (flags | (block == 0 ? blake3_chunk_start : 0u) | (block == 15 ? blake3_chunk_end : 0u));
#if defined(__ARM_FEATURE_MVE) && (__ARM_FEATURE_MVE & 1)
		// M-profile has eight vector registers. A shared round keeps the
		// spilled schedule and its constants within a compact instruction range.
		for (auto const &schedule : blake3_schedule)
		{
			blake_independent_round<32, 16, 12, 8, 7>(v, m, schedule);
		}
#else
		blake3_vector_round<0>(v, m);
		blake3_vector_round<1>(v, m);
		blake3_vector_round<2>(v, m);
		blake3_vector_round<3>(v, m);
		blake3_vector_round<4>(v, m);
		blake3_vector_round<5>(v, m);
		blake3_vector_round<6>(v, m);
#endif
		for (unsigned i{}; i != 8; ++i)
		{
			cv[i] = v[i] ^ v[i + 8];
		}
	}
	// Pad the absent word rows of the sixteen-lane output transpose.
	for (unsigned i{8}; i < lanes; ++i)
	{
		cv[i] = V{};
	}
	for (unsigned group{}; group < 8; group += lanes)
	{
		blake3_transpose(cv + group);
		for (unsigned i{}; i != lanes; ++i)
		{
			crypto_copy_bytes(reinterpret_cast<::std::byte *>(out[i].lane + group),
							  reinterpret_cast<::std::byte const *>(&cv[group + i]), lanes > 8 ? sizeof(blake3_cv) : sizeof(V));
		}
	}
	if constexpr (Secret)
	{
		::fast_io::secure_clear(cv, sizeof(cv));
		::fast_io::secure_clear(m, sizeof(m));
		::fast_io::secure_clear(v, sizeof(v));
	}
}

/** @brief Compresses 4 sibling BLAKE3 parent blocks (`8` child chaining values -> `4` parent chaining values) in 4-lane 128-bit SIMD! */
inline void blake3_hash_four_parents(
	blake3_cv const *children8, blake3_cv const &key, ::std::uint32_t flags, blake3_cv *out4) noexcept
{
	using V = blake_u32x4;
	V m[16];
	for (unsigned group{}; group != 16u; group += 4u)
	{
		for (unsigned i{}; i != 4u; ++i)
		{
			auto const *pair_words{children8[2u * i].lane};
			if constexpr (::std::endian::native == ::std::endian::little)
			{
				crypto_copy_bytes(
					reinterpret_cast<::std::byte *>(&m[group + i]),
					reinterpret_cast<::std::byte const *>(pair_words + group),
					sizeof(V));
			}
			else
			{
				for (unsigned j{}; j != 4u; ++j)
				{
					m[group + i][j] = pair_words[group + j];
				}
			}
		}
		blake3_transpose(m + group);
	}
	V v[16];
	for (unsigned i{}; i != 8u; ++i)
	{
		v[i] = V{} + key.lane[i];
	}
	for (unsigned i{}; i != 4u; ++i)
	{
		v[i + 8u] = V{} + blake_iv32[i];
	}
	v[12] = V{};
	v[13] = V{};
	v[14] = V{} + 64u;
	v[15] = V{} + (flags | blake3_parent);

	blake3_vector_round<0>(v, m);
	blake3_vector_round<1>(v, m);
	blake3_vector_round<2>(v, m);
	blake3_vector_round<3>(v, m);
	blake3_vector_round<4>(v, m);
	blake3_vector_round<5>(v, m);
	blake3_vector_round<6>(v, m);

	V out_rows[8];
	for (unsigned i{}; i != 8u; ++i)
	{
		out_rows[i] = v[i] ^ v[i + 8u];
	}
	blake3_transpose(out_rows);
	blake3_transpose(out_rows + 4u);
	for (unsigned i{}; i != 4u; ++i)
	{
		crypto_copy_bytes(
			reinterpret_cast<::std::byte *>(out4[i].lane),
			reinterpret_cast<::std::byte const *>(&out_rows[i]),
			sizeof(V));
		crypto_copy_bytes(
			reinterpret_cast<::std::byte *>(out4[i].lane + 4u),
			reinterpret_cast<::std::byte const *>(&out_rows[4u + i]),
			sizeof(V));
	}
}

#if defined(__aarch64__) && defined(__ARM_NEON)
/** @brief Interleaves two independent 4-lane NEON BLAKE3 G calls to saturate wide superscalar AArch64 NEON pipes (Apple M1–M4, Neoverse V2). */
[[gnu::always_inline]] inline void blake3_dual_neon_mix(
	blake_u32x4 &a0, blake_u32x4 &b0, blake_u32x4 &c0, blake_u32x4 &d0, blake_u32x4 x0, blake_u32x4 y0,
	blake_u32x4 &a1, blake_u32x4 &b1, blake_u32x4 &c1, blake_u32x4 &d1, blake_u32x4 x1, blake_u32x4 y1) noexcept
{
	a0 = a0 + b0 + x0;
	a1 = a1 + b1 + x1;
	d0 = blake_vector_rotate<32, 16>(d0 ^ a0);
	d1 = blake_vector_rotate<32, 16>(d1 ^ a1);
	c0 += d0;
	c1 += d1;
	b0 = blake_vector_rotate<32, 12>(b0 ^ c0);
	b1 = blake_vector_rotate<32, 12>(b1 ^ c1);
	a0 = a0 + b0 + y0;
	a1 = a1 + b1 + y1;
	d0 = blake_vector_rotate<32, 8>(d0 ^ a0);
	d1 = blake_vector_rotate<32, 8>(d1 ^ a1);
	c0 += d0;
	c1 += d1;
	b0 = blake_vector_rotate<32, 7>(b0 ^ c0);
	b1 = blake_vector_rotate<32, 7>(b1 ^ c1);
}

template <::std::size_t Round>
[[gnu::always_inline]] inline void blake3_dual_neon_round(
	blake_u32x4 (&v0)[16], blake_u32x4 const (&m0)[16],
	blake_u32x4 (&v1)[16], blake_u32x4 const (&m1)[16]) noexcept
{
	constexpr auto const &s{blake3_schedule[Round]};
	blake3_dual_neon_mix(v0[0], v0[4], v0[8], v0[12], m0[s[0]], m0[s[1]], v1[0], v1[4], v1[8], v1[12], m1[s[0]], m1[s[1]]);
	blake3_dual_neon_mix(v0[1], v0[5], v0[9], v0[13], m0[s[2]], m0[s[3]], v1[1], v1[5], v1[9], v1[13], m1[s[2]], m1[s[3]]);
	blake3_dual_neon_mix(v0[2], v0[6], v0[10], v0[14], m0[s[4]], m0[s[5]], v1[2], v1[6], v1[10], v1[14], m1[s[4]], m1[s[5]]);
	blake3_dual_neon_mix(v0[3], v0[7], v0[11], v0[15], m0[s[6]], m0[s[7]], v1[3], v1[7], v1[11], v1[15], m1[s[6]], m1[s[7]]);
	blake3_dual_neon_mix(v0[0], v0[5], v0[10], v0[15], m0[s[8]], m0[s[9]], v1[0], v1[5], v1[10], v1[15], m1[s[8]], m1[s[9]]);
	blake3_dual_neon_mix(v0[1], v0[6], v0[11], v0[12], m0[s[10]], m0[s[11]], v1[1], v1[6], v1[11], v1[12], m1[s[10]], m1[s[11]]);
	blake3_dual_neon_mix(v0[2], v0[7], v0[8], v0[13], m0[s[12]], m0[s[13]], v1[2], v1[7], v1[8], v1[13], m1[s[12]], m1[s[13]]);
	blake3_dual_neon_mix(v0[3], v0[4], v0[9], v0[14], m0[s[14]], m0[s[15]], v1[3], v1[4], v1[9], v1[14], m1[s[14]], m1[s[15]]);
}

/** @brief Hashes 8 contiguous 1024-byte BLAKE3 chunks (`8 KiB`) in parallel via dual-interleaved 4-lane AArch64 NEON! */
[[gnu::noinline]] inline void blake3_hash_eight_chunks_neon(
	::std::byte const *input, blake3_cv const &key, ::std::uint64_t counter, ::std::uint32_t flags, blake3_cv *out8) noexcept
{
	using V = blake_u32x4;
	V cv0[8], cv1[8];
	for (unsigned i{}; i != 8u; ++i)
	{
		cv0[i] = V{} + key.lane[i];
		cv1[i] = cv0[i];
	}
	V lows0{}, highs0{}, lows1{}, highs1{};
	for (unsigned i{}; i != 4u; ++i)
	{
		::std::uint64_t const c0{counter + i};
		::std::uint64_t const c1{counter + 4u + i};
		lows0[i] = static_cast<::std::uint32_t>(c0);
		highs0[i] = static_cast<::std::uint32_t>(c0 >> 32u);
		lows1[i] = static_cast<::std::uint32_t>(c1);
		highs1[i] = static_cast<::std::uint32_t>(c1 >> 32u);
	}
	for (unsigned block{}; block != 16u; ++block)
	{
		V m0[16], m1[16];
		for (unsigned group{}; group != 16u; group += 4u)
		{
			for (unsigned i{}; i != 4u; ++i)
			{
				auto const *in0{input + i * blake3_chunk_bytes + block * blake3_block_bytes + 4u * group};
				auto const *in1{input + (i + 4u) * blake3_chunk_bytes + block * blake3_block_bytes + 4u * group};
				if constexpr (::std::endian::native == ::std::endian::little)
				{
					crypto_copy_bytes(reinterpret_cast<::std::byte *>(&m0[group + i]), in0, sizeof(V));
					crypto_copy_bytes(reinterpret_cast<::std::byte *>(&m1[group + i]), in1, sizeof(V));
				}
				else
				{
					for (unsigned j{}; j != 4u; ++j)
					{
						m0[group + i][j] = crypto_load_le<::std::uint32_t>(in0 + 4u * j);
						m1[group + i][j] = crypto_load_le<::std::uint32_t>(in1 + 4u * j);
					}
				}
			}
			blake3_transpose(m0 + group);
			blake3_transpose(m1 + group);
		}
		V v0[16], v1[16];
		for (unsigned i{}; i != 8u; ++i)
		{
			v0[i] = cv0[i];
			v1[i] = cv1[i];
		}
		for (unsigned i{}; i != 4u; ++i)
		{
			v0[i + 8u] = V{} + blake_iv32[i];
			v1[i + 8u] = v0[i + 8u];
		}
		v0[12] = lows0;
		v1[12] = lows1;
		v0[13] = highs0;
		v1[13] = highs1;
		v0[14] = V{} + 64u;
		v1[14] = v0[14];
		V const blk_flags{V{} + (flags | (block == 0u ? blake3_chunk_start : 0u) | (block == 15u ? blake3_chunk_end : 0u))};
		v0[15] = blk_flags;
		v1[15] = blk_flags;

		blake3_dual_neon_round<0>(v0, m0, v1, m1);
		blake3_dual_neon_round<1>(v0, m0, v1, m1);
		blake3_dual_neon_round<2>(v0, m0, v1, m1);
		blake3_dual_neon_round<3>(v0, m0, v1, m1);
		blake3_dual_neon_round<4>(v0, m0, v1, m1);
		blake3_dual_neon_round<5>(v0, m0, v1, m1);
		blake3_dual_neon_round<6>(v0, m0, v1, m1);

		for (unsigned i{}; i != 8u; ++i)
		{
			cv0[i] = v0[i] ^ v0[i + 8u];
			cv1[i] = v1[i] ^ v1[i + 8u];
		}
	}
	blake3_transpose(cv0);
	blake3_transpose(cv0 + 4u);
	blake3_transpose(cv1);
	blake3_transpose(cv1 + 4u);
	for (unsigned i{}; i != 4u; ++i)
	{
		crypto_copy_bytes(reinterpret_cast<::std::byte *>(out8[i].lane), reinterpret_cast<::std::byte const *>(&cv0[i]), sizeof(V));
		crypto_copy_bytes(reinterpret_cast<::std::byte *>(out8[i].lane + 4u), reinterpret_cast<::std::byte const *>(&cv0[4u + i]), sizeof(V));
		crypto_copy_bytes(reinterpret_cast<::std::byte *>(out8[4u + i].lane), reinterpret_cast<::std::byte const *>(&cv1[i]), sizeof(V));
		crypto_copy_bytes(reinterpret_cast<::std::byte *>(out8[4u + i].lane + 4u), reinterpret_cast<::std::byte const *>(&cv1[4u + i]), sizeof(V));
	}
}
#endif

#ifdef FAST_IO_DETAIL_BLAKE3_AVX2_PAIR
#include "blake3_avx2_pair.h"
#include "blake3_avx2_four.h"
#endif

#ifdef FAST_IO_DETAIL_BLAKE3_AVX2_EIGHT
/** @brief Selects the left or right child from each adjacent pair of lanes. */
template <unsigned Side>
inline blake_u32x8 blake3_parent_words(blake_u32x8 first, blake_u32x8 second) noexcept
{
	auto const paired{__builtin_shufflevector(first, second, Side, Side + 2u, 8u + Side, 10u + Side,
											  4u + Side, 6u + Side, 12u + Side, 14u + Side)};
	return __builtin_shufflevector(paired, paired, 0, 1, 4, 5, 2, 3, 6, 7);
}

/**
 * @brief Reduces a complete aligned subtree in eight-lane word order.
 * @details Two groups of eight children form one group of eight parents.
 * The first half of the parent message selects even child lanes and the
 * second half selects odd lanes. This retains the left-to-right sequence
 * when compacting consecutive groups. Only the final group of eight
 * values is transposed for the remaining top levels. The last parent
 * stays uncompressed so the caller can still apply ROOT to it.
 * @param first Start of the complete subtree.
 * @param key Initial chaining words for the selected domain.
 * @param counter Chunk number of the first leaf.
 * @param flags Base domain flags for leaves and parents.
 * @param available Number of readable bytes starting at first.
 * @details Prefetch starts of the first two blocks of every chunk in
 * the following batch when it fits in the remaining span. This can
 * include the first batch of the next subtree. A group occupies
 * eight complete chunks, so every hinted address is in the span.
 */
template <unsigned Level>
[[gnu::noinline]] inline blake3_node blake3_avx2_subtree(::std::byte const *first,
														 blake3_cv const &key, ::std::uint64_t counter, ::std::uint32_t flags,
														 ::std::size_t available) noexcept
{
	static_assert(3u <= Level && Level <= 6u);
	constexpr auto groups{::std::size_t{1} << (Level - 3u)};
	constexpr auto group_bytes{8u * blake3_chunk_bytes};
	auto const available_groups{available / group_bytes};
	alignas(32) blake_u32x8 values[groups][8];
	blake3_avx2_workspace work;
	for (::std::size_t i{}; i != groups; ++i)
	{
		if (i + 1u < available_groups)
		{
			// Request the cache lines at the first two block starts.
			auto const *next{first + (i + 1u) * group_bytes};
			for (unsigned j{}; j != 8u; ++j)
			{
				auto const *chunk{next + j * blake3_chunk_bytes};
				__builtin_prefetch(chunk, 0, 2);
				__builtin_prefetch(chunk + blake3_block_bytes, 0, 2);
			}
		}
		::std::byte const *inputs[8];
		for (unsigned j{}; j != 8u; ++j)
		{
			inputs[j] = first + (8u * i + j) * blake3_chunk_bytes;
		}
		blake3_avx2_init<false>(work, key, counter + 8u * i, flags, values[i]);
		blake3_avx2_eight_words(work, inputs);
	}
	for (auto count{groups}; count > 1u; count >>= 1u)
	{
		for (::std::size_t i{}; i != count / 2u; ++i)
		{
			for (unsigned j{}; j != 8u; ++j)
			{
				auto const left{values[2u * i][j]}, right{values[2u * i + 1u][j]};
				work.message[j] = blake3_parent_words<0>(left, right);
				work.message[8u + j] = blake3_parent_words<1>(left, right);
			}
			blake3_avx2_init<true>(work, key, 0u, flags, values[i]);
			blake3_avx2_eight_words(work, nullptr);
		}
	}
	blake3_transpose(values[0]);
	blake3_cv out[8];
	for (unsigned j{}; j != 8u; ++j)
	{
		::fast_io::details::my_memcpy(out[j].lane, values[0] + j, sizeof(blake3_cv));
	}
	return blake3_reduce_eight(out, key, flags);
}

#endif

} // namespace fast_io::details
#endif
