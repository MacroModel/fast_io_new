/** @file @brief Exercises the synchronous byte stream contract across all native file wrapper pairs. */
#if defined(FAST_IO_ACCEPTANCE_UPSTREAM)
// Include the upstream components used by this workload. The hosted umbrella
// instantiates unrelated process formatting with an unavailable compiler feature.
#include <cstdio>
#include <fstream>
#include <fast_io_freestanding.h>
#include <fast_io_dsal/impl/misc/push_warnings.h>
#include <fast_io_dsal/impl/misc/push_macros.h>
#include <fast_io_hosted/api_encoding_converter/impl.h>
#include <fast_io_hosted/mmap.h>
#include <fast_io_hosted/mmap/impl.h>
#include <ctime>
#include <fast_io_unit/timespec.h>
#include <fast_io_hosted/posix_status.h>
#include <fast_io_dsal/impl/common.h>
#include <fast_io_dsal/impl/tuple.h>
#include <fast_io_dsal/impl/string_view.h>
#include <fast_io_dsal/impl/cstring_view.h>
#include <fast_io_dsal/impl/string.h>
#include <fast_io_dsal/impl/vector.h>
#include <fast_io_hosted/platforms/native_base.h>
#include <fast_io_hosted/file_loaders/file_size.h>
#include <fast_io_hosted/threads/mutex/impl.h>
#include <fast_io_legacy_impl/defined_types.h>
#if defined(FAST_IO_ACCEPTANCE_UPSTREAM_FILEBUF)
#include <sstream>
#include <fast_io_legacy_impl/filebuf/streambuf_io_observer.h>
#include <fast_io_legacy_impl/filebuf/filebuf_file.h>
#include <fast_io_legacy_impl/filebuf/op_out.h>
#endif
#include <fast_io_dsal/impl/misc/pop_macros.h>
#include <fast_io_dsal/impl/misc/pop_warnings.h>
#else
#include <fast_io_legacy.h>
#endif

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <string>
#include <tuple>
#include <vector>

#if !defined(FAST_IO_ACCEPTANCE_ASYNC_MARKS)
#define FAST_IO_ACCEPTANCE_ASYNC_MARKS 0
#endif
static_assert(0 <= FAST_IO_ACCEPTANCE_ASYNC_MARKS && FAST_IO_ACCEPTANCE_ASYNC_MARKS <= 3);

namespace
{
using clock_type = std::chrono::steady_clock;
using fast_io::open_mode;
constexpr char marker[]{'p', 'r', 'e', 'f', 'i', 'x', '\0', '\n'};

#if defined(_WIN32)
using files = std::tuple<fast_io::posix_file, fast_io::c_file, fast_io::filebuf_file, fast_io::nt_file, fast_io::win32_file>;
constexpr char const *names[]{"posix", "c", "filebuf", "nt", "win32"};
#elif defined(FAST_IO_ACCEPTANCE_C_AND_POSIX) || (defined(FAST_IO_ACCEPTANCE_UPSTREAM) && !defined(FAST_IO_ACCEPTANCE_UPSTREAM_FILEBUF))
using files = std::tuple<fast_io::posix_file, fast_io::c_file>;
constexpr char const *names[]{"posix", "c"};
#else
using files = std::tuple<fast_io::posix_file, fast_io::c_file, fast_io::filebuf_file>;
constexpr char const *names[]{"posix", "c", "filebuf"};
#endif
constexpr std::size_t kinds{std::tuple_size_v<files>};

/** @brief Writes a test fixture through stdio independently of the two endpoints. */
void seed_file(char const *path, char const *data, std::size_t size)
{
	auto *file{std::fopen(path, "wb")};
	if (!file || std::fwrite(data, 1, size, file) != size || std::fclose(file))
	{
		std::abort();
	}
}

/** @brief Confirms the complete destination including prefixes, the source suffix and EOF. */
bool check_file(char const *path, char const *data, std::size_t size, unsigned prefixes, std::vector<char> &buffer)
{
	auto *file{std::fopen(path, "rb")};
	if (!file)
	{
		return false;
	}
	auto count{std::fread(buffer.data(), 1, buffer.size(), file)};
	auto closed{std::fclose(file)};
	if (closed || count != size + sizeof(marker) * prefixes)
	{
		return false;
	}
	auto first{buffer.data()};
	for (unsigned i{}; i != prefixes; ++i, first += sizeof(marker))
	{
		if (__builtin_memcmp(first, marker, sizeof(marker)) != 0)
		{
			return false;
		}
	}
	return __builtin_memcmp(first, data, size) == 0;
}

/** @brief Runs the actual endpoint pair, preserving buffered prefixes and the logical input suffix. */
template <typename In, typename Out>
std::size_t copy_file(char const *source, char const *sink, unsigned mode, char expected_first, bool has_data)
{
	In input(fast_io::mnp::os_c_str(source), open_mode::in);
	bool append{(mode & 4u) != 0};
	Out output(fast_io::mnp::os_c_str(sink), append ? open_mode::out | open_mode::app : open_mode::out);
	if (has_data && (mode & 1u))
	{
		char first{};
#if defined(FAST_IO_ACCEPTANCE_UPSTREAM)
		if (fast_io::operations::read_some(input, &first, 1u) != 1u || first != expected_first)
#else
		if (fast_io::operations::read_some(input, &first, &first + 1) != &first + 1 || first != expected_first)
#endif
		{
			std::abort();
		}
	}
	if (mode & 2u)
	{
#if defined(FAST_IO_ACCEPTANCE_UPSTREAM)
		fast_io::operations::write_all(output, marker, sizeof(marker));
#else
		fast_io::operations::write_all(output, marker, marker + sizeof(marker));
#endif
	}
#if defined(FAST_IO_ACCEPTANCE_UPSTREAM)
	std::size_t total{};
	while (auto n = fast_io::operations::transmit_some_bytes(output, nullptr, input, nullptr, 0x7ffff000u))
	{
		total += n;
	}
	return total;
#elif FAST_IO_ACCEPTANCE_ASYNC_MARKS == 1
	return static_cast<std::size_t>(fast_io::io::transmit(::fast_io::mnp::async(input), output).get().transmitted);
#elif FAST_IO_ACCEPTANCE_ASYNC_MARKS == 2
	return static_cast<std::size_t>(fast_io::io::transmit(input, ::fast_io::mnp::async(output)).get().transmitted);
#elif FAST_IO_ACCEPTANCE_ASYNC_MARKS == 3
	return static_cast<std::size_t>(fast_io::io::transmit(::fast_io::mnp::async(input), ::fast_io::mnp::async(output)).get().transmitted);
#else
	if (mode & 8u)
	{
		return static_cast<std::size_t>(fast_io::operations::transmit_bytes_until_eof(output, input).transmitted);
	}
	return static_cast<std::size_t>(fast_io::io::transmit(input, output).transmitted);
#endif
}

/** @brief Instantiates every ordered input and output combination without modifying either observer. */
template <std::size_t... Index>
constexpr auto pair_entries(std::index_sequence<Index...>)
{
	using function = std::size_t (*)(char const *, char const *, unsigned, char, bool);
	return std::array<function, sizeof...(Index)>{copy_file<std::tuple_element_t<Index / kinds, files>,
															std::tuple_element_t<Index % kinds, files>>...};
}
} // namespace

/** @brief Times complete opens, transfer and closes, then checks the results outside that interval. */
int main(int argc, char **argv)
{
	if (argc != 6 && argc != 7)
	{
		std::fprintf(stderr, "Usage %s DIRECTORY PAIR SOURCE_BYTES SECONDS MIN_CASES [MODE]\n", argv[0]);
		return 2;
	}
	auto pair{std::strtoul(argv[2], nullptr, 10)}, n{std::strtoul(argv[3], nullptr, 10)};
	auto seconds{std::strtoul(argv[4], nullptr, 10)}, minimum{std::strtoul(argv[5], nullptr, 10)};
	unsigned mode{argc == 7 ? static_cast<unsigned>(std::strtoul(argv[6], nullptr, 10)) : 16u};
	// The synchronous build also rotates the separate public byte-transmit interface.
	constexpr unsigned mode_mask{FAST_IO_ACCEPTANCE_ASYNC_MARKS == 0 ? 15u : 7u};
	if (pair >= kinds * kinds || n > (32u << 20) || (mode > mode_mask && mode != 16u))
	{
		return 2;
	}
	constexpr auto entries{pair_entries(std::make_index_sequence<kinds * kinds>{})};
	std::string base{argv[1]};
	base += "/pair-" + std::to_string(pair);
	auto source{base + ".in"}, sink{base + ".out"};
	std::vector<char> text(n + 1), actual(n + 2 * sizeof(marker) + 1);
	std::mt19937_64 generator(0xc40998a1u + pair);
	for (std::size_t i{}; i != n; ++i)
	{
		text[i] = static_cast<char>(generator());
	}
	seed_file(source.c_str(), text.data(), n);
	auto started{clock_type::now()}, deadline{started + std::chrono::seconds(seconds)};
	std::chrono::nanoseconds elapsed{};
	std::size_t bytes{}, trial{};
	do
	{
		auto current{mode == 16u ? static_cast<unsigned>(trial & mode_mask) : mode};
		unsigned prefixes{(current >> 1u & 1u) + (current >> 2u & 1u)};
		if (current & 4u)
		{
			seed_file(sink.c_str(), marker, sizeof(marker));
		}
		auto expected{n - (n && (current & 1u))};
		auto before{clock_type::now()};
		auto copied{entries[pair](source.c_str(), sink.c_str(), current, text[0], n != 0)};
		elapsed += clock_type::now() - before;
		if (copied != expected ||
			!check_file(sink.c_str(), text.data() + (n - expected), expected, prefixes, actual))
		{
			std::fprintf(stderr, "%s to %s mode=%u case=%zu bytes=%zu copied=%zu expected=%zu\n",
						 names[pair / kinds], names[pair % kinds], current, trial, static_cast<std::size_t>(n),
						 copied, static_cast<std::size_t>(expected));
			return 1;
		}
		bytes += copied;
		++trial;
	} while (trial < minimum || clock_type::now() < deadline);
	std::printf("%s,%s,%zu,%u,%zu,%zu,%lld,%.3f\n", names[pair / kinds], names[pair % kinds],
				static_cast<std::size_t>(n), mode, trial, bytes, static_cast<long long>(elapsed.count()),
				std::chrono::duration<double>(clock_type::now() - started).count());
	std::remove(source.c_str());
	std::remove(sink.c_str());
}
