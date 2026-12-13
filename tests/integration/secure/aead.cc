/** @file @brief RFC vectors, record publication, tampering and randomized streaming tests. */
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_crypto/secure/aead.h>
#if !defined(__cpp_exceptions) && !defined(_CPPUNWIND) && defined(_WIN32) && !defined(__CYGWIN__) && !defined(__WINE__)
#define FAST_IO_AEAD_TEST_WINDOWS_CHILD
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include "exception_checks.h"
#if !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
#include <sys/mman.h>
#endif
#endif
#include <algorithm>
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <new>
#include <random>
#include <source_location>
#include <string>
#include <string_view>
#include <vector>

namespace
{
namespace sec = fast_io::secure;
/** @brief Keeps all checks active in release builds. */
void check(bool condition, std::source_location pos = std::source_location::current())
{
	if (!condition)
	{
		std::fprintf(stderr, "%s:%u failed\n", pos.file_name(), pos.line());
		std::_Exit(1);
	}
}

/** @brief Converts fixture bytes to the production provider's immutable byte view. */
std::span<std::byte const> bytes(std::string_view s)
{
	return std::as_bytes(std::span{s});
}

/** @brief Decodes the published binary vectors expressed as hexadecimal digits. */
std::string hex(std::string_view input)
{
	std::string result;
	auto digit = [](char c) { return c <= '9' ? c - '0' : c - 'a' + 10; };
	for (std::size_t i{}; i < input.size(); i += 2)
	{
		result.push_back(static_cast<char>(16 * digit(input[i]) + digit(input[i + 1])));
	}
	return result;
}

struct fragment_source
{
	std::string_view remaining;
	std::size_t chunk;
	using input_char_type = char;
};

/** @brief Supplies short reads to force boundaries into headers, ciphertext and tags. */
struct fragment_ref
{
	using input_char_type = char;
	fragment_source *p;
};
fragment_ref input_stream_ref_define(fragment_source &s) noexcept
{
	return {&s};
}
char *read_some_underflow_define(fragment_ref ref, char *first, char *last)
{
	auto &s = *ref.p;
	auto n = std::min({s.chunk, s.remaining.size(), static_cast<std::size_t>(last - first)});
	if (n)
	{
		std::memcpy(first, s.remaining.data(), n);
	}
	s.remaining.remove_prefix(n);
	return first + n;
}

/** @brief Reads through the public transform and reports each authenticated prefix to the test observer. */
template <std::size_t capacity, typename Publish>
void decode_records(std::string_view wire, std::string_view key, std::size_t chunk, std::string_view id,
					std::array<char, 29> &next, Publish publish)
{
	fragment_source source{wire, chunk};
	auto input = sec::make_aead_input<capacity>(source, bytes(key), bytes(id));
	static_assert(decltype(input)::traits_type::secure_clear);
	static_assert(decltype(input)::traits_type::publication_mode == fast_io::transcode_input_publication_mode::authenticated_records);
	for (;;)
	{
		next.fill('?');
		auto end = fast_io::operations::read_some(input, next.data(), next.data() + next.size());
		if (end == next.data()) return;
		publish(next.data(), static_cast<std::size_t>(end - next.data()));
	}
}

#if !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
/** @brief Shares the current destination and the length of the preceding published bytes. */
struct publication
{
	std::size_t size{};
	std::array<char, 29> current{};
};

template <std::size_t capacity>
void record_publication(std::string_view wire, std::string_view key, std::size_t chunk, std::string_view id,
						publication &observed, char *prefix)
{
	decode_records<capacity>(wire, key, chunk, id, observed.current, [&](char const *p, std::size_t n) {
		check(n <= wire.size() - observed.size);
		std::memcpy(prefix + observed.size, p, n);
		observed.size += n;
	});
}
#endif

#ifdef FAST_IO_AEAD_TEST_WINDOWS_CHILD
int run_child(fast_io::win32_process_args const &args)
{
	static auto const executable = [] {
		std::wstring path(32768, L'\0');
		auto size = ::GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
		check(size != 0 && size < path.size());
		path.resize(size);
		return path;
	}();
	fast_io::win32_process child{executable, args};
	return wait_status_to_int(wait(fast_io::win32_process_observer{child}));
}

bool terminated_as_configured(int status)
{
	static int const reference = run_child({"--aead-trap"});
	check(reference != 0 && reference != 1 && reference != -1);
	return status == reference;
}

template <std::size_t capacity>
int decode_child(char **argv)
{
	auto chunk = static_cast<std::size_t>(std::strtoull(argv[4], nullptr, 10));
	auto wire_size = static_cast<std::size_t>(std::strtoull(argv[5], nullptr, 10));
	auto key_size = static_cast<std::size_t>(std::strtoull(argv[6], nullptr, 10));
	auto id_size = static_cast<std::size_t>(std::strtoull(argv[7], nullptr, 10));
	fast_io::win32_shared_memory mapping{std::string_view{argv[2]}, sizeof(publication) + 2u * wire_size + key_size + id_size};
	auto *observed = ::new (mapping.data()) publication{};
	auto *prefix = reinterpret_cast<char *>(mapping.data()) + sizeof(publication);
	auto *input = prefix + wire_size;
	record_publication<capacity>({input, wire_size}, {input + wire_size, key_size}, chunk,
		{input + wire_size + key_size, id_size}, *observed, prefix);
	return 0;
}
#endif

/** @brief Opens a whole message and checks the caller's current buffer and earlier published prefix on failure. */
template <std::size_t capacity = 4096>
bool decode(std::string_view wire, std::string_view key, std::string &published, std::size_t chunk = 23,
			std::string_view id = {})
{
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	std::array<char, 29> next;
	auto error = fast_io_test::blocking_error([&] {
		decode_records<capacity>(wire, key, chunk, id, next,
			[&](char const *p, std::size_t n) { published.append(p, n); });
	});
	if (!error) return true;
	check(error->domain == domain_define(fast_io::error_type<sec::errc>));
	check(std::all_of(next.begin(), next.end(), [](char c) { return c == '?'; }));
	return false;
#else
	// A fatal rejection never returns to the reader. Shared memory lets its parent inspect the exact
	// destination passed to read_some and all bytes the application received before that call.
#ifdef FAST_IO_AEAD_TEST_WINDOWS_CHILD
	auto name = "aead-record-test-" + std::to_string(::GetCurrentProcessId());
	fast_io::win32_shared_memory mapping{name, sizeof(publication) + 2u * wire.size() + key.size() + id.size()};
	void *storage = mapping.data();
#else
	auto length = sizeof(publication) + wire.size();
	void *storage = ::mmap(nullptr, length, PROT_READ | PROT_WRITE, MAP_ANONYMOUS | MAP_SHARED, -1, 0);
	check(storage != MAP_FAILED);
#endif
	auto *observed = ::new (storage) publication{};
	auto *prefix = static_cast<char *>(storage) + sizeof(publication);
#ifdef FAST_IO_AEAD_TEST_WINDOWS_CHILD
	auto *input = prefix + wire.size();
	input = std::copy(wire.begin(), wire.end(), input);
	input = std::copy(key.begin(), key.end(), input);
	std::copy(id.begin(), id.end(), input);
	auto status = run_child({"--aead-decode", name, capacity, chunk, wire.size(), key.size(), id.size()});
	bool complete = status == 0;
	if (!complete) check(terminated_as_configured(status));
#else
	auto status = fast_io_test::child_status([&] {
		record_publication<capacity>(wire, key, chunk, id, *observed, prefix);
	});
	bool complete = WIFEXITED(status) && WEXITSTATUS(status) == 0;
	if (!complete) check(fast_io_test::terminated_as_configured(status));
#endif
	if (!complete) check(std::all_of(observed->current.begin(), observed->current.end(), [](char c) { return c == '?'; }));
	published.append(prefix, observed->size);
#ifndef FAST_IO_AEAD_TEST_WINDOWS_CHILD
	check(::munmap(storage, length) == 0);
#endif
	return complete;
#endif
}

/** @brief Writes a fresh RFC 8188 message through the public transcoder factory. */
std::string encode(std::string_view data, std::string_view key, std::size_t rs, std::string_view id = {}, bool flush = false)
{
	std::string wire((data.size() + 3) * 20 + rs + 300, '\0');
	fast_io::obuffer_view sink{wire.data(), wire.data() + wire.size()};
	auto output = sec::make_aead_output<128>(sink, bytes(key), rs, bytes(id));
	static_assert(decltype(output)::traits_type::secure_clear);
	auto split = data.size() / 2;
	fast_io::operations::write_all(output, data.data(), data.data() + split);
	if (flush)
	{
		output.flush();
	}
	fast_io::operations::write_all(output, data.data() + split, data.data() + data.size());
	output.finish();
	output.finish();
	wire.resize(sink.size());
	return wire;
}

/** @brief Verifies standard vectors, all single-bit record corruptions and all truncation positions. */
void vectors()
{
	auto key = hex("caa76567eb587a67e88129afed6b393d");
	auto wire = hex("23506cc6d16db65bf7bbf3a8f78c679b0000100000f8d015b9bdaa160044b902916a9a19bbe231908bdadcc101d4f0fe972f138638");
	std::string out;
	check(decode(wire, key, out, 1) && out == "I am the walrus");
	for (std::size_t n{}; n < wire.size(); ++n)
	{
		out.clear();
		check(!decode(std::string_view(wire).substr(0, n), key, out, 1) && out.empty());
	}
	for (std::size_t i{21}; i != wire.size(); ++i)
	{
		for (unsigned bit{}; bit != 8; ++bit)
		{
			wire[i] ^= static_cast<char>(1u << bit);
			out.clear();
			check(!decode(wire, key, out, 1) && out.empty());
			wire[i] ^= static_cast<char>(1u << bit);
		}
	}
	out.clear();
	check(!decode(wire + '!', key, out) && out.empty());
	key[3] ^= 12;
	check(!decode(wire, key, out) && out.empty());

	key = hex("04edd954fc549672ce45b5463296d3d5");
	wire = hex("b8d0a45a2358cca4e704df638b7faa5800000019026131ce1bc721cff827be03aa746628bf1ca3baa4722458c40f2a05d45be48fa8503dd3c7239d4e114284a60cf74ac2d622a4bfb8");
	check(decode(wire, key, out, 1, "a1") && out == "I am the walrus");
	out.clear();
	check(!decode(wire, key, out, 1, "a2") && out.empty());
	check(!decode(wire.substr(0, 48), key, out, 1, "a1") && out == "I am th");
	out.clear();
	check(!decode(wire + '!', key, out, 1, "a1") && out == "I am th");
	out.clear();
	std::swap_ranges(wire.begin() + 23, wire.begin() + 48, wire.begin() + 48);
	check(!decode(wire, key, out, 1, "a1") && out.empty());
}

using clock_type = std::chrono::steady_clock;
/** @brief Tests independently generated keys, messages, fragmentation and corruption with reproducible random choices. */
void random_cases(unsigned long long minimum, unsigned seconds, unsigned seed)
{
	std::mt19937_64 rng(seed);
	auto start = clock_type::now();
	auto deadline = start + std::chrono::seconds(seconds);
	unsigned long long count{};
	do
	{
		std::string key(16 + (rng() & 15), 'k'), plain(rng() % 233, 'x');
		for (auto &c : key)
		{
			c = static_cast<char>(rng());
		}
		for (auto &c : plain)
		{
			c = static_cast<char>(rng());
		}
		auto rs = 18u + rng() % 111u;
		auto chunk = 1u + rng() % 173u;
		auto wire = encode(plain, key, rs, {}, (rng() & 1) != 0);
		std::string got;
		check(decode<128>(wire, key, got, chunk) && got == plain);
		auto pos = 21 + rng() % (wire.size() - 21);
		wire[pos] ^= static_cast<char>(1u << (rng() % 8u));
		got.clear();
		check(!decode<128>(wire, key, got, chunk) && plain.starts_with(got));
		++count;
	} while (count < minimum || clock_type::now() < deadline);
	std::printf("PASS %llu generated messages, %llu corrupt messages, %.3f seconds, seed %u\n", count, count,
				std::chrono::duration<double>(clock_type::now() - start).count(), seed);
}
} // namespace

/** @brief Runs fast regression checks by default and an optional timed randomized soak. */
int main(int argc, char **argv)
{
	std::string_view mode = argc > 1 ? argv[1] : "";
#ifdef FAST_IO_AEAD_TEST_WINDOWS_CHILD
	// The expected trap must terminate the child without an error dialog.
	::SetErrorMode(SEM_NOGPFAULTERRORBOX);
	if (mode == "--aead-trap") fast_io::fast_terminate();
	if (mode == "--aead-decode" && argc == 8)
	{
		if (std::string_view{argv[3]} == "128") return decode_child<128>(argv);
		check(std::string_view{argv[3]} == "4096");
		return decode_child<4096>(argv);
	}
	bool const file_child = mode == "--aead-file" && argc == 7;
	if (file_child)
	{
		--argc;
		++argv;
		mode = argv[1];
	}
#endif
	if (argc == 6 && (mode == "--encode" || mode == "--decode"))
	{
#ifdef FAST_IO_AEAD_TEST_WINDOWS_CHILD
		if (!file_child)
		{
			auto status = run_child({"--aead-file", mode, std::string_view{argv[2]}, std::string_view{argv[3]},
				std::string_view{argv[4]}, std::string_view{argv[5]}});
			if (status == 0) return 0;
			check(terminated_as_configured(status));
			return 2;
		}
#endif
		// The independent interoperability suite supplies disposable hexadecimal keys.
		auto key = hex(argv[2]);
		auto rs = static_cast<std::size_t>(std::strtoul(argv[3], nullptr, 10));
		auto transform = [&] {
			fast_io::ibuf_file source{std::string{argv[4]}};
			fast_io::obuf_file dest{std::string{argv[5]}};
			if (mode == "--encode")
			{
				auto writer = sec::make_aead_output(dest, bytes(key), rs);
				fast_io::io::transmit(source, writer);
				writer.finish();
			}
			else
			{
				auto reader = sec::make_aead_input(source, bytes(key));
				fast_io::io::transmit(reader, dest);
			}
		};
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
		auto error = fast_io_test::blocking_error(transform);
		if (error)
		{
			if (error->domain == domain_define(fast_io::error_type<sec::errc>)) return 2;
			throw *error;
		}
#elif defined(FAST_IO_AEAD_TEST_WINDOWS_CHILD)
		transform();
#else
		auto status = fast_io_test::child_status(transform);
		if (fast_io_test::terminated_as_configured(status)) return 2;
		check(WIFEXITED(status) && WEXITSTATUS(status) == 0);
#endif
		return 0;
	}
	vectors();
	std::string key(16, 'K'), plain(14, 'p'), got;
	auto first = encode(plain, key, 24);
	auto second = encode(plain, key, 24);
	check(first.substr(0, 16) != second.substr(0, 16));
	check(!decode<128>(first + second, key, got) && got.size() < plain.size());
	got.clear();
	auto joined = first.substr(0, 45) + second.substr(45);
	check(!decode<128>(joined, key, got) && got == plain.substr(0, 7));
	for (auto size : {0u, 1u, 7u, 8u, 14u, 15u, 64u})
	{
		plain.assign(size, 'x');
		got.clear();
		check(decode<128>(encode(plain, key, 24, "key", true), key, got, 1, "key") && got == plain);
	}
	random_cases(argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 128,
				 argc > 2 ? static_cast<unsigned>(std::strtoul(argv[2], nullptr, 10)) : 0,
				 argc > 3 ? static_cast<unsigned>(std::strtoul(argv[3], nullptr, 10)) : 8188);
}
