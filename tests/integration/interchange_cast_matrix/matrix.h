#pragma once

#include <fast_io_unit/binary.h>
#include <fast_io_unit/decimal.h>
#include <fast_io_unit/fp8.h>

#include <array>
#include <bit>
#include <climits>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <limits>
#include <type_traits>
#include <utility>

namespace cast_matrix
{
using namespace fast_io;

struct words
{
	std::uint64_t low{};
	std::uint64_t high{};
};

template <std::size_t size>
struct name_literal
{
	char text[size];

	consteval name_literal(char const (&name)[size])
	{
		for (std::size_t i{}; i != size; ++i)
		{
			text[i] = name[i];
		}
	}
};

template <typename T, name_literal Name, char Kind, unsigned M, unsigned E = 0, bool Software = true>
struct entry
{
	using type = T;
	static constexpr auto name{Name};
	static constexpr char kind{Kind};
	static constexpr unsigned m{M};
	static constexpr unsigned e{E};
	static constexpr bool software{Software};
};

template <typename T, name_literal Name>
using integer = entry<T, Name,
	std::is_same_v<T, bool> ? 'Q' : details::my_signed_integral<T> ? 'I' : 'U',
	sizeof(T) * CHAR_BIT, 0, false>;

using long_double_entry = entry<long double, "long double",
	std::numeric_limits<long double>::digits == 106 ? 'M' :
	std::numeric_limits<long double>::digits == 64 ? 'X' : 'B',
	std::numeric_limits<long double>::digits - 1,
	std::numeric_limits<long double>::max_exponent == 16384 ? 15 : 11, false>;

#if defined(__DECIMAL_BID_FORMAT__) && __DECIMAL_BID_FORMAT__
[[maybe_unused]] constexpr char native_decimal_encoding{'D'};
#else
[[maybe_unused]] constexpr char native_decimal_encoding{'P'};
#endif

template <typename... Entries>
struct types
{};

using candidate_types = types<
	entry<float8_e4m3fn, "float8_e4m3fn", 'F', 3, 4>,
	entry<float8_e5m2, "float8_e5m2", 'B', 2, 5>,
	entry<software_float16, "software_float16", 'B', 10, 5>,
	entry<software_bfloat16, "software_bfloat16", 'B', 7, 8>,
	entry<software_float32, "software_float32", 'B', 23, 8>,
	entry<software_float64, "software_float64", 'B', 52, 11>,
	entry<software_float128, "software_float128", 'B', 112, 15>,
	entry<decimal32_bid, "decimal32_bid", 'D', 7, 32>,
	entry<decimal32_dpd, "decimal32_dpd", 'P', 7, 32>,
	entry<decimal64_bid, "decimal64_bid", 'D', 16, 64>,
	entry<decimal64_dpd, "decimal64_dpd", 'P', 16, 64>,
	entry<decimal128_bid, "decimal128_bid", 'D', 34, 128>,
	entry<decimal128_dpd, "decimal128_dpd", 'P', 34, 128>,
	entry<float, "float", 'B', 23, 8, false>,
	entry<double, "double", 'B', 52, 11, false>,
	long_double_entry,
#if defined(__STDCPP_FLOAT16_T__) || defined(__FLT16_MANT_DIG__) || defined(__SIZEOF_FLOAT16__) || defined(__FLOAT16__)
	entry<float16, "float16", 'B', 10, 5, false>,
#endif
	entry<bfloat16, "bfloat16", 'B', 7, 8, false>,
#if defined(__STDCPP_FLOAT32_T__)
	entry<_Float32, "_Float32", 'B', 23, 8, false>,
#endif
#if defined(FAST_IO_HAS_FLOAT64_TYPE)
	entry<_Float64, "_Float64", 'B', 52, 11, false>,
#endif
#if defined(__SIZEOF_FLOAT80__)
	entry<__float80, "__float80", 'X', 63, 15, false>,
#endif
#if defined(__STDCPP_FLOAT128_T__)
	entry<_Float128, "_Float128", 'B', 112, 15, false>,
#endif
#if defined(__SIZEOF_FLOAT128__) || defined(__FLOAT128__)
	entry<__float128, "__float128", 'B', 112, 15, false>,
#endif
#if defined(FAST_IO_HAS_NATIVE_DECIMAL_FLOAT)
	entry<decimal32, "decimal32", native_decimal_encoding, 7, 32, false>,
	entry<decimal64, "decimal64", native_decimal_encoding, 16, 64, false>,
	entry<decimal128, "decimal128", native_decimal_encoding, 34, 128, false>,
#endif
#if defined(__SIZEOF_INT128__)
	integer<__int128_t, "__int128_t">, integer<__uint128_t, "__uint128_t">,
#endif
	integer<bool, "bool">, integer<char, "char">,
	integer<signed char, "signed char">, integer<unsigned char, "unsigned char">,
	integer<wchar_t, "wchar_t">, integer<char8_t, "char8_t">,
	integer<char16_t, "char16_t">, integer<char32_t, "char32_t">,
	integer<short, "short">, integer<unsigned short, "unsigned short">,
	integer<int, "int">, integer<unsigned int, "unsigned int">,
	integer<long, "long">, integer<unsigned long, "unsigned long">,
	integer<long long, "long long">, integer<unsigned long long, "unsigned long long">>;

template <typename... Kept>
consteval auto select_types(types<Kept...> kept, types<>)
{
	return kept;
}

template <typename... Kept, typename Next, typename... Remaining>
consteval auto select_types(types<Kept...> kept, types<Next, Remaining...>)
{
	using T = typename Next::type;
	if constexpr ((!std::is_same_v<T, typename Kept::type> && ...) &&
				  (Next::software || details::native_interchange_operand<T>))
	{
		return select_types(types<Kept..., Next>{}, types<Remaining...>{});
	}
	else
	{
		return select_types(kept, types<Remaining...>{});
	}
}

using supported_types = decltype(select_types(types<>{}, candidate_types{}));

template <typename T>
T from_integer_words(words raw)
{
	if constexpr (std::is_same_v<T, decimal128_words>)
	{
		return {raw.low, raw.high};
	}
#if defined(__SIZEOF_INT128__)
	else if constexpr (sizeof(T) == 16)
	{
		return static_cast<T>((static_cast<__uint128_t>(raw.high) << 64) | raw.low);
	}
#endif
	else
	{
		return static_cast<T>(raw.low);
	}
}

template <typename T>
words to_integer_words(T raw)
{
	if constexpr (std::is_same_v<T, decimal128_words>)
	{
		return {raw.low, raw.high};
	}
#if defined(__SIZEOF_INT128__)
	else if constexpr (sizeof(T) == 16)
	{
		return {static_cast<std::uint64_t>(raw),
				static_cast<std::uint64_t>(static_cast<__uint128_t>(raw) >> 64)};
	}
#endif
	else
	{
		// Taking the unsigned value of the same width retains two's complement.
		constexpr auto count{sizeof(T) * CHAR_BIT};
		auto low{static_cast<std::uint64_t>(raw)};
		if constexpr (count < 64)
		{
			low &= (UINT64_C(1) << count) - 1u;
		}
		return {low, 0};
	}
}

template <typename T>
void set_object(T &out, words raw, std::size_t size = sizeof(T))
{
	std::array<unsigned char, sizeof(T)> bytes{};
	for (std::size_t i{}; i != size; ++i)
	{
		auto const word{i < 8 ? raw.low : raw.high};
		auto const at{std::endian::native == std::endian::little ? i : size - i - 1u};
		bytes[at] = static_cast<unsigned char>(word >> (i % 8u * 8u));
	}
	std::memcpy(&out, bytes.data(), sizeof(T));
}

template <typename T>
words get_object(T const &value, std::size_t size = sizeof(T))
{
	std::array<unsigned char, sizeof(T)> bytes;
	std::memcpy(bytes.data(), &value, size);
	words out{};
	for (std::size_t i{}; i != size; ++i)
	{
		auto const at{std::endian::native == std::endian::little ? i : size - i - 1u};
		(i < 8u ? out.low : out.high) |= static_cast<std::uint64_t>(bytes[at]) << (i % 8u * 8u);
	}
	return out;
}

template <typename Entry>
void load(typename Entry::type &value, words raw)
{
	using T = typename Entry::type;
	if constexpr (Entry::software)
	{
		value = T::from_bits(from_integer_words<decltype(value.to_bits())>(raw));
	}
	else if constexpr (Entry::kind == 'M')
	{
		std::array<std::uint64_t, 2> components{raw.high, raw.low};
		std::memcpy(&value, components.data(), sizeof(value));
	}
	else if constexpr (Entry::kind == 'X')
	{
		set_object(value, raw, 10u);
	}
	else if constexpr (Entry::kind == 'Q')
	{
		value = raw.low != 0u;
	}
	else
	{
		set_object(value, raw);
	}
}

template <typename Entry>
words save(typename Entry::type const &value)
{
	if constexpr (Entry::software)
	{
		return to_integer_words(value.to_bits());
	}
	else if constexpr (Entry::kind == 'M')
	{
		std::array<std::uint64_t, 2> components;
		std::memcpy(components.data(), &value, sizeof(value));
		return {components[1], components[0]};
	}
	else if constexpr (Entry::kind == 'X')
	{
		return get_object(value, 10u);
	}
	else
	{
		return get_object(value);
	}
}

using cast_function = words (*)(words);

template <typename Src, typename Dst>
constexpr bool can_cast = requires(typename Src::type const &value) {
	static_cast<typename Dst::type>(value);
};

template <typename E>
inline constexpr bool decimal_type{E::kind == 'D' || E::kind == 'P'};

template <typename Src, typename Dst>
constexpr bool library_pair{Src::software || Dst::software};

#if !defined(FAST_IO_CAST_MATRIX_LIBRARY_ONLY)
template <typename E>
inline constexpr bool native_bfloat_type{!E::software && E::kind == 'B' && E::m == 7 && E::e == 8};

template <typename E>
inline constexpr bool native_wide_integer{(E::kind == 'I' || E::kind == 'U') && E::m == 128};

// The standalone GNU probes can override this default with a link test of
// each direction. On x86 BID, GCC can widen BF16 through float for both
// decimal64 and decimal128 using the existing runtime symbols.
#if !defined(FAST_IO_CAST_MATRIX_NATIVE_BFLOAT_DECIMAL_MASK)
#if (defined(__x86_64__) || defined(__i386__)) && defined(__DECIMAL_BID_FORMAT__) && __DECIMAL_BID_FORMAT__
inline constexpr unsigned native_bfloat_decimal_mask{0x30u};
#else
inline constexpr unsigned native_bfloat_decimal_mask{};
#endif
#else
inline constexpr unsigned native_bfloat_decimal_mask{FAST_IO_CAST_MATRIX_NATIVE_BFLOAT_DECIMAL_MASK};
#endif

template <typename Src, typename Dst>
consteval bool native_decimal_linkable()
{
	if constexpr (decimal_type<Src> && native_bfloat_type<Dst>)
	{
		constexpr unsigned index{Src::e == 32u ? 0u : Src::e == 64u ? 1u : 2u};
		return (native_bfloat_decimal_mask >> index) & 1u;
	}
	else if constexpr (native_bfloat_type<Src> && decimal_type<Dst>)
	{
		constexpr unsigned index{Dst::e == 32u ? 3u : Dst::e == 64u ? 4u : 5u};
		return (native_bfloat_decimal_mask >> index) & 1u;
	}
	else
	{
		return native_decimal_encoding != 'P' ||
			   (!(decimal_type<Src> && native_wide_integer<Dst>) &&
				!(native_wide_integer<Src> && decimal_type<Dst>));
	}
}

template <typename Src, typename Dst>
constexpr bool native_runtime_conflict{
	long_double_entry::kind == 'M' && (Src::kind == 'I' || Src::kind == 'U') &&
	Src::m == 128 && Dst::kind == 'B' && (Dst::m == 23 || Dst::m == 52)};

// The provisioned GNU runtimes lack some intrinsic conversions. The
// POWER IBM ABI also cannot link the IEEE-tagged int128-to-binary32/64 helpers.
template <typename Src, typename Dst>
constexpr bool linkable_pair{
	can_cast<Src, Dst> &&
	(library_pair<Src, Dst> || (native_decimal_linkable<Src, Dst>() && !native_runtime_conflict<Src, Dst>))};
#else
template <typename Src, typename Dst>
constexpr bool linkable_pair{can_cast<Src, Dst> && library_pair<Src, Dst>};
#endif

// GCC's intrinsic decimal-to-bool conversion diagnoses its synthesized
// comparison with integer zero under -Wconversion.
#if defined(__GNUC__) && !defined(__clang__)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wfloat-conversion"
#endif
template <typename Src, typename Dst>
[[nodiscard]] words convert(words raw)
{
	typename Src::type input;
	load<Src>(input, raw);
	auto const output = [&] {
		if constexpr (!Src::software && decimal_type<Src> && Dst::kind == 'Q')
		{
			return static_cast<bool>(input);
		}
		else
		{
			return static_cast<typename Dst::type>(std::as_const(input));
		}
	}();
	return save<Dst>(output);
}
#if defined(__GNUC__) && !defined(__clang__)
#pragma GCC diagnostic pop
#endif

template <typename Src, typename Dst>
consteval cast_function function()
{
	if constexpr (linkable_pair<Src, Dst>)
	{
		return convert<Src, Dst>;
	}
	return nullptr;
}

template <typename Src, typename... Dst>
consteval auto make_row(types<Dst...>)
{
	return std::array<cast_function, sizeof...(Dst)>{function<Src, Dst>()...};
}

template <typename... Entries>
consteval auto make_dispatch(types<Entries...> list)
{
	return std::array{make_row<Entries>(list)...};
}

constexpr auto dispatch{make_dispatch(supported_types{})};

template <typename Src, typename... Dst>
consteval auto syntax_row(types<Dst...>)
{
	return std::array{can_cast<Src, Dst>...};
}

template <typename... Entries>
consteval auto make_syntax(types<Entries...> list)
{
	return std::array{syntax_row<Entries>(list)...};
}

constexpr auto syntax{make_syntax(supported_types{})};

template <typename... Entries>
void inventory(types<Entries...>)
{
	unsigned index{};
	((std::printf("T %u %c %u %u %u %s\n", index++, Entries::kind, Entries::m,
				  Entries::e, static_cast<unsigned>(Entries::software), Entries::name.text)), ...);
	for (std::size_t source{}; source != dispatch.size(); ++source)
	{
		for (std::size_t destination{}; destination != dispatch.size(); ++destination)
		{
			std::printf("C %zu %zu %u %u\n", source, destination,
						static_cast<unsigned>(syntax[source][destination]),
						static_cast<unsigned>(dispatch[source][destination] != nullptr));
		}
	}
}
} // namespace cast_matrix
