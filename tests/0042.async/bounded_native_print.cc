/** @file @brief Checks native short-record staging against independently generated code units. */
#include <fast_io.h>
#if defined(__unix__)
#include <array>
#include <charconv>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <random>
#include <vector>
#include <unistd.h>

namespace
{
/** @brief Delivers all output to a seekable descriptor and checks the saved bytes after overwriting the sources. */
template <typename Char>
void exercise(std::mt19937_64 &rng, unsigned count)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto *file{std::tmpfile()};
	if (!file)
	{
		std::abort();
	}
	int const fd{::fileno(file)};
	fast_io::basic_posix_io_observer<Char> output{fd};
	std::vector<Char> expected;
	std::array<Char, 16384> actual;
	for (unsigned i{}; i < count;)
	{
		if (::lseek(fd, 0, SEEK_SET) || ::ftruncate(fd, 0))
		{
			std::abort();
		}
		expected.clear();
		unsigned const chunk{count - i < 256 ? count - i : 256};
		for (unsigned j{}; j != chunk; ++j)
		{
			auto a{static_cast<std::int64_t>(rng())};
			auto b{rng()};
			if (j == 0)
			{
				a = INT64_MIN;
				b = UINT64_MAX;
			}
			if (j == 1)
			{
				a = 0;
				b = 0;
			}
			Char label[]{static_cast<Char>('a' + rng() % 26), Char{}, static_cast<Char>('#'), Char{}};
			char text[32];
			auto append = [&](auto n) {
				auto last{std::to_chars(text, text + sizeof(text), n)};
				if (last.ec != std::errc{})
				{
					std::abort();
				}
				for (auto c{text}; c != last.ptr; ++c)
				{
					expected.push_back(static_cast<Char>(*c));
				}
			};
			append(a);
			expected.insert(expected.end(), label, label + 3);
			append(b);
			expected.push_back(static_cast<Char>('\n'));
			auto op{fast_io::io::println(::fast_io::mnp::async<0>(output), a,
										 static_cast<Char const(&)[4]>(label), b)};
			static_assert(decltype(op)::observable_points::count == 1);
			if (op.state(fast_io::async::output_point<0>) != fast_io::async::point_state::pending)
			{
				std::abort();
			}
			a = 7;
			b = 9;
			label[0] = static_cast<Char>('!');
			op.get();
		}
		auto bytes{expected.size() * sizeof(Char)};
		if (static_cast<std::size_t>(::pread(fd, actual.data(), sizeof(actual), 0)) != bytes ||
			std::memcmp(expected.data(), actual.data(), bytes) != 0)
		{
			std::abort();
		}
		i += chunk;
	}
	if (std::fclose(file))
	{
		std::abort();
	}
}
} // namespace
#endif

/** @brief Distributes the requested number of records over all five standard character domains. */
int main(int argc, char **argv)
{
#if defined(__unix__)
	auto n{argc > 1 ? static_cast<unsigned>(std::strtoul(argv[1], nullptr, 10)) : 2560u};
	std::mt19937_64 rng{argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 785819u};
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		exercise<char>(rng, n / 5 + n % 5);
		exercise<char8_t>(rng, n / 5);
		exercise<char16_t>(rng, n / 5);
		exercise<char32_t>(rng, n / 5);
		exercise<wchar_t>(rng, n / 5);
	}
#if defined(__HERBCEPTIONS__)
	catch throws(std::error)
	{
		return 1;
	}
#endif
#else
	(void)argc;
	(void)argv;
#endif
}
