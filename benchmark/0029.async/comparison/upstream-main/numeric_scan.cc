/** @file @brief Verifies and times one public arithmetic scan per field on a terminal view or a buffered file. */
#if defined(STUDY_ASYNC) && defined(STUDY_UPSTREAM)
#include "../upstream-native-includes.h"
#else
#include <fast_io.h>
#include <fast_io_device.h>
#endif
#include "window.h"
#include <cfloat>
#include <climits>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fcntl.h>
#include <string>
#include <string_view>
#include <vector>

#if defined(__HERBCEPTIONS__)
#define STUDY_THROWS throws
#else
#define STUDY_THROWS
#endif

namespace
{
namespace io = fast_io;
using target_type = STUDY_TYPE;
using digits_type = __uint128_t;
constexpr bool floating = STUDY_FLOATING;
constexpr bool signed_type = STUDY_SIGNED;
constexpr unsigned value_bits = STUDY_VALUE_BITS;
constexpr std::uint64_t split_increment = 0x9e3779b97f4a7c15ull;
constexpr std::uint64_t high_seed = 0xd1b54a32d192ed03ull;
unsigned configured_width{};
static_assert(floating || sizeof(target_type) * CHAR_BIT == value_bits + signed_type);
#if STUDY_FLOATING && STUDY_VALUE_BITS == 64
static_assert(LDBL_MANT_DIG == 64 && LDBL_MAX_EXP == 16384, "the selected long double is not x87 binary80");
#endif

/** @brief Rejects incorrect inputs and measurements before emitting a result. */
void check(bool condition, char const *message) noexcept
{
	if (!condition)
	{
		std::fprintf(stderr, "%s\n", message);
		std::abort();
	}
}

/** @brief Reads the positive record and repetition counts. */
unsigned argument_number(char const *text) noexcept
{
	char *end{};
	auto const value{std::strtoul(text, &end, 10)};
	check(end != text && *end == '\0' && value > 0 && value <= 2000000u, "invalid record or pass count");
	return static_cast<unsigned>(value);
}

/** @brief Generates a reproducible magnitude independently of the public decimal scanner. */
std::uint64_t hash_value(std::uint64_t value) noexcept
{
	value += split_increment;
	value = (value ^ (value >> 30u)) * 0xbf58476d1ce4e5b9ull;
	value = (value ^ (value >> 27u)) * 0x94d049bb133111ebull;
	return value ^ (value >> 31u);
}

/** @brief Stores the exact unsigned numerator and sign used by the spelling and result oracles. */
struct input_value
{
	digits_type magnitude;
	bool negative;

	/** @brief Constructs the expected value with an exact binary scale for floating targets. */
	target_type expected() const noexcept
	{
		// Each floating numerator fits the destination significand and the denominator is a power of two.
		if constexpr (floating)
		{
			auto const value{static_cast<target_type>(magnitude) * static_cast<target_type>(0.125)};
			return negative ? static_cast<target_type>(-value) : value;
		}
		else
		{
			auto const value{static_cast<target_type>(magnitude)};
			return negative ? static_cast<target_type>(-value) : value;
		}
	}

	/** @brief Writes a decimal spelling including its terminator without using fast_io. */
	void spell(std::string &out) const
	{
		if (negative)
		{
			out += '-';
		}
		char reversed[40];
		char *end{reversed + sizeof(reversed)};
		auto *last{end};
		digits_type digits{floating ? magnitude / 8u : magnitude};
		do
		{
			*--last = static_cast<char>('0' + static_cast<unsigned>(digits % 10u));
			digits /= 10u;
		} while (digits != 0u);
		out.append(last, end);
		if constexpr (floating)
		{
			constexpr char const *fraction[] = {".000", ".125", ".250", ".375", ".500", ".625", ".750", ".875"};
			out += fraction[static_cast<unsigned>(magnitude % 8u)];
		}
		out += '\n';
	}
};

/** @brief Visits the full magnitude range and periodically injects zero and the maximum. */
input_value record_value(unsigned row) noexcept
{
	constexpr auto mask{~digits_type{} >> (128u - value_bits)};
	if constexpr (!floating && signed_type && value_bits == 31)
	{
		if (configured_width != 0u)
		{
			std::uint64_t first{1};
			for (unsigned i{1}; i < configured_width; ++i)
			{
				first *= 10u;
			}
			auto const lower{configured_width == 1u ? 0u : first};
			auto const upper{configured_width == 10u ? static_cast<std::uint64_t>(mask) : first * 10u - 1u};
			auto const value{row % 257u == 0u ? lower : row % 257u == 1u ? upper
																		 : lower + hash_value(row) % (upper - lower + 1u)};
			return {value, (row & 1u) != 0u && value != 0u};
		}
	}
	auto const generated{(static_cast<digits_type>(hash_value(row ^ high_seed)) << 64u) | hash_value(row)};
	auto const magnitude{row % 257u == 0u ? digits_type{} : row % 257u == 1u ? mask
																			 : generated & mask};
	return {magnitude, signed_type && (row & 1u) != 0u && magnitude != 0u};
}

/** @brief Identifies the exact byte stream used by each implementation. */
std::uint64_t input_digest(std::string_view data) noexcept
{
	std::uint64_t hash{14695981039346656037ull};
	for (unsigned char value : data)
	{
		hash = (hash ^ value) * 1099511628211ull;
	}
	return hash;
}

/** @brief Verifies each result against the generator after the measured loop. */
std::uint64_t check_records(std::vector<target_type> const &values) noexcept
{
	std::uint64_t hash{};
	for (unsigned row{}; row != values.size(); ++row)
	{
		auto const source{record_value(row)};
		if (values[row] != source.expected())
		{
			std::fprintf(stderr, "field mismatch at record %u\n", row);
			std::abort();
		}
		hash = hash * 107u + static_cast<std::uint64_t>(source.magnitude);
		hash = hash * 107u + static_cast<std::uint64_t>(source.magnitude >> 64u);
		hash = hash * 107u + source.negative;
	}
	return hash;
}

#if defined(STUDY_ASYNC)
#if defined(STUDY_UPSTREAM)
using operation = io::io_async_task<>;
using scheduler = io::linux_io_uring_observer;
#else
using operation = io::async::task<void>;
struct scheduler
{};
#endif

/** @brief Awaits a separate public scan for every field. */
template <typename Input>
[[gnu::noinline]] operation scan_records(scheduler ring, Input &input, target_type *values, unsigned count) STUDY_THROWS
{
	for (unsigned row{}; row != count; ++row)
	{
#if defined(STUDY_UPSTREAM)
		co_await io::io::async_scan(ring, {}, input, values[row]);
#else
		co_await io::io::scan(io::mnp::async(input), values[row]);
#endif
	}
}

/** @brief Drives the asynchronous root to completion before inspecting the result. */
template <typename Input>
void scan_all(scheduler ring, Input &input, target_type *values, unsigned count) STUDY_THROWS
{
	auto job{scan_records(ring, input, values, count)};
#if defined(STUDY_UPSTREAM)
	job.resume();
	while (!job.done())
	{
		io::io_async_wait(ring);
	}
	job.rethrow_if_error();
#else
	io::async::details::run(job);
	job.get();
#endif
}
#else
struct scheduler
{};

/** @brief Reads each synchronous field through the public single-target entry point. */
template <typename Input>
[[gnu::noinline]] void scan_all(scheduler, Input &input, target_type *values, unsigned count) STUDY_THROWS
{
	for (unsigned row{}; row != count; ++row)
	{
		io::io::scan(input, values[row]);
	}
}
#endif

/** @brief Checks the final cursor after one pass through the selected endpoint. */
template <bool buffered>
bool execute(scheduler ring, std::string const &data, char const *path, target_type *values, unsigned count) STUDY_THROWS
{
	if constexpr (buffered)
	{
		auto const fd{::open(path, O_RDONLY)};
		check(fd >= 0, "open input");
		io::basic_ibuf<io::posix_file> input{io::posix_file{fd}};
		scan_all(ring, input, values, count);
		auto ref{io::operations::input_stream_ref(input)};
		auto *cursor{ibuffer_curr(ref)};
		auto *last{ibuffer_end(ref)};
		if (cursor == last && ibuffer_underflow(ref))
		{
			cursor = ibuffer_curr(ref);
			last = ibuffer_end(ref);
		}
		return cursor != last && *cursor == '\n';
	}
	else
	{
		io::ibuffer_view input{data.data(), data.data() + data.size()};
		scan_all(ring, input, values, count);
		return input.curr_ptr == data.data() + data.size() - 2u;
	}
}

/** @brief Warms the selected route and measures complete runs on the same input bytes. */
template <bool buffered>
int run(char const *path, unsigned count, unsigned passes) STUDY_THROWS
{
	std::string text;
	for (unsigned row{}; row != count; ++row)
	{
		record_value(row).spell(text);
	}
	text += '@';
	if constexpr (buffered)
	{
		auto *file{std::fopen(path, "wb")};
		check(file && std::fwrite(text.data(), 1u, text.size(), file) == text.size(), "write fixture");
		check(std::fclose(file) == 0, "close fixture");
	}
#if defined(STUDY_ASYNC) && defined(STUDY_UPSTREAM)
	io::linux_io_uring owner{io::native_interface, 64, 0};
	scheduler ring{owner.native_handle()};
#else
	scheduler ring{};
#endif
	std::vector<target_type> output(count);
	std::vector<unsigned char> marks(passes);
	check(execute<buffered>(ring, text, path, output.data(), count), "warmup cursor mismatch");
	check_records(output);
	measured_window window;
	window.begin();
	for (unsigned pass{}; pass != passes; ++pass)
	{
		marks[pass] = execute<buffered>(ring, text, path, output.data(), count);
	}
	auto const elapsed{window.finish()};
	for (auto mark : marks)
	{
		check(mark == 1, "cursor did not retain final delimiter");
	}
	auto const digest{check_records(output)};
	std::printf("verified,%u,%u,%llu,%llu,%llu,%llu\n", count, passes,
				static_cast<unsigned long long>(window.start), static_cast<unsigned long long>(elapsed),
				static_cast<unsigned long long>(input_digest(text)), static_cast<unsigned long long>(digest));
	if constexpr (buffered)
	{
		check(std::remove(path) == 0, "remove fixture");
	}
	return 0;
}

/** @brief Selects the requested public endpoint. */
int driver(int argc, char **argv) STUDY_THROWS
{
	if (argc != 5)
	{
		return 2;
	}
	std::string_view const endpoint{argv[1]};
	if (auto const *text{std::getenv("FASTIO_DECIMAL_WIDTH")})
	{
		configured_width = argument_number(text);
		check(!floating && signed_type && value_bits == 31 && configured_width <= 10u,
			  "fixed widths require a signed 32-bit target and one to ten digits");
	}
	auto const count{argument_number(argv[2])};
	auto const passes{argument_number(argv[3])};
#if !defined(STUDY_BUFFER_ONLY)
	if (endpoint == "view")
	{
		return run<false>(argv[4], count, passes);
	}
#endif
#if !defined(STUDY_VIEW_ONLY)
	if (endpoint == "buffer")
	{
		return run<true>(argv[4], count, passes);
	}
#endif
	return 2;
}
} // namespace

/** @brief Converts an escaped scan failure into a failed benchmark process. */
int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
	{
		return driver(argc, argv);
	}
	catch throws(std::error error)
	{
		std::fprintf(stderr, "scan error %zu\n", error.code());
		return 1;
	}
#elif defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try
	{
		return driver(argc, argv);
	}
	catch (io::error error)
	{
		std::fprintf(stderr, "scan error %u\n", static_cast<unsigned>(error.code));
		return 1;
	}
#else
	return driver(argc, argv);
#endif
}
