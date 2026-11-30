#include <fast_io.h>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <string>
#include <string_view>

namespace
{
namespace fio = ::fast_io;
using eol = fio::transcoders::eol_scheme;

/** @brief Records failing parameters even in a release build or a guest. */
[[noreturn]] void fail(unsigned kind, unsigned width, unsigned trial, unsigned check) noexcept
{
	::std::fprintf(stderr, "EOL case=%u width=%u trial=%u check=%u\n", kind, width, trial, check);
	::std::abort();
}

/** @brief Produces deterministic unsigned values without relying on the host PRNG. */
::std::uint32_t next(::std::uint32_t &state) noexcept
{
	state ^= state << 13u;
	state ^= state >> 17u;
	state ^= state << 5u;
	return state;
}

/** @brief Defines the result by recognizing complete newline tokens in the original source. */
template <typename C, eol From, eol To>
::std::basic_string<C> expected(::std::basic_string_view<C> source)
{
	constexpr auto cr{fio::char_literal_v<u8'\r', C>}, lf{fio::char_literal_v<u8'\n', C>};
	::std::basic_string<C> text;
	text.reserve(2u * source.size());
	for (::std::size_t i{}; i != source.size(); ++i)
	{
		C const current{source[i]};
		bool const pair{current == cr && i + 1u != source.size() && source[i + 1u] == lf};
		bool replace{};
		if constexpr (From == eol::mixed)
		{
			replace = current == cr || current == lf;
		}
		else if constexpr (From != To)
		{
			if constexpr (From == eol::crlf)
			{
				replace = pair;
			}
			else
			{
				replace = current == (From == eol::cr ? cr : lf);
			}
		}
		if (replace)
		{
			if (pair && (From == eol::mixed || From == eol::crlf))
			{
				++i;
			}
			if constexpr (To != eol::lf)
			{
				text.push_back(cr);
			}
			if constexpr (To != eol::cr)
			{
				text.push_back(lf);
			}
		}
		else
		{
			text.push_back(current);
		}
	}
	return text;
}

/** @brief Compares bounded steps, cursor status, terminal residual, and untouched storage. */
template <typename C, eol From, eol To>
void run(unsigned kind, unsigned trials)
{
	constexpr C cr{fio::char_literal_v<u8'\r', C>}, lf{fio::char_literal_v<u8'\n', C>};
	constexpr auto guard{static_cast<C>(0x7du)};
	constexpr unsigned width{sizeof(C)};
	::std::array<C, 512> in;
	::std::array<C, 514> out;
	::std::uint32_t state{0x9a716c25u};
	::std::basic_string<C> actual;
	for (unsigned trial{}; trial != trials; ++trial)
	{
		bool const long_window{trial >= 66u && (trial & 7u) == 0u};
		auto const length{trial < 66u ? trial : long_window ? 256u + next(state) % 257u : next(state) % 257u};
		for (unsigned j{}; j != length; ++j)
		{
			auto const value{next(state)};
			auto const flavor{value % 8u};
			in[j] = long_window ? static_cast<C>(u8'A' + (value & 7u))
					: flavor < 2u ? cr : flavor < 4u ? lf
												   : static_cast<C>((value >> 8u) & (width == 1u ? 255u : width == 2u ? 65535u
																													  : 0x00ffffffu));
		}
		if (long_window)
		{
			// Give the sparse sampler windows with zero, one, and several delimiters before a dense suffix.
			auto const prefix_tokens{(trial >> 3u) % 4u};
			for (unsigned k{}; k != prefix_tokens; ++k)
			{
				auto const position{8u * k + next(state) % 8u};
				in[position] = From == eol::lf ? lf : cr;
			}
			for (unsigned k{32u + next(state) % 64u}; k + 1u < length; k += 2u + next(state) % 75u)
			{
				in[k] = cr;
				in[k + 1u] = lf;
			}
		}
		if (trial < 66u && length != 0u)
		{
			// Preserve a literal trailing CR and put complete pairs on both sides of vector boundaries.
			in[length - 1u] = cr;
			for (unsigned offset{1u}; offset + 1u < length; offset += 7u)
			{
				in[offset] = cr;
				in[offset + 1u] = lf;
			}
		}
		fio::transcoders::basic_eol<C, From, To> engine{};
		actual.clear();
		auto const *cursor{in.data()};
		auto const *end{cursor + length};
		while (cursor != end)
		{
			auto const count{static_cast<::std::size_t>(end - cursor)};
			auto const split{static_cast<::std::size_t>(long_window ? 256u + next(state) % 257u
																   : 1u + next(state) % 127u)};
			auto const *last{cursor + (split < count ? split : count)};
			while (cursor != last)
			{
				constexpr ::std::array boundary_capacity{0u, 1u, 7u, 8u, 9u, 15u, 16u, 17u, 19u, 31u, 32u,
														 33u, 63u, 64u, 65u, 127u, 128u, 129u, 257u, 512u};
				auto const offered{long_window
					? boundary_capacity[next(state) % boundary_capacity.size()] : next(state) % 129u};
				out.fill(guard);
				auto *first{out.data() + 1};
				auto *limit{first + offered};
				auto const step{engine.process(cursor, last, first, limit)};
				if (step.from_next < cursor || last < step.from_next ||
					step.to_next < first || limit < step.to_next || out.front() != guard)
				{
					fail(kind, width, trial, 1);
				}
				if ((step.status == fio::transcode_step_status::need_input) != (step.from_next == last))
				{
					fail(kind, width, trial, 2);
				}
				if (offered && step.from_next == cursor && step.to_next == first)
				{
					fail(kind, width, trial, 3);
				}
				for (auto p{step.to_next}; p != out.data() + out.size(); ++p)
				{
					if (*p != guard)
					{
						fail(kind, width, trial, 4);
					}
				}
				cursor = step.from_next;
				actual.append(first, step.to_next);
			}
		}
		out.fill(guard);
		auto const no_space{engine.finish(out.data(), out.data())};
		if (no_space.to_next != out.data() || out.front() != guard)
		{
			fail(kind, width, trial, 5);
		}
		auto const finish{engine.finish(out.data(), out.data() + 1u)};
		if (finish.status != fio::transcode_drain_status::complete || finish.to_next > out.data() + 1u || out[1] != guard)
		{
			fail(kind, width, trial, 6);
		}
		actual.append(out.data(), finish.to_next);
		if (actual != expected<C, From, To>({in.data(), length}))
		{
			fail(kind, width, trial, 7);
		}
	}
}

/** @brief Exercises all fixed pairs, mixed normalization, and identity with the same oracle. */
template <typename C>
void run_width(unsigned n)
{
	run<C, eol::lf, eol::crlf>(0, n);
	run<C, eol::crlf, eol::lf>(1, n);
	run<C, eol::cr, eol::lf>(2, n);
	run<C, eol::lf, eol::cr>(3, n);
	run<C, eol::cr, eol::crlf>(4, n);
	run<C, eol::crlf, eol::cr>(5, n);
	run<C, eol::mixed, eol::lf>(6, n);
	run<C, eol::mixed, eol::cr>(7, n);
	run<C, eol::mixed, eol::crlf>(8, n);
	run<C, eol::lf, eol::lf>(9, n);
}

/** @brief Contracts a pair at every position in a complete vector, then resumes the same stream. */
template <typename C, eol To>
void terminal_byte_pairs()
{
	constexpr auto cr{fio::char_literal_v<u8'\r', C>}, lf{fio::char_literal_v<u8'\n', C>};
	constexpr auto guard{static_cast<C>(0x7du)};
	for (unsigned lane{}; lane != 31u; ++lane)
	{
		::std::array<C, 34> source;
		source.fill(static_cast<C>(0x41u));
		source[31] = cr;
		source[lane] = cr;
		source[lane + 1u] = lf;
		source[32] = lf;
		for (auto capacity : {31u, 32u, 33u})
		{
			::std::array<C, 36> output;
			output.fill(guard);
			fio::transcoders::basic_eol<C, eol::mixed, To> engine;
			auto const begin{source.data()};
			auto const destination{output.data() + 1u};
			auto const first{engine.process(begin, begin + 32u, destination, destination + capacity)};
			if (first.from_next != begin + 32u || first.to_next != destination + 31u ||
				first.status != fio::transcode_step_status::need_input || output[0] != guard)
				fail(10u, sizeof(C), lane, 1u);
			for (auto p{first.to_next}; p != output.data() + output.size(); ++p)
				if (*p != guard) fail(10u, sizeof(C), lane, 2u);
			auto const second{engine.process(first.from_next, begin + source.size(), first.to_next,
				output.data() + output.size() - 1u)};
			auto const check{expected<C, eol::mixed, To>({begin, source.size()})};
			if (second.from_next != begin + source.size() ||
				::std::basic_string_view<C>{destination, second.to_next} != check || output.back() != guard)
				fail(10u, sizeof(C), lane, 3u);
		}
	}
}

/** @brief Exercises both dword halves, whole-vector boundaries, and a new input publication. */
template <eol From, eol To>
void dword_vector_pairs()
{
	constexpr char32_t guard{0x123456u};
	for (unsigned edge : {3u, 7u, 15u, 31u, 63u})
	{
		::std::array<char32_t, 66> source;
		source.fill(0x10du);
		source[0] = U'\n';
		source[1] = 0x10au;
		source[edge] = U'\r';
		source[edge + 1u] = U'\n';
		source[62] = U'\n';
		source[63] = U'\r';
		source[64] = U'\n';
		for (unsigned bound : {127u, 128u, 129u, 132u})
		{
			::std::array<char32_t, 134> output;
			output.fill(guard);
			fio::transcoders::basic_eol<char32_t, From, To> engine;
			auto const *const input{source.data()};
			auto *const destination{output.data() + 1u};
			auto const first{engine.process(input, input + 64u, destination, destination + bound)};
			if (first.from_next != input + 64u || first.status != fio::transcode_step_status::need_input ||
				output.front() != guard)
				fail(11u, 4u, edge, bound);
			for (auto p{first.to_next}; p != output.data() + output.size(); ++p)
				if (*p != guard) fail(11u, 4u, edge, 1u);
			auto const next{engine.process(first.from_next, input + source.size(), first.to_next,
				output.data() + output.size() - 1u)};
			auto const done{engine.finish(next.to_next, output.data() + output.size() - 1u)};
			auto const oracle{expected<char32_t, From, To>({input, source.size()})};
			if (next.from_next != input + source.size() || done.status != fio::transcode_drain_status::complete ||
				::std::u32string_view{destination, done.to_next} != oracle || output.back() != guard)
				fail(11u, 4u, edge, 2u);
		}
	}
}

/** @brief Checks packed byte and word contraction after a sparse prefix and across terminal input splits. */
template <typename C, eol To>
void fixed_contraction_windows()
{
	constexpr C guard{static_cast<C>(sizeof(C) == 1u ? 0x7du : 0x5678u)};
	constexpr C cr{fio::char_literal_v<u8'\r', C>}, lf{fio::char_literal_v<u8'\n', C>};
	constexpr C text{fio::char_literal_v<u8'X', C>};
	for (unsigned tail : {7u, 15u, 16u, 31u, 32u})
	{
		::std::array<C, 426> input;
		input.fill(sizeof(C) == 1u ? text : static_cast<C>(0x010au));
		input[20] = cr;
		for (unsigned i{64}; i + 2u < input.size(); i += 5u)
		{
			input[i] = cr;
			input[i + 1u] = lf;
			input[i + 2u] = cr;
		}
		auto const split{385u + tail};
		input[split - 1u] = cr;
		for (auto next : {lf, text})
		{
			input[split] = next;
			for (unsigned capacity : {19u, 127u, 128u, 256u, 426u})
			{
				fio::transcoders::basic_eol<C, eol::crlf, To> engine;
				::std::array<C, 428> output;
				output.fill(guard);
				auto const *cursor{input.data()};
				auto *const begin{output.data() + 1u};
				auto *dest{begin};
				for (auto const *last : {input.data() + split, input.data() + input.size()})
				{
					while (cursor != last)
					{
						auto const remaining{static_cast<::std::size_t>(output.data() + output.size() - 1u - dest)};
						auto const offered{remaining < capacity ? remaining : capacity};
						auto const step{engine.process(cursor, last, dest, dest + offered)};
						if (step.from_next < cursor || last < step.from_next || step.to_next < dest ||
							dest + offered < step.to_next || (step.from_next == cursor && step.to_next == dest))
							fail(14u, sizeof(C), tail, capacity);
						for (auto p{step.to_next}; p != output.data() + output.size(); ++p)
							if (*p != guard) fail(14u, sizeof(C), tail, 1u);
						cursor = step.from_next;
						dest = step.to_next;
					}
				}
				auto const finish{engine.finish(dest, output.data() + output.size() - 1u)};
				auto const oracle{expected<C, eol::crlf, To>({input.data(), input.size()})};
				if (finish.status != fio::transcode_drain_status::complete || output.front() != guard ||
					output.back() != guard || ::std::basic_string_view<C>{begin, finish.to_next} != oracle)
					fail(14u, sizeof(C), tail, 2u);
			}
		}
	}
}

/** @brief Checks disjoint, identical, and shifted overlapping substitution or copy. */
template <typename C, eol From, eol To>
void bounded_overlap()
{
	constexpr auto cr{fio::char_literal_v<u8'\r', C>}, lf{fio::char_literal_v<u8'\n', C>};
	constexpr auto delimiter{From == eol::cr ? cr : lf}, replacement{To == eol::cr ? cr : lf};
	for (unsigned count : {0u, 1u, 15u, 16u, 17u, 19u, 31u, 32u, 33u, 63u, 64u, 65u})
	{
		for (unsigned from : {0u, 1u, 15u, 32u, 64u})
		{
			for (unsigned to : {0u, 1u, 15u, 32u, 64u})
			{
				::std::array<C, 130> data;
				for (unsigned i{}; i != data.size(); ++i)
					data[i] = i % 3u == 0u ? cr : i % 3u == 1u ? lf : static_cast<C>(i + 32u);
				auto oracle{data};
				for (unsigned i{}; i != count; ++i)
				{
					if constexpr (From == To)
						oracle[to + i] = data[from + i];
					else
					{
						auto const ch{oracle[from + i]};
						oracle[to + i] = ch == delimiter ? replacement : ch;
					}
				}
				fio::transcoders::basic_eol<C, From, To> engine;
				auto const start{data.data() + from};
				auto const destination{data.data() + to};
				auto const result{engine.process(start, start + count, destination, destination + count)};
				if (data != oracle || result.from_next != start + count ||
					result.to_next != destination + count || result.status != fio::transcode_step_status::need_input)
					fail(12u, sizeof(C), count, from * 130u + to);
			}
		}
	}
}

/** @brief Exhausts the eight-dword CR, LF, and ordinary categories across exact output bounds. */
template <eol From, eol To>
void dword_contraction_masks()
{
	constexpr char32_t guard{0xfedcu};
	for (unsigned pattern{}; pattern != 6561u; ++pattern)
	{
		auto digits{pattern};
		::std::array<char32_t, 9> source;
		for (unsigned i{}; i != 8u; ++i)
		{
			constexpr char32_t alphabet[]{0x10au, U'\r', U'\n'};
			source[i] = alphabet[digits % 3u];
			digits /= 3u;
		}
		source[8] = U'\n';
		for (auto input_length : {8u, 9u})
		{
			auto const *const first{source.data()};
			auto const *const last{first + input_length};
			auto const oracle{expected<char32_t, From, To>({first, last})};
			for (unsigned capacity : {7u, 8u, 9u})
			{
				::std::array<char32_t, 12> output;
				output.fill(guard);
				fio::transcoders::basic_eol<char32_t, From, To> engine;
				auto *const begin{output.data() + 1u};
				auto const step{engine.process(first, last, begin, begin + capacity)};
				if (step.from_next < first || last < step.from_next || step.to_next < begin ||
					begin + capacity < step.to_next || output.front() != guard)
					fail(13u, 4u, pattern, capacity);
				for (auto p{step.to_next}; p != output.data() + output.size(); ++p)
					if (*p != guard) fail(13u, 4u, pattern, 1u);
				auto *const end{output.data() + output.size() - 1u};
				auto const tail{engine.process(step.from_next, last, step.to_next, end)};
				auto const done{engine.finish(tail.to_next, end)};
				if (tail.from_next != last || done.status != fio::transcode_drain_status::complete ||
					::std::u32string_view{begin, done.to_next} != oracle || output.back() != guard)
					fail(13u, 4u, pattern, 2u);
			}
		}
	}
}

/** @brief Verifies empty ranges and split-pair state during constant evaluation. */
constexpr bool constant_ranges()
{
	fio::transcoders::to_crlf engine{};
	char source[]{'\r', '\n', 'x', '\n'};
	char destination[8]{};
	auto const empty{engine.process(nullptr, nullptr, nullptr, nullptr)};
	auto const split{engine.process(source, source + 1, destination, destination + 1)};
	auto const pause{engine.sync_flush(nullptr, nullptr)};
	auto const flush{engine.sync_flush(destination + 1, destination + 2)};
	auto const resume{engine.process(source + 1, source + 4, destination + 2, destination + 8)};
	return empty.status == fio::transcode_step_status::need_input && split.from_next == source + 1 &&
		   pause.status == fio::transcode_drain_status::need_output && flush.to_next == destination + 2 &&
		   resume.to_next == destination + 5 && ::std::string_view(destination, 5) == "\r\nx\r\n";
}

static_assert(constant_ranges());
} // namespace

int main(int argc, char **argv)
{
	auto const n{argc > 1 ? static_cast<unsigned>(::std::strtoul(argv[1], nullptr, 10)) : 512u};
	run_width<char>(n);
	run_width<char8_t>(n);
	run_width<char16_t>(n);
	run_width<char32_t>(n);
	run_width<wchar_t>(n);
	terminal_byte_pairs<char, eol::lf>();
	terminal_byte_pairs<char, eol::cr>();
	terminal_byte_pairs<char8_t, eol::lf>();
	terminal_byte_pairs<char8_t, eol::cr>();
	dword_vector_pairs<eol::mixed, eol::crlf>();
	dword_vector_pairs<eol::crlf, eol::lf>();
	dword_vector_pairs<eol::crlf, eol::cr>();
	bounded_overlap<char, eol::cr, eol::lf>();
	bounded_overlap<char, eol::lf, eol::cr>();
	bounded_overlap<char16_t, eol::cr, eol::lf>();
	bounded_overlap<char16_t, eol::lf, eol::cr>();
	bounded_overlap<char32_t, eol::cr, eol::lf>();
	bounded_overlap<char32_t, eol::lf, eol::cr>();
	bounded_overlap<char, eol::lf, eol::lf>();
	bounded_overlap<char16_t, eol::lf, eol::lf>();
	bounded_overlap<char32_t, eol::lf, eol::lf>();
	dword_contraction_masks<eol::crlf, eol::cr>();
	dword_contraction_masks<eol::crlf, eol::lf>();
	dword_contraction_masks<eol::mixed, eol::cr>();
	dword_contraction_masks<eol::mixed, eol::lf>();
	fixed_contraction_windows<char, eol::lf>();
	fixed_contraction_windows<char, eol::cr>();
	fixed_contraction_windows<char8_t, eol::lf>();
	fixed_contraction_windows<char8_t, eol::cr>();
	fixed_contraction_windows<char16_t, eol::lf>();
	fixed_contraction_windows<char16_t, eol::cr>();
	::std::printf("%u EOL oracle cases\n", n * 50u);
}
