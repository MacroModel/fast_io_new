/** @file @brief Measures bounded, speculative and ordinary decimal scans with equivalent results. */
#include <fast_io.h>

#include <array>
#include <charconv>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <string_view>
#include <type_traits>

#if defined(__linux__)
#include <unistd.h>
#endif

namespace benchmark
{
using ::fast_io::parse_code;
using string_view = ::std::string_view;
using rng_word = ::std::uint_least64_t;
using usize = ::std::size_t;
using u8 = ::std::uint_least8_t;
using u16 = ::std::uint_least16_t;
using u32 = ::std::uint_least32_t;
using u64 = ::std::uint_least64_t;
using i16 = ::std::int_least16_t;
using i64 = ::std::int_least64_t;
constexpr usize unknown{static_cast<usize>(-1)};

enum class provider
{
	bounded,
	prototype,
	ordinary
};

template <typename T>
inline constexpr T sentinel{static_cast<T>(39)};

/** @brief Retains the original temporary shortcut for complete nonzero ASCII decimal fields. */
template <typename T>
[[gnu::always_inline]] inline bool try_prototype(::fast_io::basic_io_scatter_t<char> text, T &value) noexcept
{
	constexpr auto limit{::std::numeric_limits<T>::digits10 < 8 ? ::std::numeric_limits<T>::digits10 : 8};
	if (text.len == 0 || text.len > static_cast<usize>(limit))
	{
		return false;
	}
	auto const *p{text.base};
	if (*p < '1' || *p > '9')
	{
		return false;
	}
	auto const *end{p + text.len};
	T number{static_cast<T>(*p - '0')};
	while (++p != end)
	{
		auto digit{static_cast<unsigned>(*p - '0')};
		if (digit > 9u)
		{
			return false;
		}
		number = static_cast<T>(number * 10u + digit);
	}
	value = number;
	return true;
}

template <provider Implementation, usize Maximum, usize Fixed, bool NoSkip, typename Char, typename T>
[[gnu::noinline]] ::fast_io::parse_result<Char const *> scan(Char const *first, Char const *last, T &value) noexcept
{
	if constexpr (Fixed != 0)
	{
		last = first + Fixed;
	}
	if constexpr (Implementation == provider::prototype && ::std::same_as<Char, char> &&
				  ::std::is_unsigned_v<T> && !NoSkip && ::std::endian::native == ::std::endian::little &&
				  ::fast_io::details::is_ascii<char> && ::std::numeric_limits<unsigned char>::digits == 8 &&
				  sizeof(u64) == 8)
	{
		if (try_prototype({first, static_cast<usize>(last - first)}, value)) [[likely]]
		{
			return {last, parse_code::ok};
		}
	}
	auto proxy{::fast_io::manipulators::dec_get<NoSkip>(value)};
	using proxy_type = decltype(proxy);
	if constexpr (Implementation == provider::bounded && Maximum != unknown)
	{
		static_assert(::fast_io::bounded_to_scannable<Char, proxy_type, Maximum> && Fixed <= Maximum);
		return to_scan_bounded_define(::fast_io::io_reserve_type<Char, proxy_type>,
									 ::std::integral_constant<usize, Maximum>{}, first, last, proxy);
	}
	else
	{
		return scan_contiguous_define(::fast_io::io_reserve_type<Char, proxy_type>, first, last, proxy);
	}
}

template <typename Char>
constexpr bool digit(Char ch) noexcept
{
	return static_cast<Char>('0') <= ch && ch <= static_cast<Char>('9');
}

/** @brief Reference grammar with checked accumulation and an explicit destination commit. */
template <bool NoSkip, typename Char, typename T>
::fast_io::parse_result<Char const *> reference(Char const *first, Char const *last, T &value) noexcept
{
	if constexpr (!NoSkip)
	{
		while (first != last && (*first == ' ' || ('\t' <= *first && *first <= '\r')))
		{
			++first;
		}
	}
	if (first == last)
	{
		return {first, NoSkip ? parse_code::invalid : parse_code::end_of_file};
	}
	bool negative{};
	if constexpr (::std::is_signed_v<T>)
	{
		if (*first == '-')
		{
			negative = true;
			++first;
		}
	}
	if (first == last || !digit(*first))
	{
		return {first, parse_code::invalid};
	}
	if (*first == '0' && first + 1 != last && digit(first[1]))
	{
		return {first + 1, parse_code::invalid};
	}
	auto const limit{static_cast<u64>((::std::numeric_limits<T>::max)()) + static_cast<u64>(negative)};
	u64 magnitude{};
	bool overflow{};
	while (first != last && digit(*first))
	{
		auto const next{static_cast<u64>(*first - '0')};
		if (magnitude > limit / 10u || (magnitude == limit / 10u && next > limit % 10u))
		{
			overflow = true;
		}
		else if (!overflow)
		{
			magnitude = magnitude * 10u + next;
		}
		++first;
	}
	if (overflow)
	{
		return {first, parse_code::overflow};
	}
	if constexpr (::std::is_signed_v<T>)
	{
		if (negative && magnitude == limit)
		{
			value = (::std::numeric_limits<T>::min)();
			return {first, parse_code::ok};
		}
		if (negative)
		{
			value = static_cast<T>(-static_cast<T>(magnitude));
			return {first, parse_code::ok};
		}
	}
	value = static_cast<T>(magnitude);
	return {first, parse_code::ok};
}

struct generator
{
	rng_word state;

	rng_word next() noexcept
	{
		auto n{state += UINT64_C(0x9e3779b97f4a7c15)};
		n = (n ^ (n >> 30u)) * UINT64_C(0xbf58476d1ce4e5b9);
		n = (n ^ (n >> 27u)) * UINT64_C(0x94d049bb133111eb);
		return n ^ (n >> 31u);
	}
};

template <typename Char>
struct field
{
	::std::array<Char, 32> data{};
	usize size{};

	void assign(string_view spelling) noexcept
	{
		size = spelling.size();
		for (usize i{}; i != size; ++i)
		{
			data[i] = static_cast<Char>(spelling[i]);
		}
	}

	void digits(generator &random, usize count) noexcept
	{
		size = count;
		if (size != 0)
		{
			data[0] = static_cast<Char>('1' + random.next() % 9u);
			for (usize i{1}; i != size; ++i)
			{
				data[i] = static_cast<Char>('0' + random.next() % 10u);
			}
		}
	}
};

enum class spelling
{
	digits,
	whitespace,
	separated,
	zeroes,
	syntax,
	boundary,
	mixed
};

constexpr usize semantic_case_count{static_cast<usize>(spelling::mixed)};

template <typename Char, typename T>
field<Char> make_field(generator &random, usize maximum, usize digits, spelling input)
{
	constexpr ::std::array syntax{"", " ", "0", "00", " 1", "+1", "-0", "-01", "+", "-", "--",
								  "1,2", "2 91", "23#6789", "a4", "+55", " -1", "5#2", "4", "1\r",
								  "9e1", "12345-", " 1234", "1\v", "1200%", " 0", "- 1", " -"};
	constexpr ::std::array<char, 6> spaces{' ', '\t', '\r', '\n', '\v', '\f'};
	constexpr ::std::array<char, 10> separators{',', ':', '!', '.', ' ', ';', '+', '-', '\0', '_'};
	constexpr ::std::array extrema{
		"255", "256", "255!", "2567!", "32767", "32768", "-32768", "-32769", "-327690!",
		"65535", "65536", "655360?", "2147483647", "2147483648", "4294967295", "4294967296",
		"9223372036854775807", "9223372036854775808", "-9223372036854775808", "-9223372036854775809",
		"18446744073709551615", "18446744073709551616", "18446744073709551616000", "99999999999999999999999"};
	field<Char> out;
	if (input == spelling::mixed)
	{
		input = static_cast<spelling>(random.next() % semantic_case_count);
	}
	auto const width{digits != 0 ? digits : 1u + static_cast<usize>(random.next() % maximum)};
	out.digits(random, width);
	switch (input)
	{
	case spelling::digits:
		break;
	case spelling::whitespace:
		for (usize i{}, n{static_cast<usize>(random.next() % (width + 1u))}; i != n; ++i)
		{
			out.data[i] = static_cast<Char>(spaces[random.next() % spaces.size()]);
		}
		break;
	case spelling::separated:
		out.data[random.next() % width] = static_cast<Char>(separators[random.next() % separators.size()]);
		break;
	case spelling::zeroes:
		out.data[0] = static_cast<Char>('0');
		if (random.next() % 2u == 0)
		{
			out.data[random.next() % width] = static_cast<Char>(separators[random.next() % separators.size()]);
		}
		break;
	case spelling::syntax:
	{
		if (digits == 0 && random.next() % 2u == 0)
		{
			out.assign(syntax[random.next() % syntax.size()]);
		}
		else
		{
			auto &unit{out.data[random.next() % out.size]};
			auto const bits{static_cast<u32>(random.next())};
			unit = static_cast<Char>(bits);
		}
		break;
	}
	case spelling::boundary:
		if (digits == 0)
		{
			out.assign(extrema[random.next() % extrema.size()]);
		}
		break;
	case spelling::mixed:
		::std::abort();
	}
	if constexpr (::std::is_signed_v<T>)
	{
		if (out.size != 0 && input != spelling::boundary && input != spelling::zeroes &&
			input != spelling::syntax && random.next() % 2u == 0)
		{
			out.data[0] = static_cast<Char>('-');
		}
	}
	if (out.size > maximum)
	{
		out.size = maximum;
	}
	return out;
}

template <bool NoSkip, typename T, typename Char>
u64 inspect(field<Char> const &text, auto scanner, rng_word seed) noexcept
{
	auto const *first{text.data.data()};
	auto const *last{first + text.size};
	T target{sentinel<T>}, expected{sentinel<T>};
	auto const got{scanner(first, last, target)};
	auto const want{reference<NoSkip>(first, last, expected)};
	if (got.code != want.code || got.iter != want.iter || target != expected)
	{
		::std::fprintf(stderr, "seed=%llu units=", static_cast<unsigned long long>(seed));
		for (usize i{}; i != text.size; ++i)
		{
			::std::fprintf(stderr, "%08x ", static_cast<unsigned>(text.data[i]));
		}
		::std::fprintf(stderr, "code=%u/%u offset=%td/%td value=%llu/%llu\n", static_cast<unsigned>(got.code),
					   static_cast<unsigned>(want.code), got.iter - first, want.iter - first,
					   static_cast<unsigned long long>(target), static_cast<unsigned long long>(expected));
		::std::abort();
	}
	return static_cast<u64>(target) + static_cast<u64>(got.iter - first) + static_cast<unsigned>(got.code);
}

template <usize Maximum, bool NoSkip, typename T, typename Char>
u64 verify_field(field<Char> const &text, rng_word seed) noexcept
{
	return inspect<NoSkip, T>(text, scan<provider::bounded, Maximum, 0u, NoSkip, Char, T>, seed) +
		   inspect<NoSkip, T>(text, scan<provider::prototype, Maximum, 0u, NoSkip, Char, T>, seed) +
		   inspect<NoSkip, T>(text, scan<provider::ordinary, Maximum, 0u, NoSkip, Char, T>, seed);
}

template <usize Maximum, bool NoSkip, typename Char, typename T>
u64 verify_random(generator &random, usize count) noexcept
{
	u64 checksum{};
	constexpr usize capacity{Maximum == unknown ? 28u : Maximum};
	for (usize i{}; i != count; ++i)
	{
		auto const seed{random.state};
		auto const text{make_field<Char, T>(random, capacity, 0, spelling::mixed)};
		checksum += verify_field<Maximum, NoSkip, T>(text, seed);
	}
	return checksum;
}

template <usize Length>
u64 verify_fixed(generator &random, usize count) noexcept
{
	constexpr usize maximum{Length <= 3 ? 3 : 8};
	u64 checksum{};
	for (usize i{}; i != count; ++i)
	{
		auto const seed{random.state};
		auto const text{make_field<char, u64>(random, maximum, Length, spelling::mixed)};
		checksum += inspect<false, u64>(text, scan<provider::bounded, maximum, Length, false, char, u64>, seed) +
					inspect<false, u64>(text, scan<provider::prototype, maximum, Length, false, char, u64>, seed) +
					inspect<false, u64>(text, scan<provider::ordinary, maximum, Length, false, char, u64>, seed);
	}
	return checksum;
}

template <usize Maximum, bool NoSkip, typename T, typename Char>
void verify_boundary(string_view spelling, parse_code code, usize offset, T value)
{
	field<Char> text;
	text.assign(spelling);
	T expected{sentinel<T>};
	auto const *first{text.data.data()};
	auto const parsed{reference<NoSkip>(first, first + text.size, expected)};
	if (parsed.code != code || parsed.iter != first + offset || expected != value)
	{
		::std::abort();
	}
	verify_field<Maximum, NoSkip, T>(text, 0);
}

int verify(usize count, rng_word seed)
{
	verify_boundary<3, false, u8, char>("255", parse_code::ok, 3, 255);
	verify_boundary<3, false, u8, char>("256", parse_code::overflow, 3, sentinel<u8>);
	verify_boundary<8, false, u16, char16_t>("65535", parse_code::ok, 5, 65535);
	verify_boundary<8, false, u16, char16_t>(" 65536!", parse_code::overflow, 6, sentinel<u16>);
	verify_boundary<8, true, i16, char32_t>("-32768;", parse_code::ok, 6, -32768);
	verify_boundary<8, true, i16, char32_t>("-32769;", parse_code::overflow, 6, sentinel<i16>);
	verify_boundary<8, true, i16, char32_t>("327680!", parse_code::overflow, 6, sentinel<i16>);
	verify_boundary<8, true, i64, char>(" -9", parse_code::invalid, 0, sentinel<i64>);
	verify_boundary<8, true, i64, char>("-", parse_code::invalid, 1, sentinel<i64>);
	verify_boundary<8, true, i64, char>("-01", parse_code::invalid, 2, sentinel<i64>);
	generator random{seed};
	u64 checksum{};
	checksum += verify_random<3, false, char, u64>(random, count);
	checksum += verify_random<8, false, char, u64>(random, count);
	checksum += verify_random<unknown, false, char, u64>(random, count);
	checksum += verify_random<8, false, char, u32>(random, count);
	checksum += verify_random<unknown, false, char, u32>(random, count);
	checksum += verify_random<3, false, char, u8>(random, count);
	checksum += verify_random<8, false, char16_t, u16>(random, count);
	checksum += verify_random<8, false, char32_t, i16>(random, count);
	checksum += verify_random<8, true, char, i64>(random, count);
	checksum += verify_random<8, true, char16_t, i16>(random, count);
	checksum += verify_fixed<1>(random, count);
	checksum += verify_fixed<2>(random, count);
	checksum += verify_fixed<3>(random, count);
	checksum += verify_fixed<4>(random, count);
	checksum += verify_fixed<5>(random, count);
	checksum += verify_fixed<6>(random, count);
	checksum += verify_fixed<7>(random, count);
	checksum += verify_fixed<8>(random, count);
	::std::printf("%zu,%llu,%llu\n", count * 18u, static_cast<unsigned long long>(seed),
				  static_cast<unsigned long long>(checksum));
	return 0;
}

/** @brief Restricts optional Linux perf measurements to the timed loop. */
struct perf_control
{
#if defined(__linux__)
	int command;
	int response;

	perf_control() noexcept : command{read_descriptor("STO_PERF_COMMAND")}, response{read_descriptor("STO_PERF_RESPONSE")}
	{}

	static int read_descriptor(char const *name) noexcept
	{
		auto const *text{::std::getenv(name)};
		return text == nullptr ? -1 : ::std::atoi(text);
	}

	void send(string_view operation) const noexcept
	{
		if (command >= 0)
		{
			char ack[5];
			if (::write(command, operation.data(), operation.size()) != static_cast<::ssize_t>(operation.size()) ||
				::read(response, ack, sizeof(ack)) != static_cast<::ssize_t>(sizeof(ack)))
			{
				::std::abort();
			}
		}
	}
#else
	void send(string_view) const noexcept {}
#endif
};

template <provider Implementation, usize Maximum, usize Fixed, bool NoSkip, typename Char, typename T>
int run(spelling input, usize width, usize rounds, rng_word seed)
{
	constexpr auto scanner{scan<Implementation, Maximum, Fixed, NoSkip, Char, T>};
	constexpr usize corpus_size{4096};
	constexpr usize capacity{Maximum == unknown ? 28u : Maximum};
	::std::array<field<Char>, corpus_size> records;
	generator random{seed};
	u64 expected{};
	for (auto &record : records)
	{
		record = make_field<Char, T>(random, capacity, width, input);
		expected += inspect<NoSkip, T>(record, scanner, random.state);
	}
	u64 checksum{};
	perf_control control;
	control.send("enable\n");
	auto const begin{::std::chrono::steady_clock::now()};
	for (usize round{}; round != rounds; ++round)
	{
		for (auto const &r : records)
		{
			auto const *first{r.data.data()};
			T value{sentinel<T>};
			auto const result{scanner(first, first + r.size, value)};
			checksum += static_cast<u64>(value) + static_cast<u64>(result.iter - first) +
						static_cast<unsigned>(result.code);
		}
	}
	auto const elapsed{::std::chrono::duration_cast<::std::chrono::nanoseconds>(
		::std::chrono::steady_clock::now() - begin)};
	control.send("disable\n");
	if (checksum != expected * rounds)
	{
		::std::abort();
	}
	::std::printf("%zu,%llu,%lld\n", records.size() * rounds, static_cast<unsigned long long>(checksum),
				  static_cast<long long>(elapsed.count()));
	return 0;
}

struct sample
{
	string_view operand;
	spelling input;
	usize width;
	usize rounds;
	rng_word seed;
};

template <provider Implementation, usize Maximum>
int run_case(sample const &s)
{
	if (s.operand == "u64")
	{
		return run<Implementation, Maximum, 0, false, char, u64>(s.input, s.width, s.rounds, s.seed);
	}
	if (s.operand == "u32")
	{
		return run<Implementation, Maximum, 0, false, char, u32>(s.input, s.width, s.rounds, s.seed);
	}
	if (s.operand == "u8")
	{
		return run<Implementation, Maximum, 0, false, char, u8>(s.input, s.width, s.rounds, s.seed);
	}
	if (s.operand == "u16-char16")
	{
		return run<Implementation, Maximum, 0, false, char16_t, u16>(s.input, s.width, s.rounds, s.seed);
	}
	if (s.operand == "i16-char32")
	{
		return run<Implementation, Maximum, 0, false, char32_t, i16>(s.input, s.width, s.rounds, s.seed);
	}
	if (s.operand == "i64-noskipws")
	{
		return run<Implementation, Maximum, 0, true, char, i64>(s.input, s.width, s.rounds, s.seed);
	}
	return 2;
}

template <provider Implementation, usize Width>
int run_fixed(sample const &s)
{
	constexpr usize maximum{Width <= 3 ? 3 : 8};
	return run<Implementation, maximum, Width, false, char, u64>(s.input, Width, s.rounds, s.seed);
}

template <provider Implementation>
int measure(string_view extent, sample const &s)
{
	if (extent == "3")
	{
		return run_case<Implementation, 3>(s);
	}
	if (extent == "8")
	{
		return run_case<Implementation, 8>(s);
	}
	if (extent == "unknown")
	{
		return run_case<Implementation, unknown>(s);
	}
	if (extent == "fixed" && s.operand == "u64")
	{
		switch (s.width)
		{
		case 1: return run_fixed<Implementation, 1>(s);
		case 2: return run_fixed<Implementation, 2>(s);
		case 3: return run_fixed<Implementation, 3>(s);
		case 4: return run_fixed<Implementation, 4>(s);
		case 5: return run_fixed<Implementation, 5>(s);
		case 6: return run_fixed<Implementation, 6>(s);
		case 7: return run_fixed<Implementation, 7>(s);
		case 8: return run_fixed<Implementation, 8>(s);
		}
	}
	return 2;
}

template <typename N>
bool number(string_view text, N &out)
{
	auto const stop{text.data() + text.size()};
	auto const parsed{::std::from_chars(text.data(), stop, out)};
	return parsed.ec == ::std::errc{} && parsed.ptr == stop;
}
} // namespace benchmark

int main(int argc, char **argv)
{
	using namespace benchmark;
	constexpr rng_word default_seed{UINT64_C(0x27ea8cb479e81563)};
	if (argc >= 2 && string_view{argv[1]} == "verify")
	{
		usize count{65536};
		rng_word seed{default_seed};
		if (argc > 4 || (argc > 2 && (!number(argv[2], count) || count == 0)) ||
			(argc == 4 && !number(argv[3], seed)))
		{
			return 2;
		}
		return verify(count, seed);
	}
	if (argc < 7 || argc > 8)
	{
		return 2;
	}
	string_view const implementation{argv[1]}, extent{argv[2]}, input{argv[4]};
	constexpr ::std::array<string_view, 7> spellings{"digits", "whitespace", "separated", "zeroes",
													"syntax", "boundary", "mixed"};
	usize selected{};
	while (selected != spellings.size() && input != spellings[selected])
	{
		++selected;
	}
	sample s{argv[3], static_cast<spelling>(selected), 0, 0, default_seed};
	if (selected == spellings.size() || !number(argv[5], s.width) || !number(argv[6], s.rounds) ||
		s.rounds == 0 || (argc == 8 && !number(argv[7], s.seed)) ||
		s.width > (extent == "3" ? 3u : extent == "unknown" ? 28u : 8u))
	{
		return 2;
	}
	if (implementation == "bounded")
	{
		return measure<provider::bounded>(extent, s);
	}
	if (implementation == "prototype")
	{
		return measure<provider::prototype>(extent, s);
	}
	if (implementation == "ordinary")
	{
		return measure<provider::ordinary>(extent, s);
	}
	return 2;
}
