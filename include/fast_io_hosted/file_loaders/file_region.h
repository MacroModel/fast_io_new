#pragma once

/**
 * @file file_region.h
 * @brief Non-contiguous, strictly bounded file/device Region adapter
 *        (`basic_file_region<Obs, Readable, Writable>` with aliases
 *        `basic_file_iregion`, `basic_file_oregion`, `basic_file_ioregion`)
 *        and validated construction helpers (`iregion`, `oregion`, `ioregion`,
 *        `establish_file_region`).
 *
 * File regions prove that a `region_*_device` need NOT own contiguous memory:
 * these handles are shallow non-owning bounded windows over an open positioned
 * observer (`{observer, base_offset, region_bytes}`). They:
 *  - validate at construction that `[base_offset, base_offset + length)` lies
 *    within the already-established logical file size;
 *  - never expose Stream (`stream_*_device`) or Positioned (`positioned_*_device`)
 *    or Contiguous (`contiguous_*_region`) capabilities;
 *  - clamp `rread_some` / `rwrite_some` strictly inside `[0, region_bytes)` and
 *    reject `rread_all` / `rwrite_all` / OOB offsets before issuing syscalls,
 *    preventing implicit file extension past the region end.
 */

namespace fast_io
{

namespace details
{

template <typename Obs>
[[nodiscard]] inline ::std::uint_least64_t query_file_region_extent(Obs const &obs) FAST_IO_HERBCEPTIONS_THROWS
{
	if constexpr (requires { ::fast_io::status(obs).size; })
	{
		return static_cast<::std::uint_least64_t>(::fast_io::status(obs).size);
	}
	else
	{
		::fast_io::details::raise_region_invalid();
	}
}

template <typename Obs>
inline void extend_file_region_extent(Obs obs, ::std::uint_least64_t new_size) FAST_IO_HERBCEPTIONS_THROWS
{
	if constexpr (requires { ::fast_io::truncate(obs, static_cast<::fast_io::uintfpos_t>(new_size)); })
	{
		::fast_io::truncate(obs, static_cast<::fast_io::uintfpos_t>(new_size));
	}
#if (!defined(_WIN32) || defined(__WINE__)) && !defined(__MSDOS__) && !defined(__wasi__)
	else if constexpr (requires { static_cast<::fast_io::posix_io_observer>(obs); })
	{
		::fast_io::truncate(static_cast<::fast_io::posix_io_observer>(obs),
							static_cast<::fast_io::uintfpos_t>(new_size));
	}
#endif
#if defined(_WIN32) || defined(__CYGWIN__)
	else if constexpr (requires { static_cast<::fast_io::nt_io_observer>(obs); })
	{
		::fast_io::truncate(static_cast<::fast_io::nt_io_observer>(obs),
							static_cast<::fast_io::uintfpos_t>(new_size));
	}
	else if constexpr (requires { static_cast<::fast_io::win32_io_observer>(obs); })
	{
		::fast_io::truncate(static_cast<::fast_io::win32_io_observer>(obs),
							static_cast<::fast_io::uintfpos_t>(new_size));
	}
#endif
	else
	{
		::fast_io::details::raise_region_invalid();
	}
}

template <typename T>
inline constexpr decltype(auto) file_region_normalize_io(T &v) noexcept
{
	if constexpr (has_adl_positioned_io_ref<T>)
	{
		return positioned_io_ref_define(v);
	}
	else if constexpr (has_adl_io_stream_ref<T>)
	{
		return ::fast_io::operations::io_stream_ref(v);
	}
	else if constexpr (has_adl_input_stream_ref<T>)
	{
		return ::fast_io::operations::input_stream_ref(v);
	}
	else
	{
		return (v);
	}
}

template <typename T>
concept measurable_positioned_file =
	requires(T &v) {
		requires requires { ::fast_io::status(v).size; } ||
					 requires { ::fast_io::status(positioned_in_normalize(v)).size; } ||
					 requires { ::fast_io::status(positioned_out_normalize(v)).size; };
	};

[[nodiscard]] inline constexpr ::fast_io::intfpos_t
file_region_translate_checked(::std::uint_least64_t base_offset, ::std::size_t length_bytes,
							  ::std::size_t offset, ::std::size_t req_len) FAST_IO_HERBCEPTIONS_THROWS
{
	::std::uint_least64_t abs_off{};
	if (!region_range_valid(length_bytes, offset, req_len) ||
		!region_checked_add_u64(base_offset, static_cast<::std::uint_least64_t>(offset), abs_off) ||
		!region_fits_intfpos(abs_off)) [[unlikely]]
	{
		raise_region_overflow();
	}
	return static_cast<::fast_io::intfpos_t>(abs_off);
}

template <bool IsWrite, typename Obs, typename BytePtr>
[[nodiscard]] inline BytePtr
file_region_rw_some_impl(Obs obs, ::std::uint_least64_t base_offset, ::std::size_t length_bytes,
						 ::std::size_t offset, BytePtr first, BytePtr last) FAST_IO_HERBCEPTIONS_THROWS
{
	if (offset > length_bytes) [[unlikely]]
	{
		raise_region_overflow();
	}
	::std::size_t const req{static_cast<::std::size_t>(last - first)};
	::std::size_t const avail{length_bytes - offset};
	::std::size_t const clamped{req < avail ? req : avail};
	if (clamped == 0u)
	{
		return first;
	}
	::fast_io::intfpos_t const abs_off{file_region_translate_checked(base_offset, length_bytes, offset, clamped)};
	if constexpr (IsWrite)
	{
		return ::fast_io::operations::decay::pwrite_some_bytes_decay(obs, first, first + clamped, abs_off);
	}
	else
	{
		return ::fast_io::operations::decay::pread_some_bytes_decay(obs, first, first + clamped, abs_off);
	}
}

template <typename Obs>
inline void
file_region_write_all_impl(Obs obs, ::std::uint_least64_t base_offset, ::std::size_t length_bytes,
						   ::std::size_t offset, ::std::byte const *first,
						   ::std::byte const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	::std::size_t const req{static_cast<::std::size_t>(last - first)};
	::fast_io::intfpos_t const abs_off{file_region_translate_checked(base_offset, length_bytes, offset, req)};
	if (req != 0u)
	{
		::fast_io::operations::decay::pwrite_all_bytes_decay(obs, first, last, abs_off);
	}
}

template <bool IsWrite, typename Obs>
[[nodiscard]] inline ::fast_io::io_scatter_status_t
file_region_scatter_some_impl(Obs obs, ::std::uint_least64_t base_offset, ::std::size_t length_bytes,
							  ::std::size_t offset, ::fast_io::io_scatter_t const *scatters,
							  ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	if (offset > length_bytes) [[unlikely]]
	{
		raise_region_overflow();
	}
	::std::size_t avail{length_bytes - offset};
	::std::size_t pos{};
	while (pos != n && avail != 0u)
	{
		::std::size_t const item_len{scatters[pos].len};
		if (item_len == 0u)
		{
			++pos;
			continue;
		}
		if (item_len <= avail)
		{
			::std::size_t full_cnt{1u};
			::std::size_t batch_avail{avail - item_len};
			while (pos + full_cnt != n && scatters[pos + full_cnt].len <= batch_avail)
			{
				batch_avail -= scatters[pos + full_cnt].len;
				++full_cnt;
			}
			::fast_io::intfpos_t const abs_off{
				file_region_translate_checked(base_offset, length_bytes, offset, avail - batch_avail)};
			if constexpr (IsWrite)
			{
				auto const st{::fast_io::operations::decay::scatter_pwrite_some_bytes_decay(
					obs, scatters + pos, full_cnt, abs_off)};
				return {pos + st.position, st.position_in_scatter};
			}
			else
			{
				auto const st{::fast_io::operations::decay::scatter_pread_some_bytes_decay(
					obs, scatters + pos, full_cnt, abs_off)};
				return {pos + st.position, st.position_in_scatter};
			}
		}
		else
		{
			auto const *base_p{static_cast<::std::byte const *>(scatters[pos].base)};
			if constexpr (IsWrite)
			{
				auto const *end_p{file_region_rw_some_impl<true>(
					obs, base_offset, length_bytes, offset, base_p, base_p + avail)};
				return {pos, static_cast<::std::size_t>(end_p - base_p)};
			}
			else
			{
				auto *mut_p{const_cast<::std::byte *>(base_p)};
				auto *end_p{file_region_rw_some_impl<false>(
					obs, base_offset, length_bytes, offset, mut_p, mut_p + avail)};
				return {pos, static_cast<::std::size_t>(end_p - mut_p)};
			}
		}
	}
	return {pos, 0u};
}

} // namespace details

template <typename Obs, bool Readable, bool Writable>
	requires(Readable || Writable)
struct basic_file_region
{
	using observer_type = Obs;
	static inline constexpr bool is_readable{Readable};
	static inline constexpr bool is_writable{Writable};

	Obs obs{};
	::std::uint_least64_t base_offset{};
	::std::size_t length_bytes{};

	inline constexpr operator basic_file_region<Obs, true, false>() const noexcept
		requires(Readable && Writable)
	{
		return {obs, base_offset, length_bytes};
	}

	inline constexpr operator basic_file_region<Obs, false, true>() const noexcept
		requires(Readable && Writable)
	{
		return {obs, base_offset, length_bytes};
	}

	[[nodiscard]] inline constexpr ::std::size_t size() const noexcept
	{
		return length_bytes;
	}

	[[nodiscard]] inline constexpr ::std::size_t size_bytes() const noexcept
	{
		return length_bytes;
	}

	[[nodiscard]] inline constexpr bool empty() const noexcept
	{
		return length_bytes == 0u;
	}

	[[nodiscard]] inline constexpr ::std::uint_least64_t file_offset() const noexcept
	{
		return base_offset;
	}

	[[nodiscard]] inline constexpr Obs native_observer() const noexcept
	{
		return obs;
	}

	[[nodiscard]] inline constexpr ::fast_io::intfpos_t
	translate_offset_checked(::std::size_t offset, ::std::size_t len) const FAST_IO_HERBCEPTIONS_THROWS
	{
		return details::file_region_translate_checked(base_offset, length_bytes, offset, len);
	}

	[[nodiscard]] inline constexpr basic_file_region
	subregion(::std::size_t offset, ::std::size_t len) const FAST_IO_HERBCEPTIONS_THROWS
	{
		auto const sub_base{static_cast<::std::uint_least64_t>(translate_offset_checked(offset, len))};
		return {obs, sub_base, len};
	}
};

template <typename Obs>
using basic_file_iregion = basic_file_region<Obs, true, false>;

template <typename Obs>
using basic_file_oregion = basic_file_region<Obs, false, true>;

template <typename Obs>
using basic_file_ioregion = basic_file_region<Obs, true, true>;

template <typename Obs, bool Readable, bool Writable>
[[nodiscard]] inline constexpr ::std::size_t
region_size_define(basic_file_region<Obs, Readable, Writable> const &r) noexcept
{
	return r.length_bytes;
}

template <typename Obs, bool Readable, bool Writable>
[[nodiscard]] inline constexpr basic_file_region<Obs, Readable, Writable>
region_subregion_define(basic_file_region<Obs, Readable, Writable> const &r, ::std::size_t offset,
						::std::size_t len) FAST_IO_HERBCEPTIONS_THROWS
{
	return r.subregion(offset, len);
}

template <typename Obs, bool Readable, bool Writable>
	requires Readable
[[nodiscard]] inline ::std::byte *
region_read_some_bytes_define(basic_file_region<Obs, Readable, Writable> r, ::std::size_t offset,
							  ::std::byte *first, ::std::byte *last) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::file_region_rw_some_impl<false>(r.obs, r.base_offset, r.length_bytes, offset, first, last);
}

template <typename Obs, bool Readable, bool Writable>
	requires Readable
[[nodiscard]] inline ::fast_io::io_scatter_status_t
region_scatter_read_some_bytes_define(basic_file_region<Obs, Readable, Writable> r, ::std::size_t offset,
									  ::fast_io::io_scatter_t const *scatters,
									  ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::file_region_scatter_some_impl<false>(r.obs, r.base_offset, r.length_bytes, offset, scatters, n);
}

template <typename Obs, bool Readable, bool Writable>
	requires Writable
[[nodiscard]] inline ::std::byte const *
region_write_some_bytes_define(basic_file_region<Obs, Readable, Writable> r, ::std::size_t offset,
							   ::std::byte const *first, ::std::byte const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::file_region_rw_some_impl<true>(r.obs, r.base_offset, r.length_bytes, offset, first, last);
}

template <typename Obs, bool Readable, bool Writable>
	requires Writable
inline void
region_write_all_bytes_define(basic_file_region<Obs, Readable, Writable> r, ::std::size_t offset,
							  ::std::byte const *first, ::std::byte const *last) FAST_IO_HERBCEPTIONS_THROWS
{
	details::file_region_write_all_impl(r.obs, r.base_offset, r.length_bytes, offset, first, last);
}

template <typename Obs, bool Readable, bool Writable>
	requires Writable
[[nodiscard]] inline ::fast_io::io_scatter_status_t
region_scatter_write_some_bytes_define(basic_file_region<Obs, Readable, Writable> r, ::std::size_t offset,
									   ::fast_io::io_scatter_t const *scatters,
									   ::std::size_t n) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::file_region_scatter_some_impl<true>(r.obs, r.base_offset, r.length_bytes, offset, scatters, n);
}

namespace details
{

template <bool Readable, bool Writable, typename Obs>
[[nodiscard]] inline basic_file_region<::std::remove_cvref_t<Obs>, Readable, Writable>
validate_and_make_file_region(Obs &&obs, ::std::uint_least64_t base_offset,
							  ::std::size_t length_bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	::std::uint_least64_t const fsize{query_file_region_extent(obs)};
	::std::uint_least64_t end_off{};
	if (base_offset > fsize || static_cast<::std::uint_least64_t>(length_bytes) > fsize - base_offset ||
		!region_checked_add_u64(base_offset, static_cast<::std::uint_least64_t>(length_bytes), end_off) ||
		!region_fits_intfpos(end_off)) [[unlikely]]
	{
		raise_region_overflow();
	}
	return {obs, base_offset, length_bytes};
}

} // namespace details

namespace operations
{

template <positioned_byte_input_device Dev>
	requires ::fast_io::details::measurable_positioned_file<Dev>
[[nodiscard]] inline auto iregion(Dev &&dev, ::std::uint_least64_t base_offset,
								  ::std::size_t length_bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::details::validate_and_make_file_region<true, false>(
		::fast_io::details::positioned_in_normalize(dev), base_offset, length_bytes);
}

template <positioned_byte_output_device Dev>
	requires ::fast_io::details::measurable_positioned_file<Dev>
[[nodiscard]] inline auto oregion(Dev &&dev, ::std::uint_least64_t base_offset,
								  ::std::size_t length_bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::details::validate_and_make_file_region<false, true>(
		::fast_io::details::positioned_out_normalize(dev), base_offset, length_bytes);
}

template <positioned_io_device Dev>
	requires positioned_byte_input_device<Dev> && positioned_byte_output_device<Dev> &&
			 ::fast_io::details::measurable_positioned_file<Dev>
[[nodiscard]] inline auto ioregion(Dev &&dev, ::std::uint_least64_t base_offset,
								   ::std::size_t length_bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return ::fast_io::details::validate_and_make_file_region<true, true>(
		::fast_io::details::file_region_normalize_io(dev), base_offset, length_bytes);
}

template <positioned_output_device Dev>
	requires positioned_byte_output_device<Dev> && ::fast_io::details::measurable_positioned_file<Dev>
[[nodiscard]] inline auto establish_file_region(Dev &&dev, ::std::uint_least64_t base_offset,
												::std::size_t length_bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	::std::uint_least64_t end_off{};
	if (!::fast_io::details::region_checked_add_u64(base_offset, static_cast<::std::uint_least64_t>(length_bytes), end_off) ||
		!::fast_io::details::region_fits_intfpos(end_off)) [[unlikely]]
	{
		::fast_io::details::raise_region_overflow();
	}
	if constexpr (positioned_byte_input_device<Dev> &&
				  (::fast_io::details::has_adl_positioned_io_ref<Dev> ||
				   ::fast_io::details::has_adl_io_stream_ref<Dev> ||
				   ::fast_io::details::has_adl_input_stream_ref<Dev>))
	{
		auto obs{::fast_io::details::file_region_normalize_io(dev)};
		if (end_off > ::fast_io::details::query_file_region_extent(obs))
		{
			::fast_io::details::extend_file_region_extent(obs, end_off);
		}
		return basic_file_ioregion<::std::remove_cvref_t<decltype(obs)>>{obs, base_offset, length_bytes};
	}
	else
	{
		auto obs{::fast_io::details::positioned_out_normalize(dev)};
		if (end_off > ::fast_io::details::query_file_region_extent(obs))
		{
			::fast_io::details::extend_file_region_extent(obs, end_off);
		}
		return basic_file_oregion<::std::remove_cvref_t<decltype(obs)>>{obs, base_offset, length_bytes};
	}
}

} // namespace operations

} // namespace fast_io
