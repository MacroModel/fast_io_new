/** @file @brief Checks decoded lookahead and short physical reads across a batched transfer. */
#include <fast_io.h>
#include <fast_io_unit/encoding.h>

#if defined(__linux__) && !defined(__SINGLE_THREAD__)
#include <fast_io_dsal/string.h>
#include <array>
#include <cstdio>
#include <string>
#include <thread>
#include <poll.h>
#include <unistd.h>

namespace
{
using encoding = fast_io::text_encoding;
using policy = fast_io::transcoders::utf_error_policy;
using engine = fast_io::transcoders::utf_wire<char, char16_t, fast_io::encoding_scheme::utf,
											  fast_io::encoding_scheme::utf_le, policy::replace>;
static_assert(fast_io::batchable_transcode_input<engine>);
static_assert(!fast_io::batchable_transcode_input<fast_io::transcoders::utf_wire<char, char16_t>>);

/** @brief Checks the suffix after a scan stops before the end of a transformed input window. */
void check_lookahead()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto *input{std::tmpfile()};
	auto *output{std::tmpfile()};
	if (!input || !output)
	{
		fast_io::fast_terminate();
	}
	std::string text{"#\n"};
	for (unsigned i{}; i != 18000u; ++i)
	{
		text.push_back(static_cast<char>('A' + i % 26u));
	}
	if (std::fwrite(text.data(), 1, text.size(), input) != text.size() || std::fflush(input) ||
		::lseek(::fileno(input), 0, SEEK_SET))
	{
		fast_io::fast_terminate();
	}
	fast_io::posix_io_observer source{::fileno(input)}, sink{::fileno(output)};
	auto decoder{fast_io::cond<encoding::utf8, encoding::utf16le, policy::replace>(fast_io::mnp::async(source))};
	fast_io::string line;
	fast_io::io::scan(fast_io::mnp::async(decoder), fast_io::mnp::line_get(line)).get();
	if (line.size() != 2 || line[0] != '#' || line[1] != 0)
	{
		fast_io::fast_terminate();
	}
	auto result{fast_io::io::transmit(fast_io::mnp::async(decoder), sink).get()};
	std::string expected(1, '\0');
	for (auto i{text.begin() + 2}; i != text.end(); ++i)
	{
		expected.push_back(*i);
		expected.push_back('\0');
	}
	std::string actual(expected.size() + 1u, '\0');
	if (result.transmitted != expected.size() ||
		::pread(::fileno(output), actual.data(), actual.size(), 0) != static_cast<ssize_t>(expected.size()) ||
		actual.compare(0, expected.size(), expected) || std::fclose(input) || std::fclose(output))
	{
		fast_io::fast_terminate();
	}
}

/** @brief Keeps the source open until its peer receives the first transformed scalar. */
void check_short_read()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	int input[2], output[2];
	if (::pipe(input) || ::pipe(output))
	{
		fast_io::fast_terminate();
	}
	std::thread peer{[&] {
		if (::write(input[1], "A", 1) != 1)
		{
			fast_io::fast_terminate();
		}
		pollfd ready{output[0], POLLIN, 0};
		if (::poll(&ready, 1, 5000) != 1)
		{
			fast_io::fast_terminate();
		}
		std::array<char, 2> head{};
		if (::read(output[0], head.data(), head.size()) != 2 || head[0] != 'A' || head[1] != 0)
		{
			fast_io::fast_terminate();
		}
		if (::close(input[1]))
		{
			fast_io::fast_terminate();
		}
	}};
	fast_io::posix_io_observer source{input[0]}, sink{output[1]};
	auto decoder{fast_io::cond<encoding::utf8, encoding::utf16le, policy::replace>(fast_io::mnp::async(source))};
	auto result{fast_io::io::transmit(fast_io::mnp::async(decoder), sink).get()};
	peer.join();
	if (result.transmitted != 2 || ::close(input[0]) || ::close(output[0]) || ::close(output[1]))
	{
		fast_io::fast_terminate();
	}
}

#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
/** @brief Requires a strict input decoder to deliver malformed and truncated data through the selected exception ABI. */
void check_strict_failure(char const *bytes, std::size_t size)
{
	auto *input{std::tmpfile()};
	auto *output{std::tmpfile()};
	if (!input || !output || std::fwrite(bytes, 1, size, input) != size || std::fflush(input) ||
		::lseek(::fileno(input), 0, SEEK_SET))
	{
		fast_io::fast_terminate();
	}
	fast_io::posix_io_observer source{::fileno(input)}, sink{::fileno(output)};
	auto decoder{fast_io::cond<encoding::utf8, encoding::utf16le>(fast_io::mnp::async(source))};
	bool rejected{};
	try
	{
		fast_io::io::transmit(fast_io::mnp::async(decoder), sink).get();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error error)
	{
		rejected = error == ::std::parse_errc::invalid;
	}
#else
	catch (fast_io::error error)
	{
		rejected = error == fast_io::parse_code::invalid;
	}
#endif
	if (!rejected || std::fclose(input) || std::fclose(output))
	{
		fast_io::fast_terminate();
	}
}
#endif
} // namespace
#endif

int main()
{
#if defined(__linux__) && !defined(__SINGLE_THREAD__)
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions)
	check_strict_failure("\xff", 1);
	check_strict_failure("\xf0\x9f\x98", 3);
#endif
#if defined(__HERBCEPTIONS__)
	try
	{
		check_lookahead();
		check_short_read();
	}
	catch throws(::std::error)
	{
		return 1;
	}
#else
	check_lookahead();
	check_short_read();
#endif
#endif
}
