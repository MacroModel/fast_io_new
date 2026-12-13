#pragma once
namespace fast_io::details::codecvt
{
/**
 * @brief Generates the exact-store packing controls required by one Latin-1 conversion direction.
 * @details A valid eight-position block produces between half a vector and a whole vector.
 * The first half of its shuffle holds the first output bytes. The second half holds the last
 * output bytes. Two overlapping, constant-width stores then end exactly at the reported cursor.
 * Each direction instantiates one table. Encoding uses 4 KiB and decoding uses 2 KiB.
 */
template <bool Encode>
inline constexpr auto latin_layouts = [] {
	constexpr unsigned width{Encode ? 16u : 8u};
	::fast_io::freestanding::array<::fast_io::freestanding::array<unsigned char, width>, 256> result{};
	for (unsigned mask{}; mask != 256u; ++mask)
	{
		auto &entry{result[mask]};
		unsigned char packed[width]{};
		unsigned pos{};
		for (unsigned i{}; i != 8u; ++i)
		{
			if constexpr (Encode)
			{
				packed[pos++] = static_cast<unsigned char>(2u * i);
				if ((mask >> i) & 1u)
				{
					packed[pos++] = static_cast<unsigned char>(2u * i + 1u);
				}
			}
			else if (!((mask >> i) & 1u))
			{
				packed[pos++] = static_cast<unsigned char>(i);
			}
		}
		// Invalid lead masks never reach the decoder. Valid blocks produce at least half a vector.
		if (pos >= width / 2u)
		{
			for (unsigned i{}; i != width / 2u; ++i)
			{
				entry[i] = packed[i];
				entry[i + width / 2u] = packed[pos - width / 2u + i];
			}
		}
	}
	return result;
}();

/**
 * @brief Contiguous lane-packing tables for full-vector speculative stores when destination headroom permits.
 * @details Encode entries map 8 input bytes (interleaved as 16 lead/trail candidate bytes) into 8..16 contiguous
 *          UTF-8 bytes padded with 0x80. Decode entries map 8 UTF-8 bytes into 4..8 contiguous Latin-1 bytes padded
 *          with 0x80 (so adding +8 for the upper half yields 0x88 >= 16, remaining out-of-range in utf_shuffle).
 */
inline constexpr auto latin_contiguous_encode = [] {
	::fast_io::freestanding::array<::fast_io::freestanding::array<unsigned char, 16>, 256> result{};
	for (unsigned mask{}; mask != 256u; ++mask)
	{
		auto &entry{result[mask]};
		for (unsigned k{}; k != 16u; ++k)
		{
			entry[k] = 0x80u;
		}
		unsigned pos{};
		for (unsigned i{}; i != 8u; ++i)
		{
			entry[pos++] = static_cast<unsigned char>(2u * i);
			if ((mask >> i) & 1u)
			{
				entry[pos++] = static_cast<unsigned char>(2u * i + 1u);
			}
		}
	}
	return result;
}();

inline constexpr auto latin_contiguous_decode = [] {
	::fast_io::freestanding::array<::fast_io::freestanding::array<unsigned char, 8>, 256> result{};
	for (unsigned mask{}; mask != 256u; ++mask)
	{
		auto &entry{result[mask]};
		for (unsigned k{}; k != 8u; ++k)
		{
			entry[k] = 0x80u;
		}
		unsigned pos{};
		for (unsigned i{}; i != 8u; ++i)
		{
			if (!((mask >> i) & 1u))
			{
				entry[pos++] = static_cast<unsigned char>(i);
			}
		}
	}
	return result;
}();

/** @brief Decodes an entire fixed-width run of UTF-8 Latin-1 pairs and checks all prefix and continuation bits. */
template <unsigned Bytes>
inline bool latin_decode_pairs(::std::byte const *p, ::std::byte *out) noexcept
{
	using wide = typename utf_vector_types<Bytes / 2u>::halves;
	using narrow = typename utf_vector_types<Bytes / 2u>::bytes;
	auto packed{utf_vector_load<wide>(p)};
	utf_order_lanes<encoding_scheme::utf_le>(packed);
	if (utf_any((packed & 0xc0feu) != 0x80c2u))
	{
		return false;
	}
	auto value{__builtin_convertvector((packed >> 8u) | ((packed & 1u) << 6u), narrow)};
	__builtin_memcpy(out, &value, sizeof(value));
	return true;
}

/** @brief Emits sixteen non-ASCII Latin-1 values as two-byte UTF-8 words in memory order. */
inline void latin_encode_pairs(utf_b16 bytes, ::std::byte *out) noexcept
{
	auto put = [](auto v, auto dst) {
		auto halves{__builtin_convertvector(v, utf_h8)};
		auto packed{(0xc0u | (halves >> 6u)) | (((halves & 63u) | 128u) << 8u)};
		utf_order_lanes<encoding_scheme::utf_le>(packed);
		__builtin_memcpy(dst, &packed, sizeof(packed));
	};
	put(__builtin_shufflevector(bytes, bytes, 0, 1, 2, 3, 4, 5, 6, 7), out);
	put(__builtin_shufflevector(bytes, bytes, 8, 9, 10, 11, 12, 13, 14, 15), out + 16);
}

/** @brief Processes complete, representable Latin-1 vectors. The scalar path handles the first failing or partial vector. */
template <bool FromLatin, typename Wide, encoding_scheme Order>
inline bool latin_wire_block(::std::byte const *&p, ::std::size_t n, ::std::byte *&out, ::std::size_t room, int) noexcept
{
	auto *src{p};
	auto *dst{out};
	if constexpr (sizeof(Wide) != 1)
	{
		constexpr unsigned lanes{utf_register_bytes / sizeof(Wide)};
		using narrow = typename utf_vector_types<lanes>::bytes;
		using wide = ::std::conditional_t<sizeof(Wide) == 2, typename utf_vector_types<lanes>::halves, typename utf_vector_types<lanes>::words>;
		constexpr unsigned source{FromLatin ? lanes : lanes * sizeof(Wide)}, dest{FromLatin ? lanes * sizeof(Wide) : lanes};
		auto blocks{n / source < room / dest ? n / source : room / dest};
		if constexpr (FromLatin)
		{
			for (; blocks >= 4; blocks -= 4, src += 4 * source, dst += 4 * dest)
			{
				auto w0{__builtin_convertvector(utf_vector_load<narrow>(src), wide)};
				auto w1{__builtin_convertvector(utf_vector_load<narrow>(src + source), wide)};
				auto w2{__builtin_convertvector(utf_vector_load<narrow>(src + 2 * source), wide)};
				auto w3{__builtin_convertvector(utf_vector_load<narrow>(src + 3 * source), wide)};
				utf_order_lanes<Order>(w0);
				utf_order_lanes<Order>(w1);
				utf_order_lanes<Order>(w2);
				utf_order_lanes<Order>(w3);
				__builtin_memcpy(dst, &w0, sizeof(w0));
				__builtin_memcpy(dst + dest, &w1, sizeof(w1));
				__builtin_memcpy(dst + 2 * dest, &w2, sizeof(w2));
				__builtin_memcpy(dst + 3 * dest, &w3, sizeof(w3));
			}
			for (; blocks; --blocks, src += source, dst += dest)
			{
				auto value{__builtin_convertvector(utf_vector_load<narrow>(src), wide)};
				utf_order_lanes<Order>(value);
				__builtin_memcpy(dst, &value, sizeof(value));
			}
		}
		else
		{
			auto load = [](auto at) {
				auto v{utf_vector_load<wide>(at)};
				utf_order_lanes<Order>(v);
				return v;
			};
			for (; blocks >= 4; blocks -= 4, src += 4 * source, dst += 4 * dest)
			{
				auto a{load(src)}, b{load(src + source)}, c{load(src + 2 * source)}, d{load(src + 3 * source)};
				if (utf_any((a | b | c | d) > 255u))
				{
					break;
				}
				if constexpr (sizeof(Wide) == 4)
				{
					using bytes = typename utf_vector_types<4 * lanes>::bytes;
					auto value{__builtin_bit_cast(bytes, a | (b << 8u) | (c << 16u) | (d << 24u))};
					auto packed{[&]<::std::size_t... I>(::std::index_sequence<I...>) {
						return __builtin_shufflevector(value, value, (4 * (I % lanes) + (std::endian::native == std::endian::big ? 3 - I / lanes : I / lanes))...);
					}(::std::make_index_sequence<4 * lanes>{})};
					__builtin_memcpy(dst, &packed, sizeof(packed));
				}
				else
				{
					auto put = [](auto at, wide v) {
						auto packed{__builtin_convertvector(v, narrow)};
						__builtin_memcpy(at, &packed, sizeof(packed));
					};
					put(dst, a);
					put(dst + dest, b);
					put(dst + 2 * dest, c);
					put(dst + 3 * dest, d);
				}
			}
			for (; blocks; --blocks, src += source, dst += dest)
			{
				auto v{load(src)};
				if (utf_any(v > 255u))
				{
					break;
				}
				auto packed{__builtin_convertvector(v, narrow)};
				__builtin_memcpy(dst, &packed, sizeof(packed));
			}
		}
	}
	else
	{
		using s16 FAST_IO_UTF_LANES(16, signed char) = signed char;
		while (n >= 16 && room >= (FromLatin ? 16u : 8u))
		{
			auto bytes{utf_vector_load<utf_b16>(src)};
			auto non_ascii{__builtin_bit_cast(utf_b16, __builtin_bit_cast(s16, bytes) < 0)};
			if (!utf_any(non_ascii))
			{
				if (room < 16u)
				{
					break;
				}
				// Four ASCII vectors can share one high-bit check before copying all 64 bytes.
				while (n >= 64u && room >= 64u)
				{
					auto b{utf_vector_load<utf_b16>(src + 16)}, c{utf_vector_load<utf_b16>(src + 32)}, d{utf_vector_load<utf_b16>(src + 48)};
					if (utf_any(__builtin_bit_cast(utf_b16, __builtin_bit_cast(s16, (bytes | b) | (c | d)) < 0)))
					{
						break;
					}
					__builtin_memcpy(dst, &bytes, 16);
					__builtin_memcpy(dst + 16, &b, 16);
					__builtin_memcpy(dst + 32, &c, 16);
					__builtin_memcpy(dst + 48, &d, 16);
					src += 64;
					dst += 64;
					n -= 64;
					room -= 64;
					if (n < 16u || room < 16u)
					{
						goto latin_done;
					}
					bytes = utf_vector_load<utf_b16>(src);
				}
				if (!utf_any(__builtin_bit_cast(utf_b16, __builtin_bit_cast(s16, bytes) < 0)))
				{
					if (room < 16u)
					{
						break;
					}
					__builtin_memcpy(dst, &bytes, 16);
					src += 16;
					dst += 16;
					n -= 16;
					room -= 16;
					continue;
				}
				non_ascii = __builtin_bit_cast(utf_b16, __builtin_bit_cast(s16, bytes) < 0);
			}
			unsigned read{}, written{};
			if constexpr (FromLatin)
			{
				auto const mask{utf_mask(non_ascii)};
				if (mask == 65535u && room >= 32u)
				{
					latin_encode_pairs(bytes, dst);
					src += 16;
					dst += 32;
					n -= 16;
					room -= 32;
					continue;
				}
				if (room >= 32u)
				{
					// Full 16-byte Latin-1 -> UTF-8 SIMD expansion in one iteration using zip1/zip2 + 2 shuffles.
					auto const lead_or_ascii{(~non_ascii & bytes) | (non_ascii & (static_cast<unsigned char>(0xc0u) | (bytes >> 6u)))};
					auto const trail{static_cast<unsigned char>(0x80u) | (bytes & static_cast<unsigned char>(0x3fu))};
					auto const lo_pairs{__builtin_shufflevector(lead_or_ascii, trail,
																0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23)};
					auto const hi_pairs{__builtin_shufflevector(lead_or_ascii, trail,
																8, 24, 9, 25, 10, 26, 11, 27, 12, 28, 13, 29, 14, 30, 15, 31)};
					unsigned const m_lo{mask & 255u};
					unsigned const m_hi{mask >> 8u};
					auto const res_lo{utf_shuffle(lo_pairs, utf_vector_load<utf_b16>(latin_contiguous_encode[m_lo].data()))};
					auto const res_hi{utf_shuffle(hi_pairs, utf_vector_load<utf_b16>(latin_contiguous_encode[m_hi].data()))};
					unsigned const len_lo{8u + static_cast<unsigned>(__builtin_popcount(m_lo))};
					unsigned const len_hi{8u + static_cast<unsigned>(__builtin_popcount(m_hi))};
					__builtin_memcpy(dst, &res_lo, 16);
					__builtin_memcpy(dst + len_lo, &res_hi, 16);
					read = 16u;
					written = len_lo + len_hi;
				}
				else
				{
					auto first{__builtin_shufflevector(bytes, bytes, 0, 1, 2, 3, 4, 5, 6, 7)};
					auto v{__builtin_convertvector(first, utf_h8)};
					auto high{__builtin_bit_cast(utf_h8, v >= 128u)};
					auto pairs{(v & ~high) | (high & ((0xc0u | (v >> 6u)) | (((v & 63u) | 128u) << 8u)))};
					utf_order_lanes<encoding_scheme::utf_le>(pairs);
					auto const &layout{latin_layouts<FromLatin>[mask & 255u]};
					auto result{utf_shuffle(__builtin_bit_cast(utf_b16, pairs), utf_vector_load<utf_b16>(layout.data()))};
					read = 8;
					written = 8u + static_cast<unsigned>(__builtin_popcount(mask & 255u));
					// Two overlapping eight-byte stores cover exactly the eight to sixteen produced bytes.
					__builtin_memcpy(dst, &result, 8);
					auto suffix{__builtin_shufflevector(result, result, 8, 9, 10, 11, 12, 13, 14, 15)};
					__builtin_memcpy(dst + written - 8u, &suffix, 8);
				}
			}
			else
			{
				auto lead{__builtin_bit_cast(utf_b16, (bytes & 0xfeu) == 0xc2u)};
				auto continuation{__builtin_bit_cast(utf_b16, (bytes & 0xc0u) == 0x80u)};
#if defined(FAST_IO_UTF_WIDE_LOOKUP)
				unsigned const both_masks{utf_mask32(__builtin_shufflevector(
					lead, continuation,
					0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
					16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31))};
				unsigned const all_heads{both_masks & 65535u};
				unsigned const all_tails{both_masks >> 16u};
#else
				auto all_heads{utf_mask(lead)}, all_tails{utf_mask(continuation)};
#endif
				if ((all_heads | all_tails) == 65535u && !utf_any(non_ascii ^ (lead | continuation)))
				{
					if constexpr (utf_register_bytes >= 32u)
					{
						if (n >= 32u && room >= 16u && latin_decode_pairs<32>(src, dst))
						{
							src += 32;
							dst += 16;
							n -= 32;
							room -= 16;
							continue;
						}
					}
					if (latin_decode_pairs<16>(src, dst))
					{
						src += 16;
						dst += 8;
						n -= 16;
						room -= 8;
						continue;
					}
				}
				auto prev{__builtin_shufflevector(bytes, bytes, 15, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14)};
				auto value{bytes | ((prev & 1u) << 6u & continuation)};
				auto heads{all_heads & 255u};
				using half = typename utf_vector_types<8>::bytes;
				auto first_len{8u - static_cast<unsigned>(__builtin_popcount(heads))};
				auto count{16u - static_cast<unsigned>(__builtin_popcount(all_heads))};
				bool const full_valid{all_tails == ((all_heads << 1u) & 65535u) && !utf_any(non_ascii ^ (lead | continuation))};
				if (room >= 16u && full_valid)
				{
					auto const low_c{utf_vector_load<half>(latin_contiguous_decode[heads].data())};
					auto const high_c{utf_vector_load<half>(latin_contiguous_decode[all_heads >> 8u].data()) + static_cast<unsigned char>(8u)};
					auto const indexes{__builtin_shufflevector(low_c, high_c, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15)};
					auto const packed{utf_shuffle(value, indexes)};
					auto const hi_half{__builtin_shufflevector(packed, packed, 8, 9, 10, 11, 12, 13, 14, 15)};
					__builtin_memcpy(dst, &packed, 8);
					__builtin_memcpy(dst + first_len, &hi_half, 8);
					read = 16u - (all_heads >> 15u);
					written = count;
				}
				else if (room >= count && full_valid)
				{
					auto low{utf_vector_load<half>(latin_layouts<FromLatin>[heads].data())};
					// One shuffle packs both halves, including a pair crossing their internal boundary.
					auto high{utf_vector_load<half>(latin_layouts<FromLatin>[all_heads >> 8u].data()) + 8u};
					auto indexes{__builtin_shufflevector(low, high, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15)};
					auto packed{utf_shuffle(value, indexes)};
					auto y{__builtin_shufflevector(packed, packed, 4, 5, 6, 7)};
					auto z{__builtin_shufflevector(packed, packed, 8, 9, 10, 11)};
					auto w{__builtin_shufflevector(packed, packed, 12, 13, 14, 15)};
					__builtin_memcpy(dst, &packed, 4);
					__builtin_memcpy(dst + first_len - 4u, &y, 4);
					__builtin_memcpy(dst + first_len, &z, 4);
					__builtin_memcpy(dst + count - 4u, &w, 4);
					read = 16u - (all_heads >> 15u);
					written = count;
				}
				else
				{
					auto const mask{utf_mask(non_ascii)};
					// Commit a valid first half when a later error or a short destination stops the full block.
					auto tails{all_tails & 255u};
					if (tails != ((heads << 1u) & 255u) || ((mask & 255u) != (heads | tails)))
					{
						break;
					}
					auto low{utf_vector_load<half>(latin_layouts<FromLatin>[heads].data())};
					auto indices{__builtin_shufflevector(low, low, 0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7)};
					auto packed{utf_shuffle(value, indices)};
					auto suffix{__builtin_shufflevector(packed, packed, 4, 5, 6, 7)};
					read = 8u - (heads >> 7u);
					written = first_len;
					__builtin_memcpy(dst, &packed, 4);
					__builtin_memcpy(dst + written - 4u, &suffix, 4);
				}
			}
			src += read;
			dst += written;
			n -= read;
			room -= written;
		}
	latin_done:;
	}
	auto advanced{src != p};
	p = src;
	out = dst;
	return advanced;
}
} // namespace fast_io::details::codecvt
