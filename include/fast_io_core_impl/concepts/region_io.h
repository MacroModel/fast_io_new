#pragma once

/**
 * @file region_io.h
 * @brief Formal separation of Stream (S), Positioned (P), and Region (R) I/O
 *        access models, single-source normalization, and orthogonal device concepts.
 */

#ifndef FAST_IO_DELETED_REASON
#if (__cplusplus > 202302L) && defined(__cpp_deleted_function) && __cpp_deleted_function >= 202403L
#define FAST_IO_DELETED_REASON(msg) = delete (msg)
#else
#define FAST_IO_DELETED_REASON(msg) = delete
#endif
#endif

#ifndef FAST_IO_STATIC_CALL_OPERATOR
#if (__cplusplus >= 202302L) && defined(__cpp_static_call_operator) && __cpp_static_call_operator >= 202207L
#define FAST_IO_STATIC_CALL_OPERATOR static
#define FAST_IO_STATIC_CALL_CONST
#else
#define FAST_IO_STATIC_CALL_OPERATOR
#define FAST_IO_STATIC_CALL_CONST const
#endif
#endif

namespace fast_io
{

struct region_cache_policy
{
	/** @brief Minimum contiguous write size (bytes) at which non-temporal streaming stores beat RFO. */
	::std::size_t non_temporal_store_threshold{16u * 1024u * 1024u};
	/** @brief Preferred parallel shard alignment (bytes) to avoid false sharing across page tables. */
	::std::size_t parallel_grain_alignment{2u * 1024u * 1024u};
	/** @brief Whether the underlying mapping is backed by shared page-cache pages (`MAP_SHARED` vs anonymous). */
	bool shared_file_mapping{};
};

namespace details
{

inline constexpr ::std::size_t region_max_size_v{~::std::size_t{}};

[[nodiscard]] inline constexpr bool region_checked_add(::std::size_t a, ::std::size_t b,
													   ::std::size_t &out) noexcept
{
	if (b > region_max_size_v - a)
	{
		return false;
	}
	out = a + b;
	return true;
}

[[nodiscard]] inline constexpr bool region_checked_mul(::std::size_t a, ::std::size_t b,
													   ::std::size_t &out) noexcept
{
	if (a != 0u && b > region_max_size_v / a)
	{
		return false;
	}
	out = a * b;
	return true;
}

[[nodiscard]] inline constexpr bool region_checked_add_u64(::std::uint_least64_t a, ::std::uint_least64_t b,
														   ::std::uint_least64_t &out) noexcept
{
	constexpr ::std::uint_least64_t max_u64{~::std::uint_least64_t{}};
	if (b > max_u64 - a)
	{
		return false;
	}
	out = a + b;
	return true;
}

[[nodiscard]] inline constexpr bool region_fits_intfpos(::std::uint_least64_t abs_pos) noexcept
{
	using ufpos_t = ::std::make_unsigned_t<::fast_io::intfpos_t>;
	constexpr ufpos_t max_pos{static_cast<ufpos_t>(::std::numeric_limits<::fast_io::intfpos_t>::max())};
	if constexpr (sizeof(::std::uint_least64_t) <= sizeof(ufpos_t))
	{
		return static_cast<ufpos_t>(abs_pos) <= max_pos;
	}
	else
	{
		return abs_pos <= static_cast<::std::uint_least64_t>(max_pos);
	}
}

[[nodiscard]] inline constexpr bool region_range_valid(::std::size_t region_size, ::std::size_t offset,
													   ::std::size_t length) noexcept
{
	return offset <= region_size && length <= region_size - offset;
}

template <typename Ptr>
[[nodiscard]] inline constexpr bool region_pointer_add_valid(Ptr ptr, ::std::size_t elem_count) noexcept
{
	::std::size_t byte_span{};
	if (!region_checked_mul(elem_count, sizeof(*ptr), byte_span))
	{
		return false;
	}
	if (byte_span == 0u)
	{
		return true;
	}
	if (ptr == nullptr)
	{
		return false;
	}
	FAST_IO_IF_NOT_CONSTEVAL
	{
		::std::uintptr_t const addr{reinterpret_cast<::std::uintptr_t>(ptr)};
		constexpr ::std::uintptr_t max_addr{~::std::uintptr_t{}};
		if (byte_span > max_addr - addr)
		{
			return false;
		}
	}
	return true;
}

template <typename Elem>
[[nodiscard]] inline constexpr bool region_checked_scatter_total(basic_io_scatter_t<Elem> const *scatters,
																 ::std::size_t count,
																 ::std::size_t elem_size,
																 ::std::size_t &total_bytes) noexcept
{
	total_bytes = 0u;
	if (count == 0u)
	{
		return true;
	}
	if (scatters == nullptr)
	{
		return false;
	}
	for (::std::size_t i{}; i != count; ++i)
	{
		::std::size_t item_bytes{};
		if (!region_checked_mul(scatters[i].len, elem_size, item_bytes) ||
			!region_checked_add(total_bytes, item_bytes, total_bytes))
		{
			return false;
		}
	}
	return true;
}

template <typename Val>
concept region_value_type =
	::std::same_as<::std::remove_cv_t<Val>, ::std::byte> ||
	(::std::integral<::std::remove_cv_t<Val>> && !::std::same_as<::std::remove_cv_t<Val>, bool>);

template <typename Ptr>
concept region_pointer_like = ::std::is_pointer_v<::std::remove_cvref_t<Ptr>>;

template <typename Ptr>
using region_pointee_t = ::std::remove_pointer_t<::std::remove_cvref_t<Ptr>>;

template <typename Ptr>
concept region_input_pointer = region_pointer_like<Ptr> && region_value_type<region_pointee_t<Ptr>>;

template <typename Ptr>
concept region_output_pointer =
	region_pointer_like<Ptr> && !::std::is_const_v<region_pointee_t<Ptr>> && region_value_type<region_pointee_t<Ptr>>;

template <typename Ptr, bool IsConst>
concept region_ctor_pointer =
	::std::is_pointer_v<Ptr> &&
	(IsConst || !::std::is_const_v<::std::remove_pointer_t<Ptr>>) &&
	region_value_type<::std::remove_pointer_t<Ptr>>;

// ---- Canonical Stream & Positioned Observer Classification & Normalization ----

template <typename Obs>
concept has_adl_ibuffer_basic_ops = requires(::std::remove_reference_t<Obs> &o) {
	typename ::std::remove_reference_t<Obs>::input_char_type;
	requires ::std::integral<typename ::std::remove_reference_t<Obs>::input_char_type>;
	{ ibuffer_begin(o) } -> ::std::convertible_to<typename ::std::remove_reference_t<Obs>::input_char_type const *>;
	{ ibuffer_curr(o) } -> ::std::convertible_to<typename ::std::remove_reference_t<Obs>::input_char_type const *>;
	{ ibuffer_end(o) } -> ::std::convertible_to<typename ::std::remove_reference_t<Obs>::input_char_type const *>;
	ibuffer_set_curr(o, ibuffer_curr(o));
};

template <typename Obs>
concept has_adl_obuffer_basic_ops = requires(
	::std::remove_reference_t<Obs> &o,
	typename ::std::remove_reference_t<Obs>::output_char_type ch) {
	typename ::std::remove_reference_t<Obs>::output_char_type;
	requires ::std::integral<typename ::std::remove_reference_t<Obs>::output_char_type>;
	{ obuffer_begin(o) } -> ::std::same_as<typename ::std::remove_reference_t<Obs>::output_char_type *>;
	{ obuffer_curr(o) } -> ::std::same_as<typename ::std::remove_reference_t<Obs>::output_char_type *>;
	{ obuffer_end(o) } -> ::std::same_as<typename ::std::remove_reference_t<Obs>::output_char_type *>;
	obuffer_set_curr(o, obuffer_curr(o));
	obuffer_overflow(o, ch);
};

template <typename Obs>
concept has_adl_stream_byte_read_ops = requires(
	::std::remove_reference_t<Obs> &o, ::std::byte *bp, ::fast_io::io_scatter_t const *sc, ::std::size_t n) {
	typename ::std::remove_reference_t<Obs>::input_char_type;
	requires requires { { read_some_bytes_underflow_define(o, bp, bp) } -> ::std::same_as<::std::byte *>; } ||
				 requires { read_all_bytes_underflow_define(o, bp, bp); } ||
				 requires { scatter_read_some_bytes_underflow_define(o, sc, n); } ||
				 requires { scatter_read_all_bytes_underflow_define(o, sc, n); };
};

template <typename Obs>
concept has_adl_stream_char_read_ops = requires(
	::std::remove_reference_t<Obs> &o, typename ::std::remove_reference_t<Obs>::input_char_type *cp) {
	typename ::std::remove_reference_t<Obs>::input_char_type;
	requires ::std::integral<typename ::std::remove_reference_t<Obs>::input_char_type>;
	requires requires {
		{ read_some_underflow_define(o, cp, cp) }
		-> ::std::same_as<typename ::std::remove_reference_t<Obs>::input_char_type *>;
	} || requires { read_all_underflow_define(o, cp, cp); };
};

template <typename Obs>
concept has_adl_stream_byte_write_ops = requires(
	::std::remove_reference_t<Obs> &o, ::std::byte const *bp, ::fast_io::io_scatter_t const *sc, ::std::size_t n) {
	typename ::std::remove_reference_t<Obs>::output_char_type;
	requires requires { { write_some_bytes_overflow_define(o, bp, bp) } -> ::std::same_as<::std::byte const *>; } ||
				 requires { write_all_bytes_overflow_define(o, bp, bp); } ||
				 requires { scatter_write_some_bytes_overflow_define(o, sc, n); } ||
				 requires { scatter_write_all_bytes_overflow_define(o, sc, n); };
};

template <typename Obs>
concept has_adl_stream_char_write_ops = requires(
	::std::remove_reference_t<Obs> &o,
	typename ::std::remove_reference_t<Obs>::output_char_type const *cp,
	typename ::std::remove_reference_t<Obs>::output_char_type ch) {
	typename ::std::remove_reference_t<Obs>::output_char_type;
	requires ::std::integral<typename ::std::remove_reference_t<Obs>::output_char_type>;
	requires requires {
		{ write_some_overflow_define(o, cp, cp) }
		-> ::std::same_as<typename ::std::remove_reference_t<Obs>::output_char_type const *>;
	} || requires { write_all_overflow_define(o, cp, cp); } ||
				 requires { output_stream_char_put_overflow_define(o, ch); };
};

template <typename Obs>
concept adl_stream_input_observer =
	has_adl_ibuffer_basic_ops<Obs> || has_adl_stream_byte_read_ops<Obs> || has_adl_stream_char_read_ops<Obs>;

template <typename Obs>
concept adl_stream_output_observer =
	has_adl_obuffer_basic_ops<Obs> || has_adl_stream_byte_write_ops<Obs> || has_adl_stream_char_write_ops<Obs>;

template <typename T>
concept has_adl_input_stream_ref = requires(T &v) { input_stream_ref_define(v); };

template <typename T>
concept has_adl_io_stream_ref = requires(T &v) { io_stream_ref_define(v); };

template <typename T>
concept has_adl_output_stream_ref = requires(T &v) { output_stream_ref_define(v); };

template <typename Obs>
concept has_adl_pread_bytes_ops = requires(
	::std::remove_reference_t<Obs> &o, ::std::byte *bp, ::fast_io::io_scatter_t const *sc, ::std::size_t n,
	::fast_io::intfpos_t off) {
	requires requires { { pread_some_bytes_underflow_define(o, bp, bp, off) } -> ::std::same_as<::std::byte *>; } ||
				 requires { pread_all_bytes_underflow_define(o, bp, bp, off); } ||
				 requires { scatter_pread_some_bytes_underflow_define(o, sc, n, off); } ||
				 requires { scatter_pread_all_bytes_underflow_define(o, sc, n, off); };
};

template <typename Obs>
concept has_adl_pread_char_ops = requires(
	::std::remove_reference_t<Obs> &o,
	typename ::std::remove_reference_t<Obs>::input_char_type *cp,
	::fast_io::intfpos_t off) {
	typename ::std::remove_reference_t<Obs>::input_char_type;
	requires ::std::integral<typename ::std::remove_reference_t<Obs>::input_char_type>;
	requires requires {
		{ pread_some_underflow_define(o, cp, cp, off) }
		-> ::std::same_as<typename ::std::remove_reference_t<Obs>::input_char_type *>;
	} || requires { pread_all_underflow_define(o, cp, cp, off); };
};

template <typename Obs>
concept has_adl_pwrite_bytes_ops = requires(
	::std::remove_reference_t<Obs> &o, ::std::byte const *bp, ::fast_io::io_scatter_t const *sc, ::std::size_t n,
	::fast_io::intfpos_t off) {
	requires requires { { pwrite_some_bytes_overflow_define(o, bp, bp, off) } -> ::std::same_as<::std::byte const *>; } ||
				 requires { pwrite_all_bytes_overflow_define(o, bp, bp, off); } ||
				 requires { scatter_pwrite_some_bytes_overflow_define(o, sc, n, off); } ||
				 requires { scatter_pwrite_all_bytes_overflow_define(o, sc, n, off); };
};

template <typename Obs>
concept has_adl_pwrite_char_ops = requires(
	::std::remove_reference_t<Obs> &o,
	typename ::std::remove_reference_t<Obs>::output_char_type const *cp,
	::fast_io::intfpos_t off) {
	typename ::std::remove_reference_t<Obs>::output_char_type;
	requires ::std::integral<typename ::std::remove_reference_t<Obs>::output_char_type>;
	requires requires {
		{ pwrite_some_overflow_define(o, cp, cp, off) }
		-> ::std::same_as<typename ::std::remove_reference_t<Obs>::output_char_type const *>;
	} || requires { pwrite_all_overflow_define(o, cp, cp, off); };
};

template <typename Obs>
concept adl_positioned_input_observer = has_adl_pread_bytes_ops<Obs> || has_adl_pread_char_ops<Obs>;

template <typename Obs>
concept adl_positioned_output_observer = has_adl_pwrite_bytes_ops<Obs> || has_adl_pwrite_char_ops<Obs>;

template <typename T>
concept has_adl_positioned_input_ref = requires(T &v) { positioned_input_ref_define(v); };

template <typename T>
concept has_adl_positioned_output_ref = requires(T &v) { positioned_output_ref_define(v); };

template <typename T>
concept has_adl_positioned_io_ref = requires(T &v) { positioned_io_ref_define(v); };

/** @brief Single canonical Positioned Input normalization cascade (`positioned_input_ref` -> `io` -> `stream` -> `dev`). */
template <typename T>
inline constexpr decltype(auto) positioned_in_normalize(T &dev) noexcept
{
	if constexpr (has_adl_positioned_input_ref<T>)
	{
		return positioned_input_ref_define(dev);
	}
	else if constexpr (has_adl_positioned_io_ref<T>)
	{
		return positioned_io_ref_define(dev);
	}
	else if constexpr (has_adl_input_stream_ref<T>)
	{
		return input_stream_ref_define(dev);
	}
	else if constexpr (has_adl_io_stream_ref<T>)
	{
		return io_stream_ref_define(dev);
	}
	else
	{
		return (dev);
	}
}

/** @brief Single canonical Positioned Output normalization cascade (`positioned_output_ref` -> `io` -> `stream` -> `dev`). */
template <typename T>
inline constexpr decltype(auto) positioned_out_normalize(T &dev) noexcept
{
	if constexpr (has_adl_positioned_output_ref<T>)
	{
		return positioned_output_ref_define(dev);
	}
	else if constexpr (has_adl_positioned_io_ref<T>)
	{
		return positioned_io_ref_define(dev);
	}
	else if constexpr (has_adl_output_stream_ref<T>)
	{
		return output_stream_ref_define(dev);
	}
	else if constexpr (has_adl_io_stream_ref<T>)
	{
		return io_stream_ref_define(dev);
	}
	else
	{
		return (dev);
	}
}

template <typename T>
concept adl_resolved_stream_input =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	((has_adl_input_stream_ref<::std::remove_reference_t<T>> &&
	  requires(::std::remove_reference_t<T> &v) {
		  requires adl_stream_input_observer<decltype(input_stream_ref_define(v))>;
	  }) ||
	 (!has_adl_input_stream_ref<::std::remove_reference_t<T>> &&
	  has_adl_io_stream_ref<::std::remove_reference_t<T>> &&
	  requires(::std::remove_reference_t<T> &v) {
		  requires adl_stream_input_observer<decltype(io_stream_ref_define(v))>;
	  }));

template <typename T>
concept adl_resolved_stream_output =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	((has_adl_output_stream_ref<::std::remove_reference_t<T>> &&
	  requires(::std::remove_reference_t<T> &v) {
		  requires adl_stream_output_observer<decltype(output_stream_ref_define(v))>;
	  }) ||
	 (!has_adl_output_stream_ref<::std::remove_reference_t<T>> &&
	  has_adl_io_stream_ref<::std::remove_reference_t<T>> &&
	  requires(::std::remove_reference_t<T> &v) {
		  requires adl_stream_output_observer<decltype(io_stream_ref_define(v))>;
	  }));

template <typename T>
concept adl_resolved_positioned_input =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	requires(::std::remove_reference_t<T> &v) {
		requires adl_positioned_input_observer<decltype(positioned_in_normalize(v))>;
	};

template <typename T>
concept adl_resolved_positioned_output =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	requires(::std::remove_reference_t<T> &v) {
		requires adl_positioned_output_observer<decltype(positioned_out_normalize(v))>;
	};

// ---- Region operation probes ----

template <typename R>
concept has_adl_region_read_bytes_ops = requires(
	R &r, ::std::size_t off, ::std::byte *bp, ::fast_io::io_scatter_t const *sc, ::std::size_t n) {
	requires requires { { region_read_some_bytes_define(r, off, bp, bp) } -> ::std::same_as<::std::byte *>; } ||
				 requires { region_read_all_bytes_define(r, off, bp, bp); } ||
				 requires { region_scatter_read_some_bytes_define(r, off, sc, n); };
};

template <typename R>
concept has_adl_region_write_bytes_ops = requires(
	R &r, ::std::size_t off, ::std::byte const *bp, ::fast_io::io_scatter_t const *sc, ::std::size_t n) {
	requires requires { { region_write_some_bytes_define(r, off, bp, bp) } -> ::std::same_as<::std::byte const *>; } ||
				 requires { region_write_all_bytes_define(r, off, bp, bp); } ||
				 requires { region_scatter_write_some_bytes_define(r, off, sc, n); };
};

} // namespace details

inline namespace io
{

// =========================================================================
// 1. Access-model concepts: Stream (S), Positioned (P), Region (R)
// =========================================================================

template <typename T>
concept stream_input_device = details::adl_resolved_stream_input<T>;

template <typename T>
concept stream_output_device = details::adl_resolved_stream_output<T>;

template <typename T>
concept stream_io_device = stream_input_device<T> && stream_output_device<T>;

template <typename T>
concept positioned_input_device = details::adl_resolved_positioned_input<T>;

template <typename T>
concept positioned_output_device = details::adl_resolved_positioned_output<T>;

template <typename T>
concept positioned_io_device = positioned_input_device<T> && positioned_output_device<T>;

template <typename R>
concept region_size_measurable = requires(R const &r) {
	{ region_size_define(r) } noexcept -> ::std::same_as<::std::size_t>;
	requires FAST_IO_HERBCEPTIONS_NOTHROWS(region_size_define(r));
};

template <typename R>
concept contiguous_input_region =
	region_size_measurable<R> && requires(R const &r) {
		{ region_input_data_define(r) } noexcept -> details::region_input_pointer;
		requires FAST_IO_HERBCEPTIONS_NOTHROWS(region_input_data_define(r));
	};

template <typename R>
concept contiguous_output_region =
	region_size_measurable<R> && requires(R &r) {
		{ region_output_data_define(r) } noexcept -> details::region_output_pointer;
		requires FAST_IO_HERBCEPTIONS_NOTHROWS(region_output_data_define(r));
	};

template <typename R>
concept contiguous_io_region = contiguous_input_region<R> && contiguous_output_region<R>;

template <typename R>
concept region_input_device =
	region_size_measurable<R> && (contiguous_input_region<R> || details::has_adl_region_read_bytes_ops<R>);

template <typename R>
concept region_output_device =
	region_size_measurable<R> && (contiguous_output_region<R> || details::has_adl_region_write_bytes_ops<R>);

template <typename R>
concept region_io_device = region_input_device<R> && region_output_device<R>;

// =========================================================================
// 2. Orthogonal Device Capability Refinements
// =========================================================================

template <typename R>
concept padded_input_region =
	contiguous_input_region<R> &&
	(requires(R const &r) {
		{ region_input_padding_define(r) } noexcept -> ::std::same_as<::std::size_t>;
		requires FAST_IO_HERBCEPTIONS_NOTHROWS(region_input_padding_define(r));
	} || requires(R const &r) {
		{ contiguous_range_padding_size(r) } noexcept -> ::std::same_as<::std::size_t>;
		requires FAST_IO_HERBCEPTIONS_NOTHROWS(contiguous_range_padding_size(r));
	});

template <typename R>
concept cache_temporal_output_region =
	contiguous_output_region<R> &&
	(requires(R const &r) {
		{ region_cache_policy_define(r) } noexcept -> ::std::same_as<region_cache_policy>;
	} || requires {
		{
			region_cache_policy_define(::fast_io::io_reserve_type<char, ::std::remove_cvref_t<R>>)
		} noexcept -> ::std::same_as<region_cache_policy>;
	});

template <typename R>
concept commit_capable_region =
	region_output_device<R> && requires(R &r, ::std::size_t committed_bytes) {
		region_commit_define(r, committed_bytes);
	};

template <typename R>
concept sliceable_input_region =
	region_input_device<R> && requires(R const &r, ::std::size_t off, ::std::size_t len) {
		{ region_subregion_define(r, off, len) } -> region_input_device;
	};

template <typename R>
concept sliceable_output_region =
	region_output_device<R> && requires(R &r, ::std::size_t off, ::std::size_t len) {
		{ region_subregion_define(r, off, len) } -> region_output_device;
	};

template <typename T>
concept positioned_byte_input_device =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	requires(::std::remove_reference_t<T> &v) {
		requires details::has_adl_pread_bytes_ops<decltype(details::positioned_in_normalize(v))>;
	};

template <typename T>
concept positioned_byte_output_device =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	requires(::std::remove_reference_t<T> &v) {
		requires details::has_adl_pwrite_bytes_ops<decltype(details::positioned_out_normalize(v))>;
	};

template <typename T>
concept positioned_char_input_device =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	requires(::std::remove_reference_t<T> &v) {
		requires details::has_adl_pread_char_ops<decltype(details::positioned_in_normalize(v))>;
	};

template <typename T>
concept positioned_char_output_device =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	requires(::std::remove_reference_t<T> &v) {
		requires details::has_adl_pwrite_char_ops<decltype(details::positioned_out_normalize(v))>;
	};

template <typename T>
concept buffered_stream_input_device =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	((details::has_adl_input_stream_ref<::std::remove_reference_t<T>> &&
	  requires(::std::remove_reference_t<T> &v) {
		  requires details::has_adl_ibuffer_basic_ops<decltype(input_stream_ref_define(v))>;
	  }) ||
	 (!details::has_adl_input_stream_ref<::std::remove_reference_t<T>> &&
	  details::has_adl_io_stream_ref<::std::remove_reference_t<T>> &&
	  requires(::std::remove_reference_t<T> &v) {
		  requires details::has_adl_ibuffer_basic_ops<decltype(io_stream_ref_define(v))>;
	  }));

template <typename T>
concept buffered_stream_output_device =
	!::std::is_void_v<T> && !::std::is_function_v<::std::remove_reference_t<T>> &&
	((details::has_adl_output_stream_ref<::std::remove_reference_t<T>> &&
	  requires(::std::remove_reference_t<T> &v) {
		  requires details::has_adl_obuffer_basic_ops<decltype(output_stream_ref_define(v))>;
	  }) ||
	 (!details::has_adl_output_stream_ref<::std::remove_reference_t<T>> &&
	  details::has_adl_io_stream_ref<::std::remove_reference_t<T>> &&
	  requires(::std::remove_reference_t<T> &v) {
		  requires details::has_adl_obuffer_basic_ops<decltype(io_stream_ref_define(v))>;
	  }));

template <typename R>
concept region_byte_input_device = region_input_device<R>;

template <typename R>
concept region_byte_output_device = region_output_device<R>;

template <typename T>
concept vectored_positioned_input_device =
	positioned_byte_input_device<T> &&
	requires(::std::remove_reference_t<T> &v, ::fast_io::io_scatter_t const *sc, ::std::size_t n,
			 ::fast_io::intfpos_t off) {
		{ scatter_pread_some_bytes_underflow_define(details::positioned_in_normalize(v), sc, n, off) }
		-> ::std::same_as<::fast_io::io_scatter_status_t>;
	};

template <typename T>
concept vectored_positioned_output_device =
	positioned_byte_output_device<T> &&
	requires(::std::remove_reference_t<T> &v, ::fast_io::io_scatter_t const *sc, ::std::size_t n,
			 ::fast_io::intfpos_t off) {
		{ scatter_pwrite_some_bytes_overflow_define(details::positioned_out_normalize(v), sc, n, off) }
		-> ::std::same_as<::fast_io::io_scatter_status_t>;
	};

template <typename R>
concept vectored_region_input_device =
	region_byte_input_device<R> && !contiguous_input_region<R> &&
	requires(R &r, ::std::size_t off, ::fast_io::io_scatter_t const *sc, ::std::size_t n) {
		{ region_scatter_read_some_bytes_define(r, off, sc, n) } -> ::std::same_as<::fast_io::io_scatter_status_t>;
	};

template <typename R>
concept vectored_region_output_device =
	region_byte_output_device<R> && !contiguous_output_region<R> &&
	requires(R &r, ::std::size_t off, ::fast_io::io_scatter_t const *sc, ::std::size_t n) {
		{ region_scatter_write_some_bytes_define(r, off, sc, n) } -> ::std::same_as<::fast_io::io_scatter_status_t>;
	};

template <typename InReg, typename OutReg, typename Engine>
concept direct_transcodable_region_pair =
	contiguous_input_region<InReg> && contiguous_output_region<OutReg> &&
	requires {
		typename ::std::remove_cvref_t<Engine>::from_value_type;
		typename ::std::remove_cvref_t<Engine>::to_value_type;
	};

} // namespace io

// =========================================================================
// 3. Direct Region Property Helpers
// =========================================================================

template <region_size_measurable R>
[[nodiscard]] inline constexpr ::std::size_t region_byte_size(R const &r) noexcept
{
	return region_size_define(r);
}

template <contiguous_input_region R>
[[nodiscard]] inline constexpr auto region_input_data(R const &r) noexcept
{
	return region_input_data_define(r);
}

template <contiguous_output_region R>
[[nodiscard]] inline constexpr auto region_output_data(R &r) noexcept
{
	return region_output_data_define(r);
}

template <contiguous_input_region R>
[[nodiscard]] inline constexpr ::std::size_t region_input_padding(R const &r) noexcept
{
	if constexpr (requires {
					  { region_input_padding_define(r) } noexcept -> ::std::same_as<::std::size_t>;
				  })
	{
		return region_input_padding_define(r);
	}
	else if constexpr (requires {
						   { contiguous_range_padding_size(r) } noexcept -> ::std::same_as<::std::size_t>;
					   })
	{
		return contiguous_range_padding_size(r) * sizeof(*region_input_data_define(r));
	}
	else
	{
		return 0u;
	}
}

template <typename R>
[[nodiscard]] inline constexpr region_cache_policy region_policy() noexcept
{
	using clean_t = ::std::remove_cvref_t<R>;
	if constexpr (requires {
					  { region_cache_policy_define(::fast_io::io_reserve_type<char, clean_t>) } noexcept
						  -> ::std::same_as<region_cache_policy>;
				  })
	{
		return region_cache_policy_define(::fast_io::io_reserve_type<char, clean_t>);
	}
	else
	{
		return region_cache_policy{};
	}
}

template <typename R>
[[nodiscard]] inline constexpr region_cache_policy region_policy(R const &r) noexcept
{
	if constexpr (requires {
					  { region_cache_policy_define(r) } noexcept -> ::std::same_as<region_cache_policy>;
				  })
	{
		return region_cache_policy_define(r);
	}
	else
	{
		return region_policy<R>();
	}
}

} // namespace fast_io
