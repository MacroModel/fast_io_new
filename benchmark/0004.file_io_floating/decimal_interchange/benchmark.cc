#include <fast_io.h>
#include <fast_io_decimal.h>
#include <boost/decimal/charconv.hpp>
#include <boost/decimal/bid_conversion.hpp>
#include <algorithm>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <immintrin.h>
#include <random>
#include <string_view>

namespace bd = boost::decimal;
using namespace fast_io;
using float_precision = manipulators::floating_precision;
using word = fast_io::decimal128_words;
constexpr unsigned n = 1024;

struct dfp_word
{
	std::uint64_t low, high;
};
template <unsigned W>
struct traits;
#define DECLARE(width)                                                                \
	extern "C"                                                                        \
	{                                                                                 \
		dfp_word libdfp_parse##width(char const *, char **);                          \
		int libdfp_print##width(char *, std::size_t, char const *, dfp_word);         \
	}                                                                                 \
	template <>                                                                       \
	struct traits<width>                                                              \
	{                                                                                 \
		using boost_type = bd::decimal##width##_t;                                    \
		static constexpr unsigned precision = width == 32u ? 7u : width == 64u ? 16u  \
																			   : 34u; \
		static constexpr auto parse = libdfp_parse##width;                            \
		static constexpr auto print = libdfp_print##width;                            \
	};
DECLARE(32)
DECLARE(64)
DECLARE(128)
#undef DECLARE

template <unsigned W, decimal_encoding code>
using decimal = basic_decimal_interchange<W, code>;

template <unsigned W>
auto boost_value(dfp_word w)
{
	if constexpr (W == 32u)
	{
		return bd::from_bid_d32(static_cast<std::uint32_t>(w.low));
	}
	if constexpr (W == 64u)
	{
		return bd::from_bid_d64(w.low);
	}
	if constexpr (W == 128u)
	{
		return bd::from_bid_d128(boost::int128::uint128_t{w.high, w.low});
	}
}

template <unsigned W>
word boost_bits(typename traits<W>::boost_type x)
{
	if constexpr (W == 32u)
	{
		return {bd::to_bid_d32(x), 0u};
	}
	if constexpr (W == 64u)
	{
		return {bd::to_bid_d64(x), 0u};
	}
	if constexpr (W == 128u)
	{
		auto w = bd::to_bid_d128(x);
		return {w.low, w.high};
	}
}

template <unsigned W>
struct sample
{
	char text[64]{};
	unsigned size{};
	dfp_word dfp{};
	decimal<W, decimal_encoding::bid> bid{};
	decimal<W, decimal_encoding::dpd> dpd{};
	typename traits<W>::boost_type boost{};
};

template <unsigned W, bool scientific>
auto samples()
{
	std::array<sample<W>, n> data{};
	std::mt19937_64 rng{15141312};
	for (auto &item : data)
	{
		char *p = item.text;
		if ((rng() % 2) != 0u)
		{
			*p++ = '-';
		}
		if constexpr (scientific)
		{
			*p++ = static_cast<char>('1' + rng() % 9u);
			*p++ = '.';
			for (unsigned i{1}; i != traits<W>::precision; ++i)
			{
				*p++ = static_cast<char>('1' + rng() % 9u);
			}
			std::snprintf(p, static_cast<std::size_t>(item.text + sizeof item.text - p), "e%+03d", static_cast<int>(rng() % 171u) - 85);
		}
		else
		{
			unsigned const units = static_cast<unsigned>(rng() % 10000u) + 1u;
			unsigned const cents = static_cast<unsigned>(rng() % 90u) + 10u;
			std::snprintf(p, static_cast<std::size_t>(item.text + sizeof item.text - p), "%u.%u", units, cents);
		}
		item.size = static_cast<unsigned>(std::strlen(item.text));
		char *end{};
		item.dfp = traits<W>::parse(item.text, &end);
		if (end != item.text + item.size)
		{
			std::abort();
		}
		item.bid = details::decimal_from_bits<decltype(item.bid)>({item.dfp.low, item.dfp.high});
		item.boost = boost_value<W>(item.dfp);
		auto const r = parse_by_scan(item.text, item.text + item.size, item.dpd);
		if (r.code != parse_code::ok || r.iter != item.text + item.size)
		{
			std::abort();
		}
	}
	return data;
}

enum class library
{
	bid,
	dpd,
	boost,
	libdfp,
	native
};

template <unsigned W>
struct native_type;
template <>
struct native_type<32>
{
	using type = fast_io::decimal32;
};
template <>
struct native_type<64>
{
	using type = fast_io::decimal64;
};
template <>
struct native_type<128>
{
	using type = fast_io::decimal128;
};

template <unsigned W, bool scientific, library lib>
[[gnu::noinline]] unsigned print_one(char *out, sample<W> const &item)
{
	constexpr unsigned fractional = scientific ? traits<W>::precision - 1u : 2u;
	constexpr auto policy = float_precision::fractional_preserve_trailing_zero;
	if constexpr (lib == library::boost)
	{
		constexpr auto format = scientific ? bd::chars_format::scientific : bd::chars_format::fixed;
		auto result = bd::to_chars(out, out + 64u, item.boost, format, fractional);
		if (result.ec != std::errc{})
		{
			std::abort();
		}
		return static_cast<unsigned>(result.ptr - out);
	}
	else if constexpr (lib == library::libdfp)
	{
		constexpr auto format = !scientific ? "%.2f" : W == 32u ? "%.6e"
												   : W == 64u   ? "%.15e"
																: "%.33e";
		auto size = traits<W>::print(out, 64, format, item.dfp);
		if (size < 0 || 64 <= size)
		{
			std::abort();
		}
		return static_cast<unsigned>(size);
	}
	else
	{
		auto const value = [&] {
			if constexpr (lib == library::bid)
			{
				return item.bid;
			}
			else if constexpr (lib == library::dpd)
			{
				return item.dpd;
			}
			else
			{
				return details::decimal_from_bits<typename native_type<W>::type>({item.dfp.low, item.dfp.high});
			}
		}();
		obuffer_view sink{out, out + 64u};
		if constexpr (scientific)
		{
			io::print(sink, mnp::scientific<policy>(value, fractional));
		}
		else
		{
			io::print(sink, mnp::fixed<policy>(value, fractional));
		}
		return static_cast<unsigned>(sink.size());
	}
}

template <unsigned W, library lib>
[[gnu::noinline]] word scan_one(char const *first, char const *last)
{
	if constexpr (lib == library::boost)
	{
		typename traits<W>::boost_type value{};
		auto result = bd::from_chars(first, last, value);
		if (result.ec != std::errc{} || result.ptr != last)
		{
			std::abort();
		}
		return boost_bits<W>(value);
	}
	else if constexpr (lib == library::libdfp)
	{
		char *end;
		auto got = traits<W>::parse(first, &end);
		if (end != last)
		{
			std::abort();
		}
		return {got.low, got.high};
	}
	else
	{
		using T = std::conditional_t<lib == library::native,
									 typename native_type<W>::type, decimal<W, lib == library::bid ? decimal_encoding::bid : decimal_encoding::dpd>>;
		T value{};
		auto result = parse_by_scan(first, last, value);
		if (result.iter != last || result.code != parse_code::ok)
		{
			std::abort();
		}
		return details::decimal_bits(value);
	}
}
std::string_view lib_name(library lib)
{
	switch (lib)
	{
	case library::bid:
		return "bid";
	case library::dpd:
		return "dpd";
	case library::boost:
		return "boost";
	case library::libdfp:
		return "libdfp";
	default:
		return "native";
	}
}
std::uint64_t tick()
{
	_mm_lfence();
	auto t = __rdtsc();
	_mm_lfence();
	return t;
}

template <unsigned W, bool scientific, bool print, library lib>
void measure(std::array<sample<W>, n> const &data, unsigned rounds)
{
	std::uint64_t result{};
	char out[64];
	if constexpr (print)
	{
		for (auto const &item : data)
		{
			auto size = print_one<W, scientific, lib>(out, item);
			if (std::string_view(out, size) != std::string_view(item.text, item.size))
			{
				auto expected_size = print_one<W, scientific, library::libdfp>(out + 0, item);
				if (expected_size == 0)
				{
					std::abort();
				}
				std::fprintf(stderr, "nonidentical print %u %.*s '%.*s'\n", W,
							 static_cast<int>(lib_name(lib).size()), lib_name(lib).data(),
							 static_cast<int>(item.size), item.text);
				std::abort();
			}
		}
	}
	else
	{
		for (auto const &item : data)
		{
			auto value = scan_one<W, lib>(item.text, item.text + item.size);
			auto expected = details::decimal_bits(item.bid);
			if constexpr (lib == library::dpd)
			{
				expected = details::decimal_bits(item.dpd);
			}
			if (value.low != expected.low || value.high != expected.high)
			{
				// Boost may normalize a cohort on ingestion. Match the number and
				// probe the discrepancy once before timing rather than touching
				// this comparison in the measured loop.
				if constexpr (lib != library::boost)
				{
					std::abort();
				}
				char normalized[64];
				auto const size = traits<W>::print(normalized, sizeof normalized,
												   !scientific ? "%.2f" : W == 32u ? "%.6e"
																	  : W == 64u   ? "%.15e"
																				   : "%.33e",
												   {value.low, value.high});
				if (size < 0 || std::string_view(normalized, static_cast<unsigned>(size)) != item.text)
				{
					std::abort();
				}
			}
		}
	}
	std::array<double, 5> trials{};
	for (auto &trial : trials)
	{
		auto start = tick();
		for (unsigned j{}; j != rounds; ++j)
		{
			for (auto const &item : data)
			{
				if constexpr (print)
				{
					auto size = print_one<W, scientific, lib>(out, item);
					result += static_cast<unsigned char>(out[1]) + static_cast<unsigned char>(out[size - 1u]);
				}
				else
				{
					auto val = scan_one<W, lib>(item.text, item.text + item.size);
					result += val.low + val.high;
				}
			}
		}
		auto elapsed = tick() - start;
		trial = static_cast<double>(elapsed) / (n * static_cast<double>(rounds));
	}
	std::ranges::sort(trials);
	std::printf("%u,%s,%s,%.*s,%.2f,%.2f,%llu\n", W, scientific ? "scientific" : "fixed", print ? "print" : "scan",
				static_cast<int>(lib_name(lib).size()), lib_name(lib).data(), trials[0], trials[2],
				static_cast<unsigned long long>(result));
}
template <unsigned W, bool scientific>
void run(std::string_view operation, std::string_view library_name, unsigned rounds)
{
	auto data = samples<W, scientific>();
	auto bench = [&]<library lib> {
		if (!library_name.empty() && library_name != lib_name(lib))
		{
			return;
		}
		if (operation.empty() || operation == "print")
		{
			measure<W, scientific, true, lib>(data, rounds);
		}
		if (operation.empty() || operation == "scan")
		{
			measure<W, scientific, false, lib>(data, rounds);
		}
	};
	bench.template operator()<library::bid>();
	bench.template operator()<library::dpd>();
#ifdef FAST_IO_HAS_NATIVE_DECIMAL_FLOAT
	bench.template operator()<library::native>();
#endif
	bench.template operator()<library::boost>();
	bench.template operator()<library::libdfp>();
}

int main(int argc, char **argv)
{
	unsigned const width = argc > 1 ? static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10)) : 0;
	std::string_view const notation = argc > 2 ? argv[2] : "";
	std::string_view const operation = argc > 3 ? argv[3] : "";
	std::string_view const library_name = argc > 4 ? argv[4] : "";
	unsigned const rounds = argc > 5 ? static_cast<unsigned>(std::strtoul(argv[5], nullptr, 10)) : 256;
	std::puts("width,notation,operation,implementation,minimum_tsc_ticks,median_tsc_ticks,checksum");
	auto execute = [&]<unsigned W> {
		if (width != 0 && width != W)
		{
			return;
		}
		if (notation.empty() || notation == "fixed")
		{
			run<W, false>(operation, library_name, rounds);
		}
		if (notation.empty() || notation == "scientific")
		{
			run<W, true>(operation, library_name, rounds);
		}
	};
	execute.template operator()<32>();
	execute.template operator()<64>();
	execute.template operator()<128>();
}
