/** @file @brief Compares fragmented UTF wire conversion against ICU and simdutf. */
#include <fast_io_unit/utf.h>
#include <simdutf.h>
#include <unicode/ustring.h>
#include <unicode/uversion.h>

#include <algorithm>
#include <array>
#include <bit>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <source_location>
#include <span>

namespace
{
using ::std::byte;
namespace utf = ::fast_io::transcoders;
using order = ::fast_io::encoding_scheme;
constexpr auto strict = utf::utf_error_policy::strict;
constexpr auto replace = utf::utf_error_policy::replace;
constexpr ::std::size_t input_capacity{160};
constexpr ::std::size_t output_capacity{4 * input_capacity};
constexpr byte sentinel{0xa5};
::std::size_t group{}, strict_errors{}, truncated_errors{}, simdutf_replacements{};
unsigned source_width{}, target_width{};
bool big_endian{};
::std::span<byte const> current_input;

void check(bool ok, ::std::source_location at = ::std::source_location::current())
{
	if (!ok)
	{
		::std::fprintf(stderr, "%s:%u group=%zu source=%u target=%u source_big_endian=%d input=", at.file_name(),
					   at.line(), group, source_width, target_width, static_cast<int>(big_endian));
		for (auto v : current_input)
		{
			::std::fprintf(stderr, "%02x", ::std::to_integer<unsigned>(v));
		}
		::std::fputc('\n', stderr);
		::std::abort();
	}
}

struct random_words
{
	::std::uint64_t state{0x79f41486534327bdu};
	unsigned next() noexcept
	{
		state ^= state >> 12u;
		state ^= state << 25u;
		state ^= state >> 27u;
		return static_cast<unsigned>((state * 0x2545f4914f6cdd1du) >> 32u);
	}
};

template <bool Big, typename T>
void put_unit(byte *out, T unit) noexcept
{
	for (::std::size_t i{}; i < sizeof(T); ++i)
	{
		auto const shift = 8u * (Big ? sizeof(T) - i - 1u : i);
		out[i] = static_cast<byte>(static_cast<unsigned char>(static_cast<::std::uint32_t>(unit) >> shift));
	}
}

template <bool Big, typename T>
T get_unit(byte const *in) noexcept
{
	::std::uint32_t unit{};
	for (::std::size_t i{}; i < sizeof(T); ++i)
	{
		auto const shift = 8u * (Big ? sizeof(T) - i - 1u : i);
		unit |= static_cast<::std::uint32_t>(::std::to_integer<unsigned>(in[i])) << shift;
	}
	return static_cast<T>(unit);
}

template <bool Big, typename From>
::std::span<byte const> make_input(random_words &random, byte *out)
{
	auto p{out};
	auto const count{random.next() % 39u};
	auto const shape{random.next() % 6u};
	for (unsigned i{}; i != count; ++i)
	{
		auto raw{random.next()};
		if (shape == 0)
		{
			put_unit<Big>(p, static_cast<From>(raw));
			p += sizeof(From);
			continue;
		}
		if ((shape == 1 || (shape == 2 && i > 2)) && (raw % 4u != 0u))
		{
			if constexpr (sizeof(From) == 1)
			{
				constexpr ::std::array malformed{0xffu, 0x80u, 0xe1u, 0xe0u, 0xedu, 0xf0u, 0xf4u, 0xc0u};
				*p++ = static_cast<byte>(malformed[(raw >> 5u) % malformed.size()]);
			}
			else
			{
				constexpr ::std::array malformed{0xd800u, 0xdc00u, 0xdfffu, 0x110000u, 0xffffffffu};
				put_unit<Big>(p, static_cast<From>(malformed[(raw >> 5u) % malformed.size()]));
				p += sizeof(From);
			}
			continue;
		}
		unsigned cp = (raw & 3u) == 0 ? raw % 0x80u : (raw >> 2u) % 0x110000u;
		if (cp >= 0xd800u && cp <= 0xdfffu)
		{
			cp = 0x48u;
		}
		if constexpr (sizeof(From) == 1)
		{
			unsigned width{1u + (cp >= 0x80u) + (cp >= 0x800u) + (cp >= 0x10000u)};
			for (unsigned k{width}; k > 1u; --k)
			{
				p[k - 1u] = static_cast<byte>(0x80u | (cp & 0x3fu));
				cp >>= 6u;
			}
			unsigned const marker[]{0u, 0u, 0xc0u, 0xe0u, 0xf0u};
			*p = static_cast<byte>(cp | marker[width]);
			p += width;
		}
		else if constexpr (sizeof(From) == 2)
		{
			if (cp > 0xffffu)
			{
				cp -= 0x10000u;
				put_unit<Big>(p, static_cast<char16_t>(0xd800u + (cp >> 10u)));
				p += 2;
				cp = 0xdc00u + (cp & 0x3ffu);
			}
			put_unit<Big>(p, static_cast<char16_t>(cp));
			p += 2;
		}
		else
		{
			put_unit<Big>(p, static_cast<char32_t>(cp));
			p += 4;
		}
	}
	if (shape == 3 && p - out >= 3)
	{
		p -= 1u + random.next() % 3u;
	}
	return {out, p};
}

struct oracle
{
	::std::array<UChar, 2u * input_capacity + 2u> units{};
	int32_t size{};
	bool valid{};
};

/** @brief Apply ICU to complete physical units, then account for an unfinished wire suffix. */
template <typename From, bool Big>
oracle icu_reference(::std::span<byte const> input, int32_t substitute)
{
	oracle result;
	UErrorCode error = U_ZERO_ERROR;
	int32_t const count{static_cast<int32_t>(input.size() / sizeof(From))};
	bool coalesced_suffix{};
	if constexpr (sizeof(From) == 1)
	{
		u_strFromUTF8WithSub(result.units.data(), static_cast<int32_t>(result.units.size()), &result.size,
							 reinterpret_cast<char const *>(input.data()), count, substitute, nullptr, &error);
	}
	else if constexpr (sizeof(From) == 2)
	{
		::std::array<UChar, input_capacity / 2u> half{};
		for (int32_t i{}; i != count; ++i)
		{
			half[static_cast<::std::size_t>(i)] = get_unit<Big, char16_t>(input.data() + 2 * i);
		}
		if (count)
		{
			auto const last = half[static_cast<::std::size_t>(count - 1)];
			coalesced_suffix = last >= 0xd800u && last <= 0xdbffu;
		}
		::std::array<char, 3 * input_capacity> intermediate{};
		int32_t size{};
		u_strToUTF8WithSub(intermediate.data(), static_cast<int32_t>(intermediate.size()), &size, half.data(), count,
						   substitute, nullptr, &error);
		if (U_SUCCESS(error))
		{
			u_strFromUTF8(result.units.data(), static_cast<int32_t>(result.units.size()), &result.size, intermediate.data(), size,
						  &error);
		}
	}
	else
	{
		::std::array<UChar32, input_capacity / 4u> wide{};
		for (int32_t i{}; i != count; ++i)
		{
			auto const unit{get_unit<Big, ::std::uint32_t>(input.data() + 4 * i)};
			wide[static_cast<::std::size_t>(i)] = ::std::bit_cast<UChar32>(unit);
		}
		u_strFromUTF32WithSub(result.units.data(), static_cast<int32_t>(result.units.size()), &result.size, wide.data(), count,
							  substitute, nullptr, &error);
	}
	check(U_SUCCESS(error) || (substitute < 0 && error == U_INVALID_CHAR_FOUND));
	bool const suffix{input.size() % sizeof(From) != 0};
	if (suffix && !coalesced_suffix && substitute >= 0)
	{
		result.units[static_cast<::std::size_t>(result.size++)] = static_cast<UChar>(substitute);
	}
	result.valid = U_SUCCESS(error) && !(suffix && substitute < 0);
	return result;
}

template <typename To, bool Big>
::std::size_t encode(oracle const &reference, byte *destination)
{
	UErrorCode error = U_ZERO_ERROR;
	int32_t size{};
	if constexpr (sizeof(To) == 1)
	{
		u_strToUTF8(reinterpret_cast<char *>(destination), static_cast<int32_t>(output_capacity), &size,
					reference.units.data(), reference.size, &error);
	}
	else if constexpr (sizeof(To) == 2)
	{
		size = reference.size;
		for (int32_t i{}; i != size; ++i)
		{
			put_unit<Big>(destination + 2 * i, reference.units[static_cast<::std::size_t>(i)]);
		}
	}
	else
	{
		::std::array<UChar32, input_capacity + 1> wide{};
		u_strToUTF32(wide.data(), static_cast<int32_t>(wide.size()), &size, reference.units.data(), reference.size, &error);
		for (int32_t i{}; i != size; ++i)
		{
			put_unit<Big>(destination + 4 * i, static_cast<char32_t>(wide[static_cast<::std::size_t>(i)]));
		}
	}
	check(U_SUCCESS(error));
	return static_cast<::std::size_t>(size) * sizeof(To);
}

/** @brief Uses simdutf for the strict error offset and its matching replacement conversions. */
template <typename From, bool Big>
::std::size_t simdutf_reference(::std::span<byte const> input, oracle const &repaired)
{
	auto const n = input.size() / sizeof(From);
	simdutf::result strict_result{};
	if constexpr (sizeof(From) == 1)
	{
		auto const p{reinterpret_cast<char const *>(input.data())};
		strict_result = simdutf::validate_utf8_with_errors(p, n);
		::std::array<char16_t, input_capacity> half{};
		auto const written{simdutf::convert_utf8_to_utf16_with_replacement(p, n, half.data())};
		check(written == static_cast<::std::size_t>(repaired.size) &&
			  ::std::memcmp(half.data(), repaired.units.data(), written * sizeof(char16_t)) == 0);
		++simdutf_replacements;
	}
	else if constexpr (sizeof(From) == 2)
	{
		::std::array<char16_t, input_capacity / 2u> half{};
		for (::std::size_t i{}; i != n; ++i)
		{
			half[i] = get_unit<Big, char16_t>(input.data() + 2u * i);
		}
		strict_result = simdutf::validate_utf16_with_errors(half.data(), n);
		if (input.size() == n * 2u)
		{
			::std::array<char, output_capacity> out{};
			auto const written{simdutf::convert_utf16_to_utf8_with_replacement(half.data(), n, out.data())};
			::std::array<byte, output_capacity> expected{};
			auto const size{encode<char8_t, false>(repaired, expected.data())};
			check(written == size && ::std::memcmp(out.data(), expected.data(), size) == 0);
			++simdutf_replacements;
		}
	}
	else
	{
		::std::array<char32_t, input_capacity / 4u> wide{};
		for (::std::size_t i{}; i != n; ++i)
		{
			wide[i] = get_unit<Big, char32_t>(input.data() + 4u * i);
		}
		strict_result = simdutf::validate_utf32_with_errors(wide.data(), n);
	}
	return (strict_result.error == simdutf::SUCCESS ? n : strict_result.count) * sizeof(From);
}

/** @brief Verifies retryable bounded output, unaligned cursors and a distinct terminal finish. */
template <typename Engine>
void replacement(random_words &random, ::std::span<byte const> input, ::std::span<byte const> expected, bool fragmented)
{
	Engine engine{};
	::std::array<byte, output_capacity + 3u> output;
	output.fill(sentinel);
	auto const source_end{input.data() + input.size()};
	auto const begin{output.data() + 1u};
	auto const target_end{begin + output_capacity};
	auto p{input.data()};
	auto out{begin};
	while (p != source_end)
	{
		auto remaining{static_cast<::std::size_t>(source_end - p)};
		auto const chunk{fragmented ? (::std::min)(remaining, 1u + static_cast<::std::size_t>(random.next() % 43u)) : remaining};
		auto const end{p + chunk};
		bool retry{};
		while (p != end)
		{
			auto const room{fragmented ? (retry ? 4u : random.next() % 19u) : static_cast<unsigned>(target_end - out)};
			auto const limit{out + (::std::min)(static_cast<::std::size_t>(room), static_cast<::std::size_t>(target_end - out))};
			auto const step{engine.try_process(p, end, out, limit)};
			check(step.input >= p && step.input <= end && step.output >= out && step.output <= limit);
			check(*step.output == sentinel && step.status != utf::utf_status::invalid);
			if (step.status == utf::utf_status::output_full)
			{
				check(step.input != end);
				check(!retry || step.input != p || step.output != out);
				retry = true;
			}
			else
			{
				check(step.input == end);
			}
			p = step.input;
			out = step.output;
		}
	}
	auto const short_finish{::fast_io::operations::transcode_finish(engine, out, out)};
	check(short_finish.to_next == out && (short_finish.status == ::fast_io::transcode_drain_status::need_output) == (engine.pending_bytes() != 0));
	auto const finish{::fast_io::operations::transcode_finish(engine, out, target_end)};
	check(finish.status == ::fast_io::transcode_drain_status::complete && engine.pending_bytes() == 0);
	check(finish.to_next == begin + expected.size() && ::std::memcmp(begin, expected.data(), expected.size()) == 0);
	check(output.front() == sentinel && *finish.to_next == sentinel);
}

template <typename Engine>
void strict_position(::std::span<byte const> input, ::std::span<byte const> prefix, ::std::size_t offset,
					 ::std::size_t chunk)
{
	Engine engine{};
	::std::array<byte, output_capacity + 2u> output;
	output.fill(sentinel);
	auto const begin{output.data() + 1u};
	auto const last{input.data() + input.size()};
	auto out{begin};
	auto p{input.data()};
	while (p != last)
	{
		auto const end{p + (::std::min)(chunk, static_cast<::std::size_t>(last - p))};
		auto const prior{engine.pending_bytes()};
		auto const step{engine.try_process(p, end, out, begin + output_capacity)};
		out = step.output;
		if (step.status == utf::utf_status::invalid)
		{
			auto const first_invalid = step.input == p ? step.input - prior : step.input;
			check(first_invalid == input.data() + offset && offset < input.size());
			break;
		}
		check(step.input == end && step.status != utf::utf_status::output_full);
		p = step.input;
	}
	if (p == last)
	{
		check(input.size() - engine.pending_bytes() == offset);
		if (offset < input.size())
		{
			++truncated_errors;
		}
	}
	check(out == begin + prefix.size() && ::std::memcmp(begin, prefix.data(), prefix.size()) == 0);
	check(output.front() == sentinel && *out == sentinel);
}

template <typename From, typename To, bool Big>
void test_group(random_words &random)
{
	constexpr auto from_order{Big ? order::utf_be : order::utf_le};
	constexpr auto to_order{Big ? order::utf_le : order::utf_be};
	using replacing = utf::utf_wire<From, To, from_order, to_order, replace>;
	using rejecting = utf::utf_wire<From, To, from_order, to_order, strict>;
	::std::array<byte, input_capacity + 1u> source{};
	auto const input{make_input<Big, From>(random, source.data() + 1u)};
	current_input = input;
	source_width = sizeof(From);
	target_width = sizeof(To);
	big_endian = Big;
	oracle const repaired{icu_reference<From, Big>(input, 0xfffd)};
	oracle const strict_oracle{icu_reference<From, Big>(input, U_SENTINEL)};
	auto const first_error{simdutf_reference<From, Big>(input, repaired)};
	check(strict_oracle.valid == (first_error == input.size()));
	if (!strict_oracle.valid)
	{
		++strict_errors;
	}
	::std::array<byte, output_capacity> expected{};
	auto size{encode<To, !Big>(repaired, expected.data())};
	replacement<replacing>(random, input, {expected.data(), size}, false);
	replacement<replacing>(random, input, {expected.data(), size}, true);
	if (!strict_oracle.valid)
	{
		auto const prefix{icu_reference<From, Big>(input.first(first_error), U_SENTINEL)};
		check(prefix.valid);
		size = encode<To, !Big>(prefix, expected.data());
	}
	strict_position<rejecting>(input, {expected.data(), size}, first_error, input_capacity);
	strict_position<rejecting>(input, {expected.data(), size}, first_error, 1u + random.next() % 27u);
}

template <typename F, typename T>
void test_orders(random_words &random)
{
	if ((group / 9u) % 2u == 0)
	{
		test_group<F, T, false>(random);
	}
	else
	{
		test_group<F, T, true>(random);
	}
}
} // namespace

int main(int argc, char **argv)
{
	auto const count{argc == 2 ? static_cast<::std::size_t>(::std::strtoull(argv[1], nullptr, 10)) : 1000000u};
	check(count != 0);
	random_words random;
	for (; group != count; ++group)
	{
		switch (group % 9u)
		{
		case 0:
			test_orders<char8_t, char8_t>(random);
			break;
		case 1:
			test_orders<char8_t, char16_t>(random);
			break;
		case 2:
			test_orders<char8_t, char32_t>(random);
			break;
		case 3:
			test_orders<char16_t, char8_t>(random);
			break;
		case 4:
			test_orders<char16_t, char16_t>(random);
			break;
		case 5:
			test_orders<char16_t, char32_t>(random);
			break;
		case 6:
			test_orders<char32_t, char8_t>(random);
			break;
		case 7:
			test_orders<char32_t, char16_t>(random);
			break;
		case 8:
			test_orders<char32_t, char32_t>(random);
			break;
		}
	}
	::std::printf("%zu random groups, %zu strict errors with exact byte offsets, %zu terminal failures across both chunk plans, "
				  "%zu simdutf replacement comparisons (ICU %s, simdutf %s %s)\n",
				  count, strict_errors, truncated_errors,
				  simdutf_replacements, U_ICU_VERSION, SIMDUTF_VERSION, simdutf::get_active_implementation()->name().data());
}
