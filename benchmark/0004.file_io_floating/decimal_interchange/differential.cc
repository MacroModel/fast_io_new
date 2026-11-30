#include <fast_io.h>
#include <fast_io_decimal.h>

#include <array>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <random>
#include <string_view>
#define DECNUMDIGITS 96
#include <decNumber.h>

#if defined(__HERBCEPTIONS__)
#define TEST_THROWS throws
#else
#define TEST_THROWS
#endif

using namespace fast_io;
using fast_rounding = manipulators::floating_rounding;

template <unsigned width>
struct alignas(width == 128 ? 16 : width / 8) oracle_wire
{
	std::array<unsigned char, width / 8> bytes{};
};
struct words
{
	std::uint64_t low, high;
};

template <unsigned width>
struct oracle;
#define DECLARE(width)                                                                                    \
	extern "C"                                                                                            \
	{                                                                                                     \
		oracle_wire<width> *decimal##width##FromString(oracle_wire<width> *, char const *, decContext *); \
		oracle_wire<width> *__dpd##width##FromString(oracle_wire<width> *, char const *, decContext *);   \
		char *decimal##width##ToString(oracle_wire<width> const *, char *);                               \
		char *__dpd##width##ToString(oracle_wire<width> const *, char *);                                 \
		words libdfp_parse##width(char const *, char **);                                                 \
	}                                                                                                     \
	template <>                                                                                           \
	struct oracle<width>                                                                                  \
	{                                                                                                     \
		static constexpr auto bid_parse = decimal##width##FromString;                                     \
		static constexpr auto dpd_parse = __dpd##width##FromString;                                       \
		static constexpr auto bid_print = decimal##width##ToString;                                       \
		static constexpr auto dpd_print = __dpd##width##ToString;                                         \
		static constexpr auto libdfp_parse = libdfp_parse##width;                                         \
	};
DECLARE(32)
DECLARE(64)
DECLARE(128)

template <unsigned width, decimal_encoding encoding>
using interchange = basic_decimal_interchange<width, encoding>;

template <unsigned width>
words unpack(oracle_wire<width> const &raw)
{
	words result{};
	std::memcpy(&result, raw.bytes.data(), width / 8u);
	return result;
}
bool equal(words a, words b)
{
	return a.low == b.low && a.high == b.high;
}

template <unsigned width, decimal_encoding encoding>
auto from_word(oracle_wire<width> const &raw)
{
	using T = interchange<width, encoding>;
	auto bits = unpack(raw);
	return details::decimal_from_bits<T>({bits.low, bits.high});
}
template <typename T>
words to_word(T value)
{
	auto result = details::decimal_bits(value);
	return {result.low, result.high};
}

template <typename T>
std::string_view fast_cohort(T value, char (&text)[96]) TEST_THROWS
{
	obuffer_view sink{text, text + sizeof text};
	io::print(sink, mnp::hexfloat(value));
	return {text, sink.size()};
}
template <unsigned width>
auto canonicalize_bid(oracle_wire<width> const &raw)
{
	constexpr unsigned precision = width == 32u ? 7u : width == 64u ? 16u
																	: 34u;
	constexpr unsigned coefficient_bits = width == 32u ? 23u : width == 64u ? 53u
																			: 113u;
	using uint128 = __uint128_t;
	constexpr uint128 max_coefficient = [] {
		uint128 result = 1;
		for (unsigned i{}; i != precision; ++i)
		{
			result *= 10u;
		}
		return result - 1u;
	}();
	uint128 bits{};
	std::memcpy(&bits, raw.bytes.data(), width / 8u);
	bool const steered = ((bits >> (width - 3u)) & 3u) == 3u;
	unsigned const stored = coefficient_bits - (steered ? 2u : 0u);
	uint128 const coefficient =
		(bits & ((uint128{1u} << stored) - 1u)) | (steered ? uint128{1u} << coefficient_bits : 0u);
	if (coefficient <= max_coefficient)
	{
		return raw;
	}
	uint128 const sign = bits & (uint128{1u} << (width - 1u));
	uint128 const quantum = (bits >> stored) & ((uint128{1u} << (width - 1u - coefficient_bits)) - 1u);
	auto const replacement = sign | (quantum << coefficient_bits);
	oracle_wire<width> result{};
	std::memcpy(result.bytes.data(), &replacement, width / 8u);
	return result;
}
template <unsigned width, decimal_encoding encoding>
void check_print(oracle_wire<width> const &raw, unsigned long &counter) TEST_THROWS
{
	if (30u <= ((raw.bytes.back() >> 2u) & 31u))
	{
		return;
	}
	char expected[96]{}, actual[96]{};
	if constexpr (encoding == decimal_encoding::bid)
	{
		auto const canonical = canonicalize_bid(raw);
		oracle<width>::bid_print(&canonical, expected);
	}
	else
	{
		oracle<width>::dpd_print(&raw, expected);
	}
	for (auto &c : expected)
	{
		if (c == 'E')
		{
			c = 'e';
		}
	}
	auto output = fast_cohort(from_word<width, encoding>(raw), actual);
	if (output != expected)
	{
		auto bits = unpack(raw);
		std::fprintf(stderr, "print %u %d %016llx %016llx got '%s' want '%s'\n",
					 width, static_cast<int>(encoding), static_cast<unsigned long long>(bits.high),
					 static_cast<unsigned long long>(bits.low), actual, expected);
		std::abort();
	}
	++counter;
}
template <unsigned width, decimal_encoding encoding, fast_rounding mode>
void check_scan(char const *token, oracle_wire<width> const &raw, bool range_error, std::mt19937_64 &rng) TEST_THROWS
{
	using T = interchange<width, encoding>;
	T value = details::decimal_from_bits<T>({12345, 0});
	auto const old = to_word(value);
	auto get = mnp::rounding_get<mode>(value);
	auto end = token + std::strlen(token);
	auto out = parse_by_scan(token, end, get);
	if (out.iter != end || out.code != (range_error ? parse_code::overflow : parse_code::ok) ||
		!equal(to_word(value), range_error ? old : unpack(raw)))
	{
		char spelling[96]{}, expected[96]{};
		fast_cohort(value, spelling);
		if constexpr (encoding == decimal_encoding::bid)
		{
			oracle<width>::bid_print(&raw, expected);
		}
		else
		{
			oracle<width>::dpd_print(&raw, expected);
		}
		std::fprintf(stderr, "scan %u %d mode=%d input='%s' got '%s' code=%d want '%s' range=%d\n",
					 width, static_cast<int>(encoding), static_cast<int>(mode), token, spelling,
					 static_cast<int>(out.code), expected, range_error);
		std::abort();
	}
	auto split = token + rng() % (static_cast<unsigned>(end - token) + 1u);
	auto const tag = io_reserve_type<char, decltype(get)>;
	using state_type = typename decltype(scan_context_type(tag))::type;
	state_type state{};
	value = details::decimal_from_bits<T>({12345, 0});
	auto a = scan_context_define(tag, state, token, split, get);
	auto b = scan_context_define(tag, state, split, end, get);
	if (a.code != parse_code::partial || a.iter != split || b.code != parse_code::partial || b.iter != end ||
		scan_context_eof_define(tag, state, get) != out.code ||
		!equal(to_word(value), range_error ? old : unpack(raw)))
	{
		std::fprintf(stderr, "split scan %u %d mode=%d input='%s' at %td\n", width,
					 static_cast<int>(encoding), static_cast<int>(mode), token, split - token);
		std::abort();
	}
}

template <unsigned width, fast_rounding mode, enum ::rounding decmode>
void check_token(char const *token, std::mt19937_64 &rng, unsigned long &libdfp_count, unsigned long &libdfp_delta) TEST_THROWS
{
	decContext context{};
	decContextDefault(&context, width);
	context.round = decmode;
	oracle_wire<width> bid{}, dpd{};
	oracle<width>::bid_parse(&bid, token, &context);
	bool range_error = ((bid.bytes.back() & 0x7cu) == 0x78u) ||
					   ((context.status & DEC_Underflow) != 0u &&
						(width == 32u ? (unpack(bid).low & 0x7fffffu) == 0 : width == 64u ? (unpack(bid).low & 0x1fffffffffffffull) == 0
																						  : (unpack(bid).low == 0 && (unpack(bid).high & 0x1ffffffffffffull) == 0)));
	auto status = context.status;
	context.status = 0;
	oracle<width>::dpd_parse(&dpd, token, &context);
	if (status != context.status || (status & DEC_Conversion_syntax))
	{
		std::abort();
	}
	check_scan<width, decimal_encoding::bid, mode>(token, bid, range_error, rng);
	check_scan<width, decimal_encoding::dpd, mode>(token, dpd, range_error, rng);
	if constexpr (mode == fast_io::manipulators::floating_rounding::nearest_to_even)
	{
		if ((status & (DEC_Overflow | DEC_Underflow | DEC_Subnormal | DEC_Clamped)) == 0u)
		{
			char *end{};
			auto got = oracle<width>::libdfp_parse(token, &end);
			if (end != token + std::strlen(token) || !equal(unpack(bid), got))
			{
				if (libdfp_delta == 0u)
				{
					std::fprintf(stderr, "first libdfp %u cohort/rounding mismatch on %s (decNumber status %x)\n", width, token, status);
				}
				++libdfp_delta;
			}
			++libdfp_count;
		}
	}
}

template <unsigned width>
void test(unsigned count) TEST_THROWS
{
	constexpr int p = width == 32u ? 7 : width == 64u ? 16
													  : 34;
	constexpr int emax = width == 32u ? 96 : width == 64u ? 384
														  : 6144;
	constexpr int emin = 1 - emax;
	std::mt19937_64 rng{9273131376ull + width};
	unsigned long libdfp_count{}, libdfp_delta{}, bid_count{}, dpd_count{};
	for (unsigned i{}; i != count; ++i)
	{
		oracle_wire<width> raw{};
		for (auto &byte : raw.bytes)
		{
			byte = static_cast<unsigned char>(rng());
		}
		check_print<width, decimal_encoding::bid>(raw, bid_count);
		check_print<width, decimal_encoding::dpd>(raw, dpd_count);
		char text[96]{};
		auto out = text;
		if (rng() % 2u)
		{
			*out++ = '-';
		}
		auto digits = static_cast<int>(rng() % (p + 22u)) + 1;
		auto point = static_cast<int>(rng() % static_cast<unsigned>(digits + 2));
		bool const midpoint = i % 16u == 0;
		for (int j{}; j != digits; ++j)
		{
			if (j == point)
			{
				*out++ = '.';
			}
			if (midpoint && p <= j)
			{
				*out++ = j == p ? '5' : '0';
			}
			else
			{
				*out++ = static_cast<char>('0' + rng() % 10u);
			}
		}
		if (point == digits)
		{
			*out++ = '.';
		}
		int exponent{};
		switch (i % 6u)
		{
		case 0:
			exponent = static_cast<int>(rng() % (2u * emax)) + emin;
			break;
		case 1:
			exponent = static_cast<int>(rng() % (6u * p)) + emin - 3 * p;
			break;
		case 2:
			exponent = static_cast<int>(rng() % (6u * p)) + emax - 3 * p;
			break;
		case 3:
			exponent = static_cast<int>(rng() % 300000u) - 150000;
			break;
		default:
			exponent = static_cast<int>(rng() % 41u) - 20;
			break;
		}
		std::snprintf(out, static_cast<std::size_t>(text + sizeof text - out), "e%d", exponent);
		check_token<width, fast_rounding::nearest_to_even, DEC_ROUND_HALF_EVEN>(text, rng, libdfp_count, libdfp_delta);
		switch (i % 6u)
		{
		case 0:
			check_token<width, fast_rounding::nearest_toward_zero, DEC_ROUND_HALF_DOWN>(text, rng, libdfp_count, libdfp_delta);
			break;
		case 1:
			check_token<width, fast_rounding::nearest_away_from_zero, DEC_ROUND_HALF_UP>(text, rng, libdfp_count, libdfp_delta);
			break;
		case 2:
			check_token<width, fast_rounding::toward_zero, DEC_ROUND_DOWN>(text, rng, libdfp_count, libdfp_delta);
			break;
		case 3:
			check_token<width, fast_rounding::away_from_zero, DEC_ROUND_UP>(text, rng, libdfp_count, libdfp_delta);
			break;
		case 4:
			check_token<width, fast_rounding::toward_plus_infinity, DEC_ROUND_CEILING>(text, rng, libdfp_count, libdfp_delta);
			break;
		case 5:
			check_token<width, fast_rounding::toward_minus_infinity, DEC_ROUND_FLOOR>(text, rng, libdfp_count, libdfp_delta);
			break;
		}
	}
	std::printf("decimal%u independent raw finite cohort print BID=%lu DPD=%lu, scan contiguous=%u split=%u, libdfp attempted=%lu differing=%lu\n",
				width, bid_count, dpd_count, count * 4u, count * 4u, libdfp_count, libdfp_delta);
}

int main(int argc, char **argv)
{
	auto count = argc > 1 ? static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10)) : 400000u;
	test<32>(count);
	test<64>(count);
	test<128>(count);
}
