#pragma once

/*
 * ============================================================================
 * UNIFIED RANDOM-ACCESS I/O OPERATIONS & POINTER-CONVERGING CPO NETWORK
 * ============================================================================
 *
 * Design Principles:
 * ------------------
 * 1. Pointer-Converging Template Architecture ("往指针靠拢的模板"):
 *    Every outer generic entry point (`random_read_at`, `random_write_at`,
 *    `random_stream_write_at`, `random_scatter_write_at`, `random_print_at`,
 *    `random_scan_at`, `random_transcode_at`) immediately normalizes `Src`/`Dst`
 *    into either raw pointers (`std::byte*` / `std::byte const*`) or a lightweight
 *    register-passed `io_observer` (`int fd` / `void* handle`), collapsing N x M
 *    type instantiations into shared type-erased/pointer leaf routines!
 *
 * 2. VTune-Driven Non-Temporal Streaming Stores (`VMOVNTDQ` / `MOVNTDQ`):
 *    On x86-64 (AVX-512 / AVX2 / SSE2), `non_temporal_copy_bytes` writes 64-byte
 *    cache lines via write-combining buffers without Read-For-Ownership (RFO)
 *    cache-line fills when writing large anonymous/private buffers (> L3/2).
 *    Note: On Linux `tmpfs`/`MAP_SHARED` uninitialized pages where first touch
 *    faults page-cache folios in kernel, standard AVX2/rep-movsb WB copy is kept
 *    unless explicitly invoked via `random_stream_write_at` or pre-faulted arena.
 */

#if (defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86)) && \
	(defined(__SSE2__) || defined(_M_X64) || (defined(_M_IX86_FP) && _M_IX86_FP >= 2))
#if __has_include(<immintrin.h>)
#include <immintrin.h>
#define FAST_IO_HAS_X86_NT_STREAM 1
#endif
#endif

namespace fast_io
{

namespace details
{

template <typename S>
concept normalized_positioned_byte_input =
	::fast_io::operations::decay::defines::has_pread_some_bytes_underflow_define<S> ||
	::fast_io::operations::decay::defines::has_pread_all_bytes_underflow_define<S>;

template <typename S>
concept normalized_positioned_byte_output =
	::fast_io::operations::decay::defines::has_pwrite_some_bytes_overflow_define<S> ||
	::fast_io::operations::decay::defines::has_pwrite_all_bytes_overflow_define<S>;

/**
 * @brief Pointer-converged leaf: Non-temporal cache-bypass memory copy (`VMOVNTDQ` / `MOVNTDQ` + `SFENCE`).
 * @details Eliminates 50% DRAM Read-For-Ownership (RFO) traffic when destination exceeds L3 cache.
 */
inline void non_temporal_copy_bytes_leaf(::std::byte *__restrict dst, ::std::byte const *__restrict src, ::std::size_t count) noexcept
{
	if (count == 0u)
	{
		return;
	}
#if defined(FAST_IO_HAS_X86_NT_STREAM)
	if (count >= 262144u)
	{
#if defined(__AVX512F__)
		::std::uintptr_t const addr{reinterpret_cast<::std::uintptr_t>(dst)};
		::std::size_t const misalign{addr & 63u};
		if (misalign != 0u)
		{
			::std::size_t const head{64u - misalign};
			::fast_io::details::non_overlapped_copy_n(src, head, dst);
			dst += head;
			src += head;
			count -= head;
		}
		while (count >= 256u)
		{
			_mm_prefetch(reinterpret_cast<char const *>(src + 512u), _MM_HINT_NTA);
			__m512i const v0{_mm512_loadu_si512(reinterpret_cast<void const *>(src + 0u))};
			__m512i const v1{_mm512_loadu_si512(reinterpret_cast<void const *>(src + 64u))};
			__m512i const v2{_mm512_loadu_si512(reinterpret_cast<void const *>(src + 128u))};
			__m512i const v3{_mm512_loadu_si512(reinterpret_cast<void const *>(src + 192u))};
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst + 0u), v0);
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst + 64u), v1);
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst + 128u), v2);
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst + 192u), v3);
			src += 256u;
			dst += 256u;
			count -= 256u;
		}
		while (count >= 64u)
		{
			__m512i const v0{_mm512_loadu_si512(reinterpret_cast<void const *>(src))};
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst), v0);
			src += 64u;
			dst += 64u;
			count -= 64u;
		}
#else
		::std::uintptr_t const addr{reinterpret_cast<::std::uintptr_t>(dst)};
		::std::size_t const misalign{addr & 31u};
		if (misalign != 0u)
		{
			::std::size_t const head{32u - misalign};
			::fast_io::details::non_overlapped_copy_n(src, head, dst);
			dst += head;
			src += head;
			count -= head;
		}
#if defined(__AVX2__)
		while (count >= 128u)
		{
			_mm_prefetch(reinterpret_cast<char const *>(src + 512u), _MM_HINT_NTA);
			__m256i const v0{_mm256_loadu_si256(reinterpret_cast<__m256i const *>(src + 0u))};
			__m256i const v1{_mm256_loadu_si256(reinterpret_cast<__m256i const *>(src + 32u))};
			__m256i const v2{_mm256_loadu_si256(reinterpret_cast<__m256i const *>(src + 64u))};
			__m256i const v3{_mm256_loadu_si256(reinterpret_cast<__m256i const *>(src + 96u))};
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst + 0u), v0);
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst + 32u), v1);
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst + 64u), v2);
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst + 96u), v3);
			src += 128u;
			dst += 128u;
			count -= 128u;
		}
		while (count >= 32u)
		{
			__m256i const v0{_mm256_loadu_si256(reinterpret_cast<__m256i const *>(src))};
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst), v0);
			src += 32u;
			dst += 32u;
			count -= 32u;
		}
#else
		while (count >= 64u)
		{
			__m128i const v0{_mm_loadu_si128(reinterpret_cast<__m128i const *>(src + 0u))};
			__m128i const v1{_mm_loadu_si128(reinterpret_cast<__m128i const *>(src + 16u))};
			__m128i const v2{_mm_loadu_si128(reinterpret_cast<__m128i const *>(src + 32u))};
			__m128i const v3{_mm_loadu_si128(reinterpret_cast<__m128i const *>(src + 48u))};
			_mm_stream_si128(reinterpret_cast<__m128i *>(dst + 0u), v0);
			_mm_stream_si128(reinterpret_cast<__m128i *>(dst + 16u), v1);
			_mm_stream_si128(reinterpret_cast<__m128i *>(dst + 32u), v2);
			_mm_stream_si128(reinterpret_cast<__m128i *>(dst + 48u), v3);
			src += 64u;
			dst += 64u;
			count -= 64u;
		}
#endif
#endif
		_mm_sfence();
		if (count != 0u)
		{
			::fast_io::details::non_overlapped_copy_n(src, count, dst);
		}
		return;
	}
#endif
	::fast_io::details::non_overlapped_copy_n(src, count, dst);
}

/**
 * @brief Pointer-converged leaf: Non-temporal cache-bypass memory fill (`VMOVNTDQ` + `SFENCE`).
 * @details Eliminates 50% DRAM Read-For-Ownership (RFO) bus traffic when zeroing/filling > L3/2 arenas!
 */
inline void non_temporal_fill_bytes_leaf(::std::byte *dst, ::std::byte byte_val, ::std::size_t count) noexcept
{
	if (count == 0u)
	{
		return;
	}
#if defined(FAST_IO_HAS_X86_NT_STREAM)
	if (count >= 262144u)
	{
		char const ch{static_cast<char>(byte_val)};
#if defined(__AVX512F__)
		::std::uintptr_t const addr{reinterpret_cast<::std::uintptr_t>(dst)};
		::std::size_t const misalign{addr & 63u};
		if (misalign != 0u)
		{
			::std::size_t const head{64u - misalign};
			::fast_io::freestanding::my_memset(dst, static_cast<unsigned char>(byte_val), head);
			dst += head;
			count -= head;
		}
		__m512i const vfill{_mm512_set1_epi8(ch)};
		while (count >= 256u)
		{
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst + 0u), vfill);
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst + 64u), vfill);
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst + 128u), vfill);
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst + 192u), vfill);
			dst += 256u;
			count -= 256u;
		}
		while (count >= 64u)
		{
			_mm512_stream_si512(reinterpret_cast<__m512i *>(dst), vfill);
			dst += 64u;
			count -= 64u;
		}
#else
		::std::uintptr_t const addr{reinterpret_cast<::std::uintptr_t>(dst)};
		::std::size_t const misalign{addr & 31u};
		if (misalign != 0u)
		{
			::std::size_t const head{32u - misalign};
			::fast_io::freestanding::my_memset(dst, static_cast<unsigned char>(byte_val), head);
			dst += head;
			count -= head;
		}
#if defined(__AVX2__)
		__m256i const vfill{_mm256_set1_epi8(ch)};
		while (count >= 128u)
		{
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst + 0u), vfill);
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst + 32u), vfill);
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst + 64u), vfill);
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst + 96u), vfill);
			dst += 128u;
			count -= 128u;
		}
		while (count >= 32u)
		{
			_mm256_stream_si256(reinterpret_cast<__m256i *>(dst), vfill);
			dst += 32u;
			count -= 32u;
		}
#else
		__m128i const vfill{_mm_set1_epi8(ch)};
		while (count >= 64u)
		{
			_mm_stream_si128(reinterpret_cast<__m128i *>(dst + 0u), vfill);
			_mm_stream_si128(reinterpret_cast<__m128i *>(dst + 16u), vfill);
			_mm_stream_si128(reinterpret_cast<__m128i *>(dst + 32u), vfill);
			_mm_stream_si128(reinterpret_cast<__m128i *>(dst + 48u), vfill);
			dst += 64u;
			count -= 64u;
		}
#endif
#endif
		_mm_sfence();
		if (count != 0u)
		{
			::fast_io::freestanding::my_memset(dst, static_cast<unsigned char>(byte_val), count);
		}
		return;
	}
#endif
	::fast_io::freestanding::my_memset(dst, static_cast<unsigned char>(byte_val), count);
}

inline constexpr void random_bounds_verify(::std::size_t total, ::std::size_t offset, ::std::size_t count) noexcept
{
	if (offset > total || count > total - offset) [[unlikely]]
	{
		::fast_io::fast_terminate();
	}
}

} // namespace details

/** @brief Tier R1 Concept: Stream object whose normalized byte observer supports stateless `pread`. */
template <typename T>
concept positioned_byte_input_device =
	!random_input_view<T> &&
	::fast_io::operations::defines::has_input_or_io_stream_ref_define<T> &&
	requires(T &&t) {
		requires ::fast_io::details::normalized_positioned_byte_input<
			::std::remove_cvref_t<decltype(::fast_io::operations::input_stream_ref(t))>>;
	};

/** @brief Tier R1 Concept: Stream object whose normalized byte observer supports stateless `pwrite`. */
template <typename T>
concept positioned_byte_output_device =
	!random_output_arena<T> &&
	::fast_io::operations::defines::has_output_or_io_stream_ref_define<T> &&
	requires(T &&t) {
		requires ::fast_io::details::normalized_positioned_byte_output<
			::std::remove_cvref_t<decltype(::fast_io::operations::output_stream_ref(t))>>;
	};

/** @brief Tier R2 Concept: Unified Random-Access Readable Source (Tier R0 `random_input_view` U Tier R1 `positioned_byte_input_device`). */
template <typename T>
concept random_readable_source = random_input_view<T> || positioned_byte_input_device<T>;

/** @brief Tier R2 Concept: Unified Random-Access Writable Sink (Tier R0 `random_output_arena` U Tier R1 `positioned_byte_output_device`). */
template <typename T>
concept random_writable_sink = random_output_arena<T> || positioned_byte_output_device<T>;

struct random_scan_result
{
	::std::size_t next_offset{};
	bool matched{};
};

namespace operations
{

namespace decay
{

inline constexpr void random_read_at_ptr_decay(::std::byte const *src_base, ::std::size_t src_total,
											   ::std::size_t offset, ::std::byte *dst, ::std::size_t count) noexcept
{
	::fast_io::details::random_bounds_verify(src_total, offset, count);
	if (count != 0u) [[likely]]
	{
		::fast_io::details::non_overlapped_copy_n(src_base + offset, count, dst);
	}
}

inline constexpr void random_write_at_ptr_decay(::std::byte *dst_base, ::std::size_t dst_total,
												::std::size_t offset, ::std::byte const *src, ::std::size_t count) noexcept
{
	::fast_io::details::random_bounds_verify(dst_total, offset, count);
	if (count != 0u) [[likely]]
	{
		::fast_io::details::non_overlapped_copy_n(src, count, dst_base + offset);
	}
}

inline void random_stream_write_at_ptr_decay(::std::byte *dst_base, ::std::size_t dst_total,
											 ::std::size_t offset, ::std::byte const *src, ::std::size_t count) noexcept
{
	::fast_io::details::random_bounds_verify(dst_total, offset, count);
	if (count != 0u) [[likely]]
	{
		::fast_io::details::non_temporal_copy_bytes_leaf(dst_base + offset, src, count);
	}
}

inline constexpr void random_fill_at_ptr_decay(::std::byte *dst_base, ::std::size_t dst_total,
											   ::std::size_t offset, ::std::byte byte_value, ::std::size_t count) noexcept
{
	::fast_io::details::random_bounds_verify(dst_total, offset, count);
	if (count == 0u)
	{
		return;
	}
	if (::std::is_constant_evaluated())
	{
		for (::std::size_t i{}; i != count; ++i)
		{
			dst_base[offset + i] = byte_value;
		}
	}
	else
	{
		::fast_io::freestanding::my_memset(dst_base + offset, static_cast<unsigned char>(byte_value), count);
	}
}

inline constexpr void random_scatter_write_at_ptr_decay(
	::std::byte *dst_base, ::std::size_t dst_total,
	::std::size_t offset, ::fast_io::io_scatter_t const *scatters, ::std::size_t n) noexcept
{
	::std::size_t total{};
	for (::std::size_t i{}; i != n; ++i)
	{
		::std::size_t const len{scatters[i].len};
		if (SIZE_MAX - total < len) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		total += len;
	}
	::fast_io::details::random_bounds_verify(dst_total, offset, total);
	if (total != 0u) [[likely]]
	{
		::fast_io::details::scatter_copy_nonempty_to_bytes(scatters, n, dst_base + offset);
	}
}

} // namespace decay

/** @brief Projects `[offset, offset + count)` of a `random_output_arena` into a canonical `random_arena_view`. */
template <::fast_io::random_output_arena Arena>
[[nodiscard]] inline constexpr ::fast_io::random_arena_view
random_subarena(Arena &&arena, ::std::size_t offset, ::std::size_t count) noexcept
{
	::std::size_t const total{::fast_io::random_output_size(arena)};
	::fast_io::details::random_bounds_verify(total, offset, count);
	::std::byte *base{::fast_io::random_output_data(arena)};
	return {base == nullptr ? nullptr : base + offset, count};
}

template <::fast_io::random_output_arena Arena>
[[nodiscard]] inline constexpr ::fast_io::random_arena_view
random_subarena_unchecked(Arena &&arena, ::std::size_t offset, ::std::size_t count) noexcept
{
	return {::fast_io::random_output_data(arena) + offset, count};
}

/** @brief Projects `[offset, offset + count)` of a `random_input_view`, preserving tail SIMD padding. */
template <::fast_io::random_input_view View>
[[nodiscard]] inline constexpr ::fast_io::random_const_view
random_subview(View const &view, ::std::size_t offset, ::std::size_t count) noexcept
{
	::std::size_t const total{::fast_io::random_input_size(view)};
	::fast_io::details::random_bounds_verify(total, offset, count);
	::std::size_t extra_pad{};
	if constexpr (::fast_io::padded_random_input_view<View>)
	{
		extra_pad = contiguous_range_padding_size(view);
	}
	::std::byte const *base{::fast_io::random_input_data(view)};
	::std::size_t const rem_after{total - (offset + count)};
	return {base == nullptr ? nullptr : base + offset, count, rem_after + extra_pad};
}

template <::fast_io::random_input_view View>
[[nodiscard]] inline constexpr ::fast_io::random_const_view
random_subview_unchecked(View const &view, ::std::size_t offset, ::std::size_t count) noexcept
{
	::std::size_t const total{::fast_io::random_input_size(view)};
	::std::size_t extra_pad{};
	if constexpr (::fast_io::padded_random_input_view<View>)
	{
		extra_pad = contiguous_range_padding_size(view);
	}
	return {::fast_io::random_input_data(view) + offset, count, (total - (offset + count)) + extra_pad};
}

/** @brief Functorial Bridge Phi_out: Projects a subarena into `basic_obuffer_view<Char>` for `print`/`transcode`/`async`. */
template <::std::integral Char = char, ::fast_io::random_output_arena Arena>
[[nodiscard]] inline constexpr ::fast_io::basic_obuffer_view<Char>
random_obuffer_slice(Arena &&arena, ::std::size_t byte_offset, ::std::size_t max_chars) noexcept
{
	::std::size_t const byte_len{::fast_io::details::intrinsics::mul_or_overflow_die(max_chars, sizeof(Char))};
	auto const sub{random_subarena(arena, byte_offset, byte_len)};
	auto *first{reinterpret_cast<Char *>(sub.ptr)};
	return ::fast_io::basic_obuffer_view<Char>{first, first == nullptr ? nullptr : first + max_chars};
}

/** @brief Functorial Bridge Phi_in: Projects a random input slice into `basic_padded_ibuffer_view<Char>` or `basic_ibuffer_view<Char>`. */
template <::std::integral Char = char, ::fast_io::random_input_view View>
[[nodiscard]] inline constexpr auto
random_ibuffer_slice(View const &view, ::std::size_t byte_offset, ::std::size_t char_count) noexcept
{
	::std::size_t const byte_len{::fast_io::details::intrinsics::mul_or_overflow_die(char_count, sizeof(Char))};
	auto const sub{random_subview(view, byte_offset, byte_len)};
	auto const *first{reinterpret_cast<Char const *>(sub.ptr)};
	auto const *last{first == nullptr ? nullptr : first + char_count};
	if constexpr (::fast_io::padded_random_input_view<View> || sizeof(Char) == 1u)
	{
		return ::fast_io::basic_padded_ibuffer_view<Char>{first, last, sub.tail_padding / sizeof(Char)};
	}
	else
	{
		return ::fast_io::basic_ibuffer_view<Char>{first, last};
	}
}

/** @brief Reads exact `count` bytes from `offset` without mutating any shared stream cursor. */
template <::fast_io::random_readable_source Src>
inline constexpr void random_read_at(Src &&src, ::std::size_t offset, void *dst, ::std::size_t count)
{
	if constexpr (::fast_io::random_input_view<Src>)
	{
		decay::random_read_at_ptr_decay(
			::fast_io::random_input_data(src), ::fast_io::random_input_size(src),
			offset, static_cast<::std::byte *>(dst), count);
	}
	else
	{
		if (count == 0u)
		{
			return;
		}
		decltype(auto) inref{::fast_io::operations::input_stream_ref(src)};
		auto *first{static_cast<::std::byte *>(dst)};
		::fast_io::operations::decay::pread_all_bytes_decay(
			inref, first, first + count, static_cast<::fast_io::intfpos_t>(offset));
	}
}

/** @brief Writes exact `count` bytes at `offset` (0 syscalls on `random_output_arena`, 1 `pwrite` on positioned file). */
template <::fast_io::random_writable_sink Dst>
inline constexpr void random_write_at(Dst &&dst, ::std::size_t offset, void const *src, ::std::size_t count)
{
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		decay::random_write_at_ptr_decay(
			::fast_io::random_output_data(dst), ::fast_io::random_output_size(dst),
			offset, static_cast<::std::byte const *>(src), count);
	}
	else
	{
		if (count == 0u)
		{
			return;
		}
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		auto const *first{static_cast<::std::byte const *>(src)};
		::fast_io::operations::decay::pwrite_all_bytes_decay(
			outref, first, first + count, static_cast<::fast_io::intfpos_t>(offset));
	}
}

/**
 * @brief Cache-bypassing non-temporal write (`VMOVNTDQ`) for large streaming writes into pre-faulted / anonymous arenas.
 */
template <::fast_io::random_writable_sink Dst>
inline void random_stream_write_at(Dst &&dst, ::std::size_t offset, void const *src, ::std::size_t count)
{
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		decay::random_stream_write_at_ptr_decay(
			::fast_io::random_output_data(dst), ::fast_io::random_output_size(dst),
			offset, static_cast<::std::byte const *>(src), count);
	}
	else
	{
		random_write_at(::std::forward<Dst>(dst), offset, src, count);
	}
}

/** @brief Fills `[offset, offset + count)` with `byte_value` (e.g. linker NOP/zero section padding). */
template <::fast_io::random_writable_sink Dst>
inline constexpr void random_fill_at(Dst &&dst, ::std::size_t offset, ::std::byte byte_value, ::std::size_t count)
{
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		decay::random_fill_at_ptr_decay(
			::fast_io::random_output_data(dst), ::fast_io::random_output_size(dst),
			offset, byte_value, count);
	}
	else
	{
		if (count == 0u)
		{
			return;
		}
		alignas(64)::std::byte block[4096];
		::std::size_t const init_len{count < sizeof(block) ? count : sizeof(block)};
		for (::std::size_t i{}; i != init_len; ++i)
		{
			block[i] = byte_value;
		}
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		::std::size_t rem{count};
		::fast_io::intfpos_t pos{static_cast<::fast_io::intfpos_t>(offset)};
		while (rem != 0u)
		{
			::std::size_t const chunk{rem < sizeof(block) ? rem : sizeof(block)};
			::fast_io::operations::decay::pwrite_all_bytes_decay(outref, block, block + chunk, pos);
			pos = ::fast_io::fposoffadd_nonegative(pos, chunk);
			rem -= chunk;
		}
	}
}

/** @brief Gathers bytes starting at `offset` into `scatters[0..n)`. */
template <::fast_io::random_readable_source Src>
inline constexpr void random_scatter_read_at(
	Src &&src, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters, ::std::size_t n)
{
	if (n == 0u)
	{
		return;
	}
	if constexpr (::fast_io::random_input_view<Src>)
	{
		::std::byte const *base{::fast_io::random_input_data(src)};
		::std::size_t const total{::fast_io::random_input_size(src)};
		::std::size_t cur{offset};
		for (::std::size_t i{}; i != n; ++i)
		{
			auto const [sbase, len] = scatters[i];
			if (len != 0u)
			{
				decay::random_read_at_ptr_decay(base, total, cur, static_cast<::std::byte *>(const_cast<void *>(sbase)), len);
				cur += len;
			}
		}
	}
	else
	{
		decltype(auto) inref{::fast_io::operations::input_stream_ref(src)};
		::fast_io::operations::decay::scatter_pread_all_bytes_decay(
			inref, scatters, n, static_cast<::fast_io::intfpos_t>(offset));
	}
}

/** @brief Scatters `scatters[0..n)` contiguously starting at `offset` (0 syscalls on arena, Theorem-11 `pwrite`/`pwritev` on device). */
template <::fast_io::random_writable_sink Dst>
inline constexpr void random_scatter_write_at(
	Dst &&dst, ::std::size_t offset, ::fast_io::io_scatter_t const *scatters, ::std::size_t n)
{
	if (n == 0u)
	{
		return;
	}
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		decay::random_scatter_write_at_ptr_decay(
			::fast_io::random_output_data(dst), ::fast_io::random_output_size(dst),
			offset, scatters, n);
	}
	else
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(dst)};
		::fast_io::operations::decay::scatter_pwrite_all_bytes_decay(
			outref, scatters, n, static_cast<::fast_io::intfpos_t>(offset));
	}
}

/** @brief Formats `args...` at `byte_offset` using the full `print` CPO pipeline and returns the ending byte offset. */
template <bool line = false, ::std::integral Char = char, ::fast_io::random_writable_sink Dst, typename... Args>
inline constexpr ::std::size_t random_print_at_freestanding(Dst &&dst, ::std::size_t byte_offset, Args &&...args)
{
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		::std::size_t const total{::fast_io::random_output_size(dst)};
		if (byte_offset > total) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		::std::size_t const avail_chars{(total - byte_offset) / sizeof(Char)};
		auto view{random_obuffer_slice<Char>(dst, byte_offset, avail_chars)};
		::fast_io::operations::print_freestanding<line>(view, ::std::forward<Args>(args)...);
		return byte_offset + view.size() * sizeof(Char);
	}
	else
	{
		alignas(64) Char stack_chars[4096u / sizeof(Char) == 0u ? 1u : 4096u / sizeof(Char)];
		::fast_io::basic_obuffer_view<Char> view{stack_chars, stack_chars + (sizeof(stack_chars) / sizeof(Char))};
		::fast_io::operations::print_freestanding<line>(view, ::std::forward<Args>(args)...);
		::std::size_t const written_bytes{view.size() * sizeof(Char)};
		random_write_at(dst, byte_offset, view.data(), written_bytes);
		return byte_offset + written_bytes;
	}
}

template <::std::integral Char = char, ::fast_io::random_writable_sink Dst, typename... Args>
inline constexpr ::std::size_t random_print_at(Dst &&dst, ::std::size_t byte_offset, Args &&...args)
{
	return random_print_at_freestanding<false, Char>(::std::forward<Dst>(dst), byte_offset, ::std::forward<Args>(args)...);
}

template <::std::integral Char = char, ::fast_io::random_writable_sink Dst, typename... Args>
inline constexpr ::std::size_t random_println_at(Dst &&dst, ::std::size_t byte_offset, Args &&...args)
{
	return random_print_at_freestanding<true, Char>(::std::forward<Dst>(dst), byte_offset, ::std::forward<Args>(args)...);
}

namespace random_scan_details
{

template <::std::unsigned_integral U>
[[nodiscard]] inline constexpr ::std::size_t try_swar_scan_unsigned_base10(
	char const *base, ::std::size_t total, ::std::size_t pos, U &out_val) noexcept
{
	while (pos < total)
	{
		unsigned char const c{static_cast<unsigned char>(base[pos])};
		if (c == ' ' || c == '\n' || c == '\r' || c == '\t')
		{
			++pos;
		}
		else
		{
			break;
		}
	}
	if (pos >= total)
	{
		return SIZE_MAX;
	}
	unsigned char const first_d{static_cast<unsigned char>(static_cast<unsigned char>(base[pos]) - static_cast<unsigned char>('0'))};
	if (first_d > 9u)
	{
		return SIZE_MAX;
	}
	U acc{};
#if defined(__LITTLE_ENDIAN__) || (defined(__BYTE_ORDER__) && __BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__)
	if (!::std::is_constant_evaluated() && sizeof(U) >= 8u && total - pos >= 8u)
	{
		::std::uint_least64_t chunk{};
		__builtin_memcpy(__builtin_addressof(chunk), base + pos, 8u);
		::std::uint_least64_t const sub{chunk - 0x3030303030303030ULL};
		::std::uint_least64_t const hi{0x3939393939393939ULL - chunk};
		if (((sub | hi) & 0x8080808080808080ULL) == 0ULL)
		{
			// Classic SWAR 8-digit little-endian decimal reduction in 3 parallel multiply-add stages:
			// Stage 1: pair(d0,d1)=d0*10+d1, pair(d2,d3)=d2*10+d3, pair(d4,d5)=d4*10+d5, pair(d6,d7)=d6*10+d7
			::std::uint_least64_t v{
				((sub & 0x00FF00FF00FF00FFULL) * 10ULL) + ((sub >> 8u) & 0x00FF00FF00FF00FFULL)};
			// Stage 2: quad(d0..d3)=pair0*100+pair1, quad(d4..d7)=pair2*100+pair3
			v = ((v & 0x0000FFFF0000FFFFULL) * 100ULL) + ((v >> 16u) & 0x0000FFFF0000FFFFULL);
			// Stage 3: oct(d0..d7)=quad0*10000+quad1
			v = ((v & 0xFFFFFFFFULL) * 10000ULL) + (v >> 32u);
			acc = static_cast<U>(v);
			pos += 8u;
			if (pos < total)
			{
				unsigned char const next_d{static_cast<unsigned char>(static_cast<unsigned char>(base[pos]) - static_cast<unsigned char>('0'))};
				if (next_d <= 9u)
				{
					// Potential >= 9 digit integer (up to 20 digits): continue scalar accumulation with overflow check
					::std::size_t const start_rem{pos};
					while (pos < total)
					{
						unsigned char const d{static_cast<unsigned char>(static_cast<unsigned char>(base[pos]) - static_cast<unsigned char>('0'))};
						if (d > 9u)
						{
							break;
						}
						if (pos - start_rem >= 11u) [[unlikely]]
						{
							return SIZE_MAX; // fallback to full overflow-exact scanner for >= 20 digits
						}
						acc = static_cast<U>(acc * 10u + d);
						++pos;
					}
				}
			}
			out_val = acc;
			return pos;
		}
	}
#endif
	::std::size_t digits{};
	while (pos < total)
	{
		unsigned char const d{static_cast<unsigned char>(static_cast<unsigned char>(base[pos]) - static_cast<unsigned char>('0'))};
		if (d > 9u)
		{
			break;
		}
		++digits;
		if (digits >= ::std::numeric_limits<U>::digits10 + 1u) [[unlikely]]
		{
			return SIZE_MAX;
		}
		acc = static_cast<U>(acc * 10u + d);
		++pos;
	}
	out_val = acc;
	return pos;
}

} // namespace random_scan_details

/** @brief Scans `args...` starting at `byte_offset` of a `random_input_view` and returns the new byte offset. */
template <::std::integral Char = char, ::fast_io::random_input_view Src, typename... Args>
inline constexpr ::std::size_t random_scan_at(Src const &src, ::std::size_t byte_offset, Args &&...args)
	FAST_IO_HERBCEPTIONS_THROWS
{
	::std::size_t const total{::fast_io::random_input_size(src)};
	if (byte_offset > total) [[unlikely]]
	{
		::fast_io::fast_terminate();
	}
	if constexpr (::std::same_as<Char, char> && sizeof...(Args) == 1u)
	{
		using first_arg_t = ::std::tuple_element_t<0u, ::std::tuple<Args...>>;
		if constexpr (::std::is_lvalue_reference_v<first_arg_t> &&
					  !::std::is_const_v<::std::remove_reference_t<first_arg_t>> &&
					  ::std::unsigned_integral<::std::remove_reference_t<first_arg_t>> &&
					  !::std::same_as<::std::remove_reference_t<first_arg_t>, bool>)
		{
			auto const fast_next{random_scan_details::try_swar_scan_unsigned_base10(
				reinterpret_cast<char const *>(::fast_io::random_input_data(src)),
				total, byte_offset, args...)};
			if (fast_next != SIZE_MAX) [[likely]]
			{
				return fast_next;
			}
		}
	}
	::std::size_t const avail_chars{(total - byte_offset) / sizeof(Char)};
	auto view{random_ibuffer_slice<Char>(src, byte_offset, avail_chars)};
	::fast_io::operations::scan_explicit(view, ::std::forward<Args>(args)...);
	::std::size_t const consumed_bytes{static_cast<::std::size_t>(view.curr_ptr - view.begin_ptr) * sizeof(Char)};
	return byte_offset + consumed_bytes;
}

#ifndef FAST_IO_DISABLE_CODECVT
/**
 * @brief Direct zero-allocation codecvt transcoding from `[src_First, src_Last)` into `dst` starting at `dst_byte_offset`.
 * @return Ending byte offset in `dst`.
 */
template <
	::fast_io::encoding_scheme SrcScheme = ::fast_io::encoding_scheme::execution_charset,
	::fast_io::encoding_scheme DstScheme = ::fast_io::encoding_scheme::execution_charset,
	::std::integral DstChar = char,
	::std::integral SrcChar,
	::fast_io::random_writable_sink Dst>
inline constexpr ::std::size_t random_transcode_at(
	Dst &&dst, ::std::size_t dst_byte_offset, SrcChar const *src_first, SrcChar const *src_last)
{
	if (src_first == src_last)
	{
		return dst_byte_offset;
	}
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		::std::size_t const total{::fast_io::random_output_size(dst)};
		if (dst_byte_offset > total) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		auto *out_begin{reinterpret_cast<DstChar *>(::fast_io::random_output_data(dst) + dst_byte_offset)};
		::std::size_t const max_dst_chars{(total - dst_byte_offset) / sizeof(DstChar)};
		auto *out_end{::fast_io::details::codecvt::general_code_cvt_full<SrcScheme, DstScheme>(src_first, src_last, out_begin)};
		::std::size_t const produced_chars{static_cast<::std::size_t>(out_end - out_begin)};
		if (produced_chars > max_dst_chars) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		return dst_byte_offset + produced_chars * sizeof(DstChar);
	}
	else
	{
		return random_print_at<DstChar>(
			::std::forward<Dst>(dst),
			dst_byte_offset,
			::fast_io::mnp::code_cvt<SrcScheme, DstScheme>(::fast_io::mnp::os_c_str_with_known_size(
				src_first, static_cast<::std::size_t>(src_last - src_first))));
	}
}
#endif

/** @brief Transfers exact `byte_count` bytes from `(src, src_offset)` to `(dst, dst_offset)` with optimal zero-copy path. */
template <::fast_io::random_writable_sink Dst, ::fast_io::random_readable_source Src>
inline constexpr void random_transmit_at(
	Dst &&dst, ::std::size_t dst_offset, Src &&src, ::std::size_t src_offset, ::std::size_t byte_count)
{
	if (byte_count == 0u)
	{
		return;
	}
	if constexpr (::fast_io::random_output_arena<Dst> && ::fast_io::random_input_view<Src>)
	{
		auto const dsub{random_subarena(dst, dst_offset, byte_count)};
		auto const ssub{random_subview(src, src_offset, byte_count)};
		::fast_io::details::non_overlapped_copy_n(ssub.ptr, byte_count, dsub.ptr);
	}
	else if constexpr (::fast_io::random_output_arena<Dst>)
	{
		auto const dsub{random_subarena(dst, dst_offset, byte_count)};
		random_read_at(src, src_offset, dsub.ptr, byte_count);
	}
	else if constexpr (::fast_io::random_input_view<Src>)
	{
		auto const ssub{random_subview(src, src_offset, byte_count)};
		random_write_at(dst, dst_offset, ssub.ptr, byte_count);
	}
	else
	{
		constexpr ::std::size_t bounce_cap{sizeof(::std::size_t) <= 2u ? 512u : 65536u};
		constexpr ::std::size_t bounce_align{sizeof(::std::size_t) <= 2u ? alignof(::std::max_align_t) : 64u};
		alignas(bounce_align)::std::byte bounce[bounce_cap];
		::std::size_t rem{byte_count};
		::std::size_t in_pos{src_offset};
		::std::size_t out_pos{dst_offset};
		while (rem != 0u)
		{
			::std::size_t const chunk{rem < sizeof(bounce) ? rem : sizeof(bounce)};
			random_read_at(src, in_pos, bounce, chunk);
			random_write_at(dst, out_pos, bounce, chunk);
			in_pos += chunk;
			out_pos += chunk;
			rem -= chunk;
		}
	}
}

/** @brief Cache-bypassing non-temporal fill (`VMOVNTDQ`) for large streaming fills into anonymous/pre-faulted arenas. */
template <::fast_io::random_writable_sink Dst>
inline void random_stream_fill_at(Dst &&dst, ::std::size_t offset, ::std::byte byte_value, ::std::size_t count)
{
	if constexpr (::fast_io::random_output_arena<Dst>)
	{
		::std::size_t const total{::fast_io::random_output_size(dst)};
		::fast_io::details::random_bounds_verify(total, offset, count);
		if (count != 0u) [[likely]]
		{
			::fast_io::details::non_temporal_fill_bytes_leaf(::fast_io::random_output_data(dst) + offset, byte_value, count);
		}
	}
	else
	{
		random_fill_at(::std::forward<Dst>(dst), offset, byte_value, count);
	}
}

/** @brief Commits final byte length of a `random_commit_arena` (truncating excess preallocated slack if any). */
template <::fast_io::random_commit_arena Arena>
inline constexpr void random_commit(Arena &arena, ::std::size_t final_bytes)
{
	random_commit_define(arena, final_bytes);
}

} // namespace operations

inline namespace io
{
using ::fast_io::operations::random_commit;
using ::fast_io::operations::random_fill_at;
using ::fast_io::operations::random_ibuffer_slice;
using ::fast_io::operations::random_obuffer_slice;
using ::fast_io::operations::random_print_at;
using ::fast_io::operations::random_println_at;
using ::fast_io::operations::random_read_at;
using ::fast_io::operations::random_scan_at;
using ::fast_io::operations::random_scatter_read_at;
using ::fast_io::operations::random_scatter_write_at;
using ::fast_io::operations::random_stream_fill_at;
using ::fast_io::operations::random_stream_write_at;
using ::fast_io::operations::random_subarena;
using ::fast_io::operations::random_subarena_unchecked;
using ::fast_io::operations::random_subview;
using ::fast_io::operations::random_subview_unchecked;
#ifndef FAST_IO_DISABLE_CODECVT
using ::fast_io::operations::random_transcode_at;
#endif
using ::fast_io::operations::random_transmit_at;
using ::fast_io::operations::random_write_at;
} // namespace io

} // namespace fast_io
