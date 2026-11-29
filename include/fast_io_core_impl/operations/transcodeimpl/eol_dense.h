#pragma once

#if defined(__x86_64__) && !defined(__arm64ec__) && !defined(_M_ARM64EC) && \
	defined(__AVX2__) && defined(__BMI2__) && FAST_IO_HAS_BUILTIN(__builtin_ia32_pshufb128) && \
	FAST_IO_HAS_BUILTIN(__builtin_ia32_pshufb256) && FAST_IO_HAS_BUILTIN(__builtin_ia32_pmovmskb128) && \
	(FAST_IO_HAS_BUILTIN(__builtin_elementwise_pdep) || FAST_IO_HAS_BUILTIN(__builtin_ia32_pdep_si))

namespace fast_io::details
{
using eol_shuffle_vector [[gnu::vector_size(16)]] = char;
using eol_shuffle_words [[gnu::vector_size(16)]] = ::std::uint64_t;

inline constexpr auto eol_contract_shuffles = [] {
	struct table_type { ::std::uint64_t value[256]{}; } table;
	for (unsigned mask{}; mask != 256; ++mask)
	{
		unsigned lane{};
		auto control{0x8080808080808080ull};
		for (unsigned i{}; i != 8; ++i)
			if ((mask & (1u << i)) == 0u)
			{
				control ^= (0x80ull | i) << (lane * 8u);
				++lane;
			}
		// PSHUFB ignores bits 4 through 6. Each used row retains at least
		// four bytes. Store the number of retained bytes minus one there.
		table.value[mask] = control | (((static_cast<::std::uint64_t>(lane) - 1u) & 7u) << 4u);
	}
	return table;
}();

inline void eol_store_word_prefix(void *output, ::std::uint64_t word, unsigned count) noexcept
{
	// On x86 four through eight low bytes are live. A pair of four-byte
	// stores covers the live prefix exactly without touching the suffix.
	auto out{static_cast<unsigned char *>(output)};
	if (count == 8u) ::fast_io::freestanding::my_memcpy(out, &word, 8u);
	else
	{
		unsigned offset{count - 4u};
		auto const tail{word >> (offset * 8u)};
		::fast_io::freestanding::my_memcpy(out, &word, 4u);
		::fast_io::freestanding::my_memcpy(out + offset, &tail, 4u);
	}
}

inline unsigned eol_deposit(unsigned bits, unsigned mask) noexcept
{
#if FAST_IO_HAS_BUILTIN(__builtin_elementwise_pdep)
	return __builtin_elementwise_pdep(bits, mask);
#else
	return __builtin_ia32_pdep_si(bits, mask);
#endif
}

template <typename Char>
inline void eol_expand_block(eol_shuffle_vector source, eol_shuffle_vector is_cr,
	eol_shuffle_vector is_lf, eol_shuffle_vector delta, eol_shuffle_vector lfs, unsigned extras, Char *&out) noexcept
{
	using bytes [[gnu::vector_size(32)]] = char;
	using words [[gnu::vector_size(32)]] = ::std::uint64_t;
	auto const previous_cr{__builtin_shufflevector(eol_shuffle_vector{}, is_cr,
		0,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30)};
	auto const first_of_pair{source ^ (delta & is_lf & ~previous_cr)};
	auto const pairs{__builtin_shufflevector(first_of_pair, lfs,
		0,16,1,17,2,18,3,19,4,20,5,21,6,22,7,23,8,24,9,25,10,26,11,27,12,28,13,29,14,30,15,31)};
	unsigned suppress{eol_deposit(extras, 0xaaaaaaaau) ^ 0xaaaaaaaau};
	constexpr auto high_half{0x0808080808080808ull};
	words control{eol_contract_shuffles.value[suppress & 255u], eol_contract_shuffles.value[(suppress >> 8u) & 255u] | high_half,
		eol_contract_shuffles.value[(suppress >> 16u) & 255u], eol_contract_shuffles.value[suppress >> 24u] | high_half};
	auto const packed{__builtin_bit_cast(words, __builtin_ia32_pshufb256(pairs, __builtin_bit_cast(bytes, control)))};
	for (unsigned i{}; i != 4u; ++i)
	{
		unsigned count{static_cast<unsigned>((control[i] >> 4u) & 7u) + 1u};
		eol_store_word_prefix(out, packed[i], count);
		out += count;
	}
}

template <::fast_io::transcoders::eol_scheme To, typename Char>
inline void eol_dense_blocks(Char const *&first, Char const *last, Char *&out, Char *end, bool &after_cr) noexcept
{
	using enum ::fast_io::transcoders::eol_scheme;
	constexpr ::std::ptrdiff_t width{16};
	constexpr ::std::ptrdiff_t capacity{To == crlf ? 2 * width : width};
	constexpr auto cr_char{::fast_io::char_literal_v<u8'\r', Char>};
	constexpr auto lf_char{::fast_io::char_literal_v<u8'\n', Char>};
	eol_shuffle_vector crs{}, lfs{}, delta{};
	crs += static_cast<char>(cr_char);
	lfs += static_cast<char>(lf_char);
	delta += static_cast<char>(cr_char ^ lf_char);
	while (first != last && out != end && last - first >= width && end - out >= capacity)
	{
		eol_shuffle_vector source;
		::fast_io::freestanding::my_memcpy(__builtin_addressof(source), first, width);
		auto const is_cr{__builtin_bit_cast(eol_shuffle_vector, source == crs)};
		auto const is_lf{__builtin_bit_cast(eol_shuffle_vector, source == lfs)};
		auto const cr_mask{static_cast<unsigned>(__builtin_ia32_pmovmskb128(is_cr))};
		auto const lf_mask{static_cast<unsigned>(__builtin_ia32_pmovmskb128(is_lf))};
		auto const removed{lf_mask & (cr_mask << 1u)};
		if constexpr (To == crlf)
		{
			// Keep every complete internal CRLF pair. The last CR receives a
			// second slot even if its LF is just outside this vector window.
			auto const extras{(lf_mask & ~removed) | (cr_mask & ~(lf_mask >> 1u))};
			if (extras == 0u)
			{
				::fast_io::freestanding::my_memcpy(out, __builtin_addressof(source), width);
				out += width;
			}
			else eol_expand_block(source, is_cr, is_lf, delta, lfs, extras, out);
		}
		else
		{
			auto const mapped{source ^ (delta & (To == lf ? is_cr : is_lf))};
			if (removed == 0u)
			{
				::fast_io::freestanding::my_memcpy(out, __builtin_addressof(mapped), width);
				out += width;
			}
			else
			{
				// CRLF pairs cannot overlap. Removing their LF leaves at least
				// four bytes per eight input lanes, so each packed store is bounded.
				unsigned a{removed & 255u}, b{removed >> 8u};
				eol_shuffle_words control{eol_contract_shuffles.value[a], eol_contract_shuffles.value[b] | 0x0808080808080808ull};
				auto packed{__builtin_bit_cast(eol_shuffle_words,
					__builtin_ia32_pshufb128(mapped, __builtin_bit_cast(eol_shuffle_vector, control)))};
				auto n0{static_cast<unsigned>(8 - ::std::popcount(a))};
				auto n1{static_cast<unsigned>(8 - ::std::popcount(b))};
				eol_store_word_prefix(out, packed[0], n0);
				out += n0;
				eol_store_word_prefix(out, packed[1], n1);
				out += n1;
			}
		}
		first += width;
		if (cr_mask & 0x8000u)
		{
			// The scalar step would consume an available LF with the CR, even
			// if emitting this newline exactly filled the bounded destination.
			if (first == last) after_cr = true;
			else if (*first == lf_char) ++first;
		}
	}
}
}
#endif
