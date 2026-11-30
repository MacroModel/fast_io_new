// Compare the public formatting entry points on identical precomputed operands.
#include <fast_io.h>
#include <fast_io_format.h>
#include <deep/buffer>
#include <deep/format>
#include <zmij/zmij-to-chars.h>
#include "counter_window.h"

#include <array>
#include <bit>
#include <charconv>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <random>
#include <string>
#include <string_view>
#include <vector>

namespace
{
using namespace deep::literals;
enum class backend
{
	fast,
	deep_format,
	zmij_raw,
	standard
};
enum class style
{
	shortest,
	hex,
	hex24,
	sci,
	sci24,
	fixed,
	fixed24,
	general,
	general24
};
constexpr std::array names{"{}", "{:a}", "{:.24a}", "{:e}", "{:.24e}", "{:f}", "{:.24f}", "{:g}", "{:.24g}"};

template <style S, typename T>
constexpr auto format_ref(char *first, char *last, T value)
{
	if constexpr (S == style::shortest)
	{
		return std::to_chars(first, last, value);
	}
	else
	{
		constexpr auto kind{S == style::hex || S == style::hex24 ? std::chars_format::hex : S == style::fixed || S == style::fixed24 ? std::chars_format::fixed
																						: S == style::sci || S == style::sci24       ? std::chars_format::scientific
																																	 : std::chars_format::general};
		if constexpr (S == style::hex)
		{
			return std::to_chars(first, last, value, kind);
		}
		else
		{
			return std::to_chars(first, last, value, kind,
								 S == style::fixed || S == style::general || S == style::sci ? 6 : 24);
		}
	}
}

template <backend B, style S, typename T>
inline std::size_t emit(char *buf, std::size_t capacity, std::size_t pos, T value)
{
	if constexpr (B == backend::fast)
	{
		fast_io::obuffer_view out{buf + pos, buf + capacity};
#define FIELD(s, literal)        \
	if constexpr (S == style::s) \
	fast_io::fmt::print<literal>(out, value)
		FIELD(shortest, "{}");
		FIELD(hex, "{:a}");
		FIELD(hex24, "{:.24a}");
		FIELD(sci, "{:e}");
		FIELD(sci24, "{:.24e}");
		FIELD(fixed, "{:f}");
		FIELD(fixed24, "{:.24f}");
		FIELD(general, "{:g}");
		FIELD(general24, "{:.24g}");
#undef FIELD
		return static_cast<std::size_t>(out.curr_ptr - buf);
	}
	else if constexpr (B == backend::deep_format)
	{
		deep::pseudo_dynamic_buffer out{buf, capacity};
#define FIELD(s, literal)        \
	if constexpr (S == style::s) \
	return literal##_fmt(out, pos, value)
		FIELD(shortest, "{}");
		FIELD(hex, "{:a}");
		FIELD(hex24, "{:.24a}");
		FIELD(sci, "{:e}");
		FIELD(sci24, "{:.24e}");
		FIELD(fixed, "{:f}");
		FIELD(fixed24, "{:.24f}");
		FIELD(general, "{:g}");
		FIELD(general24, "{:.24g}");
#undef FIELD
	}
	else
	{
		auto *first{buf + pos}, *last{buf + capacity};
		auto result{[&] {
			if constexpr (B == backend::standard)
			{
				return format_ref<S>(first, last, value);
			}
			else if constexpr (S == style::shortest)
			{
				return zmij::to_chars(first, last, value);
			}
			else
			{
				constexpr auto kind{S == style::hex || S == style::hex24 ? zmij::format::hex : S == style::fixed || S == style::fixed24 ? zmij::format::fixed
																						   : S == style::sci || S == style::sci24       ? zmij::format::scientific
																																		: zmij::format::general};
				if constexpr (S == style::hex)
				{
					return zmij::to_chars(first, last, value, kind);
				}
				else
				{
					return zmij::to_chars(first, last, value, kind, S == style::fixed || S == style::general || S == style::sci ? 6 : 24);
				}
			}
		}()};
		if (result.ec != std::errc{})
		{
			std::abort();
		}
		return static_cast<std::size_t>(result.ptr - buf);
	}
}

template <typename T>
auto make_input()
{
	std::mt19937_64 rng{0x441ca5abULL};
	std::array<T, std::is_same_v<T, long double> ? 512u : 4096u> input{};
	for (auto &v : input)
	{
		// Uniform finite bit patterns include subnormals. The x87 integer bit is explicit.
		do
		{
			if constexpr (std::is_same_v<T, float>)
			{
				v = std::bit_cast<T>(static_cast<std::uint32_t>(rng()));
			}
			else if constexpr (std::is_same_v<T, double>)
			{
				v = std::bit_cast<T>(rng());
			}
			else
			{
				static_assert(std::endian::native == std::endian::little && std::numeric_limits<T>::digits == 64 && sizeof(T) == 16);
				auto sign_exp{rng() & 0xffffu};
				auto fraction{(rng() >> 1) | (static_cast<std::uint64_t>((sign_exp & 0x7fffu) != 0) << 63u)};
				v = std::bit_cast<T>(std::array<std::uint64_t, 2>{fraction, sign_exp});
			}
		} while (!std::isfinite(v));
	}
	input[0] = 0;
	input[1] = -T{0};
	input[2] = std::numeric_limits<T>::max();
	input[3] = std::numeric_limits<T>::denorm_min();
	return input;
}

template <typename T, style S>
bool round_trips(std::string_view field, T value)
{
	std::string spelling{field};
	if constexpr (S == style::hex || S == style::hex24)
	{
		auto const sign{static_cast<std::size_t>(spelling.front() == '-')};
		if (spelling.compare(sign, 2, "0x") != 0)
		{
			spelling.insert(sign, "0x");
		}
	}
	char *end{};
	T parsed{};
	if constexpr (std::is_same_v<T, float>)
	{
		parsed = std::strtof(spelling.c_str(), &end);
	}
	else if constexpr (std::is_same_v<T, double>)
	{
		parsed = std::strtod(spelling.c_str(), &end);
	}
	else
	{
		parsed = std::strtold(spelling.c_str(), &end);
	}
	return end == spelling.data() + spelling.size() && parsed == value && std::signbit(parsed) == std::signbit(value);
}

template <typename T, style S>
int compare(std::string_view provider, unsigned repeats)
{
	auto data{make_input<T>()};
	constexpr std::size_t bound{static_cast<std::size_t>(std::numeric_limits<T>::max_exponent10) + 256};
	if (provider == "check")
	{
		std::array<char, bound> a{}, b{}, c{}, ref{};
		std::size_t ab{}, ar{}, br{}, cr{}, fx{}, fy{}, fz{};
		for (auto v : data)
		{
			std::string_view x{a.data(), emit<backend::fast, S>(a.data(), bound, 0, v)};
			std::string_view y{b.data(), emit<backend::deep_format, S>(b.data(), bound, 0, v)};
			std::string_view z{c.data(), emit<backend::zmij_raw, S>(c.data(), bound, 0, v)};
			std::string_view expected{ref.data(), emit<backend::standard, S>(ref.data(), bound, 0, v)};
			if (x != y && !ab)
			{
				std::fprintf(stderr, "first difference %La fast=%.110s deep=%.110s ref=%.110s\n", static_cast<long double>(v), std::string(x).c_str(), std::string(y).c_str(), std::string(expected).c_str());
			}
			ab += x != y;
			ar += x != expected;
			br += y != expected;
			cr += z != expected;
			if constexpr (S == style::shortest || S == style::hex || S == style::hex24)
			{
				fx += !round_trips<T, S>(x, v);
				fy += !round_trips<T, S>(y, v);
				fz += !round_trips<T, S>(z, v);
			}
		}
		std::printf("%zu,%zu,%zu,%zu,%zu,%zu,%zu,%zu\n", data.size(), ab, ar, br, cr, fx, fy, fz);
		return 0;
	}
	auto measure = [&]<backend B> {
		std::vector<char> buffer(data.size() * bound);
		std::size_t pos{};
		fast_io_bench::counter_window window;
		auto start{std::chrono::steady_clock::now()};
		window.change("enable\n");
		for (unsigned n{}; n != repeats; ++n)
		{
			pos = 0;
			for (T v : data)
			{
				pos = emit<B, S>(buffer.data(), buffer.size(), pos, v);
			}
			asm volatile("" : : "g"(buffer.data()), "g"(pos) : "memory");
		}
		window.change("disable\n");
		auto ns{std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - start).count()};
		std::uint64_t hash{14695981039346656037ULL};
		for (std::size_t i{}; i != pos; ++i)
		{
			hash = (hash ^ static_cast<unsigned char>(buffer[i])) * 1099511628211ULL;
		}
		std::printf("%zu,%lld,%llu\n", data.size() * repeats, static_cast<long long>(ns), static_cast<unsigned long long>(hash));
	};
	if (provider == "fast")
	{
		measure.template operator()<backend::fast>();
	}
	else if (provider == "deep")
	{
		measure.template operator()<backend::deep_format>();
	}
	else if (provider == "zmij")
	{
		measure.template operator()<backend::zmij_raw>();
	}
	else
	{
		return 2;
	}
	return 0;
}

template <typename T, std::size_t... I>
int dispatch(unsigned s, std::string_view provider, unsigned repeats, std::index_sequence<I...>)
{
	using fn = int (*)(std::string_view, unsigned);
	constexpr std::array<fn, sizeof...(I)> jobs{compare<T, static_cast<style>(I)>...};
	return s < jobs.size() ? jobs[s](provider, repeats) : 2;
}
} // namespace

int main(int argc, char **argv)
{
	if (argc != 5)
	{
		return 2;
	}
	std::string_view type{argv[1]};
	auto s{static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10))}, repeats{static_cast<unsigned>(std::strtoul(argv[4], nullptr, 10))};
	constexpr std::make_index_sequence<names.size()> modes{};
	if (type == "32")
	{
		return dispatch<float>(s, argv[3], repeats, modes);
	}
	if (type == "64")
	{
		return dispatch<double>(s, argv[3], repeats, modes);
	}
	if (type == "80")
	{
		return dispatch<long double>(s, argv[3], repeats, modes);
	}
	return 2;
}
