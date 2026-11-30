#include <bit>
#include <cfenv>
#include <charconv>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string_view>

#include <fast_io.h>

namespace
{

/** @brief Verifies the exact value and accepted prefix for a statically selected decimal notation. */
template <typename T, bool fixed>
void compare(char const *begin, char const *end)
{
	using bits_type = ::std::conditional_t<sizeof(T) == 4, ::std::uint32_t, ::std::uint64_t>;
	T expected{}, actual{static_cast<T>(88)};
	constexpr auto std_mode{fixed ? ::std::chars_format::fixed : ::std::chars_format::general};
	constexpr auto fio_mode{fixed ? ::fast_io::chars_format::fixed : ::fast_io::chars_format::general};
	auto const oracle{::std::from_chars(begin, end, expected, std_mode)};
	auto const result{::fast_io::from_chars(begin, end, actual, fio_mode)};
	if (oracle.ec != result.ec || oracle.ptr != result.ptr ||
		(result.ec == ::std::errc{} && ::std::bit_cast<bits_type>(actual) != ::std::bit_cast<bits_type>(expected)))
	{
		::std::fprintf(stderr, "parse mismatch, width=%zu fixed=%d length=%td text='%.*s'\n",
			sizeof(T), fixed, end - begin, static_cast<int>(end - begin), begin);
		::std::abort();
	}
	// A complete field with no disabled exponent also exercises the terminal-device CPO.
	if (result.ec == ::std::errc{} && (!fixed || result.ptr == end))
	{
		::fast_io::ibuffer_view input{begin, end};
		T resident{};
#if defined(__HERBCEPTIONS__)
		try
		{
#endif
			if constexpr (fixed)
				::fast_io::io::scan(input, ::fast_io::mnp::fixed_get(resident));
			else
				::fast_io::io::scan(input, resident);
#if defined(__HERBCEPTIONS__)
		}
		catch throws (::std::error)
		{
			::std::abort();
		}
#endif
		if (::std::bit_cast<bits_type>(resident) != ::std::bit_cast<bits_type>(actual))
			::std::abort();
	}
}

/** @brief Tests every tokenizer length and decimal-point position with generated delimiters. */
void small_fields()
{
	::std::uint64_t state{0xb7e151628aed2a6bULL};
	for (unsigned trial{}; trial != 1048576u; ++trial)
	{
		auto const count{1u + (trial & 7u)};
		auto const radix{(trial >> 3u) % (count + 2u)};
		char text[10];
		auto *cursor{text};
		if (trial & 64u)
			*cursor++ = '-';
		unsigned digits{};
		for (unsigned i{}; i != count; ++i)
		{
			state = state * 2862933555777941757ULL + 3037000493ULL;
			if (i == radix && count != 1u)
			{
				*cursor++ = '.';
			}
			else
			{
				*cursor++ = static_cast<char>('0' + (state >> 33u) % 10u);
				++digits;
			}
		}
		if (!digits)
			::std::abort();
		if (trial & 128u)
		{
			// Test non-ASCII and zero alongside ASCII punctuation. No suffix
			// can be parsed as an exponent or broaden the whitespace rule.
			constexpr unsigned char separators[]{0u, ';', 10u, 127u, 128u, 255u, '!', '\t'};
			*cursor++ = static_cast<char>(separators[(trial >> 8u) & 7u]);
		}
		compare<float, false>(text, cursor);
		compare<double, false>(text, cursor);
		compare<float, true>(text, cursor);
		compare<double, true>(text, cursor);
	}
}

/**
 * @brief Checks every delimiter alignment beyond a completely retained midpoint.
 * @details Appended zeroes leave the exact midpoint unchanged. A nonzero digit
 * anywhere later must set the sticky bit and round to the next binary32 value.
 */
void long_midpoints()
{
	constexpr char midpoint[]{"1.000000059604644775390625"};
	for (unsigned trial{}; trial != 4096u; ++trial)
	{
		char storage[1200];
		auto const offset{trial & 31u};
		auto *const begin{storage + offset};
		auto *current{begin};
		for (auto ch : midpoint)
		{
			if (ch)
			{
				*current++ = ch;
			}
		}
		auto const count{768u + ((trial >> 5u) & 127u)};
		bool const above{(trial & 1u) != 0u};
		auto const fill{above && (trial & 4u) ? '1' : '0'};
		for (unsigned n{}; n != count; ++n)
		{
			*current++ = fill;
		}
		if (above)
		{
			*current++ = '1';
		}
		auto const *const boundary{current};
		*current++ = static_cast<char>((trial & 2u) ? 0x80 : ';');
		*current++ = '1';
		float value{};
		auto const result{::fast_io::from_chars(begin, current, value)};
		auto const expected{0x3f800000u + static_cast<unsigned>(above)};
		if (result.ec != ::std::errc{} || result.ptr != boundary ||
			::std::bit_cast<::std::uint32_t>(value) != expected)
		{
			::std::abort();
		}
	}
}

/** @brief Checks exact nearest-even bits and exception flags in each runtime rounding mode. */
void environment()
{
#if defined(FE_TONEAREST) && defined(FE_UPWARD) && defined(FE_DOWNWARD) && \
	defined(FE_TOWARDZERO) && defined(FE_ALL_EXCEPT)
	for (auto const str : {::std::string_view("-0.0000"), ::std::string_view("54.613"),
		 ::std::string_view("-16777217"), ::std::string_view("33554434"),
		 ::std::string_view("1.25e-3"), ::std::string_view("0.000001")})
	{
		float expected{};
		auto const oracle{::std::from_chars(str.begin(), str.end(), expected)};
		if (oracle.ec != ::std::errc{} || oracle.ptr != str.end())
		{
			::std::abort();
		}
		for (auto const rounding : {FE_TONEAREST, FE_UPWARD, FE_DOWNWARD, FE_TOWARDZERO})
		{
			if (::std::fesetround(rounding) != 0 || ::std::feclearexcept(FE_ALL_EXCEPT) != 0)
			{
				::std::abort();
			}
			float number{};
			auto const result{::fast_io::from_chars(str.begin(), str.end(), number)};
			if (result.ec != ::std::errc{} || result.ptr != str.end() ||
				::std::bit_cast<::std::uint32_t>(number) != ::std::bit_cast<::std::uint32_t>(expected) ||
				::std::fetestexcept(FE_ALL_EXCEPT) != 0)
			{
				::std::abort();
			}
		}
		if (::std::fesetround(FE_TONEAREST) != 0)
		{
			::std::abort();
		}
	}
#endif
	// Both adjacent representable integer values are equally close.
	constexpr char tie[]{"16777217"};
	compare<float, false>(tie, tie + sizeof(tie) - 1u);
}

} // namespace

/** @brief Runs the short decimal and rounding-environment regression checks. */
int main()
{
	small_fields();
	long_midpoints();
	environment();
	::std::puts("4194304 short scans, 4096 long midpoint scans and FENV checks passed");
}
