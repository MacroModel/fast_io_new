/** @file @brief Exercises public floating-point scan with every partition of short numeric tokens. */
#include <fast_io.h>
#include <fast_io_unit/binary.h>
#include <fast_io_unit/decimal.h>
#include <fast_io_unit/fp8.h>

#include "refill_numeric_corpus.h"

#include <algorithm>
#include <cstdint>
#include <random>
#include <span>
#include <vector>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <string_view>

namespace
{
using namespace fast_io;

struct short_reader
{
	using input_char_type = char;
	std::string_view text;
	std::span<std::size_t const> cuts;
	std::size_t position{}, partition{};
};

short_reader &input_stream_ref_define(short_reader &source) noexcept
{
	return source;
}

/** @brief Short-read according to absolute byte offsets, even when a partition spans several physical refills. */
char *read_some_underflow_define(short_reader &source, char *first, char *last) noexcept
{
	auto const stop{source.partition != source.cuts.size() ? source.cuts[source.partition] : source.text.size()};
	auto const count{std::min(stop - source.position, static_cast<std::size_t>(last - first))};
	std::copy_n(source.text.data() + source.position, count, first);
	source.position += count;
	if (source.position == stop && source.partition != source.cuts.size())
	{
		++source.partition;
	}
	return first + count;
}

/** @brief Use a separate random stream for cuts. Sparse, dense, bursty and punctuation-biased layouts
 * reproduce independent short reads across the complete text, including bytes beyond its first 64. */
void random_cuts(std::string_view text, std::mt19937_64 &engine, std::vector<std::size_t> &cuts)
{
	cuts.clear();
	unsigned const mode{static_cast<unsigned>(engine() % 6u)};
	unsigned const period{1u + static_cast<unsigned>(engine() % 24u)};
	for (std::size_t pos{1u}; pos < text.size(); ++pos)
	{
		auto const r{engine()};
		bool const punctuation{text[pos - 1u] < '0' || text[pos - 1u] > '9' || text[pos] < '0' || text[pos] > '9'};
		unsigned mask{1u};
		switch (mode)
		{
		case 0:
			mask = 31u;
			break;
		case 1:
			mask = 7u;
			break;
		case 2:
			mask = 1u;
			break;
		case 3:
			if ((r & 7u) != 0u)
			{
				cuts.push_back(pos);
			}
			continue;
		case 4:
			mask = (pos / period) % 2u ? 0u : 15u;
			break;
		case 5:
			mask = punctuation ? 0u : 15u;
			break;
		}
		if ((r & mask) == 0u)
		{
			cuts.push_back(pos);
		}
	}
}

using traits = basic_io_buffer_traits<buffer_mode::in, native_global_allocator, char, void, 64>;
using input = basic_io_buffer<short_reader, traits>;
std::size_t scans{}, async_scans{};

/** @brief Compare interchange fields, including the sign of zero and decimal quantum, without reading x87 padding. */
template <typename T>
bool same(T a, T b)
{
	if constexpr (details::decimal_interchange_value<T>)
	{
		auto x{details::decimal_bits(a)}, y{details::decimal_bits(b)};
		return x.high == y.high && x.low == y.low;
	}
	else if constexpr (details::is_software_binary<T>)
	{
		auto x{details::binary_interchange_words(a)}, y{details::binary_interchange_words(b)};
		return x.high == y.high && x.low == y.low;
	}
	else if constexpr (details::ofp8_value<T>)
	{
		return a.to_bits() == b.to_bits();
	}
	else
	{
		auto x{details::get_punned_result(a)}, y{details::get_punned_result(b)};
		return x.sign == y.sign && x.exponent == y.exponent && x.mantissa == y.mantissa;
	}
}

template <bool hex, bool scientific = false, typename T>
auto field(T &value)
{
	if constexpr (hex)
	{
		return mnp::hexfloat_get<false, true>(value);
	}
	else if constexpr (scientific)
	{
		return mnp::scientific_get(value);
	}
	else
	{
		return scan_alias_define(io_alias, value);
	}
}

/** @brief Convert the public error ABI back to a parse code for comparison with the contiguous reference. */
template <typename Field>
parse_code scan_one(input &in, Field operand, bool marked = false)
{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try
	{
#endif
		if (marked)
		{
			auto job{io::scan(async::async(in), operand)};
			job.get();
		}
		else
		{
			io::scan(in, operand);
		}
		return parse_code::ok;
#if defined(__HERBCEPTIONS__)
	}
	catch throws(std::error error)
	{
		for (auto code : {parse_code::end_of_file, parse_code::invalid, parse_code::overflow})
		{
			if (error == static_cast<std::parse_errc>(code))
			{
				return code;
			}
		}
		std::abort();
	}
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
}
catch (fast_io::error error)
{
	for (auto code : {parse_code::end_of_file, parse_code::invalid, parse_code::overflow})
	{
		if (error == code)
		{
			return code;
		}
	}
	std::abort();
}
#endif
}

[[noreturn]] void fail(std::string_view kind, std::string_view text, std::uint64_t cuts,
					   parse_code code, std::size_t consumed)
{
	std::fprintf(stderr, "%.*s: token '%.*s', cuts %llx, code %u, cursor %zu\n",
				 static_cast<int>(kind.size()), kind.data(), static_cast<int>(text.size()), text.data(),
				 static_cast<unsigned long long>(cuts), static_cast<unsigned>(code), consumed);
	std::abort();
}

/** @brief Exhaust all short-token partitions and sample longer ones, both at EOF and before another field. */
template <bool hex, typename T, bool scientific = false>
void check(std::string_view name, std::string_view token, bool numeric)
{
	auto const sentinel{static_cast<T>(7)};
	auto expected{sentinel};
	auto operand{field<hex, scientific>(expected)};
	auto reference{parse_by_scan(token.data(), token.data() + token.size(), operand)};
	// Extreme magnitudes may overflow on a narrow target and fit on a wider one.
	bool const out_of_range{numeric && reference.code == parse_code::overflow};
	bool const valid{numeric && reference.code == parse_code::ok};
	if ((numeric && !valid && !out_of_range) ||
		(valid && reference.iter != token.data() + token.size()))
	{
		fail(name, token, 0, reference.code, static_cast<std::size_t>(reference.iter - token.data()));
	}
	// An independent compiler literal checks the value of the user's example on native IEEE formats.
	if constexpr (std::same_as<T, float> || std::same_as<T, double> || std::same_as<T, long double>)
	{
		if (token == "33.333333e-3" && expected != static_cast<T>(0.033333333L))
		{
			std::abort();
		}
		if (token == "0x1.Ap-3" && expected != static_cast<T>(0x1.ap-3L))
		{
			std::abort();
		}
	}
	for (bool suffix : {false, true})
	{
		std::string text{token};
		if (suffix)
		{
			text += ";47";
		}
		// Invalid fields with a delimiter may have a different terminal status than EOF.
		auto terminal{sentinel};
		auto terminal_operand{field<hex, scientific>(terminal)};
		auto contiguous{parse_by_scan(text.data(), text.data() + text.size(), terminal_operand)};
		if (contiguous.code == parse_code::partial)
		{
			// A prefix can extend the optional exponent. Finalize through the EOF CPO,
			// just as a physical input must after an unsuccessful refill.
			auto tag{io_reserve_type<char, decltype(terminal_operand)>};
			typename decltype(scan_context_type(tag))::type state{};
			auto step{scan_context_define(tag, state, text.data(), text.data() + text.size(), terminal_operand)};
			if (step.code == parse_code::partial && step.iter != text.data() + text.size())
			{
				fail(name, text, 0, step.code, static_cast<std::size_t>(step.iter - text.data()));
			}
			contiguous.code = step.code == parse_code::partial ? scan_context_eof_define(tag, state, terminal_operand) : step.code;
		}
		if constexpr (scientific)
		{
			if (!numeric && contiguous.code != parse_code::invalid)
			{
				fail(name, text, 0, contiguous.code, 0);
			}
		}
		if ((contiguous.code == parse_code::invalid || contiguous.code == parse_code::end_of_file) && !same(terminal, sentinel))
		{
			fail(name, text, 0, contiguous.code, 0);
		}
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
		if (contiguous.code != parse_code::ok)
		{
			continue;
		}
#endif
		std::vector<std::size_t> boundaries;
		auto run = [&](std::uint64_t layout_id, bool marked = false) {
			input in{short_reader{text, boundaries}};
			auto target{sentinel};
			auto code{scan_one(in, field<hex, scientific>(target), marked)};
			auto const stream{operations::input_stream_ref(in)};
			auto const unread{ibuffer_curr(stream) == ibuffer_end(stream) ? 0u : static_cast<std::size_t>(ibuffer_end(stream) - ibuffer_curr(stream))};
			auto const consumed{in.handle.position - unread};
			++scans;
			async_scans += marked;
			if (code != contiguous.code || !same(target, terminal) || (valid && consumed != token.size()))
			{
				std::fprintf(stderr, "reference code %u cursor %zu, same value %d, valid %d\n",
							 static_cast<unsigned>(contiguous.code), static_cast<std::size_t>(contiguous.iter - text.data()),
							 static_cast<int>(same(target, terminal)), static_cast<int>(valid));
				fail(name, text, layout_id, code, consumed);
			}
			if (valid && suffix)
			{
				char delimiter{};
				unsigned following{};
				if (scan_one(in, mnp::ch_get(delimiter)) != parse_code::ok || delimiter != ';' ||
					scan_one(in, scan_alias_define(io_alias, following)) != parse_code::ok || following != 47u)
				{
					fail(name, text, layout_id, code, consumed);
				}
			}
		};
		auto run_mask = [&](std::uint64_t mask, bool marked = false) {
			boundaries.clear();
			for (std::size_t pos{1u}; pos < text.size(); ++pos)
			{
				if (mask == UINT64_MAX || (pos <= 64u && ((mask >> (pos - 1u)) & 1u)))
				{
					boundaries.push_back(pos);
				}
			}
			run(mask, marked);
		};
		// Cuts follow bytes 1, 2, 4, 8, 9 and 10 (zero-based) in 33|.|33|3333|e|-|3.
		for (auto cuts : {UINT64_C(0), UINT64_C(0x716), UINT64_MAX})
		{
			run_mask(cuts, true);
		}
		auto const gaps{token.size() - static_cast<std::size_t>(!suffix && !token.empty())};
		if (gaps <= 12u)
		{
			for (std::uint64_t mask{}, end{UINT64_C(1) << gaps}; mask != end; ++mask)
			{
				run_mask(mask);
			}
		}
		else
		{
			run_mask(0);
			run_mask(UINT64_MAX);
			for (std::size_t cut{1u}; cut <= gaps; ++cut)
			{
				boundaries.assign(1u, cut);
				run(cut);
			}
			std::mt19937_64 engine{0x4ba3a2109e5d6c7ULL};
			for (unsigned trial{}; trial != 256u; ++trial)
			{
				random_cuts(text, engine, boundaries);
				run(trial);
			}
		}
	}
}

template <typename T>
void suite(std::string_view name)
{
	for (auto token : {"33.333333e-3", "-0.00", ".5", "0.", "12.50E+2", "12345678901234567890.125e-18",
					   "1.00390625000000000000000000000000000000000000000000000000000000001", "1e-5000", "1e5000", "  -12.50e-2", "  12.50E+2"})
	{
		check<false, T>(name, token, true);
	}
	for (auto token : {"", "-", ".", "1e", "1e+", "1e-"})
	{
		check<false, T>(name, token, false);
	}
	check<false, T, true>(name, "33.333333e-3", true);
	for (auto token : {"1e", "1e+", "1e-"})
	{
		check<false, T, true>(name, token, false);
	}
	// Interchange decimal formats preserve the base-ten quantum even in the
	// alternate presentation. Hexadecimal p-exponents apply to binary formats.
	if constexpr (!details::decimal_interchange_value<T>)
	{
		for (auto token : {"0x1.Ap-3", "0X1.aP+4", "-0x0p+0", "0x0.8p+1", "0x1.0000000000000000000000000001p-9"})
		{
			check<true, T>(name, token, true);
		}
		for (auto token : {"0x", "0x.", "0x1p", "0x1p-"})
		{
			check<true, T>(name, token, false);
		}
	}
}
struct random_totals
{
	std::size_t tokens{}, valid{}, invalid{}, range{}, exact{}, partitions{}, async{}, async_invalid{}, context{}, long_tokens{}, long_malformed{}, beyond64{};
} totals;

/** @brief Reproduce a failure from the generator seed and iteration or from the exact raw bytes and cuts. */
[[noreturn]] void random_failure(char const *reason, std::string_view type, std::uint64_t seed, unsigned iteration,
								 refill_corpus::sample const &sample, std::span<std::size_t const> cuts, parse_code code, std::size_t cursor)
{
	std::fprintf(stderr, "%s: %.*s seed=%llu iteration=%u grammar=%u valid=%d code=%u cursor=%zu expected=%zu text(hex)=",
				 reason, static_cast<int>(type.size()), type.data(), static_cast<unsigned long long>(seed), iteration,
				 static_cast<unsigned>(sample.grammar), static_cast<int>(sample.valid), static_cast<unsigned>(code), cursor, sample.consumed);
	for (char ch : sample.text)
	{
		std::fprintf(stderr, "%02x", static_cast<unsigned>(static_cast<unsigned char>(ch)));
	}
	std::fputs(" cuts(after bytes)=", stderr);
	for (auto cut : cuts)
	{
		std::fprintf(stderr, " %zu", cut);
	}
	std::fputc('\n', stderr);
	std::abort();
}

/** @brief Exercise the same input state transitions for rejected fields when an exception cannot be caught. */
template <typename Field>
parse_code context_status(input &in, Field field_value)
{
	auto ref{operations::input_stream_ref(in)};
	auto tag{io_reserve_type<char, Field>};
	typename decltype(scan_context_type(tag))::type state{};
	while (ibuffer_underflow(ref))
	{
		auto begin{ibuffer_curr(ref)}, end{ibuffer_end(ref)};
		auto step{scan_context_define(tag, state, begin, end, field_value)};
		if (step.iter < begin || step.iter > end || (step.code == parse_code::partial && step.iter != end))
		{
			std::abort();
		}
		ibuffer_set_curr(ref, const_cast<char *>(step.iter));
		if (step.code != parse_code::partial)
		{
			return step.code;
		}
	}
	return scan_context_eof_define(tag, state, field_value);
}

/** @brief Subtract buffered lookahead from the source position to recover the public input cursor. */
std::size_t input_position(input &in)
{
	auto ref{operations::input_stream_ref(in)};
	auto curr{ibuffer_curr(ref)}, end{ibuffer_end(ref)};
	return in.handle.position - (curr == end ? 0u : static_cast<std::size_t>(end - curr));
}

/** @brief Check generator-defined lexical acceptance and cursor, then compare every storage bit across independent refills. */
template <bool hex, bool scientific, typename T>
void random_field(std::string_view name, std::uint64_t seed, unsigned iteration, refill_corpus::sample const &sample,
				  std::mt19937_64 &partitions, std::vector<std::size_t> &cuts)
{
	auto const sentinel{static_cast<T>(7)};
	auto reference{sentinel};
	auto operand{field<hex, scientific>(reference)};
	auto const first{sample.text.data()}, last{first + sample.text.size()};
	auto result{parse_by_scan(first, last, operand)};
	if (result.code == parse_code::partial)
	{
		// A complete input range may still report an extendible prefix. Finalize it
		// with the scanner's EOF action before checking a refillable operation.
		auto tag{io_reserve_type<char, decltype(operand)>};
		typename decltype(scan_context_type(tag))::type state{};
		auto step{scan_context_define(tag, state, first, last, operand)};
		result.iter = step.iter;
		result.code = step.code == parse_code::partial ? scan_context_eof_define(tag, state, operand) : step.code;
	}
	auto const cursor{static_cast<std::size_t>(result.iter - first)};
	auto const accepted{result.code == parse_code::ok || result.code == parse_code::overflow};
	if (accepted != sample.valid || (accepted && cursor != sample.consumed) ||
		(!accepted && refill_corpus::expected_error(sample) != result.code) ||
		(!accepted && !same(reference, sentinel)))
	{
		random_failure("contiguous grammar", name, seed, iteration, sample, {}, result.code, cursor);
	}
	totals.valid += sample.valid;
	totals.invalid += !sample.valid;
	totals.range += result.code == parse_code::overflow;
	totals.long_tokens += sample.text.size() > 64u;
	totals.long_malformed += !sample.valid && sample.text.size() > 128u;
	if constexpr (!details::decimal_interchange_value<T>)
	{
		if (sample.valid && result.code == parse_code::ok)
		{
			if (auto exact{refill_corpus::exact_value<T>(sample)}; exact)
			{
				if (!same(*exact, reference))
				{
					random_failure("numeric oracle", name, seed, iteration, sample, {}, result.code, cursor);
				}
				++totals.exact;
			}
		}
	}
	// libc is an independent numeric oracle for native IEEE binary32/64/x87.
	if constexpr (std::same_as<T, float> || std::same_as<T, double> || std::same_as<T, long double>)
	{
		if (sample.valid && result.code == parse_code::ok)
		{
			char *end{};
			auto numeric = [&] {
				if constexpr (std::same_as<T, float>)
				{
					return std::strtof(first, &end);
				}
				else if constexpr (std::same_as<T, double>)
				{
					return std::strtod(first, &end);
				}
				else
				{
					return std::strtold(first, &end);
				}
			}();
			if (end != first + sample.consumed || !same(reference, numeric))
			{
				random_failure("libc numeric oracle", name, seed, iteration, sample, {}, result.code, cursor);
			}
		}
	}
	for (unsigned replay{}; replay != 2u; ++replay)
	{
		random_cuts(sample.text, partitions, cuts);
		input in{short_reader{sample.text, cuts}};
		auto value{sentinel};
		// Rotate the marked lane in successive 32-token groups so every grammar class
		// also reaches get(), including malformed tokens and whitespace-only EOF.
		bool const marked{replay == 1u && iteration % 32u == (iteration / 32u) % 32u};
		parse_code observed;
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
		if (result.code != parse_code::ok)
		{
			observed = context_status(in, field<hex, scientific>(value));
			++totals.context;
		}
		else
#endif
		{
			observed = scan_one(in, field<hex, scientific>(value), marked);
			totals.async += marked;
			totals.async_invalid += marked && !sample.valid;
		}
		auto const consumed{input_position(in)};
		auto expected_consumed{sample.consumed};
		if (!accepted)
		{
			// A refill can commit an incomplete exponent before the next byte proves it
			// invalid. Compare failed public operations to the incremental protocol on
			// the same chunks, including the cursor from which the caller can recover.
			input model{short_reader{sample.text, cuts}};
			auto model_value{sentinel};
			auto const code{context_status(model, field<hex, scientific>(model_value))};
			expected_consumed = input_position(model);
			if (code != observed || !same(model_value, value))
			{
				random_failure("failed field state", name, seed, iteration, sample, cuts, observed, consumed);
			}
		}
		if (observed != result.code || !same(value, reference) || consumed != expected_consumed)
		{
			random_failure("fragmented field", name, seed, iteration, sample, cuts, observed, consumed);
		}
		if (consumed < sample.text.size())
		{
			char next{};
			if (operations::read_some(in, &next, &next + 1) != &next + 1 || next != sample.text[consumed])
			{
				random_failure("following character", name, seed, iteration, sample, cuts, observed, consumed);
			}
		}
		++totals.partitions;
		totals.beyond64 += !cuts.empty() && cuts.back() > 64u;
	}
}

template <typename T>
void random_suite(std::string_view name, std::uint64_t seed, unsigned count)
{
	std::mt19937_64 partitions{seed ^ UINT64_C(0x67e327b55c26820b)};
	std::vector<std::size_t> cuts;
	for (unsigned i{}; i != count; ++i)
	{
		auto sample{refill_corpus::generate(seed, i, !details::decimal_interchange_value<T>)};
		++totals.tokens;
		switch (sample.grammar)
		{
		case refill_corpus::syntax::general:
			random_field<false, false, T>(name, seed, i, sample, partitions, cuts);
			break;
		case refill_corpus::syntax::scientific:
			random_field<false, true, T>(name, seed, i, sample, partitions, cuts);
			break;
		case refill_corpus::syntax::hex:
			if constexpr (!details::decimal_interchange_value<T>)
			{
				random_field<true, false, T>(name, seed, i, sample, partitions, cuts);
			}
			else
			{
				std::abort();
			}
			break;
		}
	}
}

} // namespace

int main(int argc, char **argv)
{
	// Keep the default CTest short. --full produces over one million independently generated inputs.
	unsigned const per_type{argc > 1 && std::string_view{argv[1]} == "--full" ? 65536u : 256u};
	std::mt19937_64 seeds{argc > 2 ? std::strtoull(argv[2], nullptr, 0) : UINT64_C(0xf4919c0bff31)};
#define TEST_TYPE(T) \
	suite<T>(#T);    \
	random_suite<T>(#T, seeds(), per_type)
	TEST_TYPE(float);
	TEST_TYPE(double);
	TEST_TYPE(long double);
	TEST_TYPE(float8_e4m3fn);
	TEST_TYPE(float8_e5m2);
	TEST_TYPE(software_float16);
	TEST_TYPE(software_bfloat16);
	TEST_TYPE(software_float32);
	TEST_TYPE(software_float64);
	TEST_TYPE(software_float128);
	TEST_TYPE(float16);
	TEST_TYPE(bfloat16);
	TEST_TYPE(float32);
	TEST_TYPE(float64);
	TEST_TYPE(float128);
	TEST_TYPE(decimal32_bid);
	TEST_TYPE(decimal64_bid);
	TEST_TYPE(decimal128_bid);
	TEST_TYPE(decimal32_dpd);
	TEST_TYPE(decimal64_dpd);
	TEST_TYPE(decimal128_dpd);
#if defined(FAST_IO_HAS_NATIVE_DECIMAL_FLOAT)
	TEST_TYPE(decimal32);
	TEST_TYPE(decimal64);
	TEST_TYPE(decimal128);
#endif
#undef TEST_TYPE
	std::printf("%zu fixed cases (%zu marked async); random tokens=%zu valid=%zu malformed=%zu range=%zu exact=%zu "
				"layouts=%zu marked_async=%zu marked_malformed=%zu context_errors=%zu texts_over_64=%zu malformed_over_128=%zu layouts_cut_beyond_64=%zu\n",
				scans, async_scans, totals.tokens, totals.valid, totals.invalid, totals.range, totals.exact,
				totals.partitions, totals.async, totals.async_invalid, totals.context, totals.long_tokens, totals.long_malformed, totals.beyond64);
}
