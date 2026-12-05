#pragma once

/*
 * ============================================================================
 * RANDOM-ACCESS (ARENA / POSITIONED / CACHE-TEMPORAL) I/O CONCEPT HIERARCHY
 * ============================================================================
 *
 * Architectural Motivation (CDP & VTune Microarchitectural Driven Design):
 * ------------------------------------------------------------------------
 * Sequential stream I/O (S_in, S_out) threads an implicit mutable cursor
 * sigma in N_0 through every operation: f(V, sigma) -> sigma + |V|.
 * Mutating sigma makes sequential writes non-commutative and serializes
 * concurrent producers behind locks or staging buffers.
 *
 * Compilers, linkers (`mold`, `lld`), debug-info emitters, database page
 * engines, and multi-threaded transcoders operate on *Random-Access Byte
 * Domains* M : [0, N) -> Byte (analogous to `std::random_access_iterator` vs
 * `std::input_iterator` / `std::output_iterator`).
 *
 * Formal Properties:
 * ------------------
 * 1. Theorem 13 (Disjoint Subarena Commutativity & Race Freedom):
 *    For any `random_output_arena` M = (base, N) and pairwise disjoint
 *    intervals I_j = [o_j, o_j + l_j), I_k = [o_k, o_k + l_k) subset [0, N):
 *      - Projection pi_{o_k, l_k}(M) = (base + o_k, l_k) is O(1) pure pointer
 *        convergence (`T` -> `random_arena_view` -> `std::byte*`) with zero
 *        syscalls and zero atomic instructions.
 *      - Writes W(I_j, u_j) and W(I_k, u_k) commute and access disjoint C++20
 *        memory locations ([intro.races]), guaranteeing lock-free parallelism.
 *
 * 2. Theorem 14 (Cache-Hierarchy Non-Temporal Bypass Optimality):
 *    Intel VTune PMU profiling on Raptor Lake (`L3 = 36 MiB`) shows standard
 *    WB stores (`VMOVDQU`) on arenas B > tau_NT (~ L3 / 2) incur Read-For-
 *    Ownership (RFO) cache-line fills: DRAM traffic = 2B bytes (1B read + 1B
 *    writeback) and evict hot symbol/relocation tables from L3. Non-temporal
 *    write-combining stores (`VMOVNTDQ` / `_mm256_stream_si256`) bypass L1/L2/L3
 *    RFO, cutting DRAM traffic strictly from 2B -> B (2.0x bus reduction).
 *
 * 3. Pointer-Convergence Canonicalization:
 *    Every `random_input_view` decays in 1 step to `random_const_view`
 *    (`{std::byte const*, size_t, size_t}`) and every `random_output_arena`
 *    decays in 1 step to `random_arena_view` (`{std::byte*, size_t}`),
 *    eliminating O(Types * Algorithms) template combinatorics.
 *
 * Concept Tree:
 * -------------
 *   Random-Access I/O Entity
 *   ├── Tier R0: Direct-Memory Random Domains (0-syscall virtual memory)
 *   │   ├── `random_input_view<T>`          (`random_input_data`, `random_input_size`)
 *   │   │   └── `padded_random_input_view<T>` (+ `contiguous_range_padding_size`)
 *   │   ├── `random_output_arena<T>`        (`random_output_data`, `random_output_size`)
 *   │   │   ├── `random_commit_arena<T>`    (+ `random_commit_define(t, final_bytes)`)
 *   │   │   └── `cache_temporal_random_arena<T>` (+ `random_arena_cache_policy_define`)
 *   │   └── `random_io_arena<T>`            (`random_input_view<T> && random_output_arena<T>`)
 *   ├── Tier R1: Stateless Positioned Devices (offset-explicit OS syscalls)
 *   │   ├── `positioned_byte_input_device<T>`  (`pread` / `scatter_pread`)
 *   │   └── `positioned_byte_output_device<T>` (`pwrite` / `scatter_pwrite`)
 *   ├── Tier R2: Unified Random Endpoints (compile-time dispatch over R0 U R1)
 *   │   ├── `random_readable_source<T>`     (R0 view -> memcpy; R1 -> pread/preadv)
 *   │   └── `random_writable_sink<T>`       (R0 arena -> WB/NT store; R1 -> coalesced pwrite/pwritev)
 *   └── Tier R3: Asynchronous Random Endpoints
 *       ├── `async::positioned_input<T>`    (`async_pread_some_define` -> `io_uring`/`IoRing`)
 *       └── `async::positioned_output<T>`   (`async_pwrite_some_define` -> `io_uring`/`IoRing`)
 */

#if (__cplusplus > 202302L) && defined(__cpp_deleted_function) && __cpp_deleted_function >= 202403L
#define FAST_IO_DELETED_REASON(msg) = delete (msg)
#else
#define FAST_IO_DELETED_REASON(msg) = delete
#endif

#if (__cplusplus >= 202302L) && defined(__cpp_static_call_operator) && __cpp_static_call_operator >= 202207L
#define FAST_IO_STATIC_CALL_OPERATOR static
#define FAST_IO_STATIC_CALL_CONST
#else
#define FAST_IO_STATIC_CALL_OPERATOR
#define FAST_IO_STATIC_CALL_CONST const
#endif

namespace fast_io
{

/** @brief Cache/TLB temporal policy descriptor derived from hardware cache/PMU hierarchy. */
struct random_arena_cache_policy
{
	/** @brief Minimum contiguous write size (bytes) at which non-temporal streaming stores (`VMOVNTDQ`) beat WB RFO. */
	::std::size_t non_temporal_store_threshold{16u * 1024u * 1024u};
	/** @brief Preferred parallel shard alignment (bytes) to avoid PTE/PMD page-table lock false sharing (2 MiB THP). */
	::std::size_t parallel_grain_alignment{2u * 1024u * 1024u};
	/** @brief Whether the underlying mapping is backed by shared page-cache pages (`MAP_SHARED` vs anonymous). */
	bool shared_file_mapping{};
};

namespace details
{

[[noreturn]] inline void random_bounds_trap() noexcept
{
#if defined(_MSC_VER) && !defined(__clang__)
	__fastfail(7);
#else
	__builtin_trap();
#endif
}

template <typename T>
concept random_byte_width_element =
	(sizeof(::std::remove_cv_t<T>) == 1u) &&
	(::std::same_as<::std::remove_cv_t<T>, ::std::byte> || ::std::integral<::std::remove_cv_t<T>>) &&
	!::std::same_as<::std::remove_cv_t<T>, bool>;

template <typename T>
concept default_contiguous_byte_input_range =
	!::std::is_array_v<::std::remove_cvref_t<T>> &&
	requires(T const &t) {
		{ t.data() } noexcept;
		{ t.size() } noexcept -> ::std::convertible_to<::std::size_t>;
		requires ::std::is_pointer_v<decltype(t.data())>;
		requires random_byte_width_element<::std::remove_pointer_t<decltype(t.data())>>;
	};

template <typename T>
concept default_contiguous_byte_output_range =
	!::std::is_array_v<::std::remove_cvref_t<T>> &&
	!::std::is_const_v<::std::remove_reference_t<T>> &&
	!requires(T &t) {
		t.begin_ptr;
		t.curr_ptr;
		t.end_ptr;
	} &&
	requires(T &t) {
		{ t.data() } noexcept;
		{ t.size() } noexcept -> ::std::convertible_to<::std::size_t>;
		requires ::std::is_pointer_v<decltype(t.data())>;
		requires !::std::is_const_v<::std::remove_pointer_t<decltype(t.data())>>;
		requires random_byte_width_element<::std::remove_pointer_t<decltype(t.data())>>;
	};

} // namespace details

/** @brief Canonical pointer-converged read-only slice of a random-access byte domain with optional SIMD tail padding. */
struct random_const_view
{
	using value_type = ::std::byte const;
	::std::byte const *ptr{};
	::std::size_t len{};
	::std::size_t tail_padding{};

	inline constexpr ::std::byte const *data() const noexcept
	{
		return ptr;
	}
	inline constexpr ::std::size_t size() const noexcept
	{
		return len;
	}
	inline constexpr bool empty() const noexcept
	{
		return len == 0u;
	}
	inline constexpr ::std::size_t padding_size() const noexcept
	{
		return tail_padding;
	}
	[[nodiscard]] inline constexpr ::std::byte operator[](::std::size_t idx) const noexcept
	{
		if (idx >= len) [[unlikely]]
		{
			::fast_io::details::random_bounds_trap();
		}
		return ptr[idx];
	}
#if (__cplusplus >= 202302L) && defined(__cpp_multidimensional_subscript) && __cpp_multidimensional_subscript >= 202110L
	/** @brief C++23 multidimensional slice `view[offset, count]` -> `random_const_view`. */
	[[nodiscard]] inline constexpr random_const_view operator[](::std::size_t offset, ::std::size_t count) const noexcept
	{
		return subview(offset, count);
	}
#endif
	[[nodiscard]] inline constexpr random_const_view subview(::std::size_t offset, ::std::size_t count) const noexcept
	{
		if (offset > len || count > len - offset) [[unlikely]]
		{
			::fast_io::details::random_bounds_trap();
		}
		::std::size_t const remaining_after{len - (offset + count)};
		return {ptr == nullptr ? nullptr : ptr + offset, count, remaining_after + tail_padding};
	}
	[[nodiscard]] inline constexpr random_const_view subview_unchecked(::std::size_t offset, ::std::size_t count) const noexcept
	{
		return {ptr + offset, count, (len - (offset + count)) + tail_padding};
	}
};

inline constexpr ::std::size_t contiguous_range_padding_size(random_const_view const &v) noexcept
{
	return v.tail_padding;
}

inline basic_io_scatter_t<char> print_alias_define(io_alias_t, random_const_view const &v) noexcept
{
	return {reinterpret_cast<char const *>(v.ptr), v.len};
}

inline constexpr ::std::true_type print_borrowed_scatter_source(io_reserve_type_t<char, random_const_view>) noexcept
{
	return {};
}

/** @brief Canonical pointer-converged mutable subarena of a random-access output domain (commutes on disjoint intervals). */
struct random_arena_view
{
	using value_type = ::std::byte;
	::std::byte *ptr{};
	::std::size_t len{};

	inline constexpr ::std::byte *data() const noexcept
	{
		return ptr;
	}
	inline constexpr ::std::size_t size() const noexcept
	{
		return len;
	}
	inline constexpr bool empty() const noexcept
	{
		return len == 0u;
	}
	[[nodiscard]] inline constexpr ::std::byte &operator[](::std::size_t idx) const noexcept
	{
		if (idx >= len) [[unlikely]]
		{
			::fast_io::details::random_bounds_trap();
		}
		return ptr[idx];
	}
#if (__cplusplus >= 202302L) && defined(__cpp_multidimensional_subscript) && __cpp_multidimensional_subscript >= 202110L
	/** @brief C++23 multidimensional subarena `arena[offset, count]` -> `random_arena_view`. */
	[[nodiscard]] inline constexpr random_arena_view operator[](::std::size_t offset, ::std::size_t count) const noexcept
	{
		return subview(offset, count);
	}
#endif
	[[nodiscard]] inline constexpr random_arena_view subview(::std::size_t offset, ::std::size_t count) const noexcept
	{
		if (offset > len || count > len - offset) [[unlikely]]
		{
			::fast_io::details::random_bounds_trap();
		}
		return {ptr == nullptr ? nullptr : ptr + offset, count};
	}
	[[nodiscard]] inline constexpr random_arena_view subview_unchecked(::std::size_t offset, ::std::size_t count) const noexcept
	{
		return {ptr + offset, count};
	}
	[[nodiscard]] inline constexpr random_const_view as_const_view() const noexcept
	{
		return {ptr, len, 0u};
	}
};

inline constexpr ::std::byte *random_output_data_define(random_arena_view const &v) noexcept
{
	return v.ptr;
}

inline constexpr ::std::size_t random_output_size_define(random_arena_view const &v) noexcept
{
	return v.len;
}

inline constexpr ::std::byte const *random_input_data_define(random_arena_view const &v) noexcept
{
	return v.ptr;
}

inline constexpr ::std::size_t random_input_size_define(random_arena_view const &v) noexcept
{
	return v.len;
}

inline basic_io_scatter_t<char> print_alias_define(io_alias_t, random_arena_view const &v) noexcept
{
	return {reinterpret_cast<char const *>(v.ptr), v.len};
}

inline constexpr ::std::true_type print_borrowed_scatter_source(io_reserve_type_t<char, random_arena_view>) noexcept
{
	return {};
}

/** @brief Tier R0 Concept: Contiguous addressable read-only or read-write random-access byte view. */
template <typename T>
concept random_input_view =
	requires(T const &t) {
		{ random_input_data_define(t) } noexcept -> ::std::same_as<::std::byte const *>;
		{ random_input_size_define(t) } noexcept -> ::std::same_as<::std::size_t>;
	} || ::fast_io::details::default_contiguous_byte_input_range<T>;

/** @brief Tier R0 Concept: Random input view advertising guaranteed readable SIMD padding past logical EOF. */
template <typename T>
concept padded_random_input_view =
	random_input_view<T> && requires(T const &t) {
		{ contiguous_range_padding_size(t) } noexcept -> ::std::same_as<::std::size_t>;
	};

/** @brief Tier R0 Concept: Contiguous addressable mutable random-access output arena. */
template <typename T>
concept random_output_arena =
	requires(T &t) {
		{ random_output_data_define(t) } noexcept -> ::std::same_as<::std::byte *>;
		{ random_output_size_define(t) } noexcept -> ::std::same_as<::std::size_t>;
	} || ::fast_io::details::default_contiguous_byte_output_range<T>;

/** @brief Tier R0 Concept: Resizable/truncatable random output arena supporting final byte-count commit. */
template <typename T>
concept random_commit_arena =
	random_output_arena<T> && requires(T &t, ::std::size_t final_bytes) {
		random_commit_define(t, final_bytes);
	};

/** @brief Tier R0 Concept: Random output arena exposing explicit hardware cache/PMD temporal policy. */
template <typename T>
concept cache_temporal_random_arena =
	random_output_arena<T> && requires {
		{
			random_arena_cache_policy_define(::fast_io::io_reserve_type<char, ::std::remove_cvref_t<T>>)
		} noexcept -> ::std::same_as<random_arena_cache_policy>;
	};

/** @brief Tier R0 Concept: Bidirectional in-place random read-modify-write arena (e.g. linker relocation target). */
template <typename T>
concept random_io_arena = random_input_view<T> && random_output_arena<T>;

template <random_input_view T>
[[nodiscard]] inline constexpr ::std::byte const *random_input_data(T const &t) noexcept
{
	if constexpr (requires { { random_input_data_define(t) } noexcept -> ::std::same_as<::std::byte const *>; })
	{
		return random_input_data_define(t);
	}
	else if constexpr (::std::same_as<::std::remove_cv_t<::std::remove_pointer_t<decltype(t.data())>>, ::std::byte>)
	{
		return t.data();
	}
	else
	{
		return reinterpret_cast<::std::byte const *>(t.data());
	}
}

template <random_input_view T>
[[nodiscard]] inline constexpr ::std::size_t random_input_size(T const &t) noexcept
{
	if constexpr (requires { { random_input_size_define(t) } noexcept -> ::std::same_as<::std::size_t>; })
	{
		return random_input_size_define(t);
	}
	else
	{
		return static_cast<::std::size_t>(t.size());
	}
}

template <random_output_arena T>
[[nodiscard]] inline constexpr ::std::byte *random_output_data(T &&t) noexcept
{
	if constexpr (requires { { random_output_data_define(t) } noexcept -> ::std::same_as<::std::byte *>; })
	{
		return random_output_data_define(t);
	}
	else if constexpr (::std::same_as<::std::remove_cv_t<::std::remove_pointer_t<decltype(t.data())>>, ::std::byte>)
	{
		return t.data();
	}
	else
	{
		return reinterpret_cast<::std::byte *>(t.data());
	}
}

template <random_output_arena T>
[[nodiscard]] inline constexpr ::std::size_t random_output_size(T const &t) noexcept
{
	if constexpr (requires { { random_output_size_define(t) } noexcept -> ::std::same_as<::std::size_t>; })
	{
		return random_output_size_define(t);
	}
	else
	{
		return static_cast<::std::size_t>(t.size());
	}
}

template <random_output_arena T>
[[nodiscard]] inline constexpr random_arena_cache_policy random_arena_policy() noexcept
{
	using clean_t = ::std::remove_cvref_t<T>;
	if constexpr (cache_temporal_random_arena<clean_t>)
	{
		return random_arena_cache_policy_define(::fast_io::io_reserve_type<char, clean_t>);
	}
	else
	{
		return random_arena_cache_policy{};
	}
}

} // namespace fast_io
