/** @file @brief Verifies short mixed UTF-16 packets, exact output bounds, byte order and restart positions. */
#include <fast_io_unit/utf.h>
#include <simdutf.h>
#include <algorithm>
#include <array>
#include <bit>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace
{
namespace cv = ::fast_io::details::codecvt;
using scheme = ::fast_io::encoding_scheme;
using status = cv::unicode_status;
constexpr char32_t sentinel{0xadefcab2u};
constexpr unsigned maximum_units{128};

struct packet
{
	::std::array<char16_t, maximum_units> units{};
	unsigned count{};
};

/** @brief Generates a numeric unit with the requested in-memory byte order without relying on a library conversion. */
template <scheme Order, typename T>
T encoded(unsigned value)
{
	::std::array<unsigned char, sizeof(T)> bytes{};
	for (unsigned i{}; i < sizeof(T); ++i)
	{
		auto shift{Order == scheme::utf_le ? i : static_cast<unsigned>(sizeof(T) - 1u) - i};
		bytes[i] = static_cast<unsigned char>(value >> (8u * shift));
	}
	return ::std::bit_cast<T>(bytes);
}

/** @brief Independently decodes a bounded UTF-16 prefix and compares every committed or still untouched UTF-32 unit. */
template <scheme In, scheme Out, bool Replace>
void check(packet const &test, unsigned limit)
{
	::std::array<char16_t, maximum_units> wire;
	::std::array<char32_t, maximum_units + 2u> expected, actual;
	expected.fill(sentinel);
	actual.fill(sentinel);
	for (unsigned i{}; i < test.count; ++i)
	{
		wire[i] = encoded<In, char16_t>(test.units[i]);
	}
	unsigned consumed{}, written{};
	auto code{status::complete};
	while (consumed < test.count)
	{
		unsigned value{test.units[consumed]}, units{1};
		if (0xd800u <= value && value <= 0xdfffu)
		{
			if (value < 0xdc00u && consumed + 1u == test.count)
			{
				code = status::incomplete;
				break;
			}
			unsigned low{consumed + 1u < test.count ? static_cast<unsigned>(test.units[consumed + 1u]) : 0u};
			if (value < 0xdc00u && 0xdc00u <= low && low <= 0xdfffu)
			{
				value = 0x10000u + 1024u * (value - 0xd800u) + (low - 0xdc00u);
				units = 2;
			}
			else if constexpr (Replace)
			{
				value = 0xfffdu;
			}
			else
			{
				code = status::invalid;
				break;
			}
		}
		if (written == limit)
		{
			code = status::output_full;
			break;
		}
		expected[1u + written++] = encoded<Out, char32_t>(value);
		consumed += units;
	}
	auto result{cv::unicode_convert<In, Out, Replace>(wire.data(), wire.data() + test.count, actual.data() + 1, limit)};
	if (result.status != code || result.input != wire.data() + consumed || result.output != actual.data() + 1u + written || expected != actual)
	{
		::std::fprintf(stderr, "UTF-16 bounded mismatch, input units %u, room %u, consumed %u, written %u\n", test.count, limit, consumed, written);
		::std::abort();
	}
}

/** @brief Compares the native strict result with simdutf, including the first malformed or incomplete input offset. */
void check_reference(packet const &in)
{
	::std::array<char32_t, maximum_units + 2u> ours{}, theirs{};
	auto a{cv::unicode_convert<scheme::utf, scheme::utf, false>(in.units.data(), in.units.data() + in.count, ours.data(), ours.size())};
	auto b{simdutf::convert_utf16_to_utf32_with_errors(in.units.data(), in.count, theirs.data())};
	if (b.error == simdutf::SUCCESS)
	{
		if (a.status != status::complete || a.input != in.units.data() + in.count || a.output != ours.data() + b.count ||
			!::std::equal(theirs.begin(), theirs.begin() + b.count, ours.begin()))
		{
			::std::abort();
		}
	}
	else if (a.status == status::complete || a.input != in.units.data() + b.count)
	{
		::std::abort();
	}
}

/** @brief Tests every source/destination byte order under strict and replacement policies with an exact capacity. */
void exercise(packet const &p, unsigned room)
{
	check<scheme::utf_le, scheme::utf_le, false>(p, room);
	check<scheme::utf_le, scheme::utf_le, true>(p, room);
	check<scheme::utf_le, scheme::utf_be, false>(p, room);
	check<scheme::utf_le, scheme::utf_be, true>(p, room);
	check<scheme::utf_be, scheme::utf_le, false>(p, room);
	check<scheme::utf_be, scheme::utf_le, true>(p, room);
	check<scheme::utf_be, scheme::utf_be, false>(p, room);
	check<scheme::utf_be, scheme::utf_be, true>(p, room);
}

void check_all_capacities(packet const &p)
{
	check_reference(p);
	for (unsigned room{}; room <= p.count; ++room)
	{
		exercise(p, room);
	}
}

/** @brief Runs the byte stream at unaligned input and output addresses with exact output sentinels. */
template <scheme In, scheme Out>
void check_wire(packet const &p, unsigned room)
{
	::std::array<char16_t, maximum_units> words;
	for (unsigned i{}; i < p.count; ++i)
	{
		words[i] = encoded<In, char16_t>(p.units[i]);
	}
	::std::array<char32_t, maximum_units> units;
	auto const reference{cv::unicode_convert<In, Out, false>(words.data(), words.data() + p.count, units.data(), room)};
	if (reference.status == status::incomplete)
	{
		return;
	}
	constexpr ::std::byte marker{0x9fu};
	alignas(char16_t) ::std::array<::std::byte, maximum_units * sizeof(char16_t) + 1u> source;
	alignas(char32_t) ::std::array<::std::byte, maximum_units * sizeof(char32_t) + 2u> output;
	::std::array<::std::byte, maximum_units * sizeof(char32_t) + 2u> expected;
	output.fill(marker);
	expected.fill(marker);
	::std::memcpy(source.data() + 1, words.data(), p.count * sizeof(char16_t));
	auto const consumed{static_cast<::std::size_t>(reference.input - words.data()) * sizeof(char16_t)};
	auto const written{static_cast<::std::size_t>(reference.output - units.data()) * sizeof(char32_t)};
	::std::memcpy(expected.data() + 1, units.data(), written);
	::fast_io::transcoders::utf_wire<char16_t, char32_t, In, Out> engine{};
	auto const actual{engine.try_process(source.data() + 1, source.data() + 1 + p.count * sizeof(char16_t),
										output.data() + 1, output.data() + 1 + room * sizeof(char32_t))};
	if (actual.status != reference.status || actual.input != source.data() + 1 + consumed ||
		actual.output != output.data() + 1 + written || output != expected)
	{
		::std::abort();
	}
}

/** @brief Resumes a BMP code unit before converting an exact-size packet and its trailing byte. */
template <scheme In, scheme Out>
void check_wire_split_bmp()
{
	constexpr unsigned count{65u};
	::std::array<char16_t, count> words;
	::std::array<char32_t, count> units;
	for (unsigned i{}; i != count; ++i)
	{
		auto value{0x4e00u + i * 67u};
		words[i] = encoded<In, char16_t>(value);
		units[i] = encoded<Out, char32_t>(value);
	}
	constexpr ::std::byte marker{0x9fu};
	alignas(char16_t) ::std::array<::std::byte, sizeof(words) + 1u> input;
	alignas(char32_t) ::std::array<::std::byte, sizeof(units) + 2u> output;
	output.fill(marker);
	auto first{input.data() + 1};
	auto out{output.data() + 1};
	auto end{out + sizeof(units)};
	::std::memcpy(first, words.data(), sizeof(words));
	::fast_io::transcoders::utf_wire<char16_t, char32_t, In, Out> engine{};
	auto one{engine.try_process(first, first + 1, out, end)};
	auto blocked{engine.try_process(first + 1, first + 129, out, out + 3)};
	if (one.status != status::incomplete || one.input != first + 1 || one.output != out ||
		blocked.status != status::output_full || blocked.input != first + 1 || blocked.output != out ||
		engine.pending_bytes() != 1 || !::std::all_of(output.begin(), output.end(), [](::std::byte b) { return b == marker; }))
	{
		::std::abort();
	}
	auto middle{engine.try_process(first + 1, first + 129, out, end)};
	if (middle.status != status::incomplete || middle.input != first + 129 || middle.output != end - sizeof(char32_t) ||
		engine.pending_bytes() != 1 || *middle.output != marker)
	{
		::std::abort();
	}
	auto last{engine.try_process(middle.input, first + sizeof(words), middle.output, end)};
	if (last.status != status::complete || last.input != first + sizeof(words) || last.output != end ||
		engine.pending_bytes() != 0 || output.front() != marker || output.back() != marker ||
		::std::memcmp(out, units.data(), sizeof(units)))
	{
		::std::abort();
	}
}

/** @brief Enumerates every eight-lane combination of BMP, high surrogate and low surrogate at every destination length. */
void exhaust()
{
	constexpr char16_t classes[]{0x800u, 0xd83du, 0xde42u};
	for (unsigned pattern{}; pattern != 6561u; ++pattern)
	{
		packet p{};
		p.count = 8;
		auto digits{pattern};
		for (unsigned i{}; i != 8; ++i)
		{
			p.units[i] = classes[digits % 3u];
			digits /= 3u;
		}
		check_all_capacities(p);
	}
}

/** @brief Checks widening across vector and dispatch boundaries with dense and sparse surrogate pairs. */
void check_widening_boundaries()
{
	for (auto count : {8u, 16u, 17u, 31u, 32u, 33u, 63u, 64u, 65u, 70u, 96u, 127u, maximum_units})
	{
		packet p{};
		p.count = count;
		for (unsigned i{}; i < count; ++i)
		{
			p.units[i] = static_cast<char16_t>((i & 1u) ? 0xde42u : 0xd83du);
		}
		check_all_capacities(p);
		for (unsigned i{}; i < count; ++i)
		{
			p.units[i] = static_cast<char16_t>(0x4e00u + i);
		}
		if (count == 16u || count == 64u)
		{
			for (auto room : {count - 1u, count, count + 1u})
			{
				check_wire<scheme::utf_le, scheme::utf_le>(p, room);
				check_wire<scheme::utf_le, scheme::utf_be>(p, room);
				check_wire<scheme::utf_be, scheme::utf_le>(p, room);
				check_wire<scheme::utf_be, scheme::utf_be>(p, room);
			}
		}
		for (unsigned i{7}; i + 1u < count; i += 8u)
		{
			p.units[i] = 0xd83du;
			p.units[i + 1u] = 0xde42u;
		}
		check_all_capacities(p);
		for (auto room : {0u, count / 2u, count})
		{
			check_wire<scheme::utf_le, scheme::utf_be>(p, room);
			check_wire<scheme::utf_be, scheme::utf_le>(p, room);
		}
		p.units[count - 1u] = 0xd800u;
		check_all_capacities(p);
	}
}
} // namespace

/** @brief Runs reproducible complete, malformed, incomplete and capacity-limited packets for the requested duration. */
int main(int argc, char **argv)
{
	unsigned minimum{argc > 1 ? static_cast<unsigned>(::std::strtoul(argv[1], nullptr, 10)) : 1000u};
	unsigned seconds{argc > 2 ? static_cast<unsigned>(::std::strtoul(argv[2], nullptr, 10)) : 0u};
	unsigned state{argc > 3 ? static_cast<unsigned>(::std::strtoul(argv[3], nullptr, 10)) : 869u};
	if (auto name{::std::getenv("SIMDUTF_FORCE")})
	{
		auto impl{simdutf::get_available_implementations()[name]};
		if (!impl || !impl->supported_by_runtime_system())
		{
			return 2;
		}
		simdutf::get_active_implementation() = impl;
	}
	exhaust();
	check_widening_boundaries();
	check_wire_split_bmp<scheme::utf_le, scheme::utf_be>();
	check_wire_split_bmp<scheme::utf_be, scheme::utf_le>();
	auto next = [&] {state=state*1664525u+1013904223u;return state>>8u; };
	auto start{::std::chrono::steady_clock::now()};
	::std::uint_least64_t cases{};
	do
	{
		packet p{};
		p.count = next() % (maximum_units + 1u);
		bool const wellformed{(next() & 1u) != 0u};
		for (unsigned i{}; i < p.count; ++i)
		{
			unsigned value{next() % 0xd800u};
			switch (next() % 7u)
			{
			case 0:
				if (!wellformed)
				{
					value = 0xdc00u + next() % 1024u;
				}
				break;
			case 1:
				if (!wellformed)
				{
					value = 0xd800u + next() % 1024u;
				}
				break;
			case 2:
				value = 0xe000u + next() % 8192u;
				break;
			case 3:
				if (i + 1u < p.count)
				{
					p.units[i++] = static_cast<char16_t>(0xd800u + next() % 1024u);
					value = 0xdc00u + next() % 1024u;
				}
				else if (!wellformed)
				{
					value = 0xdc00u + next() % 1024u;
				}
				break;
			}
			p.units[i] = static_cast<char16_t>(value);
		}
		check_reference(p);
		exercise(p, next() % (p.count + 1u));
		++cases;
	} while (cases < minimum || ::std::chrono::steady_clock::now() - start < ::std::chrono::seconds(seconds));
	::std::printf("6561 exhaustive masks, 472392 exact-capacity checks, 39 dispatch boundary packets; %llu random packets, eight independent order/policy comparisons per packet.\n",
		static_cast<unsigned long long>(cases));
}
