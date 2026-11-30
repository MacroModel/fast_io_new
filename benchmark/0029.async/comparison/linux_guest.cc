/** @file @brief PID 1 integration checks for disposable x86 Linux guest images. */
#if defined(__linux__) && ((defined(__x86_64__) && !defined(__ILP32__)) || defined(__i386__))
#include <fast_io.h>
#include <fast_io_device.h>
#include <sys/mount.h>
#include <sys/reboot.h>
#include <sys/utsname.h>
#include <unistd.h>
#include <cstdlib>
#include <sys/io.h>
#if defined(__GLIBC__)
#include <gnu/libc-version.h>
#endif


/** @brief Writes boot assertions to the inherited serial console. */
static void say(char const *s)
{
#if defined(FAST_IO_GUEST_DEBUG_PORT)
	// Some stock installer kernels load the serial driver as a module. QEMU also exposes a byte-wide debug console.
	if (::ioperm(0xe9, 1, 1) == 0)
	{
		for (auto *p{s}; *p != '\0'; ++p)
		{
			::outb(static_cast<unsigned char>(*p), 0xe9);
		}
	}
#endif
	for (auto left{__builtin_strlen(s)}; left != 0u;)
	{
		auto const n{::write(1, s, left)};
		if (n < 0 && errno == EINTR)
		{
			continue;
		}
		if (n <= 0)
		{
			return;
		}
		s += n;
		left -= static_cast<::std::size_t>(n);
	}
}
/** @brief Stops QEMU through its test-only ISA device after serial output is complete. */
[[noreturn]] static void stop(unsigned char status)
{
	::sync();
	// A virtual UART can still have bytes in its transmit FIFO after write returns.
	::usleep(100000);
	if (::ioperm(0xf4, 1, 1) == 0)
	{
		::outb(status, 0xf4);
	}
	::reboot(RB_POWER_OFF);
	for (;;)
	{
		::pause();
	}
}

/** @brief Makes a failed guest assertion visible before stopping the virtual machine. */
static void require(bool b)
{
	if (!b)
	{
		say("FAST_IO_GUEST_FAIL\n");
		stop(1);
	}
}
/** @brief Runs an independent producer against the same kernel pipe as the consumer. */
fast_io::async::task<void> fill_pipe(fast_io::posix_file &out)
{
	co_await fast_io::io::print(::fast_io::async::async(out), "pipe");
	out.close();
}
/** @brief Exercises the actual guest kernel ABI and checks the contents and descriptor flags. */
int main()
{
	// The image builder installs this marker in the disposable root filesystem.
	if (::access("/fast-io-test-guest", F_OK) != 0)
	{
		return 77;
	}
	::utsname u{};
	if (::uname(&u) != 0)
	{
		return 77;
	}
	if (::getpid() != 1)
	{
#if defined(FAST_IO_GUEST_DEBUG_PORT)
		// Linux 2.0 can fork the ramdisk init as a child of its kernel init task.
		if (::getppid() != 1 || __builtin_strncmp(u.release, "2.0.", 4) != 0)
#endif
		{
			return 77;
		}
	}
	::mkdir("/proc", 0755);
	::mount("proc", "/proc", "proc", 0, nullptr);
	say("FAST_IO_GUEST_KERNEL ");
	say(u.release);
	say("\n");
#if defined(__GLIBC__)
	say("FAST_IO_GUEST_GLIBC ");
	say(::gnu_get_libc_version());
	say("\n");
#endif

	{
		fast_io::native_file out("/data", fast_io::open_mode::out);
		fast_io::io::print(::fast_io::async::async(out), "123 ", 456, "\n").get();
		require(fast_io::file_size(out) == 8);
		require((::fcntl(out.native_handle(), F_GETFD) & FD_CLOEXEC) != 0);
	}
	{
		fast_io::ibuf_file in("/data");
		unsigned a{}, b{};
		fast_io::io::scan(::fast_io::async::async(in), a, b).get();
		require(a == 123 && b == 456);
	}
	{
		fast_io::posix_file input("/data", fast_io::open_mode::in);
		fast_io::posix_file output("/sync-data", fast_io::open_mode::out);
		require(fast_io::operations::transmit_bytes_until_eof(output, input).transmitted == 8);
		output.close();
		fast_io::posix_file check("/sync-data", fast_io::open_mode::in);
		char payload[8];
		require(fast_io::operations::read_some(check, payload, payload + 8) == payload + 8 &&
			__builtin_memcmp(payload, "123 456\n", 8) == 0);
		say("FAST_IO_SYNC_BYTE_COPY_PASS\n");
	}
	for (unsigned m{}; m != 4; ++m)
	{
		fast_io::native_file in("/data", fast_io::open_mode::in), out("/out", fast_io::open_mode::out);
		fast_io::transmit_result result;
		if (m == 0)
		{
			result = fast_io::io::transmit(in, out);
		}
		else if (m == 1)
		{
			result = fast_io::io::transmit(::fast_io::async::async(in), out).get();
		}
		else if (m == 2)
		{
			result = fast_io::io::transmit(in, ::fast_io::async::async(out)).get();
		}
		else
		{
			result = fast_io::io::transmit(::fast_io::async::async(in), ::fast_io::async::async(out)).get();
		}
		require(result.transmitted == 8);
	}
	{
		fast_io::posix_pipe pipe;
		require(::fcntl(pipe.in().native_handle(), F_GETFD) & FD_CLOEXEC);
		fast_io::native_file input("/out", fast_io::open_mode::in);
		int directory = ::open("/", O_RDONLY | O_DIRECTORY);
		require(directory >= 0);
		auto relative = fast_io::details::my_posix_openat(directory, "out", O_RDONLY | O_CLOEXEC, 0);
		require(relative >= 0);
		::close(relative);
		::close(directory);
		char contents[8];
		require(::read(input.native_handle(), contents, sizeof(contents)) == sizeof(contents) && __builtin_memcmp(contents, "123 456\n", 8) == 0);
#if defined(__x86_64__)
		// x86-64 kernels provide scalar positional I/O even when the vectored syscall is missing.
		char val[4];
		fast_io::io_scatter_t spans[]{{val, 0}, {val, 4}};
		auto r = fast_io::details::posix_scatter_pread_bytes_impl(input.native_handle(), spans, 2, 4);
		require(r.position == 2 && __builtin_memcmp(val, "456\n", 4) == 0);
#endif
	}
	{
		fast_io::posix_pipe channel;
#if defined(__SINGLE_THREAD__)
		// A single issuer must be able to yield an empty reader before starting its producer.
		require(::fcntl(channel.in().native_handle(), F_SETFL, O_NONBLOCK) == 0);
		require(::fcntl(channel.out().native_handle(), F_SETFL, O_NONBLOCK) == 0);
#endif
		fast_io::native_file sink("/threaded", fast_io::open_mode::out);
		auto reader = fast_io::io::transmit(::fast_io::async::async(channel.in()), sink);
		auto writer = fill_pipe(channel.out());
		fast_io::async::details::run(reader, writer);
		require(reader.get().transmitted == 4);
		writer.get();
#if defined(__SINGLE_THREAD__)
		say("FAST_IO_NONBLOCKING_PIPE_PASS\n");
#else
		say("FAST_IO_THREADED_PIPE_PASS\n");
#endif
	}
	say("FAST_IO_GUEST_PASS\n");
	stop(0);
}

#else
/** @brief Reports that the standalone guest fixture requires Linux on x86. */
int main()
{
	return 77;
}
#endif
