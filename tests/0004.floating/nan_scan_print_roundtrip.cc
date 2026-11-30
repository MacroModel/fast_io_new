/** @file @brief Verifies that scanning and formatting preserve the kind of a NaN without raising FE_INVALID. */
#define FAST_IO_ENABLE_FLOATING_POINT_ENVIRONMENT
#include <fast_io_freestanding.h>
#include <fast_io_unit/binary.h>
#include <fast_io_unit/fp8.h>

#include <array>
#include <bit>
#include <cstdio>
#include <string_view>

namespace
{
namespace fio = ::fast_io;
namespace mnp = fio::mnp;

/** @brief Parse directly into an existing object so the test never copies a signaling NaN by value. */
template <mnp::scalar_flags flags, typename T>
bool scan_into(T &destination, ::std::string_view text)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	fio::ibuffer_view source{text};
	fio::operations::scan_explicit(source, mnp::scalar_manip_t<flags, T &>{destination});
	return source.curr_ptr == source.end_ptr;
}

/** @brief Compare the expected spelling and report whether this operation raised an invalid floating exception. */
bool verify(char const *operation, ::std::string_view actual, ::std::string_view expected)
{
	int invalid{};
#if defined(FAST_IO_HAS_FLOATING_POINT_ENVIRONMENT) && defined(FE_INVALID)
	invalid = ::std::fetestexcept(FE_INVALID);
#endif
	if (actual == expected && invalid == 0)
	{
		return true;
	}
	::std::fprintf(stderr, "%s expected %.*s, got %.*s, FE_INVALID=%d\n", operation,
		static_cast<int>(expected.size()), expected.data(), static_cast<int>(actual.size()), actual.data(), invalid);
	return false;
}

/** @brief Exercise reserve and precise reserve CPOs as well as public print normalization. */
template <typename Field>
bool check_output(Field const &field, ::std::string_view expected)
{
	constexpr auto tag{fio::io_reserve_type<char, Field>};
	if constexpr (requires { print_reserve_size(tag, field); })
	{
		if (print_reserve_size(tag, field) < expected.size())
		{
			::std::fputs("reserve bound is shorter than the expected spelling\n", stderr);
			return false;
		}
	}
	char buffer[64]{};
	auto const end{print_reserve_define(tag, buffer, field)};
	if (!verify("reserve", {buffer, end}, expected))
	{
		return false;
	}
	if constexpr (fio::precise_reserve_printable<char, Field>)
	{
		auto const size{print_reserve_precise_size(tag, field)};
		if (size != expected.size())
		{
			::std::fprintf(stderr, "precise reserve size %zu, expected %zu for %.*s\n", size, expected.size(),
				static_cast<int>(expected.size()), expected.data());
			return false;
		}
		char precise[64]{};
		auto const precise_end{print_reserve_precise_define(tag, precise, size, field)};
		if (!verify("precise reserve", {precise, precise_end}, expected))
		{
			return false;
		}
	}

	char output[64]{};
	fio::obuffer_view stream{output, output + sizeof(output)};
	fio::operations::print_freestanding<false>(stream, field);
	return verify("print", {output, stream.curr_ptr}, expected);
}

/** @brief Validate one spelling and the bits obtained by scanning that spelling a second time. */
template <typename T, mnp::floating_format format>
bool roundtrip(::std::string_view input, ::std::string_view expected)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	constexpr mnp::scalar_flags flags{.floating = format, .nan_show_type = true,
		.nan_payload_scan = mnp::floating_nan_payload_scan::preserve, .precision = mnp::floating_precision::significant};
#if defined(FAST_IO_HAS_FLOATING_POINT_ENVIRONMENT) && defined(FE_INVALID)
	::std::feclearexcept(FE_INVALID);
#endif
	mnp::scalar_manip_t<flags, T> field{};
	T rescanned{};
	if (!scan_into<flags>(field.reference, input) || !check_output(field, expected) ||
		!scan_into<flags>(rescanned, expected))
	{
		return false;
	}
	using bytes = ::std::array<unsigned char, sizeof(T)>;
	if (::std::bit_cast<bytes>(field.reference) != ::std::bit_cast<bytes>(rescanned))
	{
		::std::fprintf(stderr, "rescan of %.*s changed the stored representation\n",
			static_cast<int>(expected.size()), expected.data());
		return false;
	}

	mnp::scalar_manip_precision_t<flags, T> precision{{}, 5u};
	if (!scan_into<flags>(precision.reference, input) || !check_output(precision, expected))
	{
		return false;
	}
	if constexpr (format != mnp::floating_format::hexfloat)
	{
		mnp::floating_scalar_precision_range_manip_t<flags, T> range{{}, 2u, 6u};
		mnp::exact_decimal_manip_t<flags, T> exact{};
		return scan_into<flags>(range.reference, input) && check_output(range, expected) &&
			scan_into<flags>(exact.reference, input) && check_output(exact, expected);
	}
	return true;
}

/** @brief Exercise the quiet and signaling spellings supported by this representation. */
template <typename T, mnp::floating_format format>
bool check()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	if (!roundtrip<T, format>("NaN", "nan") || !roundtrip<T, format>("-NaN(ind)", "-nan(ind)"))
	{
		return false;
	}
	if constexpr (!::std::same_as<T, fio::float8_e4m3fn>)
	{
		return roundtrip<T, format>("NaN(sNaN)", "nan(snan)") && roundtrip<T, format>("-NaN(sNaN)", "-nan(snan)") &&
			roundtrip<T, format>("Inf", "inf") && roundtrip<T, format>("-Infinity", "-inf");
	}
	return true;
}

/** @brief Check the shared nonfinite grammar in decimal and hexadecimal fields. */
template <typename T>
bool check_formats(char const *type)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	if (!check<T, mnp::floating_format::decimal>())
	{
		::std::fprintf(stderr, "%s decimal failed\n", type);
		return false;
	}
	if (!check<T, mnp::floating_format::hexfloat>())
	{
		::std::fprintf(stderr, "%s hexadecimal failed\n", type);
		return false;
	}
	return true;
}

/** @brief Preserve native volatile reads through default and hexadecimal output. */
bool check_volatile_sources()
{
	volatile float single{1.25f};
	volatile double wide{-0.5};
	char output[64]{};
	fio::obuffer_view stream{output, output + sizeof(output)};
	fio::operations::print_freestanding<false>(stream, single, " ", wide);
	if (!verify("volatile decimal", {output, stream.curr_ptr}, "1.25 -0.5"))
	{
		return false;
	}
	stream.curr_ptr = output;
	fio::operations::print_freestanding<false>(stream, mnp::hexfloat(single), " ", mnp::hexfloat(wide));
	return verify("volatile hexadecimal", {output, stream.curr_ptr}, "1.4p+0 -1p-1");
}
} // namespace

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		return !(check_volatile_sources() && check_formats<float>("float") && check_formats<double>("double") &&
			check_formats<fio::software_float32>("software binary32") &&
			check_formats<fio::software_float64>("software binary64") &&
			check_formats<fio::float8_e4m3fn>("E4M3FN") && check_formats<fio::float8_e5m2>("E5M2"));
#if defined(__HERBCEPTIONS__)
	}
	catch throws (::std::error)
	{
		return 1;
	}
#endif
}
