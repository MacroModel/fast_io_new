/** @file @brief Verifies capability probes, buffered fast paths and Linux ENOSYS fallback through public operations. */
#include <fast_io.h>
#include "../scan_outcome.h"
#include <fast_io_device.h>
#include <string>

#if defined(__linux__) && defined(__x86_64__) && defined(__GLIBC__)
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
#include "../posix_termination.h"
#endif

namespace
{
/** @brief Makes every boundary check effective in release and sanitizer builds. */
void check(bool condition)
{
	if (!condition)
	{
		::std::_Exit(1);
	}
}

/** @brief Exercises actual cursor publication before and after a put-area miss. */
void buffered_range()
{
	fast_io::obuf_file buffer{fast_io::io_temp};
	auto out{fast_io::operations::output_stream_ref(buffer)};
	static_assert(fast_io::async::immediate_output_range<decltype(out)>);
	char const text[]{"AB"};
	check(!output_stream_try_write_define(out, text, text + 2));
	fast_io::io::print(buffer, "x");
	auto *before{obuffer_curr(out)};
	check(output_stream_try_write_define(out, text, text + 2));
	check(obuffer_curr(out) == before + 2 && before[0] == 'A' && before[1] == 'B');
}

/** @brief Compares the complete decimal prefix and fallback paths across a physical refill. */
void decimal_scan()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	fast_io::native_file f{fast_io::io_temp};
	std::string data(131071, ' ');
	data += "-42 456\n123\t789\n";
	check(::write(f.fd, data.data(), data.size()) == static_cast<ssize_t>(data.size()));
	check(::lseek(f.fd, 0, SEEK_SET) == 0);
	fast_io::ibuf_file in{::dup(f.fd)};
	int a{}, b{};
	fast_io::io::scan(::fast_io::mnp::async(in), a, b).get();
	check(a == -42 && b == 456);
	auto ref{fast_io::operations::input_stream_ref(in)};
	auto before{ibuffer_curr(ref)};
	check(input_stream_scan_ready_define(ref, fast_io::io_type<int>, fast_io::io_type<int>));
	check(ibuffer_curr(ref) == before);
	fast_io::io::scan(::fast_io::mnp::async(in), a, b).get();
	check(a == 123 && b == 789);
	check(!::fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS { fast_io::io::scan(::fast_io::mnp::async(in), a).get(); }));
}

/** @brief Produces a pipe record only after the transfer with an unmarked blocking source has started. */
fast_io::async::task<void> feed(fast_io::posix_file &out)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	co_await fast_io::async::details::yield();
	co_await fast_io::io::print(::fast_io::mnp::async(out), "data");
	out.close();
}

/** @brief Verifies mixed marking permits the producer and a backpressured consumer to make progress together. */
void mixed_pipe()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{

	fast_io::posix_pipe pipe;
	fast_io::native_file sink{fast_io::io_temp};
	auto receive{fast_io::io::transmit(pipe.in(), ::fast_io::mnp::async(sink))};
	auto send{feed(pipe.out())};
	fast_io::async::details::run(receive, send);
	check(receive.get().transmitted == 4);
	send.get();
	char data[4];
	check(::pread(sink.fd, data, sizeof(data), 0) == 4 && __builtin_memcmp(data, "data", 4) == 0);
}

/** @brief Checks legacy positional I/O over an empty leading segment at an offset beyond four GiB. */
void positional_and_pair()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	char name[]{"/tmp/fast_io_compat_XXXXXX"};
	int fd{::mkstemp(name)};
	check(fd >= 0 && ::unlink(name) == 0);
	fast_io::native_file file{fd};
	constexpr fast_io::intfpos_t position{(fast_io::intfpos_t{1} << 32) + 7};
	char input[]{'q', 'w', 'e'}, output[3]{};
	fast_io::io_scatter_t write[]{{input, 0}, {input, 3}}, read[]{{output, 0}, {output, 3}};
	auto w{fast_io::details::posix_scatter_pwrite_bytes_impl(fd, write, 2, position, fast_io::seekdir::beg)};
	auto r{fast_io::details::posix_scatter_pread_bytes_impl(fd, read, 2, position, fast_io::seekdir::beg)};
	check(w.position == 2 && r.position == 2 && __builtin_memcmp(input, output, 3) == 0);
	check(::lseek(fd, 0, SEEK_CUR) == 0 && fast_io::file_size(file) == static_cast<std::size_t>(position + 3));
	// Start at the populated suffix so a sparse-file regression never copies four GiB.
	check(::lseek(fd, position, SEEK_SET) == position);
	fast_io::native_file out{fast_io::io_temp};
	auto result{fast_io::io::transmit(::fast_io::mnp::async(file), out).get()};
	check(result.transmitted == 3 && ::pread(out.fd, output, 3, 0) == 3);
	check(__builtin_memcmp(input, output, 3) == 0);
}
} // namespace
#endif

/** @brief Tests on the running Linux ABI and allows other targets to compile the same test inventory. */
int main()
{
#if defined(__linux__) && defined(__x86_64__) && defined(__GLIBC__)
#if !defined(__HERBCEPTIONS__) && !defined(__cpp_exceptions) && !defined(_CPPUNWIND)
	// EOF is fatal in this ABI. Only the child consumes the missing field.
	if (!::fast_io_test::terminated_as_configured(::fast_io_test::child_status(decimal_scan)))
	{
		return 1;
	}
#endif
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		mixed_pipe();
		buffered_range();
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
		decimal_scan();
#endif
		positional_and_pair();
#if defined(__HERBCEPTIONS__)
	}
	catch throws(::std::error)
	{
		return 1;
	}
#endif
#endif
}
