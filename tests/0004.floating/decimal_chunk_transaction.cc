/** @file @brief Compares resident decimal completion with the ordinary streaming floating-point state machine. */
#include <fast_io.h>
#include <array>
#include <bit>
#include <charconv>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <random>
#include <string_view>

namespace
{
/** @brief Matches complete values and cursor positions and checks that a speculative miss has no effect. */
template <typename T>
void compare(char const *first, char const *last)
{
	T actual{-42.25}, expected{-42.25};
	auto operand{fast_io::scan_alias_define(fast_io::io_alias, actual)};
	auto const tag{fast_io::io_reserve_type<char, decltype(operand)>};
	using state_type = typename decltype(fast_io::scan_context_type(tag))::type;
	auto const oracle{[&](bool terminal) {
		expected = static_cast<T>(-42.25);
		state_type state{};
		auto scanner{fast_io::scan_alias_define(fast_io::io_alias, expected)};
		auto result{fast_io::scan_context_define(tag, state, first, last, scanner)};
		if (terminal && result.code == fast_io::parse_code::partial)
		{
			result.code = fast_io::scan_context_eof_define(tag, state, scanner);
		}
		return result;
	}};
	auto got{fast_io::scan_context_current_chunk_define(tag, first, last, operand)};
	if (got.code == fast_io::parse_code::partial)
	{
		if (got.iter != first || actual != static_cast<T>(-42.25))
		{
			std::abort();
		}
	}
	else
	{
		auto ref{oracle(false)};
		if (got.code != fast_io::parse_code::ok || got.iter == last || got.code != ref.code || got.iter != ref.iter ||
			std::memcmp(&actual, &expected, sizeof(T)) != 0)
		{
			std::abort();
		}
	}
	if (first != last)
	{
		actual = static_cast<T>(-42.25);
		if (auto next{fast_io::scan_context_try_terminal_define(tag, first, last, operand)})
		{
			auto ref{oracle(true)};
			if (ref.code != fast_io::parse_code::ok || next != ref.iter ||
				std::memcmp(&actual, &expected, sizeof(T)) != 0)
			{
				std::abort();
			}
		}
		else if (actual != static_cast<T>(-42.25))
		{
			std::abort();
		}
	}
}

/** @brief Check the resident delimiter against every possible byte. An exponent marker can still
 * change meaning after a refill, so the speculative operation must hand it back unchanged. */
void check_delimiters()
{
	for (unsigned byte{}; byte != 256u; ++byte)
	{
		char text[]{'3', '3', '.', '5', static_cast<char>(byte), ' '};
		compare<double>(text, text + sizeof(text));
		compare<float>(text, text + sizeof(text));
	}

	for (std::string_view text : {"33.5;", "33.5,", "33.5 ", "33.5e", "33.5E+"})
	{
		double value{-42.25};
		auto operand{fast_io::scan_alias_define(fast_io::io_alias, value)};
		auto tag{fast_io::io_reserve_type<char, decltype(operand)>};
		auto result{scan_context_current_chunk_define(tag, text.data(), text.data() + text.size(), operand)};
		if (text[4] == 'e' || text[4] == 'E')
		{
			if (result.code != fast_io::parse_code::partial || result.iter != text.data() || value != -42.25)
			{
				std::abort();
			}
		}
		else if (result.code != fast_io::parse_code::ok || result.iter != text.data() + 4 || value != 33.5)
		{
			std::abort();
		}
	}
}

/** @brief A buffered decimal commits at resident punctuation. An extendible exponent leaves
 * both the cursor and the destination available to the refilling scanner. */
void buffered_float_boundary()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto require = [](bool condition) noexcept {
		if (!condition)
		{
			std::abort();
		}
	};
	for (std::string_view text : {"-12.5,6.75;", "33e+", "33."})
	{
		fast_io::basic_ibuf<fast_io::ibuffer_view> input{fast_io::ibuffer_view{text}};
		auto ref{fast_io::operations::input_stream_ref(input)};
		require(ibuffer_underflow(ref));
		auto first{ibuffer_curr(ref)};
		double value{7.0};
		if (text.front() == '-')
		{
			require(input_stream_try_scan_define(ref, value));
			require(value == -12.5 && ibuffer_curr(ref) == first + 5 && *ibuffer_curr(ref) == ',');
			ibuffer_set_curr(ref, first + 6);
			auto job{fast_io::io::scan(fast_io::mnp::async(input), value)};
			job.get();
			require(value == 6.75 && ibuffer_curr(ref) == first + 10 && *ibuffer_curr(ref) == ';');
		}
		else
		{
			require(!input_stream_try_scan_define(ref, value));
			require(value == 7.0 && ibuffer_curr(ref) == first);
		}
	}
}

/** @brief Mixes finite IEEE values, special spellings, malformed signs, half tokens and random delimiters. */
void exercise(std::mt19937_64 &rng)
{
	constexpr std::array<std::string_view, 18> edge{"-0", "0.", ".5", "-.5", "1e", "1e+", "nan(payload)", "Inf",
													"1.7976931348623157e308", "4.9406564584124654e-324", "1e309", "1e-99999", "000.00", "+1", "-", "  ", "1,23", "1..2"};
	std::array<char, 96> text{};
	auto *first{text.data()}, *p{first};
	if (rng() & 1u)
	{
		*p++ = ' ';
	}
	if (rng() & 1u)
	{
		auto word{edge[rng() % edge.size()]};
		std::memcpy(p, word.data(), word.size());
		p += word.size();
	}
	else
	{
		auto bits{rng()};
		if (((bits >> 52u) & 2047u) == 2047u)
		{
			bits ^= (std::uint64_t{1} << 52);
		}
		auto result{std::to_chars(p, text.data() + 80, std::bit_cast<double>(bits), std::chars_format::general)};
		if (result.ec != std::errc{})
		{
			std::abort();
		}
		p = result.ptr;
	}
	constexpr std::array suffix{' ', '\n', '\r', '\t', ',', 'e', '0', '\0'};
	*p++ = suffix[rng() % suffix.size()];
	*p++ = ' ';
	auto size{static_cast<unsigned>(p - first)};
	auto boundary{rng() % (size + 1u)};
	compare<double>(first, p);
	compare<float>(first, p);
	compare<double>(first, first + boundary);
	compare<float>(first, first + boundary);
}
} // namespace

/** @brief Checks one million seeded transactions for each standalone regression run. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		buffered_float_boundary();
	}
	catch throws(std::error)
	{
		return 1;
	}
#else
	buffered_float_boundary();
#endif
	check_delimiters();
	std::mt19937_64 rng{argc == 2 ? std::strtoull(argv[1], nullptr, 10) : 20261120ull};
	for (unsigned i{}; i != 250000u; ++i)
	{
		exercise(rng);
	}
}
