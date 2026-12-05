#include <fast_io.h>
#include "../scan_outcome.h"
#include <fast_io_device.h>
#if defined(__linux__) || defined(__FreeBSD__) || defined(__APPLE__)
#include <array>
#include <fcntl.h>
#include <cstdlib>
#include <string>
#if defined(__GLIBC__)
#include <sched.h>
#include <signal.h>
#include <sys/resource.h>
#endif
#include <unistd.h>
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
#include "../posix_termination.h"
#endif

namespace
{
/** @brief Checks kernel progress and byte identity independently of build configuration. */
void check(bool value)
{
	if (!value)
	{
		::std::_Exit(1);
	}
}

/** @brief Compares every accepted short field against the ordinary integer grammar and its exact cursor. */
template <typename Char, typename T>
void short_decimal_fields()
{
	for (unsigned width{}; width <= 10; ++width)
	{
		for (unsigned following{}; following != 256; ++following)
		{
			for (auto prefix : {' ', '\n', '\t', '-', '+', '0', '9'})
			{
				Char data[16]{};
				data[0] = static_cast<Char>(prefix);
				for (unsigned i{}; i != width; ++i)
				{
					data[i + 1] = static_cast<Char>('1' + i % 9u);
				}
				data[width + 1] = static_cast<Char>(following);
				Char const *cursor{data};
				T candidate{42};
				if (::fast_io::details::io_buffer::short_decimal(cursor, candidate))
				{
					T expected{};
					auto alias{scan_alias_define(::fast_io::io_alias, expected)};
					auto result{scan_contiguous_define(::fast_io::io_reserve_type<Char, decltype(alias)>, static_cast<Char const *>(data),
													   static_cast<Char const *>(data + 16), alias)};
					check(result.code == ::fast_io::parse_code::ok && result.iter == cursor && expected == candidate);
				}
				else
				{
					check(cursor == data && candidate == 42);
				}
			}
		}
	}
}

/** @brief Creates an independent regular file description and unlinks its directory entry. */
::fast_io::posix_file temporary()
{
	auto const *directory{::std::getenv("TMPDIR")};
	::std::string name{directory && *directory ? directory : "/tmp"};
	name += "/fast_io_async_XXXXXX";
	int fd{::mkstemp(name.data())};
	check(fd >= 0 && ::unlink(name.c_str()) == 0);
	return ::fast_io::posix_file{fd};
}

/** @brief Keeps both initial file positions nonzero and supplies different contents for every concurrent transfer. */
struct lane
{
	::fast_io::posix_file source{temporary()}, destination{temporary()};
	char bytes[71]{};

	/** @brief Seeds a partial block and optionally forces the kernel to decline splice on the write side. */
	void prepare(unsigned seed, bool append)
	{
		for (unsigned i{}; i != sizeof(bytes); ++i)
		{
			bytes[i] = static_cast<char>((i * 17u + seed) & 127u);
		}
		::fast_io::operations::write_all(source, bytes, bytes + sizeof(bytes));
		::fast_io::operations::write_all(destination, bytes, bytes + 1);
		check(::lseek(source.fd, 1, SEEK_SET) == 1);
		if (append)
		{
			check(::fcntl(destination.fd, F_SETFL, O_APPEND) == 0);
		}
	}

	/** @brief Verifies both cursors and every byte, including writes recovered from the private pipe. */
	void verify()
	{
		check(::lseek(source.fd, 0, SEEK_CUR) == sizeof(bytes) && ::lseek(destination.fd, 0, SEEK_CUR) == sizeof(bytes));
		char copy[sizeof(bytes)]{};
		check(::pread(destination.fd, copy, sizeof(copy), 0) == sizeof(copy));
		for (unsigned i{}; i != sizeof(bytes); ++i)
		{
			check(bytes[i] == copy[i]);
		}
	}
};

/** @brief Generates position-dependent bytes so a duplicated or reordered chunk fails verification. */
constexpr char expected_byte(::std::size_t position) noexcept
{
	return static_cast<char>((position * 17u + position / 251u + position / 65521u) & 127u);
}

#if defined(__FreeBSD__) || defined(__APPLE__)
/** @brief Checks that the bytes outside an in-place destination range survive the transfer. */
::fast_io::async::task<void> overwrite_existing(bool extend, bool nonblocking = false)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto input{temporary()}, output{temporary()};
	constexpr char source[]{"abcdefgh"}, destination[]{"0123456789ABCDEF"};
	auto const original_size{extend ? 4u : 16u};
	auto const read_position{extend ? 0u : 3u};
	auto const write_position{extend ? 1u : 4u};
	::fast_io::operations::write_all(input, source, source + 8);
	::fast_io::operations::write_all(output, destination, destination + original_size);
	check(::lseek(input.fd, read_position, SEEK_SET) == read_position);
	check(::lseek(output.fd, write_position, SEEK_SET) == write_position);
	if (nonblocking)
	{
		check(::fcntl(output.fd, F_SETFL, O_NONBLOCK) == 0);
	}
	auto const result{co_await ::fast_io::io::transmit(::fast_io::mnp::async(input), output)};
	// The extending case tests the final existing byte and the resulting file size.
	check(result.transmitted == 8u - read_position && ::lseek(output.fd, 0, SEEK_CUR) == 9);
	char copy[17]{};
	auto const final_size{extend ? 9u : 16u};
	check(::pread(output.fd, copy, sizeof(copy), 0) == final_size);
	auto const *expected{extend ? "0abcdefgh" : "0123defgh9ABCDEF"};
	for (unsigned i{}; i != final_size; ++i)
	{
		check(copy[i] == expected[i]);
	}
}
#endif

/** @brief Checks native copying from a current offset, including optional cold-source readahead. */
::fast_io::async::task<void> positioned_copy(::std::size_t size, ::std::size_t start, bool append,
											 [[maybe_unused]] bool cold = false)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	auto source{temporary()}, destination{temporary()};
	char buffer[8192];
	for (::std::size_t pos{}; pos != size;)
	{
		auto const n{size - pos < sizeof(buffer) ? size - pos : sizeof(buffer)};
		for (::std::size_t i{}; i != n; ++i)
		{
			buffer[i] = expected_byte(pos + i);
		}
		::fast_io::operations::write_all(source, buffer, buffer + n);
		pos += n;
	}
#if defined(__linux__) && defined(POSIX_FADV_DONTNEED)
	if (cold)
	{
		// Linux can discard clean pages without affecting either live file position.
		check(::fdatasync(source.fd) == 0);
		(void)::posix_fadvise(source.fd, 0, 0, POSIX_FADV_DONTNEED);
	}
#endif
	check(::lseek(source.fd, static_cast<::off_t>(start), SEEK_SET) == static_cast<::off_t>(start));
	if (append)
	{
		check(::fcntl(destination.fd, F_SETFL, O_APPEND) == 0);
	}

	auto transfer{::fast_io::io::transmit(::fast_io::mnp::async(source), ::fast_io::mnp::async(destination))};
	auto const result{co_await transfer};
	// The frame has been consumed. Its receipt must still distinguish the terminal points from absent ones.
	namespace ax = ::fast_io::async;
	auto saved{static_cast<decltype(transfer) &&>(transfer)};
	check(saved.status().done() && !saved.status().error);
	check(saved.state(ax::input_point<0>) == ax::point_state::complete);
	check(saved.state(ax::output_point<0>) == ax::point_state::complete);
	check(saved.state(ax::output_point<1>) == ax::point_state::unavailable);
	check(result.transmitted == size - start);
	check(::lseek(source.fd, 0, SEEK_CUR) == static_cast<::off_t>(size));
	check(::lseek(destination.fd, 0, SEEK_CUR) == static_cast<::off_t>(size - start));
	for (::std::size_t pos{start}; pos != size;)
	{
		auto const n{size - pos < sizeof(buffer) ? size - pos : sizeof(buffer)};
		check(::pread(destination.fd, buffer, n, static_cast<::off_t>(pos - start)) == static_cast<::ssize_t>(n));
		for (::std::size_t i{}; i != n; ++i)
		{
			check(buffer[i] == expected_byte(pos + i));
		}
		pos += n;
	}
}

/** @brief Verifies that the fast resident path has the same timing, ownership and assignment order as a suspended job. */
void resident_records()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	auto store{temporary()};
	{
		::fast_io::obuf_file out{::dup(store.fd)};
		::fast_io::io::print(out, "1 ");
		auto view{::fast_io::operations::output_stream_ref(out)};
		auto *before{obuffer_curr(view)};
		unsigned value{23};
		auto job{::fast_io::io::print(::fast_io::mnp::async(out), value, " ")};
		check(obuffer_curr(view) == before);
		value = 99;
		auto moved{static_cast<decltype(job) &&>(job)};
		moved.get();
		check(obuffer_curr(view) - before == 3);
		::fast_io::async::task<void> explicitly_typed{::fast_io::io::print(::fast_io::mnp::async(out), "45 ")};
		explicitly_typed.get();
		auto separate{temporary()};
		auto named{::fast_io::io::print(::fast_io::mnp::async(out), "67 ")};
		auto peer{::fast_io::io::print(::fast_io::mnp::async(separate), "independent")};
		::fast_io::async::details::run(peer, named);
		peer.get();
		named.get();
	}
	check(::lseek(store.fd, 0, SEEK_SET) == 0);
	::fast_io::ibuf_file in{::dup(store.fd)};
	unsigned head{}, same{99}, tail{};
	::fast_io::io::scan(in, head);
	check(head == 1);
	auto view{::fast_io::operations::input_stream_ref(in)};
	auto *before{ibuffer_curr(view)};
	auto job{::fast_io::io::scan(::fast_io::mnp::async(in), same, same)};
	check(ibuffer_curr(view) == before && same == 99);
	job.get();
	check(same == 45);
	auto named{::fast_io::io::scan(::fast_io::mnp::async(in), tail)};
	::fast_io::async::details::run_with([]() noexcept {}, named);
	named.get();
	check(tail == 67);
	check(!::fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS { ::fast_io::io::scan(::fast_io::mnp::async(in), tail).get(); }));
}


/** @brief Exceeds one kernel submission queue and mixes append fallback with successful direct transfers. */
template <::std::size_t... I>
void batch(::std::index_sequence<I...>)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	::std::array<lane, sizeof...(I)> lanes;
	(lanes[I].prepare(static_cast<unsigned>(I), I % 3u == 0), ...);
	::std::array jobs{::fast_io::io::transmit(::fast_io::mnp::async(lanes[I].source), ::fast_io::mnp::async(lanes[I].destination))...};
	::fast_io::async::details::run(jobs[I]...);
	(check(jobs[I].get().transmitted == 70), ...);
	(lanes[I].verify(), ...);
}
#if defined(__linux__) && defined(__GLIBC__) && defined(__x86_64__) && !defined(__ILP32__)
#if defined(__cpp_exceptions) || defined(__HERBCEPTIONS__) || defined(_CPPUNWIND)
/** @brief Selects the public operation whose output must survive a short regular-file write. */
enum class limited_operation
{
	file_transfer,
	memory_transfer,
	record_print
};

/**
 * @brief Checks the exact accepted prefix for both transfer providers and staged record output.
 * @details A soft file-size limit induces a short write followed by EFBIG. After restoring the
 * limit, a second transfer detects unexpected reuse of a private pipe containing unwritten bytes.
 */
void limited_destination(limited_operation operation)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	constexpr ::std::size_t bytes{2u * 1024u * 1024u}, limit{1024u * 1024u + 37u};
	auto input{temporary()}, output{temporary()};
	::std::string payload;
	if (operation != limited_operation::file_transfer)
	{
		// Both in-memory operations borrow the same binary payload, including embedded zeroes.
		payload.reserve(bytes);
	}
	::std::array<char, 8192> block;
	for (::std::size_t offset{}; offset != bytes; offset += block.size())
	{
		for (::std::size_t i{}; i != block.size(); ++i)
		{
			block[i] = expected_byte(offset + i);
		}
		if (operation != limited_operation::file_transfer)
		{
			payload.append(block.data(), block.size());
		}
		else
		{
			::fast_io::operations::write_all(input, block.data(), block.data() + block.size());
		}
	}
	check(::lseek(input.fd, 0, SEEK_SET) == 0);
	struct ::rlimit previous;
	check(::getrlimit(RLIMIT_FSIZE, &previous) == 0);
	struct ::sigaction ignore{}, saved{};
	ignore.sa_handler = SIG_IGN;
	check(::sigemptyset(&ignore.sa_mask) == 0 && ::sigaction(SIGXFSZ, &ignore, &saved) == 0);
	auto restricted{previous};
	restricted.rlim_cur = limit;
	check(::setrlimit(RLIMIT_FSIZE, &restricted) == 0);
	bool failed{};
	try
	{
		if (operation == limited_operation::record_print)
		{
			::fast_io::io::print(::fast_io::mnp::async(output), ::fast_io::manipulators::strvw(payload)).get();
		}
		else if (operation == limited_operation::memory_transfer)
		{
			::fast_io::ibuffer_view view{payload.data(), payload.data() + payload.size()};
			::fast_io::io::transmit(::fast_io::mnp::async(view), ::fast_io::mnp::async(output)).get();
		}
		else
		{
			::fast_io::io::transmit(::fast_io::mnp::async(input), ::fast_io::mnp::async(output)).get();
		}
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error error)
	{
		failed = error == ::std::errc::file_too_large;
	}
#else
	catch (::fast_io::error const &error)
	{
		failed = error.domain == ::fast_io::posix_domain_value && error.code == EFBIG;
	}
#endif
	check(::setrlimit(RLIMIT_FSIZE, &previous) == 0 && ::sigaction(SIGXFSZ, &saved, nullptr) == 0);
	check(failed && ::lseek(output.fd, 0, SEEK_END) == static_cast<::off_t>(limit));
	for (::std::size_t offset{}; offset != limit;)
	{
		auto n{::pread(output.fd, block.data(), block.size(), static_cast<::off_t>(offset))};
		check(n > 0);
		for (::std::size_t i{}; i != static_cast<::std::size_t>(n); ++i)
		{
			check(block[i] == expected_byte(offset + i));
		}
		offset += static_cast<::std::size_t>(n);
	}
	positioned_copy(bytes + 73u, 19u, false).get();
}

#endif

/** @brief Checks the affinity visible to an opaque worker callback after an eligible file copy. */
::fast_io::async::task<void> copy_then_observe(lane &files, cpu_set_t const &expected)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	auto result{co_await ::fast_io::io::transmit(::fast_io::mnp::async(files.source), ::fast_io::mnp::async(files.destination))};
	check(result.transmitted == sizeof(files.bytes) - 1);
	co_await ::fast_io::async::details::invoke_blocking([&] {
		cpu_set_t current{};
		check(::sched_getaffinity(0, sizeof(current), &current) == 0 && CPU_EQUAL(&current, &expected));
	});
}

/** @brief Gives the private executor two allowed CPUs and verifies restoration before unrelated work. */
void verify_worker_affinity()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	cpu_set_t original{}, pair{};
	if (::sched_getaffinity(0, sizeof(original), &original) != 0 || CPU_COUNT(&original) < 2)
	{
		return;
	}
	unsigned selected{};
	for (unsigned cpu{}; cpu != CPU_SETSIZE && selected != 2; ++cpu)
	{
		if (CPU_ISSET(cpu, &original))
		{
			CPU_SET(cpu, &pair);
			++selected;
		}
	}
	if (::sched_setaffinity(0, sizeof(pair), &pair) != 0)
	{
		return;
	}
	lane first{}, second{};
	first.prepare(1, false);
	second.prepare(2, false);
	auto a{copy_then_observe(first, pair)}, b{copy_then_observe(second, pair)};
	::fast_io::async::details::run(a, b);
	a.get();
	b.get();
	first.verify();
	second.verify();
	check(::sched_setaffinity(0, sizeof(original), &original) == 0);
}
#endif

} // namespace
#endif

/** @brief Varies both file cursors and checks every terminal observation before and after consuming and moving the result. */
#if defined(__linux__) || defined(__FreeBSD__) || defined(__APPLE__)
static void randomized_receipts(unsigned cases, unsigned seed)
{
	namespace ax = ::fast_io::async;
	auto source{temporary()}, destination{temporary()};
	::std::array<char, 96> payload{}, received{};
	for (auto &unit : payload)
	{
		seed = seed * 1664525u + 1013904223u;
		unit = static_cast<char>(seed >> 24);
	}
	::fast_io::operations::write_all(source, payload.data(), payload.data() + payload.size());
	for (unsigned i{}; i != cases; ++i)
	{
		seed = seed * 1664525u + 1013904223u;
		auto start{static_cast<::std::size_t>((seed >> 8) % (payload.size() + 1u))};
		auto offset{static_cast<::off_t>(seed % 13u)};
		check(::lseek(source.fd, static_cast<::off_t>(start), SEEK_SET) == static_cast<::off_t>(start));
		check(::lseek(destination.fd, offset, SEEK_SET) == offset);
		auto verify = [&](auto job) {
			using graph = typename decltype(job)::observable_points;
			ax::details::run(job);
			auto snapshot{job.status()};
			::fast_io::transmit_result result{};
#if defined(__HERBCEPTIONS__)
			try
			{
				result = job.get();
			}
			catch throws(::std::error)
			{
				::fast_io::fast_terminate();
			}
#else
			result = job.get();
#endif
			auto moved{static_cast<decltype(job) &&>(job)};
			check(result.transmitted == payload.size() - start && snapshot.done() && !snapshot.error);
			check(moved.status().done() && !moved.status().error);
			for (::std::size_t p{}; p != graph::count; ++p)
				check(moved.state(graph::point(p)) == snapshot.state(graph::point(p)));
			check(::pread(destination.fd, received.data(), payload.size() - start, offset) ==
				  static_cast<::ssize_t>(payload.size() - start));
			check(__builtin_memcmp(received.data(), payload.data() + start, payload.size() - start) == 0);
		};
		switch ((seed >> 24) % 3u)
		{
		case 0:
			verify(::fast_io::io::transmit(::fast_io::mnp::async(source), destination));
			break;
		case 1:
			verify(::fast_io::io::transmit(source, ::fast_io::mnp::async(destination)));
			break;
		default:
			verify(::fast_io::io::transmit(::fast_io::mnp::async(source), ::fast_io::mnp::async(destination)));
			break;
		}
	}
}
#endif

/** @brief Runs the platform queue stress test on regular files with shared current positions. */
int main([[maybe_unused]] int argc, [[maybe_unused]] char **argv)
{
#if defined(__linux__) || defined(__FreeBSD__) || defined(__APPLE__)
	if (argc == 3)
	{
		randomized_receipts(static_cast<unsigned>(::std::strtoul(argv[1], nullptr, 10)),
							static_cast<unsigned>(::std::strtoul(argv[2], nullptr, 10)));
		return 0;
	}
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
	// EOF is fatal in this ABI. Only the child consumes the missing field.
	if (!::fast_io_test::terminated_as_configured(::fast_io_test::child_status(resident_records)))
	{
		return 1;
	}
#endif
#if defined(__GLIBC__) && defined(__x86_64__) && !defined(__ILP32__)
	// A newly created pool inherits the test mask when the first worker starts.
	verify_worker_affinity();
#if defined(__cpp_exceptions) || defined(__HERBCEPTIONS__) || defined(_CPPUNWIND)
	limited_destination(limited_operation::file_transfer);
	limited_destination(limited_operation::memory_transfer);
	limited_destination(limited_operation::record_print);
#endif
#endif
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	resident_records();
#endif
	randomized_receipts(48u, 1504205u);
	short_decimal_fields<char, unsigned>();
	short_decimal_fields<char8_t, short>();
	short_decimal_fields<char16_t, unsigned short>();
	short_decimal_fields<char32_t, long>();
	short_decimal_fields<wchar_t, unsigned long long>();
	batch(::std::make_index_sequence<73>{});
	constexpr ::std::size_t mib{1024u * 1024u};
	positioned_copy(5u * mib + 73u, 0, false).get();
	positioned_copy(4u * mib, 2u * mib + 17u, false).get();
	positioned_copy(4u * mib, 2u * mib + 17u, true).get();
	positioned_copy(2u * mib, 2u * mib, false).get();
	// Both jobs use independent descriptions. The append job verifies exact progress
	// when the kernel declines its native copy strategy.
	auto first{positioned_copy(3u * mib + 19u, 73u, false, true)};
	auto second{positioned_copy(2u * mib + 17u, mib + 13u, true, true)};
	::fast_io::async::details::run(first, second);
	first.get();
	second.get();
#if defined(__FreeBSD__) || defined(__APPLE__)
	auto short_source{overwrite_existing(false)}, longer_source{overwrite_existing(true)},
		nonblocking{overwrite_existing(true, true)};
	::fast_io::async::details::run(short_source, longer_source, nonblocking);
	short_source.get();
	longer_source.get();
	nonblocking.get();
#endif
#endif
}
