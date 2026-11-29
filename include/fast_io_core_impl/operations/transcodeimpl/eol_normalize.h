#pragma once

#include "eol_dense.h"

namespace fast_io::transcoders
{
/** @brief Normalizes CRLF, lone CR, and lone LF to one output convention.
 * @details A CR already identifies one newline. Only a following LF can belong to the same newline.
 * This remains true across input windows and nonterminal flushes. The LF of an output CRLF pair can
 * independently await one more output slot.
 */
template <::std::integral Char, eol_scheme To>
	requires (To == eol_scheme::lf || To == eol_scheme::cr || To == eol_scheme::crlf)
struct basic_eol<Char, eol_scheme::mixed, To>
{
	using from_value_type = Char;
	using to_value_type = Char;

	template <bool Input>
	friend constexpr ::std::true_type async_transcode_step_define(
		transcode_reserve_t<basic_eol>, ::std::bool_constant<Input>) noexcept
	{
		return {};
	}

private:
	static constexpr Char cr{::fast_io::char_literal_v<u8'\r', Char>};
	static constexpr Char lf{::fast_io::char_literal_v<u8'\n', Char>};
	bool after_cr{};
	bool pending_lf{};

#if (defined(__x86_64__) || defined(__i386__)) && !defined(__arm64ec__) && !defined(_M_ARM64EC) && \
	defined(__SSE2__) && FAST_IO_HAS_BUILTIN(__builtin_ia32_pmovmskb128)
#if defined(__AVX2__) && FAST_IO_HAS_BUILTIN(__builtin_ia32_pmovmskb256)
	static constexpr ::std::size_t vector_width{32u};
	using byte_vector [[gnu::vector_size(32)]] = char;
#else
	static constexpr ::std::size_t vector_width{16u};
	using byte_vector [[gnu::vector_size(16)]] = char;
#endif

	inline static unsigned vector_newline_mask(byte_vector source) noexcept
	{
		byte_vector crs{}, lfs{};
		crs += static_cast<char>(cr);
		lfs += static_cast<char>(lf);
		auto const matches{__builtin_bit_cast(byte_vector, (source == crs) | (source == lfs))};
#if defined(__AVX2__) && FAST_IO_HAS_BUILTIN(__builtin_ia32_pmovmskb256)
		return static_cast<unsigned>(__builtin_ia32_pmovmskb256(matches));
#else
		return static_cast<unsigned>(__builtin_ia32_pmovmskb128(matches));
#endif
	}

	/** @brief Samples the first vector when both ranges support a full block. */
	inline static unsigned long long prefix_newline_mask(Char const *first, Char const *last, Char *out, Char *out_last) noexcept
	{
		if (first == last || out == out_last ||
			static_cast<::std::size_t>(last - first) < vector_width ||
			static_cast<::std::size_t>(out_last - out) < vector_width) return ~0ull;
		byte_vector source;
		::fast_io::freestanding::my_memcpy(__builtin_addressof(source), first, vector_width);
		return vector_newline_mask(source);
	}

	/** @brief Copies the bounded prefix before the first CR or LF. */
	inline static void copy_plain_prefix(Char const *&first, Char const *last, Char *&out, Char *out_last) noexcept
	{
		auto const source_size{static_cast<::std::size_t>(last - first)};
		auto const destination_size{static_cast<::std::size_t>(out_last - out)};
		auto blocks{(source_size < destination_size ? source_size : destination_size) / vector_width};
		for (; blocks != 0u; --blocks)
		{
			byte_vector source;
			::fast_io::freestanding::my_memcpy(__builtin_addressof(source), first, vector_width);
			auto const mask{vector_newline_mask(source)};
			if (mask != 0u)
			{
				// Commit exactly the bytes before the lowest matching lane.
				auto const count{static_cast<::std::size_t>(::std::countr_zero(mask))};
				if (count != 0u) ::fast_io::freestanding::my_memcpy(out, first, count);
				first += count;
				out += count;
				return;
			}
			::fast_io::freestanding::my_memcpy(out, __builtin_addressof(source), vector_width);
			first += vector_width;
			out += vector_width;
		}
		while (first != last && out != out_last && *first != cr && *first != lf)
		{
			*out++ = *first++;
		}
	}
#endif

	template <bool vectorized>
	inline constexpr basic_transcode_process_result<Char, Char> process_units(
		Char const *first, Char const *last, Char *out, Char *out_last) noexcept
	{
		while (first != last && out != out_last)
		{
			if constexpr (vectorized)
			{
				copy_plain_prefix(first, last, out, out_last);
				if (first == last || out == out_last) break;
			}
			auto ch{*first++};
			if (ch == cr)
			{
				if (first == last) after_cr = true;
				else if (*first == lf) ++first;
			}
			else if constexpr (!vectorized)
			{
				if (ch != lf)
				{
					*out++ = ch;
					continue;
				}
			}
			if constexpr (To == eol_scheme::lf)
				*out++ = lf;
			else
				*out++ = cr;
			if constexpr (To == eol_scheme::crlf)
			{
				if (out == out_last)
				{
					pending_lf = true;
					break;
				}
				*out++ = lf;
			}
		}
		return {first, out, first == last ? transcode_step_status::need_input : transcode_step_status::need_output};
	}

public:
	constexpr basic_transcode_process_result<Char, Char> process(
		Char const *first, Char const *last, Char *out, Char *out_last) noexcept
	{
		if constexpr (To == eol_scheme::crlf)
		{
			if (pending_lf && out != out_last)
			{
				*out++ = lf;
				pending_lf = false;
			}
		}
		if (after_cr && first != last && out != out_last)
		{
			if (*first == lf) ++first;
			after_cr = false;
		}
#if (defined(__x86_64__) || defined(__i386__)) && !defined(__arm64ec__) && !defined(_M_ARM64EC) && \
	defined(__SSE2__) && FAST_IO_HAS_BUILTIN(__builtin_ia32_pmovmskb128)
		if constexpr (sizeof(Char) == 1u)
		{
			if (!__builtin_is_constant_evaluated())
			{
				auto const mask{prefix_newline_mask(first, last, out, out_last)};
				if (mask != ~0ull)
				{
					auto const density{::std::popcount(mask)};
#if defined(__x86_64__) && defined(__AVX2__) && defined(__BMI2__) && \
	FAST_IO_HAS_BUILTIN(__builtin_ia32_pshufb128) && FAST_IO_HAS_BUILTIN(__builtin_ia32_pshufb256) && \
	(FAST_IO_HAS_BUILTIN(__builtin_elementwise_pdep) || FAST_IO_HAS_BUILTIN(__builtin_ia32_pdep_si))
					// One adjacent pair in the sample still favors copying long plain spans.
					bool const dense{To == eol_scheme::crlf ? density >= 5 :
						density > 2 || (density == 2 && (mask & (mask << 1u)) == 0u)};
					if (dense)
					{
						::fast_io::details::eol_dense_blocks<To>(first, last, out, out_last, after_cr);
						return process_units<false>(first, last, out, out_last);
					}
#endif
					if (density <= static_cast<int>(vector_width / 4u))
						return process_units<true>(first, last, out, out_last);
				}
			}
		}
#endif
		return process_units<false>(first, last, out, out_last);
	}

	/** @brief Publishes a split output pair while preserving the input CR across a nonterminal flush. */
	constexpr basic_transcode_drain_result<Char> sync_flush(Char *out, Char *out_last) noexcept
	{
		if constexpr (To == eol_scheme::crlf)
		{
			if (pending_lf)
			{
				if (out == out_last) return {out, transcode_drain_status::need_output};
				*out++ = lf;
				pending_lf = false;
			}
		}
		return {out, transcode_drain_status::complete};
	}

	/** @brief The last input CR was emitted when accepted. Only an unfinished output pair needs capacity. */
	constexpr basic_transcode_drain_result<Char> finish(Char *out, Char *out_last) noexcept
	{
		after_cr = false;
		return sync_flush(out, out_last);
	}
};

using to_lf = basic_eol<char, eol_scheme::mixed, eol_scheme::lf>;
using to_cr = basic_eol<char, eol_scheme::mixed, eol_scheme::cr>;
using to_crlf = basic_eol<char, eol_scheme::mixed, eol_scheme::crlf>;

} // namespace fast_io::transcoders
