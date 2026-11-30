#include <string>
#include <fast_io.h>
#if (defined(__linux__) || defined(__FreeBSD__) || defined(__NetBSD__) || defined(__OpenBSD__) || defined(__APPLE__)) && !defined(FAST_IO_TEST_FREESTANDING)
#include <fcntl.h>
#include <unistd.h>

namespace
{


/** @brief Fails an assertion in release and debug configurations. */
void check(bool condition)
{
	if (!condition)
	{
		::fast_io::fast_terminate();
	}
}

/** @brief Closes a pipe writer only after the final asynchronous write has completed. */
::fast_io::async::task<void> produce(::fast_io::posix_file writer, ::std::string const &text)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	co_await ::fast_io::io::print(::fast_io::async::async(writer), text);
	writer.close();
}

/** @brief Starts an empty nonblocking pipe reader first, and drains its back-pressured writer accurately. */
void pipe_transfer(bool high_descriptor = false)
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	::fast_io::posix_pipe pipe;
	int ends[2]{pipe.in().release(), pipe.out().release()};
	if (high_descriptor)
	{
		// Some sandboxes cap the descriptor limit below the conventional libc select bitmap.
		auto const high{::fcntl(ends[0], F_DUPFD, 2049)};
		if (high >= 0)
		{
			::close(ends[0]);
			ends[0] = high;
		}
	}
	for (int fd : ends)
	{
		check(::fcntl(fd, F_SETFL, O_NONBLOCK) == 0);
	}
	::fast_io::posix_file input{ends[0]};
	::std::string expected(512u * 1024u, 'q');
	expected[8191] = 'A';
	expected.back() = 'Z';
	::std::string text;
	::fast_io::ostring_ref_std sink{&text};
	auto reader{::fast_io::io::transmit(::fast_io::async::async(input), sink)};
	auto writer{produce(::fast_io::posix_file{ends[1]}, expected)};
	::fast_io::async::details::run(reader, writer);
	writer.get();
	check(reader.get().transmitted == expected.size());
	check(text == expected);
	check((::fcntl(input.native_handle(), F_GETFL) & O_NONBLOCK) != 0);
}

#if defined(__cpp_exceptions) || defined(__HERBCEPTIONS__)
/** @brief Rejects physical EOF in the middle of a wide public element. */
void truncated_unit()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	::fast_io::posix_pipe pipe;
	int ends[2]{pipe.in().release(), pipe.out().release()};
	::fast_io::u32posix_file input{ends[0]};
	check(::write(ends[1], "abc", 3) == 3);
	::close(ends[1]);
	::std::u32string text;
	::fast_io::u32ostring_ref_std sink{&text};
	try
	{
		::fast_io::io::transmit(::fast_io::async::async(input), sink).get();
		::fast_io::fast_terminate();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error failure)
	{
		check(failure == ::std::parse_errc::end_of_file && text.empty());
	}
#else
	catch (::fast_io::error const &failure)
	{
		check(failure.domain == ::fast_io::parse_domain_value && text.empty());
	}
#endif
}

/** @brief Checks that an I/O failure is delivered by get after the batch completes. */
void invalid_descriptor()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
#if !defined(__HERBCEPTIONS__)
	try
	{
		::fast_io::io::print(::fast_io::async::async(::fast_io::posix_io_observer{-1}), "x");
		::fast_io::fast_terminate();
	}
	catch (::fast_io::error const &error)
	{
		check(error.domain == ::fast_io::posix_domain_value && error.code == EBADF);
	}
#endif
	auto failed{::fast_io::io::print(::fast_io::async::async(::fast_io::posix_io_observer{-1}), "x")};
	::fast_io::async::details::run(failed);
	try
	{
		failed.get();
		::fast_io::fast_terminate();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error failure)
	{
		check(failure == ::std::errc::bad_file_descriptor);
	}
#else
	catch (::fast_io::error const &error)
	{
		check(error.domain == ::fast_io::posix_domain_value && error.code == EBADF);
	}
#endif
}
#endif
} // namespace
#endif

/** @brief Runs native pipe progress and error tests when a Linux descriptor backend is available. */
int main()
{
#if (defined(__linux__) || defined(__FreeBSD__) || defined(__NetBSD__) || defined(__OpenBSD__) || defined(__APPLE__)) && !defined(FAST_IO_TEST_FREESTANDING)
	pipe_transfer();
#if defined(__linux__)
	pipe_transfer(true);
#endif
#if defined(__cpp_exceptions) || defined(__HERBCEPTIONS__)
	truncated_unit();
	invalid_descriptor();
#endif
#endif
}
