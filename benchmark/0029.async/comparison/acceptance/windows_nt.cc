/** @file @brief Checks native NT release detection and coroutine I/O on a Windows guest. */
#include <fast_io.h>
#include "../../../../tests/scan_outcome.h"
#include <fast_io_device.h>
#include <cstdio>
#include <cstdlib>
#include <string>

#if defined(_WIN32) && !defined(_WIN32_WINDOWS) && !defined(__CYGWIN__) && !defined(__WINE__)
namespace
{

namespace nt = ::fast_io::win32::nt;

using ::fast_io::open_mode;

static_assert(nt::classify_async_generation(4, 0) == nt::async_generation::legacy);
static_assert(nt::classify_async_generation(5, 0) == nt::async_generation::nt5);
static_assert(nt::classify_async_generation(5, 1) == nt::async_generation::nt5);
static_assert(nt::classify_async_generation(6, 0) == nt::async_generation::nt5);
static_assert(nt::classify_async_generation(6, 1) == nt::async_generation::nt7);
static_assert(nt::classify_async_generation(6, 3) == nt::async_generation::nt7);
static_assert(nt::classify_async_generation(10, 0) == nt::async_generation::nt10);

/** @brief Asserts an invariant independently of the optimization level. */
void check(bool result)
{
	if (!result)
	{
		::std::abort();
	}
}

/** @brief Reports optional native symbols while accepting their absence on older releases. */
void check_io_ring()
{
	// Use a writable, generously sized native capability buffer without interpreting private fields.
	alignas(void *) ::std::uint_least32_t capabilities[16]{};
	auto query{nt::NtQueryIoRingCapabilities(sizeof(capabilities), capabilities)};
	::std::printf("generation=%u query=%08lx native_version=%lu\n",
				  static_cast<unsigned>(nt::native_async_generation()),
				  static_cast<unsigned long>(query),
				  static_cast<unsigned long>(capabilities[0]));
	if (nt::native_async_generation() != nt::async_generation::nt10)
	{
		check(query == 0xc0000002u);
	}
}

/** @brief Copies and scans a distinct file after writing one coroutine-owned record. */
void check_copy(char const *directory, unsigned value)
{
	::std::string source{::std::string(directory) + "/nt-source"};
	::std::string target{::std::string(directory) + "/nt-target"};
	{
		::fast_io::nt_file file(::fast_io::mnp::os_c_str(source.c_str()), open_mode::out);
		::fast_io::io::println(::fast_io::async::async(file), value).get();
		file.close();
	}
	{
		::fast_io::nt_file in(::fast_io::mnp::os_c_str(source.c_str()), open_mode::in);
		::fast_io::nt_file out(::fast_io::mnp::os_c_str(target.c_str()), open_mode::out);
		check(::fast_io::io::transmit(::fast_io::async::async(in), ::fast_io::async::async(out)).get().transmitted != 0);
	}
	{
		::fast_io::ibuf_file in(::fast_io::mnp::os_c_str(target.c_str()), open_mode::in);
		unsigned result{};
		::fast_io::io::scan(::fast_io::async::async(in), result).get();
		check(value == result);
		check(!::fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS { ::fast_io::io::scan(::fast_io::async::async(in), result).get(); }));
	}
	::std::remove(source.c_str());
	::std::remove(target.c_str());
}

} // namespace
#endif

/** @brief Verifies NT functionality through the same public operations used by applications. */
int main([[maybe_unused]] int argc, [[maybe_unused]] char **argv)
{
#if defined(_WIN32) && !defined(_WIN32_WINDOWS) && !defined(__CYGWIN__) && !defined(__WINE__)
	if (argc != 2)
	{
		return 2;
	}
	check_io_ring();
	for (unsigned step{}; step != 64; ++step)
	{
		check_copy(argv[1], step * 70369u);
	}
	::std::puts("FAST_IO_WINDOWS_NT_ASYNC_PASS");
#endif
}
