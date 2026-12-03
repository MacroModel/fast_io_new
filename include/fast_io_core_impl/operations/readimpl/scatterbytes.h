/*
 * Sequential byte-scatter input synthesis (primitive operation sublayer).
 *
 * This file bridges native byte destinations and one-byte typed scatter
 * protocols with bounded descriptor materialization, then implements exact
 * some/all progress. It adapts primitive device capability shapes; it is not a
 * scanner protocol and grants no extra destination lifetime or bounds.
 */

namespace fast_io
{

namespace details
{

template <typename instmtype>
inline constexpr io_scatter_status_t scatter_pread_some_bytes_cold_impl(
	instmtype &insm, io_scatter_t const *pscatters, ::std::size_t n, ::fast_io::intfpos_t offset);

template <typename instmtype>
inline constexpr void scatter_pread_all_bytes_cold_impl(
	instmtype &insm, io_scatter_t const *pscatters, ::std::size_t n, ::fast_io::intfpos_t offset);

// Byte scatter adaptation preserves the owner established by the public entry point. Reinterpreting descriptors may
// change the payload unit, but never the lifetime or transport policy of the normalized input observer.

template <typename instmtype>
#if __has_cpp_attribute(__gnu__::__cold__)
[[__gnu__::__cold__]]
#endif
inline constexpr io_scatter_status_t scatter_read_some_bytes_cold_impl(instmtype &insm, io_scatter_t const *pscatters,
																	   ::std::size_t n)
{
	using char_type = typename instmtype::input_char_type;
	if constexpr (::fast_io::operations::decay::defines::has_scatter_read_some_bytes_underflow_define<instmtype>)
	{
		// Byte and typed descriptors share one native count limit: element width changes payload units, not the number
		// of iovec-like entries. A some-operation exposes only this admitted prefix to its backend.
		::std::size_t const count{
			::fast_io::details::scatter_read_maximum_count_clamp<char_type, instmtype>(n)};
		return scatter_read_some_bytes_underflow_define(insm, pscatters, count);
	}
	else if constexpr (::fast_io::operations::decay::defines::has_read_some_bytes_underflow_define<instmtype>)
	{
		for (::std::size_t i{}; i != n; ++i)
		{
			auto [baseb, len] = pscatters[i];
			::std::byte *base{reinterpret_cast<::std::byte *>(const_cast<void *>(baseb))};
			auto const range{
				::fast_io::details::scatter_to_input_scalar_range(base, len)};
			auto written{::fast_io::details::read_some_bytes_impl(
				insm, range.first, range.last)};
			::std::size_t const sz{
				::fast_io::details::input_pointer_range_size(range.first, written)};
			if (sz != len)
			{
				return {i, sz};
			}
		}
		return {n, 0};
	}
	else if constexpr (::fast_io::operations::decay::defines::has_scatter_read_all_bytes_underflow_define<instmtype> ||
					   ::fast_io::operations::decay::defines::has_read_all_bytes_underflow_define<instmtype>)
	{
		::fast_io::details::scatter_read_all_bytes_cold_impl(insm, pscatters, n);
		return {n, 0};
	}
	else if constexpr (sizeof(char_type) == 1 &&
					   ::fast_io::operations::decay::defines::has_any_of_read_operations<instmtype>)
	{
		for (::std::size_t i{}; i != n; ++i)
		{
			auto [baseb, len] = pscatters[i];
			char_type *base{reinterpret_cast<char_type *>(const_cast<void *>(baseb))};
			auto const range{
				::fast_io::details::scatter_to_input_scalar_range(base, len)};
			auto written{::fast_io::details::read_some_impl(
				insm, range.first, range.last)};
			::std::size_t const sz{
				::fast_io::details::input_pointer_range_size(range.first, written)};
			if (sz != len)
			{
				return {i, sz};
			}
		}
		return {n, 0};
	}
	else if constexpr (::fast_io::operations::decay::defines::has_input_or_io_stream_seek_bytes_define<instmtype> &&
					   (::fast_io::operations::decay::defines::has_any_of_pread_bytes_operations<instmtype>))
	{
		auto const current_position{
			::fast_io::operations::decay::input_stream_seek_bytes_decay_dispatch(insm, 0, ::fast_io::seekdir::cur)};
		auto ret{scatter_pread_some_bytes_cold_impl(insm, pscatters, n, current_position)};
		// Byte seek and byte-pread concepts share one coordinate, while status semantically proves a prefix of the
		// submitted writable ranges. Reading at the queried origin and advancing by that checked prefix exactly simulates
		// sequential scatter input without exposing positional I/O's unchanged cursor.
		::fast_io::operations::decay::input_stream_seek_bytes_decay_dispatch(
			insm, ::fast_io::fposoffadd_scatters(0, pscatters, ret), ::fast_io::seekdir::cur);
		return ret;
	}
	else if constexpr (sizeof(char_type) == 1 &&
					   ::fast_io::operations::decay::defines::has_input_or_io_stream_seek_define<instmtype> &&
					   (::fast_io::operations::decay::defines::has_any_of_pread_operations<instmtype>))
	{
		auto const current_position{
			::fast_io::operations::decay::input_stream_seek_decay_dispatch(insm, 0, ::fast_io::seekdir::cur)};
		auto ret{scatter_pread_some_bytes_cold_impl(
			insm, pscatters, n, current_position)};
		::fast_io::operations::decay::input_stream_seek_decay_dispatch(insm, ::fast_io::fposoffadd_scatters(0, pscatters, ret),
																	   ::fast_io::seekdir::cur);
		return ret;
	}
}

template <typename instmtype>
inline constexpr io_scatter_status_t scatter_read_some_bytes_impl(instmtype &insm, io_scatter_t const *pscatters,
																  ::std::size_t n)
{
	if (n == 0u)
	{
		return {};
	}
	if constexpr (::fast_io::operations::decay::defines::has_input_or_io_stream_mutex_ref_define<instmtype>)
	{
		if constexpr (::fast_io::operations::decay::defines::has_complete_input_stream_mutex_protocol<instmtype>)
		{
			::fast_io::operations::decay::stream_ref_decay_lock_guard lg{
				::fast_io::operations::decay::input_stream_mutex_ref_decay(insm)};
			decltype(auto) unlocked = ::fast_io::operations::decay::input_stream_unlocked_ref_decay(insm);
			return ::fast_io::details::scatter_read_some_bytes_impl(unlocked, pscatters, n);
		}
		else
		{
			static_assert(
				::fast_io::operations::decay::defines::has_complete_input_stream_mutex_protocol<instmtype>,
				"an input mutex marker requires a complete, character-preserving, type-progressing unlocked protocol");
		}
	}
	else if constexpr (::fast_io::operations::decay::defines::has_ibuffer_basic_operations<instmtype>)
	{
		using char_type = typename instmtype::input_char_type;
		auto curr{ibuffer_curr(insm)};
		auto ed{ibuffer_end(insm)};

		::std::size_t buffptrdiff{
			::fast_io::details::ibuffer_remaining_size(curr, ed)};
		auto i{pscatters}, e{pscatters + n};
		for (; i != e; ++i)
		{
			auto [base, len] = *i;
			if (len <= buffptrdiff)
#if __has_cpp_attribute(likely)
				[[likely]]
#endif
			{
				using char_type_ptr
#if __has_cpp_attribute(__gnu__::__may_alias__)
					[[__gnu__::__may_alias__]]
#endif
					= char_type *;
				::fast_io::details::non_overlapped_copy_n(
					curr, len, reinterpret_cast<char_type_ptr>(const_cast<void *>(base)));
				curr = ::fast_io::details::input_pointer_advance(curr, len);
				buffptrdiff -= len;
			}
			else
			{
				break;
			}
		}
		ibuffer_set_curr(insm, curr);
		if (i != e)
#if __has_cpp_attribute(unlikely)
			[[unlikely]]
#endif
		{
			auto ret{::fast_io::details::scatter_read_some_bytes_cold_impl(insm, i, static_cast<::std::size_t>(e - i))};
			ret.position += static_cast<::std::size_t>(i - pscatters);
			return ret;
		}
		return {n, 0};
	}
	else
	{
		if constexpr (
			::fast_io::details::abi_value_direct_scatter_read_some_bytes<instmtype>)
		{
			return ::fast_io::details::scatter_read_some_bytes_abi_value_direct_impl(
				insm, pscatters, n);
		}
		return ::fast_io::details::scatter_read_some_bytes_cold_impl(insm, pscatters, n);
	}
}

template <typename instmtype>
#if __has_cpp_attribute(__gnu__::__cold__)
[[__gnu__::__cold__]]
#endif
inline constexpr void scatter_read_all_bytes_cold_impl(instmtype &insm, io_scatter_t const *pscatters, ::std::size_t n)
{
	using char_type = typename instmtype::input_char_type;
	if constexpr (::fast_io::operations::decay::defines::has_scatter_read_all_bytes_underflow_define<instmtype>)
	{
		constexpr ::std::size_t maximum{
			::fast_io::details::scatter_read_maximum_count_or_unlimited<char_type, instmtype>()};
		// A completed batch establishes an exact descriptor boundary at which the byte request may be partitioned. The
		// concatenation of these consecutive batches is the original scatter list, including zero-length descriptors.
		while (maximum < n)
		{
			scatter_read_all_bytes_underflow_define(insm, pscatters, maximum);
			pscatters += maximum;
			n -= maximum;
		}
		scatter_read_all_bytes_underflow_define(insm, pscatters, n);
	}
	else if constexpr (::fast_io::operations::decay::defines::has_read_all_bytes_underflow_define<instmtype>)
	{
		for (auto i{pscatters}, e{pscatters + n}; i != e; ++i)
		{
			auto [basep, len] = *i;
			::std::byte *base{reinterpret_cast<::std::byte *>(const_cast<void *>(basep))};
			auto const range{
				::fast_io::details::scatter_to_input_scalar_range(base, len)};
			::fast_io::details::read_all_bytes_impl(
				insm, range.first, range.last);
		}
	}
	else if constexpr (::fast_io::operations::decay::defines::has_scatter_read_some_bytes_underflow_define<instmtype>)
	{
		for (;;)
		{
			auto ret{::fast_io::details::scatter_read_some_bytes_impl(insm, pscatters, n)};
			::std::size_t retpos{ret.position};
			if (retpos == n)
			{
				return;
			}
			::std::size_t pisc{ret.position_in_scatter};
			if (retpos == 0u && pisc == 0u)
			{
				::fast_io::throw_parse_code(::fast_io::parse_code::end_of_file);
			}
			if (pisc)
			{
				auto pi = pscatters[ret.position];
				::std::byte *base{reinterpret_cast<::std::byte *>(const_cast<void *>(pi.base))};
				::fast_io::details::read_all_bytes_impl(insm, base + pisc, base + pi.len);
				++retpos;
			}
			pscatters += retpos;
			n -= retpos;
		}
	}
	else if constexpr (::fast_io::operations::decay::defines::has_read_some_bytes_underflow_define<instmtype>)
	{
		for (auto i{pscatters}, e{pscatters + n}; i != e; ++i)
		{
			auto [basep, len] = *i;
			::std::byte *base{reinterpret_cast<::std::byte *>(const_cast<void *>(basep))};
			auto const range{
				::fast_io::details::scatter_to_input_scalar_range(base, len)};
			::fast_io::details::read_all_bytes_impl(
				insm, range.first, range.last);
		}
	}
	else if constexpr (sizeof(char_type) == 1 &&
					   ::fast_io::operations::decay::defines::has_any_of_read_operations<instmtype>)
	{
		for (auto i{pscatters}, e{pscatters + n}; i != e; ++i)
		{
			auto [basep, len] = *i;
			char_type *base{reinterpret_cast<char_type *>(const_cast<void *>(basep))};
			auto const range{
				::fast_io::details::scatter_to_input_scalar_range(base, len)};
			::fast_io::details::read_all_impl(
				insm, range.first, range.last);
		}
	}
	else if constexpr (::fast_io::operations::decay::defines::has_input_or_io_stream_seek_bytes_define<instmtype> &&
					   (::fast_io::operations::decay::defines::has_any_of_pread_bytes_operations<instmtype>))
	{
		auto const current_position{
			::fast_io::operations::decay::input_stream_seek_bytes_decay_dispatch(insm, 0, ::fast_io::seekdir::cur)};
		scatter_pread_all_bytes_cold_impl(insm, pscatters, n, current_position);
		// Byte all-pread completion proves every destination byte initialized from the queried origin while leaving the
		// stream cursor unchanged. The complete checked scatter extent is consequently the exact sequential advance.
		::fast_io::operations::decay::input_stream_seek_bytes_decay_dispatch(
			insm, ::fast_io::fposoffadd_scatters(0, pscatters, {n, 0}), ::fast_io::seekdir::cur);
	}
	else if constexpr (sizeof(char_type) == 1 &&
					   ::fast_io::operations::decay::defines::has_input_or_io_stream_seek_define<instmtype> &&
					   (::fast_io::operations::decay::defines::has_any_of_pread_operations<instmtype>))
	{
		auto const current_position{
			::fast_io::operations::decay::input_stream_seek_decay_dispatch(insm, 0, ::fast_io::seekdir::cur)};
		scatter_pread_all_bytes_cold_impl(
			insm, pscatters, n, current_position);
		::fast_io::operations::decay::input_stream_seek_decay_dispatch(
			insm, ::fast_io::fposoffadd_scatters(0, pscatters, {n, 0}), ::fast_io::seekdir::cur);
	}
}

template <typename instmtype>
inline constexpr void scatter_read_all_bytes_impl(instmtype &insm, io_scatter_t const *pscatters, ::std::size_t n)
{
	if (n == 0u)
	{
		return;
	}
	if constexpr (::fast_io::operations::decay::defines::has_input_or_io_stream_mutex_ref_define<instmtype>)
	{
		if constexpr (::fast_io::operations::decay::defines::has_complete_input_stream_mutex_protocol<instmtype>)
		{
			::fast_io::operations::decay::stream_ref_decay_lock_guard lg{
				::fast_io::operations::decay::input_stream_mutex_ref_decay(insm)};
			decltype(auto) unlocked = ::fast_io::operations::decay::input_stream_unlocked_ref_decay(insm);
			return ::fast_io::details::scatter_read_all_bytes_impl(unlocked, pscatters, n);
		}
		else
		{
			static_assert(
				::fast_io::operations::decay::defines::has_complete_input_stream_mutex_protocol<instmtype>,
				"an input mutex marker requires a complete, character-preserving, type-progressing unlocked protocol");
		}
	}
	else if constexpr (::fast_io::operations::decay::defines::has_ibuffer_basic_operations<instmtype>)
	{
		using char_type = typename instmtype::input_char_type;
		auto curr{ibuffer_curr(insm)};
		auto ed{ibuffer_end(insm)};

		::std::size_t buffptrdiff{
			::fast_io::details::ibuffer_remaining_size(curr, ed)};

		auto i{pscatters}, e{pscatters + n};
		for (; i != e; ++i)
		{
			auto [base, len] = *i;
			if (len <= buffptrdiff)
#if __has_cpp_attribute(likely)
				[[likely]]
#endif
			{
				using char_type_ptr
#if __has_cpp_attribute(__gnu__::__may_alias__)
					[[__gnu__::__may_alias__]]
#endif
					= char_type *;
				::fast_io::details::non_overlapped_copy_n(
					curr, len, reinterpret_cast<char_type_ptr>(const_cast<void *>(base)));
				curr = ::fast_io::details::input_pointer_advance(curr, len);
				buffptrdiff -= len;
			}
			else
			{
				break;
			}
		}
		ibuffer_set_curr(insm, curr);
		if (i != e)
#if __has_cpp_attribute(unlikely)
			[[unlikely]]
#endif
		{
			return ::fast_io::details::scatter_read_all_bytes_cold_impl(insm, i, static_cast<::std::size_t>(e - i));
		}
	}
	else
	{
		if constexpr (
			!::fast_io::operations::decay::defines::has_read_all_bytes_underflow_define<instmtype> &&
			!::fast_io::operations::decay::defines::has_scatter_read_all_bytes_underflow_define<instmtype> &&
			::fast_io::details::abi_value_direct_scatter_read_some_bytes<instmtype> &&
			::fast_io::details::abi_value_direct_read_some_bytes<instmtype>)
		{
			return ::fast_io::details::scatter_read_all_bytes_abi_value_direct_impl(
				insm, pscatters, n);
		}
		return ::fast_io::details::scatter_read_all_bytes_cold_impl(insm, pscatters, n);
	}
}

} // namespace details

} // namespace fast_io
