#pragma once

#include <fast_io_unit/decimal.h>

#include <bit>
#include <charconv>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <optional>
#include <string>
#include <string_view>
#include <utility>

namespace refill_corpus
{

enum class syntax
{
	general,
	scientific,
	hex
};

struct sample
{
	std::string text;
	// The generated numeric prefix includes leading whitespace.
	std::size_t consumed{};
	syntax grammar{};
	// A valid spelling can overflow a particular destination.
	bool valid{};
};

namespace details
{

struct random_bits
{
	std::uint64_t state;

	unsigned pick(unsigned count) noexcept
	{
		// SplitMix64 keeps each seed and iteration independently reproducible.
		auto bits{state += UINT64_C(0x9e3779b97f4a7c15)};
		bits = (bits ^ (bits >> 30u)) * UINT64_C(0xbf58476d1ce4e5b9);
		bits = (bits ^ (bits >> 27u)) * UINT64_C(0x94d049bb133111eb);
		return static_cast<unsigned>((bits ^ (bits >> 31u)) % count);
	}
};

inline void append_digits(std::string &text, random_bits &random, unsigned count, bool hex)
{
	auto const *alphabet{random.pick(2u) ? "0123456789abcdef" : "0123456789ABCDEF"};
	for (unsigned index{}; index != count; ++index)
	{
		text += alphabet[random.pick(hex ? 16u : 10u)];
	}
}

inline void append_exponent(std::string &text, random_bits &random, bool hex, int exponent,
							unsigned padding = 0u)
{
	text += hex ? (random.pick(2u) ? 'p' : 'P') : (random.pick(2u) ? 'e' : 'E');
	if (exponent < 0 || random.pick(2u))
	{
		text += exponent < 0 ? '-' : '+';
	}
	text.append(padding, '0');
	text += std::to_string(exponent < 0 ? -exponent : exponent);
}

inline constexpr bool space(char ch) noexcept
{
	return ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' || ch == '\v' || ch == '\f';
}

inline constexpr unsigned digit(char ch) noexcept
{
	if ('0' <= ch && ch <= '9')
	{
		return static_cast<unsigned>(ch - '0');
	}
	for (unsigned index{}; index != 6u; ++index)
	{
		if (ch == "abcdef"[index] || ch == "ABCDEF"[index])
		{
			return index + 10u;
		}
	}
	return 16u;
}

} // namespace details

[[nodiscard]] inline sample generate(std::uint64_t seed, unsigned iteration, bool allow_hex)
{
	details::random_bits random{seed ^ (static_cast<std::uint64_t>(iteration) * UINT64_C(0xd1b54a32d192ed03))};
	auto const kind{iteration % 16u};
	auto grammar{static_cast<syntax>(random.pick(allow_hex ? 3u : 2u))};
	if (kind == 11u || kind == 12u)
	{
		grammar = allow_hex && random.pick(2u) ? syntax::hex : syntax::scientific;
	}
	bool const hex{grammar == syntax::hex};
	bool const strict{grammar != syntax::general};
	auto const *prefix{hex ? (random.pick(2u) ? "0x" : "0X") : ""};
	std::string text;
	constexpr std::string_view spaces[]{"", " ", "\t", "\r\n ", "\n\t\v\f"};
	text += spaces[random.pick(5u)];
	if (kind == 15u)
	{
		return {std::move(text), 0u, grammar, false};
	}
	if (random.pick(2u))
	{
		text += '-';
	}
	if (kind == 13u)
	{
		constexpr std::string_view malformed[]{".", "..", "?123", "--4", "z.50"};
		text += malformed[random.pick(5u)];
		if (random.pick(2u))
		{
			text += ";47";
		}
		return {std::move(text), 0u, grammar, false};
	}
	if (kind == 14u)
	{
		text += hex ? "0x.p+2" : ".e+2";
		text += ";47";
		return {std::move(text), 0u, grammar, false};
	}
	text += prefix;
	if (kind <= 2u)
	{
		// These eighths all fit even the three-bit E5M2 significand.
		constexpr unsigned eighths[]{0u, 1u, 2u, 3u, 4u, 5u, 6u, 7u, 8u, 10u, 12u, 14u, 16u, 20u, 24u, 28u};
		auto const units{eighths[random.pick(16u)]};
		text.append(random.pick(5u), '0');
		if (hex)
		{
			text += "0123"[units / 8u];
			text += '.';
			text += "0123456789abcdef"[2u * (units % 8u)];
			text.append(kind == 0u ? 130u + random.pick(60u) : random.pick(7u), '0');
			details::append_exponent(text, random, true, 0);
		}
		else if (kind == 0u)
		{
			text += std::to_string(units * 125u);
			auto const zero_count{130u + random.pick(60u)};
			text.append(zero_count, '0');
			details::append_exponent(text, random, false, -static_cast<int>(zero_count + 3u));
		}
		else
		{
			auto const fraction{std::to_string(1000u + (units % 8u) * 125u)};
			text += "0123"[units / 8u];
			text += '.';
			text.append(fraction, 1u, 3u);
			text.append(random.pick(7u), '0');
			if (strict || random.pick(2u))
			{
				details::append_exponent(text, random, false, 0);
			}
		}
	}
	else if (kind <= 7u)
	{
		auto const leading{kind == 3u ? 0u : 1u + random.pick(24u)};
		details::append_digits(text, random, leading, hex);
		if (kind != 4u)
		{
			text += '.';
			auto const fractional{kind == 5u ? 0u : 1u + random.pick(38u)};
			details::append_digits(text, random, fractional, hex);
		}
		if (strict || kind != 4u)
		{
			auto const exponent{static_cast<int>(random.pick(49u)) - 24};
			details::append_exponent(text, random, hex, exponent, kind == 7u ? 140u + random.pick(60u) : random.pick(5u));
		}
	}
	else if (kind <= 10u)
	{
		text += kind == 10u ? "1.00" : "0.";
		if (kind != 10u)
		{
			auto const length{140u + random.pick(140u)};
			if (kind == 8u)
			{
				details::append_digits(text, random, length, hex);
			}
			else
			{
				text.append(length, '0');
				text += '1';
			}
		}
		constexpr int range_exponents[]{-20000, -6176, -5000, -324, -149, -24, 38, 309, 4932, 6145, 20000};
		auto const exponent{kind == 10u ? range_exponents[random.pick(11u)] : static_cast<int>(random.pick(21u)) - 10};
		details::append_exponent(text, random, hex, exponent);
	}
	else
	{
		// A malformed exponent can arrive after several full refills. Delay the
		// first impossible byte independently of the buffer's cut positions.
		auto const length{random.pick(3u) ? 1u + random.pick(12u) : 129u + random.pick(160u)};
		details::append_digits(text, random, length, hex);
		if (kind == 11u)
		{
			text += hex ? (random.pick(2u) ? 'p' : 'P') : (random.pick(2u) ? 'e' : 'E');
			constexpr std::string_view incomplete[]{"", "+", "-", "--", "+x", ".7"};
			text += incomplete[random.pick(6u)];
		}
		if (random.pick(2u))
		{
			text += ";47";
		}
		return {std::move(text), 0u, grammar, false};
	}
	auto const consumed{text.size()};
	constexpr std::string_view suffixes[]{"", "", ";47", " \t47", "#-7", "!9", ",123", "z42"};
	text += suffixes[random.pick(8u)];
	return {std::move(text), consumed, grammar, true};
}

[[nodiscard]] inline std::optional<fast_io::parse_code> expected_error(sample const &value) noexcept
{
	if (value.valid)
	{
		return std::nullopt;
	}
	for (char ch : value.text)
	{
		if (!details::space(ch))
		{
			return fast_io::parse_code::invalid;
		}
	}
	return fast_io::parse_code::end_of_file;
}

/// Decodes the prefix as an integer multiple of one eighth. The shared subset
/// has at most three significant binary bits and fits every binary target.
template <typename T>
[[nodiscard]] inline std::optional<T> exact_value(sample const &value)
{
	if constexpr (fast_io::details::decimal_interchange_value<T>)
	{
		// The caller compares decimal quantum using the contiguous result.
		return std::nullopt;
	}
	else
	{
		if (!value.valid)
		{
			return std::nullopt;
		}
		std::string_view number{value.text.data(), value.consumed};
		while (details::space(number.front()))
		{
			number.remove_prefix(1u);
		}
		bool const negative{number.front() == '-'};
		number.remove_prefix(static_cast<std::size_t>(negative));
		bool const hex{value.grammar == syntax::hex};
		number.remove_prefix(hex ? 2u : 0u);
		auto const marker{number.find_first_of(hex ? "pP" : "eE")};
		auto const significand{number.substr(0u, marker)};
		std::uint64_t coefficient{};
		unsigned trailing_zeroes{}, fraction_digits{};
		bool fraction{};
		unsigned const base{hex ? 16u : 10u};
		for (char ch : significand)
		{
			if (ch == '.')
			{
				fraction = true;
				continue;
			}
			fraction_digits += static_cast<unsigned>(fraction);
			unsigned const digit{details::digit(ch)};
			if (!digit)
			{
				++trailing_zeroes;
				continue;
			}
			while (coefficient && trailing_zeroes)
			{
				if (coefficient > (std::numeric_limits<std::uint64_t>::max)() / base)
				{
					return std::nullopt;
				}
				coefficient *= base;
				--trailing_zeroes;
			}
			trailing_zeroes = 0u;
			if (coefficient > ((std::numeric_limits<std::uint64_t>::max)() - digit) / base)
			{
				return std::nullopt;
			}
			coefficient = coefficient * base + digit;
		}
		if (!coefficient)
		{
			return static_cast<T>(negative ? -0.0f : 0.0f);
		}
		int exponent{};
		if (marker != std::string_view::npos)
		{
			auto digits{number.substr(marker + 1u)};
			digits.remove_prefix(static_cast<std::size_t>(digits.front() == '+'));
			auto const end{digits.data() + digits.size()};
			auto result{std::from_chars(digits.data(), end, exponent)};
			if (result.ec != std::errc{} || result.ptr != end || exponent < -20000 || 20000 < exponent)
			{
				return std::nullopt;
			}
		}
		auto scale{static_cast<int>(trailing_zeroes) - static_cast<int>(fraction_digits)};
		auto const factor{hex ? 2u : 10u};
		if (hex)
		{
			scale = 4 * scale + exponent + 3;
		}
		else
		{
			scale += exponent;
			if (coefficient > (std::numeric_limits<std::uint64_t>::max)() / 8u)
			{
				return std::nullopt;
			}
			coefficient *= 8u;
		}
		for (; scale < 0; ++scale)
		{
			if (coefficient % factor)
			{
				return std::nullopt;
			}
			coefficient /= factor;
		}
		for (; 0 < scale; --scale)
		{
			if (coefficient > 28u / factor)
			{
				return std::nullopt;
			}
			coefficient *= factor;
		}
		if (28u < coefficient || 3 < std::bit_width(coefficient >> std::countr_zero(coefficient)))
		{
			return std::nullopt;
		}
		auto const magnitude{static_cast<float>(coefficient) * 0.125f};
		return static_cast<T>(negative ? -magnitude : magnitude);
	}
}

} // namespace refill_corpus
