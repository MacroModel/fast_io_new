#pragma once

/**
 * @file operations/transmitimpl/models.h
 * @brief Unified 9-way `transmit` engine covering all Stream (S), Positioned (P),
 *        and bounded Region (R) endpoint combinations (`S/P/R -> S/P/R`),
 *        completion contracts (`until_eof`, `some`, `all`), non-truncation probes,
 *        and memory/file overlap safety.
 *
 * Parameter convention (Input first, Output second):
 *   - `transmit` / `transmit_some` / `transmit_all`       (S -> S)
 *   - `sptransmit*` (S -> P),   `srtransmit*` (S -> R)
 *   - `pstransmit*` (P -> S),   `pptransmit*` (P -> P),   `prtransmit*` (P -> R)
 *   - `rstransmit*` (R -> S),   `rptransmit*` (R -> P),   `rrtransmit*` (R -> R)
 */

namespace fast_io
{

namespace details
{

enum class transmit_endpoint_model : unsigned char
{
	stream = 0,
	positioned = 1,
	region = 2
};

struct kernel_file_transmit_slot
{
	int fd{-1};
	bool explicit_off{};
	::std::int_least64_t off{};
};

template <transmit_endpoint_model Model, bool IsOutput, typename Endpoint>
[[nodiscard]] inline auto extract_kernel_file_observer(Endpoint &ep) noexcept
{
	if constexpr (Model == transmit_endpoint_model::region)
	{
		if constexpr (!contiguous_input_region<Endpoint> && !contiguous_output_region<Endpoint> &&
					  requires { ep.native_observer(); ep.file_offset(); })
		{
			return ep.native_observer();
		}
		else
		{
			return 0;
		}
	}
	else if constexpr (Model == transmit_endpoint_model::positioned)
	{
		constexpr bool is_buf{IsOutput ? buffered_stream_output_device<Endpoint> : buffered_stream_input_device<Endpoint>};
		if constexpr (!is_buf)
		{
			if constexpr (IsOutput)
			{
				return positioned_out_normalize(ep);
			}
			else
			{
				return positioned_in_normalize(ep);
			}
		}
		else
		{
			return 0;
		}
	}
	else
	{
		constexpr bool is_buf{IsOutput ? buffered_stream_output_device<Endpoint> : buffered_stream_input_device<Endpoint>};
		if constexpr (!is_buf)
		{
			if constexpr (IsOutput && stream_output_device<Endpoint>)
			{
				return ::fast_io::operations::output_stream_ref(ep);
			}
			else if constexpr (!IsOutput && stream_input_device<Endpoint>)
			{
				return ::fast_io::operations::input_stream_ref(ep);
			}
			else
			{
				return 0;
			}
		}
		else
		{
			return 0;
		}
	}
}

template <transmit_endpoint_model Model, bool IsOutput, typename Endpoint>
[[nodiscard]] inline kernel_file_transmit_slot
probe_kernel_file_slot(Endpoint &ep, ::std::uint_least64_t rel_pos) noexcept
{
#if (!defined(_WIN32) || defined(__WINE__)) && !defined(__MSDOS__) && !defined(__wasi__)
	decltype(auto) obs{extract_kernel_file_observer<Model, IsOutput>(ep)};
	if constexpr (requires { obs.native_handle(); })
	{
		auto nh{obs.native_handle()};
		if constexpr (::std::same_as<decltype(nh), int>)
		{
			if (nh >= 0)
			{
				if constexpr (Model == transmit_endpoint_model::region)
				{
					::std::uint_least64_t abs_u{};
					if (region_checked_add_u64(ep.file_offset(), rel_pos, abs_u) &&
						abs_u <= static_cast<::std::uint_least64_t>((~::std::uint_least64_t{}) >> 1u))
					{
						return {nh, true, static_cast<::std::int_least64_t>(abs_u)};
					}
				}
				else if constexpr (Model == transmit_endpoint_model::positioned)
				{
					return {nh, true, static_cast<::std::int_least64_t>(rel_pos)};
				}
				else
				{
					return {nh, false, 0};
				}
			}
		}
	}
#else
	static_cast<void>(ep);
	static_cast<void>(rel_pos);
#endif
	return {};
}

enum class transmit_completion_mode : unsigned char
{
	until_eof = 0,
	some = 1,
	all = 2
};

struct transmit_endpoint_identity
{
	bool has_dev_ino{};
	::std::uintmax_t dev{};
	::std::uintmax_t ino{};
	::std::uintptr_t native_token{};
	bool has_abs_offset{};
	::std::uint_least64_t abs_offset{};
	::std::uint_least64_t file_size_hint{};
	bool has_file_size{};
};

template <typename Obs>
[[nodiscard]] inline transmit_endpoint_identity
probe_observer_identity(Obs const &obs, ::std::uint_least64_t abs_off, bool have_abs) noexcept
{
	transmit_endpoint_identity id{};
	id.has_abs_offset = have_abs;
	id.abs_offset = abs_off;
	if constexpr (requires { obs.native_handle(); })
	{
		auto nh{obs.native_handle()};
		if constexpr (::std::is_pointer_v<decltype(nh)>)
		{
			id.native_token = reinterpret_cast<::std::uintptr_t>(nh);
		}
		else if constexpr (::std::integral<decltype(nh)>)
		{
			if (static_cast<::std::intptr_t>(nh) >= 0)
			{
				id.native_token = static_cast<::std::uintptr_t>(static_cast<::std::size_t>(nh) + 1u);
			}
		}
	}
	if constexpr (requires { status(obs); })
	{
#if defined(__HERBCEPTIONS__)
		try
		{
			auto const st{status(obs)};
			id.has_dev_ino = true;
			id.dev = st.dev;
			id.ino = st.ino;
			id.has_file_size = true;
			id.file_size_hint = static_cast<::std::uint_least64_t>(st.size);
		}
		catch throws(::std::error)
		{
		}
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
		catch (...)
		{
		}
#endif
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
		try
		{
			auto const st{status(obs)};
			id.has_dev_ino = true;
			id.dev = st.dev;
			id.ino = st.ino;
			id.has_file_size = true;
			id.file_size_hint = static_cast<::std::uint_least64_t>(st.size);
		}
		catch (...)
		{
		}
#else
		// No-exception builds rely on native handle token identity without throwing `status(obs)`.
		static_cast<void>(obs);
#endif
	}
	return id;
}

template <transmit_endpoint_model Model, bool IsOutput, typename Endpoint>
[[nodiscard]] inline transmit_endpoint_identity
probe_endpoint_identity(Endpoint &ep, ::std::uint_least64_t rel_off) noexcept
{
	if constexpr (Model == transmit_endpoint_model::region)
	{
		if constexpr (requires { ep.native_observer(); ep.file_offset(); })
		{
			return probe_observer_identity(ep.native_observer(), ep.file_offset() + rel_off, true);
		}
		else
		{
			return {};
		}
	}
	else if constexpr (Model == transmit_endpoint_model::positioned)
	{
		if constexpr (IsOutput)
		{
			decltype(auto) obs{positioned_out_normalize(ep)};
			return probe_observer_identity(obs, rel_off, true);
		}
		else
		{
			decltype(auto) obs{positioned_in_normalize(ep)};
			return probe_observer_identity(obs, rel_off, true);
		}
	}
	else
	{
		return {};
	}
}

[[nodiscard]] inline constexpr bool
identities_refer_same_file(transmit_endpoint_identity const &a, transmit_endpoint_identity const &b) noexcept
{
	if (a.has_dev_ino && b.has_dev_ino)
	{
		return a.dev == b.dev && a.ino == b.ino;
	}
	if (a.native_token != 0u && b.native_token != 0u)
	{
		return a.native_token == b.native_token;
	}
	return false;
}

template <transmit_endpoint_model Model, typename Endpoint>
struct transmit_source_adapter
{
	Endpoint *ep{};
	::std::uint_least64_t pos{};
	::std::size_t reg_size{};

	inline constexpr transmit_source_adapter(Endpoint &e, ::std::uint_least64_t start_off) FAST_IO_HERBCEPTIONS_THROWS
		: ep(__builtin_addressof(e)),
		  pos(start_off)
	{
		if constexpr (Model == transmit_endpoint_model::region)
		{
			reg_size = region_size_define(e);
			if (start_off > reg_size) [[unlikely]]
			{
				raise_region_overflow();
			}
		}
		else if constexpr (Model == transmit_endpoint_model::positioned)
		{
			if (!positioned_offset_valid(static_cast<::fast_io::intfpos_t>(start_off))) [[unlikely]]
			{
				raise_region_invalid();
			}
		}
	}

	[[nodiscard]] inline constexpr bool has_fixed_limit() const noexcept
	{
		return Model == transmit_endpoint_model::region;
	}

	[[nodiscard]] inline constexpr ::std::size_t remaining_limit() const noexcept
	{
		return Model == transmit_endpoint_model::region ? (reg_size - static_cast<::std::size_t>(pos)) : 0u;
	}

	[[nodiscard]] inline ::std::byte *read_some(::std::byte *first, ::std::byte *last) FAST_IO_HERBCEPTIONS_THROWS
	{
		if constexpr (Model == transmit_endpoint_model::region)
		{
			::std::byte *end_p{r_read_some_bytes_impl(*ep, static_cast<::std::size_t>(pos), first, last)};
			pos += static_cast<::std::size_t>(end_p - first);
			return end_p;
		}
		else if constexpr (Model == transmit_endpoint_model::positioned)
		{
			::std::byte *end_p{
				p_read_some_bytes_norm(*ep, first, last, static_cast<::fast_io::intfpos_t>(pos))};
			::std::size_t const got{static_cast<::std::size_t>(end_p - first)};
			pos = static_cast<::std::uint_least64_t>(
				positioned_offset_add(static_cast<::fast_io::intfpos_t>(pos), got));
			return end_p;
		}
		else
		{
			return ::fast_io::operations::read_some_bytes(*ep, first, last);
		}
	}

	[[nodiscard]] inline bool has_unconsumed_data() FAST_IO_HERBCEPTIONS_THROWS
	{
		if constexpr (Model == transmit_endpoint_model::region)
		{
			return pos < reg_size;
		}
		else if constexpr (Model == transmit_endpoint_model::positioned)
		{
			::std::byte probe{};
			::std::byte *end_p{
				p_read_some_bytes_norm(*ep, &probe, &probe + 1u, static_cast<::fast_io::intfpos_t>(pos))};
			return end_p != &probe;
		}
		else
		{
			if constexpr (buffered_stream_input_device<Endpoint>)
			{
				decltype(auto) inref{::fast_io::operations::input_stream_ref(*ep)};
				if (ibuffer_curr(inref) != ibuffer_end(inref))
				{
					return true;
				}
				return ibuffer_underflow(inref);
			}
			else
			{
				::std::byte probe{};
				::std::byte *end_p{::fast_io::operations::read_some_bytes(*ep, &probe, &probe + 1u)};
				return end_p != &probe;
			}
		}
	}
};

template <transmit_endpoint_model Model, typename Endpoint>
struct transmit_sink_adapter
{
	Endpoint *ep{};
	::std::uint_least64_t pos{};
	::std::size_t reg_size{};

	inline constexpr transmit_sink_adapter(Endpoint &e, ::std::uint_least64_t start_off) FAST_IO_HERBCEPTIONS_THROWS
		: ep(__builtin_addressof(e)),
		  pos(start_off)
	{
		if constexpr (Model == transmit_endpoint_model::region)
		{
			reg_size = region_size_define(e);
			if (start_off > reg_size) [[unlikely]]
			{
				raise_region_overflow();
			}
		}
		else if constexpr (Model == transmit_endpoint_model::positioned)
		{
			if (!positioned_offset_valid(static_cast<::fast_io::intfpos_t>(start_off))) [[unlikely]]
			{
				raise_region_invalid();
			}
		}
	}

	[[nodiscard]] inline constexpr bool has_fixed_limit() const noexcept
	{
		return Model == transmit_endpoint_model::region;
	}

	[[nodiscard]] inline constexpr ::std::size_t remaining_limit() const noexcept
	{
		return Model == transmit_endpoint_model::region ? (reg_size - static_cast<::std::size_t>(pos)) : 0u;
	}

	inline void write_all(::std::byte const *first, ::std::byte const *last) FAST_IO_HERBCEPTIONS_THROWS
	{
		::std::size_t const n{static_cast<::std::size_t>(last - first)};
		if (n == 0u)
		{
			return;
		}
		if constexpr (Model == transmit_endpoint_model::region)
		{
			r_write_all_bytes_impl(*ep, static_cast<::std::size_t>(pos), first, last);
			pos += n;
		}
		else if constexpr (Model == transmit_endpoint_model::positioned)
		{
			::fast_io::intfpos_t const cur{static_cast<::fast_io::intfpos_t>(pos)};
			::fast_io::intfpos_t const next{positioned_offset_add(cur, n)};
			p_write_all_bytes_norm(*ep, first, last, cur);
			pos = static_cast<::std::uint_least64_t>(next);
		}
		else
		{
			::fast_io::operations::write_all_bytes(*ep, first, last);
		}
	}
};

template <transmit_completion_mode Mode, transmit_endpoint_model InM, transmit_endpoint_model OutM,
		  typename InEp, typename OutEp>
[[nodiscard]] inline ::fast_io::transmit_result
transmit_unified_engine(InEp &in_ep, ::std::uint_least64_t in_off,
						OutEp &out_ep, ::std::uint_least64_t out_off,
						::std::uint_least64_t requested) FAST_IO_HERBCEPTIONS_THROWS
{
	transmit_source_adapter<InM, InEp> src{in_ep, in_off};
	transmit_sink_adapter<OutM, OutEp> dst{out_ep, out_off};

	// Validate known Region contracts upfront before writing ANY byte.
	if constexpr (Mode == transmit_completion_mode::all)
	{
		if constexpr (InM == transmit_endpoint_model::region)
		{
			if (requested > src.remaining_limit()) [[unlikely]]
			{
				raise_region_eof();
			}
		}
		if constexpr (OutM == transmit_endpoint_model::region)
		{
			if (requested > dst.remaining_limit()) [[unlikely]]
			{
				raise_region_overflow();
			}
		}
	}

	// Compute deterministic byte cap if finite.
	bool has_cap{Mode != transmit_completion_mode::until_eof};
	::std::uint_least64_t cap{requested};
	if constexpr (InM == transmit_endpoint_model::region)
	{
		::std::uint_least64_t const in_lim{src.remaining_limit()};
		if (!has_cap || in_lim < cap)
		{
			cap = in_lim;
			has_cap = true;
		}
	}
	if constexpr (OutM == transmit_endpoint_model::region)
	{
		::std::uint_least64_t const out_lim{dst.remaining_limit()};
		if (Mode == transmit_completion_mode::until_eof)
		{
			// Transfer up to out_lim, then check whether source still has unconsumed bytes!
			if (!has_cap || out_lim < cap)
			{
				cap = out_lim;
				has_cap = true;
			}
		}
		else if (Mode == transmit_completion_mode::some)
		{
			if (out_lim < cap)
			{
				cap = out_lim;
			}
		}
	}

	// Fast path 1: contiguous memory Region -> contiguous memory Region (`memmove` overlap safe + non-temporal bypass!)
	if constexpr (InM == transmit_endpoint_model::region && OutM == transmit_endpoint_model::region &&
				  contiguous_input_region<InEp> && contiguous_output_region<OutEp>)
	{
		::std::size_t const n{static_cast<::std::size_t>(cap)};
		::std::byte const *s_ptr{region_as_byte_cptr(region_input_data_define(in_ep)) + src.pos};
		::std::byte *d_ptr{region_as_byte_ptr(region_output_data_define(out_ep)) + dst.pos};
		if (n != 0u)
		{
			FAST_IO_IF_NOT_CONSTEVAL
			{
				auto const pol{::fast_io::region_policy(out_ep)};
				::std::uintptr_t const s_addr{reinterpret_cast<::std::uintptr_t>(s_ptr)};
				::std::uintptr_t const d_addr{reinterpret_cast<::std::uintptr_t>(d_ptr)};
				bool const non_overlapping{(s_addr + n <= d_addr) || (d_addr + n <= s_addr)};
				if (non_overlapping && !pol.shared_file_mapping && n >= pol.non_temporal_store_threshold)
				{
					::fast_io::operations::isa_non_temporal_copy(d_ptr, s_ptr, n);
				}
				else
				{
					region_copy_bytes_checked(s_ptr, n, d_ptr);
				}
			}
			else
			{
				region_copy_bytes_checked(s_ptr, n, d_ptr);
			}
			src.pos += n;
			dst.pos += n;
		}
		if constexpr (Mode == transmit_completion_mode::until_eof)
		{
			if (src.has_unconsumed_data()) [[unlikely]]
			{
				raise_region_overflow();
			}
		}
		return {n};
	}

	// Fast path 2: same-file P/R overlap check (backward chunk copy when `dst_abs > src_abs`)
	if constexpr ((InM == transmit_endpoint_model::positioned || InM == transmit_endpoint_model::region) &&
				  (OutM == transmit_endpoint_model::positioned || OutM == transmit_endpoint_model::region))
	{
		auto const id_in{probe_endpoint_identity<InM, false>(in_ep, src.pos)};
		auto const id_out{probe_endpoint_identity<OutM, true>(out_ep, dst.pos)};
		if (identities_refer_same_file(id_in, id_out) && id_in.has_abs_offset && id_out.has_abs_offset)
		{
			::std::uint_least64_t plan_len{};
			bool know_len{};
			if (has_cap)
			{
				plan_len = cap;
				if constexpr (InM == transmit_endpoint_model::positioned)
				{
					if (id_in.has_file_size)
					{
						::std::uint_least64_t const f_rem{
							id_in.abs_offset < id_in.file_size_hint ? (id_in.file_size_hint - id_in.abs_offset) : 0u};
						if (f_rem < plan_len)
						{
							if constexpr (Mode == transmit_completion_mode::all)
							{
								raise_region_eof();
							}
							plan_len = f_rem;
						}
						know_len = true;
					}
				}
				else
				{
					know_len = true;
				}
			}
			else if (id_in.has_file_size)
			{
				plan_len = id_in.abs_offset < id_in.file_size_hint ? (id_in.file_size_hint - id_in.abs_offset) : 0u;
				know_len = true;
			}
			if (know_len && id_out.abs_offset > id_in.abs_offset &&
				(id_out.abs_offset - id_in.abs_offset) < plan_len)
			{
				// Reverse chunk transfer prevents clobbering uncopied source tail!
				constexpr ::std::size_t rev_chunk{65536u};
				::std::byte buf[rev_chunk];
				::std::uint_least64_t rem{plan_len};
				while (rem != 0u)
				{
					::std::size_t const step{rem < rev_chunk ? static_cast<::std::size_t>(rem) : rev_chunk};
					::std::uint_least64_t const rel{rem - step};
					transmit_source_adapter<InM, InEp> chunk_src{in_ep, static_cast<::std::uint_least64_t>(in_off + rel)};
					transmit_sink_adapter<OutM, OutEp> chunk_dst{out_ep, static_cast<::std::uint_least64_t>(out_off + rel)};
					::std::size_t filled{};
					while (filled < step)
					{
						::std::byte *got_end{chunk_src.read_some(buf + filled, buf + step)};
						::std::size_t const got{static_cast<::std::size_t>(got_end - (buf + filled))};
						if (got == 0u) [[unlikely]]
						{
							raise_region_eof();
						}
						filled += got;
					}
					chunk_dst.write_all(buf, buf + step);
					rem -= step;
				}
				src.pos += plan_len;
				dst.pos += plan_len;
				if constexpr (Mode == transmit_completion_mode::until_eof && OutM == transmit_endpoint_model::region)
				{
					if (src.has_unconsumed_data()) [[unlikely]]
					{
						raise_region_overflow();
					}
				}
				return {static_cast<::fast_io::uintfpos_t>(plan_len)};
			}
		}
	}

	// Fast path 3: Contiguous Region destination receives directly with 0 staging copies
	if constexpr (OutM == transmit_endpoint_model::region && contiguous_output_region<OutEp>)
	{
		::std::byte *d_base{region_as_byte_ptr(region_output_data_define(out_ep))};
		::std::size_t total{};
		::std::size_t rem{static_cast<::std::size_t>(cap)};
		if constexpr (InM == transmit_endpoint_model::stream && buffered_stream_input_device<InEp>)
		{
			decltype(auto) inref{::fast_io::operations::input_stream_ref(in_ep)};
			using in_ch = typename ::std::remove_cvref_t<decltype(inref)>::input_char_type;
			if constexpr (sizeof(in_ch) == 1u)
			{
				auto const *cb{ibuffer_curr(inref)};
				auto const *ce{ibuffer_end(inref)};
				::std::size_t const buf_avail{static_cast<::std::size_t>(ce - cb)};
				if (buf_avail != 0u && rem != 0u)
				{
					::std::size_t const take{rem < buf_avail ? rem : buf_avail};
					region_copy_bytes_checked(
						reinterpret_cast<::std::byte const *>(cb), take, d_base + static_cast<::std::size_t>(dst.pos));
					ibuffer_set_curr(inref, cb + take);
					dst.pos += take;
					total += take;
					rem -= take;
				}
			}
		}
		while (rem != 0u)
		{
			::std::byte *cur_d{d_base + static_cast<::std::size_t>(dst.pos)};
			::std::byte *got_end{src.read_some(cur_d, cur_d + rem)};
			::std::size_t const got{static_cast<::std::size_t>(got_end - cur_d)};
			if (got == 0u)
			{
				if constexpr (Mode == transmit_completion_mode::all)
				{
					raise_region_eof();
				}
				break;
			}
			dst.pos += got;
			total += got;
			rem -= got;
		}
		if constexpr (Mode == transmit_completion_mode::until_eof)
		{
			if (src.has_unconsumed_data()) [[unlikely]]
			{
				raise_region_overflow();
			}
		}
		return {static_cast<::fast_io::uintfpos_t>(total)};
	}

	// Fast path 4: Contiguous Region source writes directly without intermediate copy
	if constexpr (InM == transmit_endpoint_model::region && contiguous_input_region<InEp>)
	{
		::std::byte const *s_base{region_as_byte_cptr(region_input_data_define(in_ep))};
		::std::size_t const total{static_cast<::std::size_t>(cap)};
		if (total != 0u)
		{
			::std::byte const *cur_s{s_base + static_cast<::std::size_t>(src.pos)};
			if constexpr (OutM == transmit_endpoint_model::stream && buffered_stream_output_device<OutEp>)
			{
				decltype(auto) outref{::fast_io::operations::output_stream_ref(out_ep)};
				using out_ch = typename ::std::remove_cvref_t<decltype(outref)>::output_char_type;
				if constexpr (sizeof(out_ch) == 1u)
				{
					auto *ob{obuffer_curr(outref)};
					auto *oe{obuffer_end(outref)};
					if (static_cast<::std::size_t>(oe - ob) >= total)
					{
						region_copy_bytes_checked(cur_s, total, reinterpret_cast<::std::byte *>(ob));
						obuffer_set_curr(outref, ob + total);
						src.pos += total;
						return {static_cast<::fast_io::uintfpos_t>(total)};
					}
				}
			}
			dst.write_all(cur_s, cur_s + total);
			src.pos += total;
		}
		if constexpr (Mode == transmit_completion_mode::until_eof && OutM == transmit_endpoint_model::region)
		{
			if (src.has_unconsumed_data()) [[unlikely]]
			{
				raise_region_overflow();
			}
		}
		return {static_cast<::fast_io::uintfpos_t>(total)};
	}

	// Fast path 5: Hosted ADL zero-copy `copy_file_range` across `{S, P, R} x {S, P, R}` file endpoints
	::fast_io::uintfpos_t total{};
	FAST_IO_IF_NOT_CONSTEVAL
	{
		decltype(auto) in_obs_zc{extract_kernel_file_observer<InM, false>(in_ep)};
		using in_obs_zc_t = ::std::remove_cvref_t<decltype(in_obs_zc)>;
		if constexpr (requires(in_obs_zc_t o, ::std::int_least64_t *p, bool &u) {
						  { zero_copy_file_range_define(o, p, 0, p, ::std::size_t{}, u) }
						  -> ::std::same_as<::std::ptrdiff_t>;
					  })
		{
			if (!has_cap || cap >= 16384u)
			{
				auto in_slot{probe_kernel_file_slot<InM, false>(in_ep, src.pos)};
				auto out_slot{probe_kernel_file_slot<OutM, true>(out_ep, dst.pos)};
				if (in_slot.fd >= 0 && out_slot.fd >= 0 &&
					!(in_slot.fd == out_slot.fd && !in_slot.explicit_off && !out_slot.explicit_off))
				{
					bool zc_eof{false};
					while (!has_cap || total < cap)
					{
						::std::size_t want{0x7fff'f000u};
						if (has_cap)
						{
							::std::uint_least64_t const rem{cap - total};
							if (rem < want)
							{
								want = static_cast<::std::size_t>(rem);
							}
						}
						if (want == 0u)
						{
							break;
						}
						::std::int_least64_t *in_p{in_slot.explicit_off ? __builtin_addressof(in_slot.off) : nullptr};
						::std::int_least64_t *out_p{out_slot.explicit_off ? __builtin_addressof(out_slot.off) : nullptr};
						bool unsupported{false};
						auto const ret{zero_copy_file_range_define(in_obs_zc, in_p, out_slot.fd, out_p, want, unsupported)};
						if (unsupported)
						{
							break;
						}
						if (ret > 0)
						{
							auto const got{static_cast<::std::size_t>(ret)};
							src.pos += got;
							dst.pos += got;
							total += got;
							continue;
						}
						if (ret == 0)
						{
							zc_eof = true;
							break;
						}
					}
					if (zc_eof || (has_cap && total == cap))
					{
						if constexpr (Mode == transmit_completion_mode::all)
						{
							if (total < cap) [[unlikely]]
							{
								raise_region_eof();
							}
						}
						if constexpr (Mode == transmit_completion_mode::until_eof && OutM == transmit_endpoint_model::region)
						{
							if (src.has_unconsumed_data()) [[unlikely]]
							{
								raise_region_overflow();
							}
						}
						return {total};
					}
				}
			}
		}
	}

	// Zero-copy resident stream buffer borrow for `S -> P` & `P -> S`
	if constexpr (InM == transmit_endpoint_model::stream && buffered_stream_input_device<InEp>)
	{
		decltype(auto) inref{::fast_io::operations::input_stream_ref(in_ep)};
		using in_ch = typename ::std::remove_cvref_t<decltype(inref)>::input_char_type;
		if constexpr (sizeof(in_ch) == 1u)
		{
			auto const *cb{ibuffer_curr(inref)};
			auto const *ce{ibuffer_end(inref)};
			::std::size_t const buf_avail{static_cast<::std::size_t>(ce - cb)};
			if (buf_avail != 0u && (!has_cap || total < cap))
			{
				::std::size_t take{buf_avail};
				if (has_cap && (cap - total) < take)
				{
					take = static_cast<::std::size_t>(cap - total);
				}
				auto const *bp{reinterpret_cast<::std::byte const *>(cb)};
				dst.write_all(bp, bp + take);
				ibuffer_set_curr(inref, cb + take);
				total += take;
			}
		}
	}
	if constexpr (OutM == transmit_endpoint_model::stream && buffered_stream_output_device<OutEp>)
	{
		decltype(auto) outref{::fast_io::operations::output_stream_ref(out_ep)};
		using out_ch = typename ::std::remove_cvref_t<decltype(outref)>::output_char_type;
		if constexpr (sizeof(out_ch) == 1u)
		{
			while (!has_cap || total < cap)
			{
				auto *ob{obuffer_curr(outref)};
				auto *oe{obuffer_end(outref)};
				::std::size_t avail_ob{static_cast<::std::size_t>(oe - ob)};
				if (avail_ob == 0u)
				{
					break;
				}
				if (has_cap && (cap - total) < avail_ob)
				{
					avail_ob = static_cast<::std::size_t>(cap - total);
				}
				auto *bdst{reinterpret_cast<::std::byte *>(ob)};
				::std::byte *got_end{src.read_some(bdst, bdst + avail_ob)};
				::std::size_t const got{static_cast<::std::size_t>(got_end - bdst)};
				if (got == 0u)
				{
					if constexpr (Mode == transmit_completion_mode::all)
					{
						raise_region_eof();
					}
					return {total};
				}
				obuffer_set_curr(outref, ob + got);
				total += got;
				if (got < avail_ob)
				{
					break;
				}
			}
		}
	}

	// General buffered chunk loop for all remaining combinations
	constexpr ::std::size_t buf_sz{65536u};
	::std::byte chunk_buf[buf_sz];
	while (!has_cap || total < cap)
	{
		::std::size_t want{buf_sz};
		if (has_cap)
		{
			::std::uint_least64_t const rem{cap - total};
			if (rem < want)
			{
				want = static_cast<::std::size_t>(rem);
			}
		}
		if (want == 0u)
		{
			break;
		}
		::std::byte *got_end{src.read_some(chunk_buf, chunk_buf + want)};
		::std::size_t const got{static_cast<::std::size_t>(got_end - chunk_buf)};
		if (got == 0u)
		{
			if constexpr (Mode == transmit_completion_mode::all)
			{
				raise_region_eof();
			}
			break;
		}
		dst.write_all(chunk_buf, chunk_buf + got);
		total += got;
	}
	if constexpr (Mode == transmit_completion_mode::until_eof && OutM == transmit_endpoint_model::region)
	{
		if (src.has_unconsumed_data()) [[unlikely]]
		{
			raise_region_overflow();
		}
	}
	return {total};
}

} // namespace details

inline namespace io
{

// ---- 1. S -> S (`transmit_some`, `transmit_all`, matching input-first `(in, out, count)`) ----

template <stream_input_device InS, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InS, OutS> && !::fast_io::details::has_parallel_intent<InS, OutS>)
inline ::fast_io::transmit_result transmit_some(InS &&in_s, OutS &&out_s,
												::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	if constexpr (requires {
					  ::fast_io::operations::transmit_bytes_some(
						  ::fast_io::freestanding::forward<OutS>(out_s),
						  ::fast_io::freestanding::forward<InS>(in_s), bytes);
				  })
	{
		return {::fast_io::operations::transmit_bytes_some(
			::fast_io::freestanding::forward<OutS>(out_s),
			::fast_io::freestanding::forward<InS>(in_s), bytes)};
	}
	else
	{
		return details::transmit_unified_engine<details::transmit_completion_mode::some,
												details::transmit_endpoint_model::stream,
												details::transmit_endpoint_model::stream>(in_s, 0u, out_s, 0u, bytes);
	}
}

template <stream_input_device InS, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InS, OutS> && !::fast_io::details::has_parallel_intent<InS, OutS>)
inline ::fast_io::transmit_result transmit_all(InS &&in_s, OutS &&out_s,
											   ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	if constexpr (requires {
					  ::fast_io::operations::transmit_bytes_all(
						  ::fast_io::freestanding::forward<OutS>(out_s),
						  ::fast_io::freestanding::forward<InS>(in_s), bytes);
				  })
	{
		::fast_io::operations::transmit_bytes_all(
			::fast_io::freestanding::forward<OutS>(out_s),
			::fast_io::freestanding::forward<InS>(in_s), bytes);
		return {bytes};
	}
	else
	{
		return details::transmit_unified_engine<details::transmit_completion_mode::all,
												details::transmit_endpoint_model::stream,
												details::transmit_endpoint_model::stream>(in_s, 0u, out_s, 0u, bytes);
	}
}

// ---- 2. S -> P (`sptransmit`, `sptransmit_some`, `sptransmit_all`) ----

template <stream_input_device InS, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InS, OutP> && !::fast_io::details::has_parallel_intent<InS, OutP>)
inline ::fast_io::transmit_result sptransmit(InS &&in_s, OutP &&out_p,
											 ::fast_io::intfpos_t out_offset = 0) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::until_eof,
											details::transmit_endpoint_model::stream,
											details::transmit_endpoint_model::positioned>(
		in_s, 0u, out_p, static_cast<::std::uint_least64_t>(out_offset), 0u);
}

template <stream_input_device InS, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InS, OutP> && !::fast_io::details::has_parallel_intent<InS, OutP>)
inline ::fast_io::transmit_result sptransmit_some(InS &&in_s, OutP &&out_p, ::fast_io::intfpos_t out_offset,
												  ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::some,
											details::transmit_endpoint_model::stream,
											details::transmit_endpoint_model::positioned>(
		in_s, 0u, out_p, static_cast<::std::uint_least64_t>(out_offset), bytes);
}

template <stream_input_device InS, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InS, OutP> && !::fast_io::details::has_parallel_intent<InS, OutP>)
inline ::fast_io::transmit_result sptransmit_all(InS &&in_s, OutP &&out_p, ::fast_io::intfpos_t out_offset,
												 ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::all,
											details::transmit_endpoint_model::stream,
											details::transmit_endpoint_model::positioned>(
		in_s, 0u, out_p, static_cast<::std::uint_least64_t>(out_offset), bytes);
}

// ---- 3. S -> R (`srtransmit`, `srtransmit_some`, `srtransmit_all`) ----

template <stream_input_device InS, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InS, OutR> && !::fast_io::details::has_parallel_intent<InS, OutR>)
inline ::fast_io::transmit_result srtransmit(InS &&in_s, OutR &&out_r,
											 ::std::size_t out_offset = 0u) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::until_eof,
											details::transmit_endpoint_model::stream,
											details::transmit_endpoint_model::region>(in_s, 0u, out_r, out_offset, 0u);
}

template <stream_input_device InS, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InS, OutR> && !::fast_io::details::has_parallel_intent<InS, OutR>)
inline ::fast_io::transmit_result srtransmit_some(InS &&in_s, OutR &&out_r, ::std::size_t out_offset,
												  ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::some,
											details::transmit_endpoint_model::stream,
											details::transmit_endpoint_model::region>(in_s, 0u, out_r, out_offset, bytes);
}

template <stream_input_device InS, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InS, OutR> && !::fast_io::details::has_parallel_intent<InS, OutR>)
inline ::fast_io::transmit_result srtransmit_all(InS &&in_s, OutR &&out_r, ::std::size_t out_offset,
												 ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::all,
											details::transmit_endpoint_model::stream,
											details::transmit_endpoint_model::region>(in_s, 0u, out_r, out_offset, bytes);
}

// ---- 4. P -> S (`pstransmit`, `pstransmit_some`, `pstransmit_all`) ----

template <positioned_byte_input_device InP, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InP, OutS> && !::fast_io::details::has_parallel_intent<InP, OutS>)
inline ::fast_io::transmit_result pstransmit(InP &&in_p, ::fast_io::intfpos_t in_offset,
											 OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::until_eof,
											details::transmit_endpoint_model::positioned,
											details::transmit_endpoint_model::stream>(
		in_p, static_cast<::std::uint_least64_t>(in_offset), out_s, 0u, 0u);
}

template <positioned_byte_input_device InP, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InP, OutS> && !::fast_io::details::has_parallel_intent<InP, OutS>)
inline ::fast_io::transmit_result pstransmit(InP &&in_p, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return pstransmit(in_p, 0, out_s);
}

template <positioned_byte_input_device InP, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InP, OutS> && !::fast_io::details::has_parallel_intent<InP, OutS>)
inline ::fast_io::transmit_result pstransmit_some(InP &&in_p, ::fast_io::intfpos_t in_offset, OutS &&out_s,
												  ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::some,
											details::transmit_endpoint_model::positioned,
											details::transmit_endpoint_model::stream>(
		in_p, static_cast<::std::uint_least64_t>(in_offset), out_s, 0u, bytes);
}

template <positioned_byte_input_device InP, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InP, OutS> && !::fast_io::details::has_parallel_intent<InP, OutS>)
inline ::fast_io::transmit_result pstransmit_all(InP &&in_p, ::fast_io::intfpos_t in_offset, OutS &&out_s,
												 ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::all,
											details::transmit_endpoint_model::positioned,
											details::transmit_endpoint_model::stream>(
		in_p, static_cast<::std::uint_least64_t>(in_offset), out_s, 0u, bytes);
}

// ---- 5. P -> P (`pptransmit`, `pptransmit_some`, `pptransmit_all`) ----

template <positioned_byte_input_device InP, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InP, OutP> && !::fast_io::details::has_parallel_intent<InP, OutP>)
inline ::fast_io::transmit_result pptransmit(InP &&in_p, ::fast_io::intfpos_t in_offset,
											 OutP &&out_p, ::fast_io::intfpos_t out_offset = 0) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::until_eof,
											details::transmit_endpoint_model::positioned,
											details::transmit_endpoint_model::positioned>(
		in_p, static_cast<::std::uint_least64_t>(in_offset), out_p, static_cast<::std::uint_least64_t>(out_offset), 0u);
}

template <positioned_byte_input_device InP, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InP, OutP> && !::fast_io::details::has_parallel_intent<InP, OutP>)
inline ::fast_io::transmit_result pptransmit(InP &&in_p, OutP &&out_p) FAST_IO_HERBCEPTIONS_THROWS
{
	return pptransmit(in_p, 0, out_p, 0);
}

template <positioned_byte_input_device InP, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InP, OutP> && !::fast_io::details::has_parallel_intent<InP, OutP>)
inline ::fast_io::transmit_result pptransmit_some(InP &&in_p, ::fast_io::intfpos_t in_offset,
												  OutP &&out_p, ::fast_io::intfpos_t out_offset,
												  ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::some,
											details::transmit_endpoint_model::positioned,
											details::transmit_endpoint_model::positioned>(
		in_p, static_cast<::std::uint_least64_t>(in_offset), out_p, static_cast<::std::uint_least64_t>(out_offset), bytes);
}

template <positioned_byte_input_device InP, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InP, OutP> && !::fast_io::details::has_parallel_intent<InP, OutP>)
inline ::fast_io::transmit_result pptransmit_all(InP &&in_p, ::fast_io::intfpos_t in_offset,
												 OutP &&out_p, ::fast_io::intfpos_t out_offset,
												 ::std::uint_least64_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::all,
											details::transmit_endpoint_model::positioned,
											details::transmit_endpoint_model::positioned>(
		in_p, static_cast<::std::uint_least64_t>(in_offset), out_p, static_cast<::std::uint_least64_t>(out_offset), bytes);
}

// ---- 6. P -> R (`prtransmit`, `prtransmit_some`, `prtransmit_all`) ----

template <positioned_byte_input_device InP, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InP, OutR> && !::fast_io::details::has_parallel_intent<InP, OutR>)
inline ::fast_io::transmit_result prtransmit(InP &&in_p, ::fast_io::intfpos_t in_offset,
											 OutR &&out_r, ::std::size_t out_offset = 0u) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::until_eof,
											details::transmit_endpoint_model::positioned,
											details::transmit_endpoint_model::region>(
		in_p, static_cast<::std::uint_least64_t>(in_offset), out_r, out_offset, 0u);
}

template <positioned_byte_input_device InP, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InP, OutR> && !::fast_io::details::has_parallel_intent<InP, OutR>)
inline ::fast_io::transmit_result prtransmit(InP &&in_p, OutR &&out_r) FAST_IO_HERBCEPTIONS_THROWS
{
	return prtransmit(in_p, 0, out_r, 0u);
}

template <positioned_byte_input_device InP, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InP, OutR> && !::fast_io::details::has_parallel_intent<InP, OutR>)
inline ::fast_io::transmit_result prtransmit_some(InP &&in_p, ::fast_io::intfpos_t in_offset,
												  OutR &&out_r, ::std::size_t out_offset,
												  ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::some,
											details::transmit_endpoint_model::positioned,
											details::transmit_endpoint_model::region>(
		in_p, static_cast<::std::uint_least64_t>(in_offset), out_r, out_offset, bytes);
}

template <positioned_byte_input_device InP, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InP, OutR> && !::fast_io::details::has_parallel_intent<InP, OutR>)
inline ::fast_io::transmit_result prtransmit_all(InP &&in_p, ::fast_io::intfpos_t in_offset,
												 OutR &&out_r, ::std::size_t out_offset,
												 ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::all,
											details::transmit_endpoint_model::positioned,
											details::transmit_endpoint_model::region>(
		in_p, static_cast<::std::uint_least64_t>(in_offset), out_r, out_offset, bytes);
}

// ---- 7. R -> S (`rstransmit`, `rstransmit_some`, `rstransmit_all`) ----

template <region_byte_input_device InR, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InR, OutS> && !::fast_io::details::has_parallel_intent<InR, OutS>)
inline ::fast_io::transmit_result rstransmit(InR &&in_r, ::std::size_t in_offset,
											 OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::until_eof,
											details::transmit_endpoint_model::region,
											details::transmit_endpoint_model::stream>(in_r, in_offset, out_s, 0u, 0u);
}

template <region_byte_input_device InR, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InR, OutS> && !::fast_io::details::has_parallel_intent<InR, OutS>)
inline ::fast_io::transmit_result rstransmit(InR &&in_r, OutS &&out_s) FAST_IO_HERBCEPTIONS_THROWS
{
	return rstransmit(in_r, 0u, out_s);
}

template <region_byte_input_device InR, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InR, OutS> && !::fast_io::details::has_parallel_intent<InR, OutS>)
inline ::fast_io::transmit_result rstransmit_some(InR &&in_r, ::std::size_t in_offset, OutS &&out_s,
												  ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::some,
											details::transmit_endpoint_model::region,
											details::transmit_endpoint_model::stream>(in_r, in_offset, out_s, 0u, bytes);
}

template <region_byte_input_device InR, stream_output_device OutS>
	requires(!::fast_io::async::details::has_async_intent<InR, OutS> && !::fast_io::details::has_parallel_intent<InR, OutS>)
inline ::fast_io::transmit_result rstransmit_all(InR &&in_r, ::std::size_t in_offset, OutS &&out_s,
												 ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::all,
											details::transmit_endpoint_model::region,
											details::transmit_endpoint_model::stream>(in_r, in_offset, out_s, 0u, bytes);
}

// ---- 8. R -> P (`rptransmit`, `rptransmit_some`, `rptransmit_all`) ----

template <region_byte_input_device InR, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InR, OutP> && !::fast_io::details::has_parallel_intent<InR, OutP>)
inline ::fast_io::transmit_result rptransmit(InR &&in_r, ::std::size_t in_offset,
											 OutP &&out_p, ::fast_io::intfpos_t out_offset = 0) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::until_eof,
											details::transmit_endpoint_model::region,
											details::transmit_endpoint_model::positioned>(
		in_r, in_offset, out_p, static_cast<::std::uint_least64_t>(out_offset), 0u);
}

template <region_byte_input_device InR, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InR, OutP> && !::fast_io::details::has_parallel_intent<InR, OutP>)
inline ::fast_io::transmit_result rptransmit(InR &&in_r, OutP &&out_p) FAST_IO_HERBCEPTIONS_THROWS
{
	return rptransmit(in_r, 0u, out_p, 0);
}

template <region_byte_input_device InR, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InR, OutP> && !::fast_io::details::has_parallel_intent<InR, OutP>)
inline ::fast_io::transmit_result rptransmit_some(InR &&in_r, ::std::size_t in_offset,
												  OutP &&out_p, ::fast_io::intfpos_t out_offset,
												  ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::some,
											details::transmit_endpoint_model::region,
											details::transmit_endpoint_model::positioned>(
		in_r, in_offset, out_p, static_cast<::std::uint_least64_t>(out_offset), bytes);
}

template <region_byte_input_device InR, positioned_byte_output_device OutP>
	requires(!::fast_io::async::details::has_async_intent<InR, OutP> && !::fast_io::details::has_parallel_intent<InR, OutP>)
inline ::fast_io::transmit_result rptransmit_all(InR &&in_r, ::std::size_t in_offset,
												 OutP &&out_p, ::fast_io::intfpos_t out_offset,
												 ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::all,
											details::transmit_endpoint_model::region,
											details::transmit_endpoint_model::positioned>(
		in_r, in_offset, out_p, static_cast<::std::uint_least64_t>(out_offset), bytes);
}

// ---- 9. R -> R (`rrtransmit`, `rrtransmit_some`, `rrtransmit_all`) ----

template <region_byte_input_device InR, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR>)
inline ::fast_io::transmit_result rrtransmit(InR &&in_r, ::std::size_t in_offset,
											 OutR &&out_r, ::std::size_t out_offset = 0u) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::until_eof,
											details::transmit_endpoint_model::region,
											details::transmit_endpoint_model::region>(in_r, in_offset, out_r, out_offset, 0u);
}

template <region_byte_input_device InR, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR>)
inline ::fast_io::transmit_result rrtransmit(InR &&in_r, OutR &&out_r) FAST_IO_HERBCEPTIONS_THROWS
{
	return rrtransmit(in_r, 0u, out_r, 0u);
}

template <region_byte_input_device InR, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR>)
inline ::fast_io::transmit_result rrtransmit_some(InR &&in_r, ::std::size_t in_offset,
												  OutR &&out_r, ::std::size_t out_offset,
												  ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::some,
											details::transmit_endpoint_model::region,
											details::transmit_endpoint_model::region>(in_r, in_offset, out_r, out_offset, bytes);
}

template <region_byte_input_device InR, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR>)
inline ::fast_io::transmit_result rrtransmit(InR &&in_r, OutR &&out_r, ::std::size_t out_offset) FAST_IO_HERBCEPTIONS_THROWS
{
	return rrtransmit(in_r, 0u, out_r, out_offset);
}

template <region_byte_input_device InR, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR>)
inline ::fast_io::transmit_result rrtransmit_some(InR &&in_r, OutR &&out_r, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return rrtransmit_some(in_r, 0u, out_r, 0u, bytes);
}

template <region_byte_input_device InR, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR>)
inline ::fast_io::transmit_result rrtransmit_all(InR &&in_r, ::std::size_t in_offset,
												 OutR &&out_r, ::std::size_t out_offset,
												 ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return details::transmit_unified_engine<details::transmit_completion_mode::all,
											details::transmit_endpoint_model::region,
											details::transmit_endpoint_model::region>(in_r, in_offset, out_r, out_offset, bytes);
}

template <region_byte_input_device InR, region_byte_output_device OutR>
	requires(!::fast_io::async::details::has_async_intent<InR, OutR> && !::fast_io::details::has_parallel_intent<InR, OutR>)
inline ::fast_io::transmit_result rrtransmit_all(InR &&in_r, OutR &&out_r, ::std::size_t bytes) FAST_IO_HERBCEPTIONS_THROWS
{
	return rrtransmit_all(in_r, 0u, out_r, 0u, bytes);
}

} // namespace io

} // namespace fast_io
