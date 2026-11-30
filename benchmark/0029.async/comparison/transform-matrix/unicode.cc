#include <fast_io_utf.h>
#include <simdutf.h>
#include <algorithm>
#include <array>
#include <bit>
#include <charconv>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <dlfcn.h>
#include <random>
#include <string_view>
#include <sys/mman.h>
#include <vector>
#include "meter.h"

namespace
{
namespace cv = ::fast_io::details::codecvt;
using scheme = ::fast_io::encoding_scheme;
using code = cv::unicode_status;
using legacy_fn = std::size_t (*)(unsigned, void const *, std::size_t, void *, std::size_t);
legacy_fn legacy;
legacy_fn candidate;

/** @brief Calls the upstream validating implementation selected for the current CPU. Count on failure is the source position. */
template <typename F, typename T>
simdutf::result upstream(F const *p, std::size_t n, T *out)
{
	if constexpr (sizeof(F) == 1 && sizeof(T) == 2)
	{
		return simdutf::convert_utf8_to_utf16_with_errors(p, n, out);
	}
	else if constexpr (sizeof(F) == 1)
	{
		return simdutf::convert_utf8_to_utf32_with_errors(p, n, out);
	}
	else if constexpr (sizeof(F) == 2 && sizeof(T) == 1)
	{
		return simdutf::convert_utf16_to_utf8_with_errors(p, n, out);
	}
	else if constexpr (sizeof(F) == 2)
	{
		return simdutf::convert_utf16_to_utf32_with_errors(p, n, out);
	}
	else if constexpr (sizeof(T) == 1)
	{
		return simdutf::convert_utf32_to_utf8_with_errors(p, n, out);
	}
	else
	{
		return simdutf::convert_utf32_to_utf16_with_errors(p, n, out);
	}
}

/** @brief Fails the experiment with enough information to reproduce one deterministic input. */
[[noreturn]] void failure(char const *which, unsigned pair, std::size_t n, std::size_t a, std::size_t b)
{
	std::fprintf(stderr, "%s pair=%u n=%zu own=%zu reference=%zu\n", which, pair, n, a, b);
	std::exit(1);
}

/** @brief Provides readable and writable storage between two inaccessible pages. */
template <typename T>
struct guard
{
	std::size_t page{static_cast<std::size_t>(sysconf(_SC_PAGESIZE))};
	std::size_t bytes;
	void *address;
	T *begin;
	T *end;

	/** @brief Rounds the requested storage to complete pages and leaves both adjacent pages protected. */
	explicit guard(std::size_t units = 1)
		: bytes{(units * sizeof(T) + page - 1) / page * page},
		  address{mmap(nullptr, bytes + 2 * page, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0)}
	{
		if (address == MAP_FAILED)
		{
			std::abort();
		}
		auto data{static_cast<char *>(address) + page};
		begin = reinterpret_cast<T *>(data);
		end = reinterpret_cast<T *>(data + bytes);
		if (mprotect(data, bytes, PROT_READ | PROT_WRITE))
		{
			std::abort();
		}
	}

	/** @brief Releases the data and guard pages together. */
	~guard()
	{
		munmap(address, bytes + 2 * page);
	}
};

/** @brief Prepares independently encoded input for every width, including all scalar values on the exhaustive pass. */
template <typename T>
std::vector<T> from_scalars(std::vector<char32_t> const &s)
{
	if constexpr (sizeof(T) == 4)
	{
		return s;
	}
	else
	{
		std::vector<T> out(4 * s.size() + 8);
		auto r{upstream(s.data(), s.size(), out.data())};
		if (r.error != simdutf::SUCCESS)
		{
			std::abort();
		}
		out.resize(r.count);
		return out;
	}
}

/** @brief Checks strict errors against simdutf, including the valid prefix and the physical guard after the output. */
template <typename F, typename T>
void differential(unsigned pair, F const *p, std::size_t n, std::vector<T> &expected, std::vector<T> &output)
{
	auto ref{upstream(p, n, expected.data())};
	auto r{cv::unicode_convert<scheme::utf, scheme::utf, false>(p, p + n, output.data(), output.size())};
	auto consumed{static_cast<std::size_t>(r.input - p)}, written{static_cast<std::size_t>(r.output - output.data())};
	bool ok{r.status == code::complete};
	if (ok != (ref.error == simdutf::SUCCESS) || (ok ? written : consumed) != ref.count)
	{
		failure("error cursor", pair, n, ok ? written : consumed, ref.count);
	}
	if (!ok)
	{
		ref = upstream(p, consumed, expected.data());
		if (ref.error != simdutf::SUCCESS)
		{
			failure("prefix validity", pair, n, consumed, ref.count);
		}
	}
	if (written != ref.count || std::memcmp(output.data(), expected.data(), written * sizeof(T)))
	{
		failure("output", pair, n, written, ref.count);
	}
}

/** @brief Derives replacement text from the upstream decoder in native code-unit order. */
template <typename F>
std::vector<char32_t> replacement_scalars(F const *p, std::size_t n)
{
	std::vector<char32_t> scalars;
	if constexpr (sizeof(F) == 1)
	{
		std::vector<char16_t> tmp(n + 1);
		auto size{simdutf::convert_utf8_to_utf16_with_replacement(p, n, tmp.data())};
		scalars.resize(size + 1);
		auto result{upstream(tmp.data(), size, scalars.data())};
		scalars.resize(result.count);
	}
	else if constexpr (sizeof(F) == 2)
	{
		std::vector<char> tmp(3 * n + 1);
		auto size{simdutf::convert_utf16_to_utf8_with_replacement(p, n, tmp.data())};
		scalars.resize(size + 1);
		auto result{upstream(tmp.data(), size, scalars.data())};
		scalars.resize(result.count);
	}
	else
	{
		for (std::size_t i{}; i != n; ++i)
		{
			auto v{p[i]};
			scalars.push_back(v > 0x10ffffu || (v >= 0xd800u && v <= 0xdfffu) ? 0xfffdu : v);
		}
	}
	return scalars;
}

/** @brief Checks all source splits against the same independently replaced complete message. */
template <typename F, typename T>
void replacement(unsigned pair, F const *p, std::size_t n)
{
	auto expected{from_scalars<T>(replacement_scalars(p, n))};
	std::vector<T> actual(4 * n + 8);
	auto verify = [&](T const *last) {
		if (last - actual.data() != static_cast<std::ptrdiff_t>(expected.size()) ||
			std::memcmp(actual.data(), expected.data(), expected.size() * sizeof(T)))
		{
			failure("maximal subpart", pair, n, static_cast<std::size_t>(last - actual.data()), expected.size());
		}
	};
	verify(cv::general_code_cvt_full<scheme::utf, scheme::utf>(p, p + n, actual.data()));
	for (std::size_t k{}; k <= n; ++k)
	{
		::fast_io::basic_utf_mb_state<F> state{};
		auto q{cv::general_code_cvt<scheme::utf, scheme::utf>(state, p, p + k, actual.data())};
		q = cv::general_code_cvt<scheme::utf, scheme::utf>(state, p + k, p + n, q);
		if (state)
		{
			q += ::fast_io::get_utf_code_units(0xfffd, q);
		}
		verify(q);
	}
}

/** @brief Exercises all legal scalars, targeted corruption at every SIMD lane, random invalid units and exact output capacities. */
template <typename F, typename T>
void correct(unsigned pair)
{
	std::vector<char32_t> all;
	for (char32_t cp{}; cp < 0x110000u; ++cp)
	{
		if (cp < 0xd800u || cp >= 0xe000u)
		{
			all.push_back(cp);
		}
	}
	auto input{from_scalars<F>(all)};
	std::vector<T> ref(input.size() * 4 + 8), actual(ref.size());
	differential(pair, input.data(), input.size(), ref, actual);
	std::mt19937 generator(651823u + pair);
	std::vector<char32_t> seeds{0, 0x41, 0x7f, 0x80, 0x7ff, 0x800, 0x6c49, 0xd7ff, 0xe000, 0xffff, 0x10000, 0x1f642, 0x10ffff};
	auto src{from_scalars<F>(seeds)};
	std::array<F, 160> sample{};
	constexpr unsigned bad8[]{0, 0x41, 0x7f, 0x80, 0x9f, 0xa0, 0xbf, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xed, 0xef, 0xf0, 0xf4, 0xf5, 0xff};
	for (unsigned i{}; i != 6000; ++i)
	{
		auto n{1u + generator() % sample.size()};
		for (unsigned j{}; j != n; ++j)
		{
			sample[j] = src[j % src.size()];
		}
		auto index{i % n};
		if constexpr (sizeof(F) == 1)
		{
			sample[index] = static_cast<F>(bad8[generator() % std::size(bad8)]);
		}
		else if constexpr (sizeof(F) == 2)
		{
			sample[index] = static_cast<F>(0xd700u + generator() % 0xa00u);
		}
		else
		{
			sample[index] = static_cast<F>(i & 1u ? 0xd800u + generator() % 2048u : 0x110000u + generator() % 2048u);
		}
		differential(pair, sample.data(), n, ref, actual);
		if (i < 256)
		{
			replacement<F, T>(pair, sample.data(), n);
		}
	}
	guard<F> in;
	guard<T> out;
	constexpr std::size_t vector_capacities[]{63, 64, 65, 95, 96, 97, 127, 128, 129, 191, 192, 193, 255, 256, 257};
	constexpr std::size_t capacity_count{33 + std::size(vector_capacities)};
	constexpr std::size_t lengths{129};
	constexpr auto canary{static_cast<T>(0xccu)};
	for (std::size_t n{}; n != lengths; ++n)
	{
		F *p{in.end - n};
		for (std::size_t i{}; i != n; ++i)
		{
			p[i] = src[i % src.size()];
		}
		for (std::size_t index{}; index != capacity_count; ++index)
		{
			auto space{index < 33 ? index : vector_capacities[index - 33]};
			auto first{out.end - space};
			// Include the worst-case SIMD budgets and check the part of the physical span outside the logical output.
			std::fill(first - 1, out.end, canary);
			auto r{cv::unicode_convert<scheme::utf, scheme::utf, false>(p, p + n, first, space)};
			auto count{static_cast<std::size_t>(r.input - p)};
			auto golden{upstream(p, count, ref.data())};
			if (golden.error != simdutf::SUCCESS || r.output - first != static_cast<std::ptrdiff_t>(golden.count) ||
				std::memcmp(first, ref.data(), golden.count * sizeof(T)))
			{
				failure("bounded prefix", pair, n, count, space);
			}
			if (first[-1] != canary || !std::all_of(r.output, out.end, [](T unit) { return unit == canary; }))
			{
				failure("writes outside the logical output", pair, n, count, space);
			}
			if (r.status == code::output_full)
			{
				auto one{cv::unicode_decode<scheme::utf>(r.input, n - count)};
				if (one.status != code::complete || cv::unicode_width<T>(one.value) <= static_cast<std::size_t>(out.end - r.output))
				{
					failure("premature output full", pair, n, count, space);
				}
			}
		}
	}
	std::fprintf(stderr, "verified pair %u, 1112064 scalar values, 6000 corruptions, %zu guarded capacities\n",
		pair, lengths * capacity_count);
}

/** @brief Identifies a random input independently of the number of earlier trials. */
struct random_trial
{
	std::uint64_t seed;
	std::size_t index;
	unsigned pair;
};

/** @brief Reports enough information to replay a failed case at the same byte order and capacity. */
[[noreturn]] void random_failure(random_trial trial, char const *test, scheme from, scheme to,
	bool replace, std::size_t size, std::size_t capacity)
{
	std::fprintf(stderr, "%s seed=%llu case=%zu pair=%u from=%u to=%u replace=%d units=%zu room=%zu\n",
		test, static_cast<unsigned long long>(trial.seed), trial.index, trial.pair, static_cast<unsigned>(from),
		static_cast<unsigned>(to), static_cast<int>(replace), size, capacity);
	std::exit(1);
}

/** @brief Samples every legal region of a UTF-8 width, including the endpoints of each interval. */
char32_t random_scalar(std::mt19937_64 &generator, unsigned width)
{
	constexpr char32_t low[]{0, 0x80, 0x800, 0x10000};
	constexpr char32_t counts[]{0x80, 0x780, 0xf000, 0x100000};
	auto position{static_cast<char32_t>(generator() % counts[width - 1])};
	if ((generator() & 15u) == 0)
	{
		position = generator() & 1u ? 0 : counts[width - 1] - 1u;
	}
	auto scalar{low[width - 1] + position};
	return scalar + (width == 3 && scalar >= 0xd800u ? 0x800u : 0u);
}

/** @brief Builds random valid text, then optionally truncates, overwrites or corrupts it around vector boundaries. */
template <typename T>
std::vector<T> random_input(random_trial trial, std::mt19937_64 &generator)
{
	constexpr std::size_t edges[]{0, 1, 2, 3, 7, 15, 16, 17, 31, 32, 33, 63, 64, 65,
		127, 128, 129, 255, 256, 257, 511, 512, 513, 1023, 1024, 1025, 4095, 4096};
	auto shape{trial.index % 8u};
	auto length_class{trial.index / 48u % 8u};
	std::size_t length{64u + static_cast<std::size_t>(generator() % 448u)};
	if (length_class == 0)
	{
		length = edges[generator() % std::size(edges)];
	}
	else if (length_class == 1)
	{
		length = 2048u + static_cast<std::size_t>(generator() % 2049u);
	}
	unsigned pattern[4]{};
	for (auto &width : pattern)
	{
		width = 1u + static_cast<unsigned>(generator() % 4u);
	}
	std::vector<char32_t> points;
	points.reserve(length);
	unsigned run_width{};
	unsigned run_left{};
	for (std::size_t i{}; i < length; ++i)
	{
		unsigned width{1u + static_cast<unsigned>(generator() % 4u)};
		if (shape < 4)
		{
			width = static_cast<unsigned>(shape) + 1u;
		}
		else if (shape == 5)
		{
			width = pattern[i % std::size(pattern)];
		}
		else if (shape == 6)
		{
			if (run_left == 0)
			{
				run_left = 1u + static_cast<unsigned>(generator() % 129u);
				run_width = width;
			}
			width = run_width;
			--run_left;
		}
		else if (shape == 7 && (generator() & 7u) < 5u)
		{
			width = 1;
		}
		points.push_back(random_scalar(generator, width));
	}
	auto input{from_scalars<T>(points)};
	auto fault{trial.index / 8u % 6u};
	if (input.empty() || fault == 0)
	{
		return input;
	}
	if (fault == 1)
	{
		// Cut through any scalar, including the final one, without appending a terminator.
		input.resize(generator() % input.size());
		return input;
	}
	auto offset{static_cast<std::size_t>(generator() % input.size())};
	if (fault == 2 || fault == 3)
	{
		if (fault == 2)
		{
			offset = std::min(edges[generator() % std::size(edges)], input.size() - 1u);
		}
		// Include malformed sequences whose first byte and violating byte can span a vector boundary.
		if constexpr (sizeof(T) == 1)
		{
			constexpr unsigned char malformed[][4]{{0xed, 0xbf, 0xbf, 0x41}, {0xed, 0xa0, 0x80, 0x41},
				{0xe0, 0x9f, 0xbf, 0x41}, {0xf4, 0x90, 0x80, 0x80}, {0xe1, 0xa0, 0x41, 0x41},
				{0xf1, 0x80, 0x80, 0x41}, {0xc0, 0x80, 0x80, 0x80}, {0x80, 0xff, 0x41, 0x41}};
			auto const &bytes{malformed[generator() % std::size(malformed)]};
			for (std::size_t i{}; i < std::min(std::size(bytes), input.size() - offset); ++i)
			{
				input[offset + i] = static_cast<T>(bytes[i]);
			}
		}
		else if constexpr (sizeof(T) == 2)
		{
			input[offset] = static_cast<T>(0xd800u + generator() % 0x800u);
			if (offset + 1 < input.size())
			{
				input[offset + 1] = static_cast<T>(generator() % 0xd800u);
			}
		}
		else
		{
			input[offset] = static_cast<T>(generator() & 1u ? 0xd800u + generator() % 0x800u : 0x110000u + generator() % 0x100000u);
		}
	}
	else
	{
		auto count{fault == 4 ? 1u + generator() % 8u : 1u + generator() % (input.size() - offset)};
		// A long burst exercises error recovery after previously successful SIMD tiles.
		for (std::size_t i{}; i < std::min<std::size_t>(count, input.size() - offset); ++i)
		{
			input[offset + i] = static_cast<T>(generator());
		}
	}
	return input;
}

/** @brief Serializes one native unit as the requested byte order without calling the SIMD implementation. */
template <scheme Order, typename T>
T wire_unit(T value) noexcept
{
	if constexpr (sizeof(T) > 1 && Order != scheme::utf)
	{
		auto bytes{std::bit_cast<std::array<unsigned char, sizeof(T)>>(value)};
		std::reverse(bytes.begin(), bytes.end());
		return std::bit_cast<T>(bytes);
	}
	return value;
}

/** @brief Runs the existing scalar primitives on native units to model bounded progress without SIMD dispatch. */
template <bool Replace, typename F, typename T>
cv::unicode_progress<F, T> scalar_reference(F const *p, F const *end, T *out, std::size_t room)
{
	while (p != end)
	{
		auto scalar{cv::unicode_decode<scheme::utf>(p, static_cast<std::size_t>(end - p))};
		if (scalar.status != code::complete)
		{
			if (!Replace || scalar.status == code::incomplete)
			{
				return {p, out, scalar.status};
			}
			scalar.value = 0xfffdu;
		}
		auto width{cv::unicode_width<T>(scalar.value)};
		if (width > room)
		{
			return {p, out, code::output_full};
		}
		cv::unicode_emit<scheme::utf>(scalar.value, width, out);
		p += scalar.units;
		out += width;
		room -= width;
	}
	return {p, out, code::complete};
}

/** @brief Checks strict and replacing cursors plus all bytes outside the logical output at random guard-page offsets. */
template <scheme A, scheme B, typename F, typename T>
void random_order(random_trial trial, std::vector<F> const &input, std::vector<T> const &replacement,
	std::vector<T> &expected, guard<F> &source, guard<T> &dest, std::mt19937_64 &generator)
{
	auto n{input.size()};
	auto p{generator() & 1u ? source.end - n : source.begin};
	std::transform(input.begin(), input.end(), p, wire_unit<A, F>);
	auto maximum{expected.size()};
	std::size_t capacities[]{maximum, replacement.size(), replacement.empty() ? 0 : replacement.size() - 1,
		static_cast<std::size_t>(generator() % maximum),
		static_cast<std::size_t>(generator() % 129u)};
	for (auto room : capacities)
	{
		auto gap{generator() & 1u ? 0u : generator() % 32u};
		auto q{dest.end - room - gap};
		auto check = [&]<bool Replace>() {
			auto canary{static_cast<T>(generator())};
			std::fill(q - 1, dest.end, canary);
			auto ref{scalar_reference<Replace>(input.data(), input.data() + n, expected.data(), room)};
			auto count{ref.output - expected.data()};
			auto result{cv::unicode_convert<A, B, Replace>(p, p + n, q, room)};
			if (result.status != ref.status || result.input != p + (ref.input - input.data()) || result.output != q + count)
			{
				random_failure(trial, "bounded progress", A, B, Replace, n, room);
			}
			if (!std::equal(expected.data(), ref.output, q, [](T native, T wire) { return wire_unit<B>(native) == wire; }))
			{
				random_failure(trial, "bounded content", A, B, Replace, n, room);
			}
			if (q[-1] != canary || !std::all_of(result.output, dest.end, [canary](T v) { return v == canary; }))
			{
				random_failure(trial, "write outside logical output", A, B, Replace, n, room);
			}
		};
		check.template operator()<false>();
		check.template operator()<true>();
	}

	// Compare a stream fragmented independently of scalar boundaries against a complete upstream conversion.
	auto q{dest.end - replacement.size()};
	auto written{q};
	::fast_io::basic_utf_mb_state<F> state{};
	for (std::size_t i{}; i != n;)
	{
		auto next{i + std::min<std::size_t>(n - i, 1u + generator() % 131u)};
		written = cv::general_code_cvt<A, B>(state, p + i, p + next, written);
		i = next;
	}
	if (state)
	{
		auto width{cv::unicode_width<T>(0xfffdu)};
		if (written != dest.end - width)
		{
			random_failure(trial, "streaming tail", A, B, true, n, replacement.size());
		}
		cv::unicode_emit<B>(0xfffdu, width, written);
		written += width;
	}
	if (written != dest.end ||
		!std::equal(replacement.begin(), replacement.end(), q, [](T native, T wire) { return wire_unit<B>(native) == wire; }))
	{
		random_failure(trial, "streaming content", A, B, true, n, replacement.size());
	}
}

/** @brief Checks the six width pairs independently with both physical byte orders and exact upstream replacement. */
template <typename F, typename T>
void random_pair(unsigned pair, std::uint64_t seed, std::size_t start, std::size_t count)
{
	guard<F> source(4u * 4096u + 1u);
	guard<T> dest(16u * 4096u + 256u);
	for (std::size_t i{}; i != count; ++i)
	{
		random_trial trial{seed, start + i, pair};
		std::mt19937_64 generator(seed ^ (0x9e3779b97f4a7c15ull * (trial.index + 1u)) ^ pair);
		auto input{random_input<F>(trial, generator)};
		std::vector<T> expected(4u * input.size() + 1u), actual(expected.size());
		// The upstream strict result also checks the unchanged scalar model's native meaning.
		auto golden{upstream(input.data(), input.size(), expected.data())};
		auto scalar{scalar_reference<false>(input.data(), input.data() + input.size(), actual.data(), actual.size())};
		bool valid{scalar.status == code::complete};
		auto written{static_cast<std::size_t>(scalar.output - actual.data())};
		if (valid != (golden.error == simdutf::SUCCESS) ||
			(valid ? written : static_cast<std::size_t>(scalar.input - input.data())) != golden.count)
		{
			random_failure(trial, "scalar and simdutf error cursor", scheme::utf, scheme::utf, false, input.size(), expected.size());
		}
		if (!valid)
		{
			golden = upstream(input.data(), static_cast<std::size_t>(scalar.input - input.data()), expected.data());
		}
		if (golden.error != simdutf::SUCCESS || written != golden.count || !std::equal(actual.data(), scalar.output, expected.data()))
		{
			random_failure(trial, "scalar and simdutf strict content", scheme::utf, scheme::utf, false, input.size(), expected.size());
		}
		auto replaced{from_scalars<T>(replacement_scalars(input.data(), input.size()))};
		auto exercise = [&]<scheme A, scheme B>() {
			random_order<A, B>(trial, input, replaced, expected, source, dest, generator);
		};
		if constexpr (sizeof(F) == 1)
		{
			exercise.template operator()<scheme::utf, scheme::utf_le>();
			exercise.template operator()<scheme::utf, scheme::utf_be>();
		}
		else if constexpr (sizeof(T) == 1)
		{
			exercise.template operator()<scheme::utf_le, scheme::utf>();
			exercise.template operator()<scheme::utf_be, scheme::utf>();
		}
		else
		{
			exercise.template operator()<scheme::utf_le, scheme::utf_le>();
			exercise.template operator()<scheme::utf_le, scheme::utf_be>();
			exercise.template operator()<scheme::utf_be, scheme::utf_le>();
			exercise.template operator()<scheme::utf_be, scheme::utf_be>();
		}
	}
	std::fprintf(stderr, "random seed=%llu start=%zu pair=%u inputs=%zu verified\n",
		static_cast<unsigned long long>(seed), start, pair, count);
}

/** @brief Measures bounded fast_io conversions and upstream simdutf with error locations on identical valid input. */
template <typename F, typename T>
void measure(unsigned pair, unsigned corpus, std::vector<char32_t> const &points, unsigned round, int meter)
{
	auto input{from_scalars<F>(points)};
	auto expected{from_scalars<T>(points)};
	std::vector<T> out(expected.size() + 32);
	auto n{input.size()}, bytes{n * sizeof(F)};
	unsigned repeats{static_cast<unsigned>(std::max<std::size_t>(1, (4u << 20) / bytes))};
	char const *names[]{"fast_io", "simdutf", "prior"};
	for (unsigned order{}; order != 3; ++order)
	{
		auto who{(order + pair + corpus + round) % 3};
		std::size_t written{};
		auto measurement{matrix_begin(meter)};
		for (unsigned i{}; i != repeats; ++i)
		{
			asm volatile("" ::: "memory");
			if (who == 0)
			{
				if (candidate)
				{
					written = candidate(pair, input.data(), n, out.data(), expected.size());
				}
				else
				{
					auto r{cv::unicode_convert<scheme::utf, scheme::utf, false>(input.data(), input.data() + n, out.data(), expected.size())};
					if (r.status != code::complete)
					{
						std::abort();
					}
					written = static_cast<std::size_t>(r.output - out.data());
				}
			}
			else if (who == 1)
			{
				written = upstream(input.data(), n, out.data()).count;
			}
			else
			{
				written = legacy(pair, input.data(), n, out.data(), expected.size());
			}
		}
		auto cycles{matrix_end(meter, &measurement)};
		auto elapsed{measurement.ns};
		if (written != expected.size() || std::memcmp(out.data(), expected.data(), written * sizeof(T)))
		{
			failure(names[who], pair, n, written, expected.size());
		}
		std::printf("%u,%u,%u,%s,%zu,%u,%llu,%llu,%.5f,%.5f\n", round, pair, corpus, names[who], bytes, repeats,
					static_cast<unsigned long long>(elapsed), static_cast<unsigned long long>(cycles),
					bytes * repeats * 1e9 / elapsed / (1u << 20), static_cast<double>(cycles) / (bytes * repeats));
	}
}

/** @brief Dispatches every distinct width pair with exactly one inherited CPU feature set. */
template <typename Func>
void each(Func f)
{
	f.template operator()<char, char16_t>(0);
	f.template operator()<char, char32_t>(1);
	f.template operator()<char16_t, char>(2);
	f.template operator()<char16_t, char32_t>(3);
	f.template operator()<char32_t, char>(4);
	f.template operator()<char32_t, char16_t>(5);
}
} // namespace

int main(int argc, char **argv)
{
	if (argc >= 2 && std::string_view(argv[1]) == "random")
	{
		std::uint64_t seed{};
		std::size_t count{}, start{};
		auto read = [](std::string_view text, auto &value) {
			auto result{std::from_chars(text.data(), text.data() + text.size(), value)};
			return result.ec == std::errc{} && result.ptr == text.data() + text.size();
		};
		if ((argc != 4 && argc != 5) || !read(argv[2], seed) || !read(argv[3], count) || !count ||
			(argc == 5 && !read(argv[4], start)) || count > SIZE_MAX - start)
		{
			std::fprintf(stderr, "usage: %s random SEED CASES_PER_PAIR [FIRST_CASE]\n", argv[0]);
			return 2;
		}
		each([&]<typename F, typename T>(unsigned pair) { random_pair<F, T>(pair, seed, start, count); });
		return 0;
	}
	if (argc == 2 && std::string_view(argv[1]) == "check")
	{
		each([]<typename F, typename T>(unsigned i) { correct<F, T>(i); });
		return 0;
	}
	if (argc != 3 && argc != 4)
	{
		return 2;
	}
	auto lib{dlopen(argv[2], RTLD_LOCAL | RTLD_NOW)};
	if (!lib)
	{
		std::fprintf(stderr, "%s\n", dlerror());
		return 2;
	}
	legacy = reinterpret_cast<legacy_fn>(dlsym(lib, "fast_io_legacy_utf"));
	if (!legacy)
	{
		return 2;
	}
	if (argc == 4)
	{
		auto comparison{dlopen(argv[3], RTLD_LOCAL | RTLD_NOW)};
		candidate = comparison ? reinterpret_cast<legacy_fn>(dlsym(comparison, "fast_io_legacy_utf")) : nullptr;
		if (!candidate)
		{
			return 2;
		}
	}
	int meter{matrix_meter()};
	char const *selected_rounds{std::getenv("FAST_IO_UNICODE_ROUNDS")};
	unsigned rounds{selected_rounds ? static_cast<unsigned>(std::strtoul(selected_rounds, nullptr, 10)) : 5u};
	if (rounds == 0)
	{
		return 2;
	}
	std::string_view backend{simdutf::get_active_implementation()->name()};
	std::fprintf(stderr, "simdutf backend: %.*s\n", static_cast<int>(backend.size()), backend.data());
	std::puts("round,pair,corpus,provider,input_bytes,repeats,elapsed_ns,cycles,MiB_s,cycles_byte");
	std::vector<char32_t> sets[]{{0x41, 0x37, 0, 0x7f}, {0x80, 0xe9, 0x7ff}, {0x6c49, 0x800, 0xd7ff}, {0x1f642, 0x10000, 0x10ffff}, {0x41, 0x3d, 0x37, 0x20, 0x6c49, 0x5b57, 0x20, 0xe9, 0x1f642, 0x0a}};
	for (unsigned round{}; round != rounds; ++round)
	{
		for (unsigned c{}; c != 6; ++c)
		{
			std::vector<char32_t> points;
			std::mt19937 mix{203194007u};
			for (unsigned i{}; i != 65536; ++i)
			{
				auto const &alphabet{sets[c < 5u ? c : 4u]};
				points.push_back(alphabet[(c == 5u ? mix() : i) % alphabet.size()]);
			}
			each([&]<typename F, typename T>(unsigned i) { measure<F, T>(i, c, points, round, meter); });
		}
	}
	close(meter);
}
