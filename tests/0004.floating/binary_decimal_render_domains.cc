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

/** @brief Reports the raw source value of an incompatible result. */
[[noreturn]] void fail(char const *operation, ::std::uint64_t bits, ::std::string_view got,
	::std::string_view expected)
{
	::std::fprintf(stderr, "%s bits=%016llx got='%.*s' expected='%.*s'\n", operation,
		static_cast<unsigned long long>(bits), static_cast<int>(got.size()), got.data(),
		static_cast<int>(expected.size()), expected.data());
	::std::abort();
}

/** @brief Compares shortest reserve and exact emission in the compact normal exponent band. */
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#endif
void shortest32(::std::uint32_t bits)
{
	auto const value{::std::bit_cast<float>(bits)};
	char standard[64];
	auto const reference{::std::to_chars(standard, standard + sizeof(standard), value)};
	if (reference.ec != ::std::errc{})
		::std::abort();
	::std::string_view const expected(standard, reference.ptr);
	char text[64];
	auto const result{::fast_io::to_chars(text, text + sizeof(text), value)};
	if (result.ec != ::std::errc{} || ::std::string_view(text, result.ptr) != expected)
		fail("charconv shortest", bits, {text, result.ptr}, expected);
	auto const length{expected.size()};
	// Large capacity enables the direct reader. A sentinel after the logical
	// field detects scratch stores even when they are physically in bounds.
	for (auto &ch : text)
		ch = '\x7f';
	::fast_io::obuffer_view sink(text + 1u, text + sizeof(text));
	::fast_io::io::print(sink, value);
	if (sink.size() != length || ::std::string_view(text + 1u, sink.size()) != expected)
		fail("print shortest", bits, {text + 1u, sink.size()}, expected);
	for (::std::size_t n{length + 1u}; n < sizeof(text); ++n)
		if (text[n] != '\x7f')
			fail("print overstore", bits, {text + 1u, sink.size()}, expected);
	if (text[0] != '\x7f')
		::std::abort();
}

/** @brief Compares explicit decimal precision against an independent formatter. */
template <typename T>
#if __has_cpp_attribute(__gnu__::__noinline__)
[[__gnu__::__noinline__]]
#endif
void precision(T value, ::std::chars_format mode, int digits)
{
	char standard[512], text[512];
	auto const reference{::std::to_chars(standard, standard + sizeof(standard), value, mode, digits)};
	if (reference.ec != ::std::errc{})
		::std::abort();
	::std::string_view const expected(standard, reference.ptr);
	auto const actual{::fast_io::to_chars(text, text + sizeof(text), value,
		mode == ::std::chars_format::fixed ? ::fast_io::chars_format::fixed : ::fast_io::chars_format::scientific,
		digits)};
	if (actual.ec != ::std::errc{} || ::std::string_view(text, actual.ptr) != expected)
	{
		using raw = ::std::conditional_t<sizeof(T) == 4, ::std::uint32_t, ::std::uint64_t>;
		fail("charconv precision", ::std::bit_cast<raw>(value), {text, actual.ptr}, expected);
	}
}

} // namespace

/** @brief Runs bounded shortest and fixed-precision decimal output checks. */
int main(int argc, char **)
{
	::std::uint64_t seed{0x6e3a1af75969f137ULL};
	for (::std::uint32_t exponent{117u}; exponent != 144u; ++exponent)
	{
		auto const full{argc > 1 && (exponent == 118u || exponent == 126u || exponent == 142u)};
		auto const count{full ? (1u << 23u) : (1u << 17u)};
		for (::std::uint32_t index{}; index != count; ++index)
		{
			seed = seed * 6364136223846793005ULL + 1442695040888963407ULL;
			// An odd affine permutation covers the complete mantissa for a full run.
			auto const mantissa{(index * 10353397u + 7u) & 0x7fffffu};
			auto const sign{static_cast<::std::uint32_t>(seed >> 63u) << 31u};
			shortest32(sign | (exponent << 23u) | mantissa);
		}
		shortest32(exponent << 23u);
		shortest32(0x80000000u | (exponent << 23u));
	}
	if (argc > 1)
	{
		for (::std::uint32_t mantissa{1u}; mantissa != 0x800000u; ++mantissa)
		{
			shortest32((mantissa << 31u) | mantissa);
		}
	}
	for (::std::size_t n{}; n != (1u << 20u); ++n)
	{
		seed = seed * 6364136223846793005ULL + 1442695040888963407ULL;
		auto const binary32{static_cast<::std::uint32_t>(seed >> 32u)};
		auto const fields32{binary32 ^ ((n & 7u) == 0u ? binary32 & 0x7f800000u : 0u)};
		precision(::std::bit_cast<float>(fields32), ::std::chars_format::scientific, 24);
		auto const subnormal{(seed & 0x800fffffffffffffULL) | 1u};
		precision(::std::bit_cast<double>(subnormal), ::std::chars_format::scientific, 24);
		auto const exponent{static_cast<::std::uint64_t>(960u + (n & 127u)) << 52u};
		auto const fields64{exponent | (seed & 0x800fffffffffffffULL)};
		precision(::std::bit_cast<double>(fields64), ::std::chars_format::fixed, 2);
	}
	for (double const midpoint : {0.125, 0.375, -0.125, -0.375, 0.625, -0.625, 0.875, -0.875})
	{
		auto const bits{::std::bit_cast<::std::uint64_t>(midpoint)};
		for (::std::uint64_t index{bits - 1u}; index != bits + 2u; ++index)
			precision(::std::bit_cast<double>(index), ::std::chars_format::fixed, 2);
	}
	::std::puts("binary format domains passed");
}
