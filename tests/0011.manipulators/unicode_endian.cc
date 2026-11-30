#include <fast_io_unit/utf.h>

namespace
{
using scheme = ::fast_io::encoding_scheme;
namespace cv = ::fast_io::details::codecvt;

// The fixture contains U+0041, U+0000, U+07FF, U+6C49, U+1F642 and U+10FFFF.
// Individual bytes come from the Unicode encodings, independent of the target C++ representation.
constexpr unsigned char utf8[]{0x41, 0, 0xdf, 0xbf, 0xe6, 0xb1, 0x89, 0xf0, 0x9f, 0x99, 0x82, 0xf4, 0x8f, 0xbf, 0xbf};
constexpr unsigned char utf16le[]{0x41, 0, 0, 0, 0xff, 7, 0x49, 0x6c, 0x3d, 0xd8, 0x42, 0xde, 0xff, 0xdb, 0xff, 0xdf};
constexpr unsigned char utf16be[]{0, 0x41, 0, 0, 7, 0xff, 0x6c, 0x49, 0xd8, 0x3d, 0xde, 0x42, 0xdb, 0xff, 0xdf, 0xff};
constexpr unsigned char utf32le[]{0x41, 0, 0, 0, 0, 0, 0, 0, 0xff, 7, 0, 0, 0x49, 0x6c, 0, 0, 0x42, 0xf6, 1, 0, 0xff, 0xff, 0x10, 0};
constexpr unsigned char utf32be[]{0, 0, 0, 0x41, 0, 0, 0, 0, 0, 0, 7, 0xff, 0, 0, 0x6c, 0x49, 0, 1, 0xf6, 0x42, 0, 0x10, 0xff, 0xff};
constexpr char32_t scalars[]{0x41, 0, 0x7ff, 0x6c49, 0x1f642, 0x10ffff};
unsigned char volatile source_bytes[sizeof(utf8)];

/** @brief Compares a typed buffer's actual memory bytes against an independent wire fixture. */
template <typename T>
bool bytes_equal(T const *p, unsigned char const *bytes, unsigned n) noexcept
{
	auto repr{reinterpret_cast<unsigned char const *>(p)};
	for (unsigned i{}; i != n; ++i)
	{
		if (repr[i] != bytes[i])
		{
			return false;
		}
	}
	return true;
}

/** @brief Exercises the public code_cvt manipulator and a typed inverse through both sides of a wire encoding. */
template <scheme Order, typename To, unsigned N>
bool wire_pair(char8_t const *src, unsigned char const (&bytes)[N]) noexcept
{
	To wire[32]{};
	auto carrier{::fast_io::mnp::code_cvt<scheme::utf, Order>(::fast_io::basic_io_scatter_t<char8_t>{src, sizeof(utf8)})};
	auto end{print_reserve_define(::fast_io::io_reserve_type<To, decltype(carrier)>, wire, carrier)};
	if (end - wire != N / sizeof(To) || !bytes_equal(wire, bytes, N))
	{
		return false;
	}
	char32_t native[16]{};
	auto last{cv::general_code_cvt_full<Order, scheme::utf>(wire, end, native)};
	if (last != native + 6)
	{
		return false;
	}
	for (unsigned i{}; i != 6; ++i)
	{
		if (native[i] != scalars[i])
		{
			return false;
		}
	}
	char8_t back[32]{};
	return cv::general_code_cvt_full<Order, scheme::utf>(wire, end, back) == back + sizeof(utf8) &&
		   bytes_equal(back, utf8, sizeof(utf8));
}

/** @brief Converts between both explicit orders at different widths without a native-order intermediate. */
template <scheme From, scheme To>
bool wide_pair(unsigned char const *in, unsigned char const *expected) noexcept
{
	char32_t source[6]{};
	::fast_io::freestanding::my_memcpy(source, in, sizeof(source));
	char16_t output[8]{};
	auto r{cv::unicode_convert<From, To, false>(source, source + 6, output, 8)};
	if (r.status != cv::unicode_status::complete || r.output != output + 8 || !bytes_equal(output, expected, 16))
	{
		return false;
	}
	char32_t back[6]{};
	auto inverse{cv::unicode_convert<To, From, false>(output, output + 8, back, 6)};
	return inverse.status == cv::unicode_status::complete && inverse.output == back + 6 && bytes_equal(back, in, 24);
}

/** @brief Checks every split of a multibyte sequence and every error/output cursor used by streaming clients. */
bool boundaries(char8_t const *src) noexcept
{
	for (unsigned split{}; split <= sizeof(utf8); ++split)
	{
		::fast_io::u8utf_mb_state state{};
		char32_t result[8]{};
		auto q{cv::general_code_cvt<scheme::utf, scheme::utf_be>(state, src, src + split, result)};
		q = cv::general_code_cvt<scheme::utf, scheme::utf_be>(state, src + split, src + sizeof(utf8), q);
		if (state || q != result + 6 || !bytes_equal(result, utf32be, 24))
		{
			return false;
		}
	}
	char32_t out[4]{};
	char8_t bad[]{u8'A', static_cast<char8_t>(0xed), static_cast<char8_t>(0xa0), static_cast<char8_t>(0x80)};
	auto invalid{cv::unicode_convert<scheme::utf, scheme::utf, false>(bad, bad + 4, out, 4)};
	auto short_input{cv::unicode_convert<scheme::utf, scheme::utf, false>(src + 7, src + 10, out, 4)};
	auto full{cv::unicode_convert<scheme::utf, scheme::utf, false>(src, src + sizeof(utf8), out, 1)};
	char16_t malformed[]{0xd800u, u'A', 0xdfffu};
	auto repl{cv::general_code_cvt_full<scheme::utf, scheme::utf>(malformed, malformed + 3, out)};
	return invalid.input == bad + 1 && invalid.output == out + 1 && invalid.status == cv::unicode_status::invalid &&
		   short_input.input == src + 7 && short_input.status == cv::unicode_status::incomplete &&
		   full.input == src + 1 && full.output == out + 1 && full.status == cv::unicode_status::output_full &&
		   repl == out + 3 && out[0] == 0xfffd && out[1] == U'A' && out[2] == 0xfffd;
}

/** @brief Rejects UTF-8 encodings of low surrogates at and across adjacent vector boundaries. */
bool invalid_surrogates() noexcept
{
	for (unsigned offset{13}; offset != 68; ++offset)
	{
		char8_t input[128];
		for (auto &byte : input)
		{
			byte = u8'A';
		}
		// Force mixed validation before the invalid sequence.
		input[1] = static_cast<char8_t>(0xc2u);
		input[2] = static_cast<char8_t>(0x80u);
		input[offset] = static_cast<char8_t>(0xedu);
		input[offset + 1] = static_cast<char8_t>(0xbfu);
		input[offset + 2] = static_cast<char8_t>(0xbfu);
		auto rejects = [&]<typename T>(T (&output)[128]) {
			constexpr auto canary{static_cast<T>(0xccu)};
			output[offset - 1] = canary;
			auto result{cv::unicode_convert<scheme::utf, scheme::utf, false>(input, input + 128, output, 128)};
			return result.status == cv::unicode_status::invalid && result.input == input + offset &&
				   result.output == output + offset - 1 && output[offset - 1] == canary;
		};
		char16_t wide[128];
		char32_t full[128];
		if (!rejects(wide) || !rejects(full))
		{
			return false;
		}
	}
	return true;
}

/** @brief Replaces an oversized carried prefix and resumes at the first new input unit. */
bool oversized_prefix() noexcept
{
	constexpr char8_t sizes[]{4, 7, 255};
	char8_t input[]{u8'A'};
	for (auto size : sizes)
	{
		::fast_io::u8utf_mb_state state{};
		state.size = size;
		char32_t output[]{0, 0, 0xccu};
		auto empty{cv::general_code_cvt<scheme::utf, scheme::utf>(state, input, input, output)};
		if (empty != output || state.size != size)
		{
			return false;
		}
		auto result{cv::general_code_cvt<scheme::utf, scheme::utf>(state, input, input + 1, output)};
		if (result != output + 2 || state || output[0] != 0xfffdu || output[1] != U'A' || output[2] != 0xccu)
		{
			return false;
		}
	}
	return true;
}

/** @brief Checks every four-scalar width layout independently in all six conversion directions at run time. */
bool vector_layouts() noexcept
{
	constexpr unsigned scalars_per_case{64};
	constexpr unsigned offsets[]{0, 2, 4, 7};
	constexpr char32_t values[]{0x41, 0x7ff, 0x6c49, 0x1f642};
	constexpr char16_t halves[]{0x41, 0x7ff, 0x6c49, 0xd83d, 0xde42};
	for (unsigned mask{}; mask != 256; ++mask)
	{
		char8_t eight[4 * scalars_per_case]{}, back8[4 * scalars_per_case + 1]{};
		char16_t sixteen[2 * scalars_per_case]{}, back16[2 * scalars_per_case + 1]{};
		char32_t wide[scalars_per_case]{}, back32[scalars_per_case + 1]{};
		unsigned n8{}, n16{};
		for (unsigned i{}; i != scalars_per_case; ++i)
		{
			auto length{(mask >> (2u * (i & 3u))) & 3u};
			wide[i] = values[length];
			sixteen[n16++] = halves[length];
			if (length == 3)
			{
				sixteen[n16++] = halves[4];
			}
			for (unsigned j{}; j <= length; ++j)
			{
				eight[n8++] = static_cast<char8_t>(source_bytes[offsets[length] + j]);
			}
		}
		auto valid = []<typename F, typename T>(F const *p, unsigned n, T *dst, T const *expected, unsigned count) {
			constexpr auto canary{static_cast<T>(0xccu)};
			dst[count] = canary;
			auto result{cv::unicode_convert<scheme::utf, scheme::utf, false>(p, p + n, dst, count)};
			if (result.status != cv::unicode_status::complete || result.input != p + n || result.output != dst + count || dst[count] != canary)
			{
				return false;
			}
			for (unsigned i{}; i != count; ++i)
			{
				if (dst[i] != expected[i])
				{
					return false;
				}
			}
			return true;
		};
		if (!valid(eight, n8, back16, sixteen, n16) || !valid(eight, n8, back32, wide, scalars_per_case) ||
			!valid(sixteen, n16, back8, eight, n8) || !valid(sixteen, n16, back32, wide, scalars_per_case) ||
			!valid(wide, scalars_per_case, back8, eight, n8) || !valid(wide, scalars_per_case, back16, sixteen, n16))
		{
			return false;
		}
	}
	return true;
}

/** @brief Splits both wide physical units and multibyte scalars at every byte of an unaligned message. */
template <typename F, typename T, scheme A, scheme B, unsigned N, unsigned M>
bool wire_splits(unsigned char const (&input)[N], unsigned char const (&expected)[M]) noexcept
{
	for (unsigned split{}; split <= N; ++split)
	{
		::fast_io::transcoders::utf_wire<F, T, A, B> engine;
		::std::byte source[N + 1], dest[M + 2]{};
		for (unsigned i{}; i != N; ++i)
		{
			source[i + 1] = static_cast<::std::byte>(input[i]);
		}
		dest[M + 1] = ::std::byte{0xa5};
		auto a{engine.try_process(source + 1, source + 1 + split, dest + 1, dest + 1 + M)};
		auto b{engine.try_process(source + 1 + split, source + 1 + N, a.output, dest + 1 + M)};
		if (a.input != source + 1 + split || b.input != source + 1 + N || b.output != dest + 1 + M ||
			engine.pending_bytes() || dest[M + 1] != ::std::byte{0xa5} || !bytes_equal(dest + 1, expected, M))
		{
			return false;
		}
	}
	return true;
}

/** @brief Checks exact wire bytes and the unused destination suffix across vector and staging boundaries. */
template <typename F, typename T, scheme A, scheme B, unsigned N, unsigned M>
bool wire_blocks(unsigned char const (&input)[N], unsigned char const (&expected)[M]) noexcept
{
	constexpr unsigned copies{24};
	::std::byte source[copies * N + 1], dest[copies * M + 17];
	for (unsigned i{}; i != copies * N; ++i)
	{
		source[i + 1] = static_cast<::std::byte>(input[i % N]);
	}
	constexpr unsigned splits[]{1, 15, 16, 31, 32, 63, 64, 127, 128, copies * N - 1};
	auto first{source + 1};
	for (unsigned split : splits)
	{
		::fast_io::transcoders::utf_wire<F, T, A, B> engine;
		for (auto &byte : dest)
		{
			byte = ::std::byte{0xa5};
		}
		auto head{engine.try_process(first, first + split, dest + 1, dest + sizeof(dest))};
		auto tail{engine.try_process(first + split, first + copies * N, head.output, dest + sizeof(dest))};
		if (head.input != first + split || tail.input != first + copies * N || tail.output != dest + 1 + copies * M ||
			tail.status != ::fast_io::transcoders::utf_status::complete || engine.pending_bytes())
		{
			return false;
		}
		for (unsigned i{}; i != copies * M; ++i)
		{
			if (dest[i + 1] != static_cast<::std::byte>(expected[i % M]))
			{
				return false;
			}
		}
		for (auto p{tail.output}; p != dest + sizeof(dest); ++p)
		{
			if (*p != ::std::byte{0xa5})
			{
				return false;
			}
		}
	}
	return true;
}

/** @brief Checks an unaligned UTF-32 destination when a large ASCII run hits an error or the output boundary. */
template <scheme Order>
bool ascii_run_boundaries() noexcept
{
	constexpr unsigned size{160u};
	::std::byte src[size]{}, storage[4u * size + 2u];
	for (unsigned i{}; i != size; ++i)
	{
		src[i] = static_cast<::std::byte>(i & 0x7fu);
	}
	for (unsigned written : {64u, 129u})
	{
		bool malformed{written == 64u};
		src[64] = malformed ? ::std::byte{0xc0u} : ::std::byte{64u};
		for (auto &c : storage) { c = ::std::byte{0xa5u}; }
		auto dest{storage + 1};
		auto capacity{malformed ? size : written};
		::fast_io::transcoders::utf_wire<char8_t, char32_t, scheme::utf, Order> engine;
		auto result{engine.try_process(src, src + size, dest, dest + 4u * capacity)};
		auto expected{malformed ? ::fast_io::transcoders::utf_status::invalid : ::fast_io::transcoders::utf_status::output_full};
		if (result.status != expected || result.input != src + written || result.output != dest + 4u * written ||
			storage[0] != ::std::byte{0xa5u} || *result.output != ::std::byte{0xa5u})
		{
			return false;
		}
		constexpr unsigned offset{Order == scheme::utf_le ? 0u : 3u};
		for (unsigned i{}; i != written; ++i)
		{
			for (unsigned j{}; j != 4u; ++j)
			{
				if (dest[4u * i + j] != (j == offset ? src[i] : ::std::byte{})) { return false; }
			}
		}
	}
	return true;
}
} // namespace

/** @brief Returns a distinct diagnostic code to hosted test runners and the bare PDP-11 supervisor. */
extern "C" int fast_io_endian_probe() noexcept
{
	char8_t src[sizeof(utf8)]{};
	for (unsigned i{}; i != sizeof(utf8); ++i)
	{
		source_bytes[i] = utf8[i];
		src[i] = static_cast<char8_t>(source_bytes[i]);
	}
	char32_t volatile marker{0x01020304ul};
	auto marker_bytes{reinterpret_cast<unsigned char const volatile *>(&marker)};
#if defined(__BYTE_ORDER__) && defined(__ORDER_PDP_ENDIAN__) && __BYTE_ORDER__ == __ORDER_PDP_ENDIAN__
	unsigned char const native[]{2, 1, 4, 3};
#elif defined(__BYTE_ORDER__) && __BYTE_ORDER__ == __ORDER_BIG_ENDIAN__
	unsigned char const native[]{1, 2, 3, 4};
#else
	unsigned char const native[]{4, 3, 2, 1};
#endif
	for (unsigned i{}; i != 4; ++i)
	{
		if (marker_bytes[i] != native[i])
		{
			return 1;
		}
	}
	if (!wire_pair<scheme::utf_le, char16_t>(src, utf16le))
	{
		return 2;
	}
	if (!wire_pair<scheme::utf_be, char16_t>(src, utf16be))
	{
		return 3;
	}
	if (!wire_pair<scheme::utf_le, char32_t>(src, utf32le))
	{
		return 4;
	}
	if (!wire_pair<scheme::utf_be, char32_t>(src, utf32be))
	{
		return 5;
	}
	if (!wide_pair<scheme::utf_le, scheme::utf_be>(utf32le, utf16be))
	{
		return 6;
	}
	if (!wide_pair<scheme::utf_be, scheme::utf_le>(utf32be, utf16le))
	{
		return 7;
	}
	if (!boundaries(src))
	{
		return 8;
	}
	if (!vector_layouts())
	{
		return 9;
	}
	if (!wire_splits<char8_t, char16_t, scheme::utf, scheme::utf_be>(utf8, utf16be) ||
		!wire_splits<char16_t, char8_t, scheme::utf_le, scheme::utf>(utf16le, utf8) ||
		!wire_splits<char16_t, char32_t, scheme::utf_be, scheme::utf_le>(utf16be, utf32le) ||
		!wire_splits<char32_t, char16_t, scheme::utf_le, scheme::utf_be>(utf32le, utf16be) ||
		!wire_splits<char8_t, char32_t, scheme::utf, scheme::utf_be>(utf8, utf32be) ||
		!wire_splits<char32_t, char8_t, scheme::utf_be, scheme::utf>(utf32be, utf8))
	{
		return 10;
	}
	if (!wire_blocks<char8_t, char16_t, scheme::utf, scheme::utf_le>(utf8, utf16le) ||
		!wire_blocks<char8_t, char32_t, scheme::utf, scheme::utf_be>(utf8, utf32be) ||
		!wire_blocks<char16_t, char8_t, scheme::utf_be, scheme::utf>(utf16be, utf8) ||
		!wire_blocks<char16_t, char32_t, scheme::utf_le, scheme::utf_be>(utf16le, utf32be) ||
		!wire_blocks<char32_t, char8_t, scheme::utf_le, scheme::utf>(utf32le, utf8) ||
		!wire_blocks<char32_t, char16_t, scheme::utf_be, scheme::utf_le>(utf32be, utf16le))
	{
		return 11;
	}
	if (!invalid_surrogates())
	{
		return 12;
	}
	if (!oversized_prefix())
	{
		return 13;
	}
	if (!ascii_run_boundaries<scheme::utf_le>() || !ascii_run_boundaries<scheme::utf_be>())
	{
		return 14;
	}
	return 0;
}

#ifndef FAST_IO_UNICODE_BARE_ENTRY
int main()
{
	return fast_io_endian_probe();
}
#endif
