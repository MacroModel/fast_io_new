/** @file @brief Compares verified line output on a fixed view and a buffered file. */
#include <fast_io.h>
#include <fast_io_device.h>
#include "window.h"
#include <charconv>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <string_view>

#if defined(__HERBCEPTIONS__)
#define STUDY_THROWS throws
#else
#define STUDY_THROWS
#endif

inline void check(bool condition) noexcept
{
	if (!condition)
		std::abort();
}

inline unsigned argument_number(char const *text) noexcept
{
	char *end{};
	auto const value{std::strtoul(text, &end, 10)};
	check(end != text && *end == '\0' && value > 0 && value <= 2000000u);
	return static_cast<unsigned>(value);
}
#include <array>
#include <vector>

namespace
{
/// @brief Generates the same six-digit variable in every public output case.
unsigned numeric_value(unsigned index) noexcept
{
	return 100000u + (index * 3187u + 729u) % 900000u;
}

struct fixed_field
{
	unsigned size;
	char fill;
};

constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, fixed_field>) noexcept
{
	return 5;
}

constexpr char *print_reserve_define(fast_io::io_reserve_type_t<char, fixed_field>, char *out, fixed_field field) noexcept
{
	for (unsigned i{}; i != field.size; ++i)
		*out++ = field.fill;
	return out;
}

struct dynamic_field
{
	unsigned size;
	char fill;
};

constexpr std::size_t print_reserve_size(fast_io::io_reserve_type_t<char, dynamic_field>, dynamic_field field) noexcept
{
	return field.size;
}

constexpr char *print_reserve_define(fast_io::io_reserve_type_t<char, dynamic_field>, char *out, dynamic_field field) noexcept
{
	for (unsigned i{}; i != field.size; ++i)
		*out++ = field.fill;
	return out;
}

struct scatter_field
{
	char const *text;
	std::size_t size;
};

constexpr fast_io::basic_io_scatter_t<char> print_scatter_define(fast_io::io_reserve_type_t<char, scatter_field>,
                                                                 scatter_field field) noexcept
{
	return {field.text, field.size};
}

constexpr std::array<std::string_view, 4> suffixes{"p", "::", "XYZ", "+q"};

/// @brief Emits a complete batch through the public line-printing entry point.
template <bool mixed, typename Output>
[[gnu::noinline]] void print_records(Output &out, unsigned count) STUDY_THROWS
{
	for (unsigned index{}; index != count; ++index)
	{
		auto const value{numeric_value(index)};
		if constexpr (mixed)
		{
			auto const suffix{suffixes[index & 3u]};
			fast_io::io::println(out, "v=", value, "|", fixed_field{index % 5u + 1u, 'a'}, ":",
			                    dynamic_field{index % 7u + 1u, 'z'}, scatter_field{suffix.data(), suffix.size()});
		}
		else
		{
			fast_io::io::println(out, 123u, " ", value, " ", 456u);
		}
	}
}

/// @brief Builds the expected byte string with an independent decimal formatter.
template <bool mixed>
std::string expected(unsigned count)
{
	std::string data;
	data.reserve(count * (mixed ? 28u : 15u));
	for (unsigned i{}; i != count; ++i)
	{
		char number[6];
		auto const result{std::to_chars(number, number + sizeof(number), numeric_value(i))};
		check(result.ec == std::errc{} && result.ptr == number + sizeof(number));
		if constexpr (mixed)
		{
			data += "v=";
			data.append(number, result.ptr);
			data += '|';
			data.append(i % 5u + 1u, 'a');
			data += ':';
			data.append(i % 7u + 1u, 'z');
			data += suffixes[i & 3u];
			data += '\n';
		}
		else
		{
			data += "123 ";
			data.append(number, result.ptr);
			data += " 456\n";
		}
	}
	return data;
}

/// @brief Measures opening, emitting and closing a file or publishing a view cursor, then checks every byte.
template <bool mixed, bool buffered>
int run(char const *path, unsigned count, unsigned passes) STUDY_THROWS
{
	auto const reference{expected<mixed>(count)};
	std::vector<char> bytes(reference.size() + 64u, '\x5A');
	std::vector<std::size_t> sizes(passes);
	measured_window window{};
	window.begin();
	for (unsigned pass{}; pass != passes; ++pass)
	{
		if constexpr (buffered)
		{
			fast_io::obuf_file out{fast_io::mnp::os_c_str(path)};
			print_records<mixed>(out, count);
		}
		else
		{
			fast_io::obuffer_view out{bytes.data(), bytes.data() + bytes.size()};
			print_records<mixed>(out, count);
			sizes[pass] = static_cast<std::size_t>(out.curr_ptr - bytes.data());
		}
	}
	auto const elapsed{window.finish()};
	if constexpr (buffered)
	{
		auto *file{std::fopen(path, "rb")};
		check(file && std::fread(bytes.data(), 1, reference.size(), file) == reference.size());
		check(std::fgetc(file) == EOF && std::feof(file));
		check(std::fclose(file) == 0 && std::remove(path) == 0);
	}
	else
	{
		for (auto size : sizes)
			check(size == reference.size());
	}
	std::string_view const observed{bytes.data(), reference.size()};
	check(observed == reference);
	for (auto const ch : std::string_view(bytes.data() + reference.size(), 64u))
		check(ch == '\x5A');
	std::printf("%llu,%llu\n", static_cast<unsigned long long>(count) * passes,
	            static_cast<unsigned long long>(elapsed));
	return 0;
}

int driver(int argc, char **argv) STUDY_THROWS
{
	if (argc != 5)
		return 2;
	std::string_view const route{argv[1]};
	auto const count{argument_number(argv[2])};
	auto const passes{argument_number(argv[3])};
	if (route == "view-int")
		return run<false, false>(argv[4], count, passes);
	if (route == "view-mixed")
		return run<true, false>(argv[4], count, passes);
	if (route == "buffer-int")
		return run<false, true>(argv[4], count, passes);
	if (route == "buffer-mixed")
		return run<true, true>(argv[4], count, passes);
	return 2;
}
}

int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try { return driver(argc, argv); }
	catch throws(std::error) { return 1; }
#else
	return driver(argc, argv);
#endif
}
