/** @file @brief Benchmarks native UTF-8 to UTF-16 replacement and strict error offsets. */
#include <fast_io_utf.h>
#include <simdutf.h>
#include <unicode/ucnv.h>
#include <unicode/ucnv_err.h>
#include <unicode/ustring.h>
#include <unicode/uversion.h>

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <source_location>
#include <string>
#include <string_view>
#include <vector>

#include "meter.h"

namespace
{
using ::std::byte;
using namespace ::std::literals;
namespace utf = ::fast_io::transcoders;
using order = ::fast_io::encoding_scheme;
using policy = utf::utf_error_policy;
using replacing = utf::utf_wire<char8_t, char16_t, order::utf, order::utf, policy::replace>;
using rejecting = utf::utf_wire<char8_t, char16_t>;
constexpr ::std::size_t chunk_bytes{97u};
constexpr ::std::size_t chunk_units{17u};

void check(bool result, ::std::source_location loc = ::std::source_location::current())
{
	if (!result)
	{
		::std::fprintf(stderr, "%s:%u: UTF benchmark result or cursor mismatch\n", loc.file_name(), loc.line());
		::std::abort();
	}
}

/** @brief Generates equally sized records without truncating valid scalars except in the selected corpus. */
::std::string make_source(::std::size_t size, ::std::string_view corpus)
{
	constexpr ::std::array valid{"a"sv, "t"sv, " "sv, "z"sv, "\xc2\xa2"sv,
								 "\xe4\xb8\xad"sv, "\xf0\x9f\x98\x80"sv, "\xe2\x82\xac"sv};
	constexpr ::std::array invalid{"\xff"sv, "\x80"sv, "\xf4\x91\x92\x93"sv, "\xe1\x80"sv, "B"sv,
								   "\xe0\x80\xbf"sv, "\xed\xa0\x80"sv, "\xdf"sv};
	::std::string source;
	source.reserve(size);
	::std::uint32_t state{0x832014b3};
	auto next_error{(::std::min)(size / 2u, 2039uL)};
	auto const fill_size{corpus == "truncated" ? size - 3u : size};
	while (source.size() < fill_size)
	{
		state ^= state << 13u;
		state ^= state >> 17u;
		state ^= state << 5u;
		auto unit{corpus == "ascii" ? valid[state & 3u] : valid[state & 7u]};
		if (corpus == "sparse-errors" && source.size() >= next_error)
		{
			unit = invalid[0];
			next_error += 4093;
		}
		if (corpus == "dense-errors")
		{
			unit = invalid[state & 7u];
		}
		if (unit.size() > fill_size - source.size())
		{
			unit = valid[0];
		}
		source.append(unit);
	}
	if (fill_size != size)
	{
		source.append("\xf0\x9f\x98"sv);
	}
	return source;
}

/** @brief Opens ICU's stateful decoder once outside the measured conversion. */
struct icu_decoder
{
	UConverter *converter{};

	icu_decoder()
	{
		UErrorCode error = U_ZERO_ERROR;
		converter = ucnv_open("UTF-8", &error);
		check(U_SUCCESS(error) && converter);
		ucnv_setToUCallBack(converter, UCNV_TO_U_CALLBACK_SUBSTITUTE, nullptr, nullptr, nullptr, &error);
		check(U_SUCCESS(error));
	}

	~icu_decoder()
	{
		ucnv_close(converter);
	}
};

struct result
{
	::std::size_t consumed{};
	::std::size_t written{};
	::std::size_t resumptions{};
};

using function = result (*)(::std::string_view, char16_t *, ::std::size_t, UConverter *);

/** @brief Runs the fast_io byte wire with a single extent or bounded input/output windows. */
template <bool Fragmented>
[[gnu::noinline]] result fast_replace(::std::string_view source, char16_t *destination, ::std::size_t capacity, UConverter *)
{
	replacing engine;
	auto const begin{reinterpret_cast<byte const *>(source.data())};
	auto const end{begin + source.size()};
	auto const output{reinterpret_cast<byte *>(destination)};
	auto const limit{output + capacity * sizeof(char16_t)};
	auto p{begin};
	auto out{output};
	::std::size_t resumes{};
	if constexpr (!Fragmented)
	{
		auto const step{engine.try_process(p, end, out, limit)};
		check(step.input == end && step.status != utf::utf_status::invalid && step.status != utf::utf_status::output_full);
		p = step.input;
		out = step.output;
	}
	else
	{
		while (p != end)
		{
			auto const fragment{p + (::std::min)(chunk_bytes, static_cast<::std::size_t>(end - p))};
			while (p != fragment)
			{
				auto const buffer{out + (::std::min)(chunk_units * sizeof(char16_t), static_cast<::std::size_t>(limit - out))};
				auto const step{engine.try_process(p, fragment, out, buffer)};
				check(step.status != utf::utf_status::invalid && (step.input != p || step.output != out));
				resumes += step.status == utf::utf_status::output_full;
				p = step.input;
				out = step.output;
			}
		}
	}
	auto const finish{::fast_io::operations::transcode_finish(engine, out, limit)};
	check(finish.status == ::fast_io::transcode_drain_status::complete);
	return {static_cast<::std::size_t>(p - begin), static_cast<::std::size_t>(finish.to_next - output) / sizeof(char16_t), resumes};
}

[[gnu::noinline]] result icu_replace(::std::string_view source, char16_t *destination, ::std::size_t capacity, UConverter *)
{
	UErrorCode error = U_ZERO_ERROR;
	int32_t written{};
	u_strFromUTF8WithSub(destination, static_cast<int32_t>(capacity), &written, source.data(),
						 static_cast<int32_t>(source.size()), 0xfffd, nullptr, &error);
	check(U_SUCCESS(error));
	return {source.size(), static_cast<::std::size_t>(written), 0};
}

/** @brief Uses ICU's converter state and retries when its bounded output window fills. */
[[gnu::noinline]] result icu_stream(::std::string_view source, char16_t *destination, ::std::size_t capacity, UConverter *decoder)
{
	auto p{source.data()};
	auto const end{p + source.size()};
	auto out{destination};
	auto const limit{destination + capacity};
	::std::size_t resumes{};
	while (p != end)
	{
		auto const fragment{p + (::std::min)(chunk_bytes, static_cast<::std::size_t>(end - p))};
		for (;;)
		{
			auto const buffer{out + (::std::min)(chunk_units, static_cast<::std::size_t>(limit - out))};
			UErrorCode error = U_ZERO_ERROR;
			ucnv_toUnicode(decoder, &out, buffer, &p, fragment, nullptr, false, &error);
			if (error == U_BUFFER_OVERFLOW_ERROR)
			{
				check(out != limit);
				++resumes;
				continue;
			}
			check(U_SUCCESS(error) && p == fragment);
			break;
		}
	}
	UErrorCode error = U_ZERO_ERROR;
	ucnv_toUnicode(decoder, &out, limit, &p, end, nullptr, true, &error);
	check(U_SUCCESS(error));
	return {static_cast<::std::size_t>(p - source.data()), static_cast<::std::size_t>(out - destination), resumes};
}

[[gnu::noinline]] result simdutf_replace(::std::string_view source, char16_t *destination, ::std::size_t, UConverter *)
{
	auto const written{simdutf::convert_utf8_to_utf16_with_replacement(source.data(), source.size(), destination)};
	return {source.size(), written, 0};
}

/** @brief Reports the valid prefix of a strict call, excluding any accepted but uncommitted suffix. */
[[gnu::noinline]] result fast_strict(::std::string_view source, char16_t *destination, ::std::size_t capacity, UConverter *)
{
	rejecting engine;
	auto const begin{reinterpret_cast<byte const *>(source.data())};
	auto const out{reinterpret_cast<byte *>(destination)};
	auto const step{engine.try_process(begin, begin + source.size(), out, out + capacity * sizeof(char16_t))};
	check(step.status != utf::utf_status::output_full);
	return {static_cast<::std::size_t>(step.input - begin) - engine.pending_bytes(),
			static_cast<::std::size_t>(step.output - out) / sizeof(char16_t), 0};
}

[[gnu::noinline]] result simdutf_strict(::std::string_view source, char16_t *destination, ::std::size_t, UConverter *)
{
	auto const step{simdutf::convert_utf8_to_utf16_with_errors(source.data(), source.size(), destination)};
	if (step.error == simdutf::SUCCESS)
	{
		return {source.size(), step.count, 0};
	}
	return {step.count, 0, 0};
}

struct provider
{
	char const *name;
	function run;
};

constexpr ::std::array whole{provider{"fast_io", fast_replace<false>}, provider{"ICU", icu_replace}, provider{"simdutf", simdutf_replace}};
constexpr ::std::array split{provider{"fast_io", fast_replace<true>}, provider{"ICU", icu_stream}};
constexpr ::std::array strict{provider{"fast_io", fast_strict}, provider{"simdutf", simdutf_strict}};

/** @brief Repeats one conversion without including reference comparison in the timer. */
void measure(int meter, unsigned round, char const *corpus, char const *mode, provider row, ::std::string_view source,
			 ::std::vector<char16_t> &output, ::std::vector<char16_t> const &reference, ::std::size_t prefix, ::std::size_t strict_written,
			 ::std::size_t repetitions, UConverter *decoder)
{
	bool rejecting_mode{::std::string_view{mode} == "strict"};
	result run{};
	auto validate = [&] {
		if (rejecting_mode && ::std::string_view{row.name} == "simdutf" && prefix != source.size())
		{
			check(run.consumed == prefix);
			return;
		}
		auto const expected_written{rejecting_mode ? strict_written : reference.size()};
		check(run.consumed == (rejecting_mode ? prefix : source.size()) && run.written == expected_written);
		check(::std::memcmp(output.data(), reference.data(), expected_written * sizeof(char16_t)) == 0);
	};
	for (unsigned warmup{}; warmup != 3; ++warmup)
	{
		run = row.run(source, output.data(), output.size(), decoder);
	}
	validate();
	auto sample{matrix_begin(meter)};
	for (::std::size_t repeat{}; repeat != repetitions; ++repeat)
	{
		run = row.run(source, output.data(), output.size(), decoder);
		asm volatile("" : : "r"(output.data()), "r"(run.written) : "memory");
	}
	auto const cycles{matrix_end(meter, &sample)};
	validate();
	::std::printf("%u,%s,%s,%s,%zu,%zu,%zu,%zu,%zu,%zu,%llu,%llu\n", round, mode, corpus, row.name, source.size(),
				  prefix, run.consumed, run.written * sizeof(char16_t), run.resumptions, repetitions,
				  static_cast<unsigned long long>(sample.ns), static_cast<unsigned long long>(cycles));
}
} // namespace

int main(int argc, char **argv)
{
	auto const rounds{argc > 1 ? static_cast<unsigned>(::std::strtoul(argv[1], nullptr, 10)) : 11u};
	auto const budget{argc > 2 ? static_cast<::std::size_t>(::std::strtoull(argv[2], nullptr, 10)) : 4u * 1024u * 1024u};
	::std::string_view const provider_filter{argc > 3 ? argv[3] : ""};
	::std::string_view const corpus_filter{argc > 4 ? argv[4] : ""};
	::std::string_view const mode_filter{argc > 5 ? argv[5] : ""};
	auto const size_filter{argc > 6 ? static_cast<::std::size_t>(::std::strtoull(argv[6], nullptr, 10)) : 0u};
	auto const active{simdutf::get_active_implementation()->name()};
	::std::fprintf(stderr, "ICU %s, simdutf %s (%.*s), streaming %zu input bytes / %zu UTF-16 units\n", U_ICU_VERSION,
				   SIMDUTF_VERSION, static_cast<int>(active.size()), active.data(), chunk_bytes, chunk_units);
	int const meter{matrix_meter_for(0, -1)};
	icu_decoder decoder;
	::std::puts("round,mode,corpus,provider,source_bytes,strict_prefix_bytes,consumed_bytes,written_bytes,resumptions,repetitions,elapsed_ns,core_cycles");
	for (::std::size_t n : {64u, 1024u, 65536u})
	{
		if (size_filter && size_filter != n)
		{
			continue;
		}
		::std::vector<char16_t> output(n + 2u);
		for (auto const *name : {"ascii", "mixed", "sparse-errors", "dense-errors", "truncated"})
		{
			if (!corpus_filter.empty() && corpus_filter != name)
			{
				continue;
			}
			auto const input{make_source(n, name)};
			auto const validation{simdutf::validate_utf8_with_errors(input.data(), input.size())};
			auto const prefix{validation.error == simdutf::SUCCESS ? input.size() : validation.count};
			check((prefix == input.size()) == (::std::string_view{name} == "ascii" || ::std::string_view{name} == "mixed"));
			::std::vector<char16_t> reference(n + 2u);
			auto const repaired{icu_replace(input, reference.data(), reference.size(), decoder.converter)};
			reference.resize(repaired.written);
			auto const prefix_wide{icu_replace(::std::string_view{input}.substr(0, prefix), output.data(), output.size(), decoder.converter)};
			check(::std::memcmp(output.data(), reference.data(), prefix_wide.written * sizeof(char16_t)) == 0);
			auto const repetitions{(::std::max)(32uL, budget / n)};
			for (unsigned round{}; round != rounds; ++round)
			{
				auto run = [&](char const *mode, auto const &providers) {
					if (!mode_filter.empty() && mode_filter != mode)
					{
						return;
					}
					for (::std::size_t i{}; i != providers.size(); ++i)
					{
						auto const row{providers[(round + i) % providers.size()]};
						if (!provider_filter.empty() && provider_filter != row.name)
						{
							continue;
						}
						measure(meter, round + 1u, name, mode, row, input, output, reference, prefix,
								prefix_wide.written, repetitions, decoder.converter);
					}
				};
				run("whole", whole);
				run("split", split);
				run("strict", strict);
			}
		}
	}
	if (meter >= 0)
	{
		::close(meter);
	}
}
