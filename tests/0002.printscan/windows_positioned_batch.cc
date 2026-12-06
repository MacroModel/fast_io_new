/** @file @brief Tests completion routing and lifetime for positioned NT read batches. */
#if defined(_WIN32) && !defined(_WIN32_WINDOWS) && !defined(__CYGWIN__) && !defined(__WINE__)
#include <windows.h>
#include <fast_io.h>
#include <array>
#include <cstdio>
#include <cwchar>
#include <memory>
#include <source_location>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_POSITIONED_TEST_THROWS throws
#else
#define FAST_IO_POSITIONED_TEST_THROWS
#endif

namespace
{
namespace fio = ::fast_io;
using fio::mnp::async;

/** @brief Reports an unexpected result in optimized guest test executables. */
void require(bool condition, ::std::source_location from = ::std::source_location::current()) noexcept
{
	if (!condition)
	{
		::std::fprintf(stderr, "Positioned NT test failed at %s:%u (Win32 %lu)\n",
					   from.file_name(), from.line(), ::GetLastError());
		fio::fast_terminate();
	}
}

constexpr ::std::size_t block{4096u}, depth{64u}, payload_size{17u * block + 33u};

/** @brief Provides different deterministic bytes at adjacent offsets and refill boundaries. */
constexpr ::std::byte pattern(::std::size_t offset) noexcept
{
	return static_cast<::std::byte>((offset * 59u + offset / 31u) & 255u);
}

/** @brief Leaves no test file after the independently opened NT reader closes. */
struct fixture
{
	wchar_t path[MAX_PATH]{};
	::HANDLE owner;

	fixture()
	{
		wchar_t directory[MAX_PATH];
		auto const written{::GetTempPathW(MAX_PATH, directory)};
		require(written != 0u && written < MAX_PATH);
		require(::std::swprintf(path, MAX_PATH, L"%lsfastio-positioned-%lu.blob",
								directory, ::GetCurrentProcessId()) > 0);
		owner = ::CreateFileW(path, GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
							  nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_TEMPORARY | FILE_FLAG_DELETE_ON_CLOSE, nullptr);
		require(owner != INVALID_HANDLE_VALUE);
		::std::array<::std::byte, payload_size> source;
		for (::std::size_t i{}; i != source.size(); ++i)
		{
			source[i] = pattern(i);
		}
		::DWORD bytes{};
		require(::WriteFile(owner, source.data(), static_cast<::DWORD>(source.size()), &bytes, nullptr) != 0 &&
				bytes == source.size());
	}

	~fixture()
	{
		::CloseHandle(owner);
	}
};

/** @brief Confirms a short read only publishes returned bytes and leaves the remaining storage alone. */
void verify(fio::positioned_read_request const &request) noexcept
{
	auto available{request.offset < payload_size ? payload_size - request.offset : 0u};
	auto n{request.size < available ? request.size : available};
	require(n == request.transferred);
	for (::std::size_t i{}; i != n; ++i)
	{
		require(request.data[i] == pattern(static_cast<::std::size_t>(request.offset) + i));
	}
}

/** @brief Exercises file reuse and switches between small deep batches and large shallow reads. */
void round_trip(char const *path_mode, fio::nt_positioned_file &file) FAST_IO_POSITIONED_TEST_THROWS
{
	::std::array<::std::byte, depth * block> data{};
	::std::array<fio::positioned_read_request, depth> requests;
	for (unsigned pass{}; pass != 10u; ++pass)
	{
		// Exceed one page to choose the port path and read a 33-byte tail.
		requests.front() = {data.data(), block + 1u, payload_size - 33u, 0u};
		fio::io::pread_batch(async(file), ::std::span{requests}.first(1)).get();
		verify(requests.front());
		require(file.last_backend() != fio::nt_positioned_backend::io_ring);

		for (::std::size_t i{}; i != depth; ++i)
		{
			requests[i] = {data.data() + i * block, block, ((i * 7u + pass * 3u) % 20u) * block, 0u};
		}
		requests.back() = {};
		fio::io::pread_batch(async<0>(file), requests).get();
		for (auto const &request : requests)
		{
			verify(request);
		}

		if (path_mode != nullptr)
		{
			auto const backend{file.last_backend()};
			if (path_mode[0] == 'r')
			{
				require(backend == fio::nt_positioned_backend::io_ring);
			}
			else
			{
				require(backend == fio::nt_positioned_backend::completion_port);
			}
		}
	}

	// A port read after the ring drains must observe only its own completion.
	auto tail{fio::positioned_read_request{data.data(), 1u, payload_size + 19u, 11u}};
	fio::io::pread_batch(async(file), ::std::span{&tail, 1}).get();
	require(tail.transferred == 0u);
}

/** @brief A rejected batch cannot change completion lengths or enqueue a partial prefix. */
void reject_invalid(fio::nt_positioned_file &file)
{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	::std::byte byte;
	::std::array requests{
		fio::positioned_read_request{&byte, 1, 0, 33u},
		fio::positioned_read_request{nullptr, 1, 0, 44u},
	};
	bool rejected{};
	try
	{
		fio::io::pread_batch(async(file), requests).get();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error error)
	{
		rejected = error == static_cast<::std::nt_errc>(0xc000000du);
	}
#else
	catch (fio::error error)
	{
		rejected = error == fio::error{fio::nt_domain_value, 0xc000000du};
	}
#endif
	require(rejected && requests[0].transferred == 33u && requests[1].transferred == 44u);
#else
	(void)file;
#endif
}

/** @brief A native file error is delivered only after the other requests have completed. */
void join_with_locked_range(fixture const &input, fio::nt_positioned_file &file, bool deep)
{
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	::OVERLAPPED region{};
	require(::LockFileEx(input.owner, LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &region) != 0);
	::std::array<::std::byte, depth> bytes;
	bytes.fill(::std::byte{0xae});
	::std::array<fio::positioned_read_request, depth> requests;
	for (::std::size_t i{}; i != depth; ++i)
	{
		requests[i] = {bytes.data() + i, 1u, i, 0u};
	}
	auto batch{::std::span{requests}.first(deep ? depth : 2u)};
	bool caught{};
	try
	{
		fio::io::pread_batch(async(file), batch).get();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error error)
	{
		caught = error == static_cast<::std::nt_errc>(0xc0000054u) ||
				 error == static_cast<::std::nt_errc>(0xc0000055u);
	}
#else
	catch (fio::error error)
	{
		caught = error == fio::error{fio::nt_domain_value, 0xc0000054u} ||
				 error == fio::error{fio::nt_domain_value, 0xc0000055u};
	}
#endif
	require(::UnlockFileEx(input.owner, 0, 1, 0, &region) != 0);
	require(caught && requests[0].transferred == 0u && bytes[0] == ::std::byte{0xae});
	for (::std::size_t i{1}; i != batch.size(); ++i)
	{
		verify(requests[i]);
	}
#else
	(void)input;
	(void)file;
	(void)deep;
#endif
}

/** @brief Separate file objects complete in the same scheduler without sharing completion routing. */
void join_independent(fio::nt_positioned_file &first, fio::nt_positioned_file &second)
{
	::std::byte a{}, b{};
	fio::positioned_read_request x{&a, 1u, 5u}, y{&b, 1u, 25u};
	auto one{fio::io::pread_batch(async(first), ::std::span{&x, 1u})};
	auto two{fio::io::pread_batch(async(second), ::std::span{&y, 1u})};
	fio::async::details::run(one, two);
	require(x.transferred == 1u && y.transferred == 1u && a == pattern(5u) && b == pattern(25u));
}

/** @brief Opens the port with the inline notification mode and verifies its short result. */
void check_inline_notification(fixture const &input) FAST_IO_POSITIONED_TEST_THROWS
{
	fio::nt_positioned_file file{input.path};
	constexpr ::std::uint_least32_t size{1024u * 1024u};
	auto storage{::std::make_unique<::std::byte[]>(size)};
	fio::positioned_read_request request{storage.get(), size, 3u};
	fio::io::pread_batch(async(file), ::std::span{&request, 1u}).get();
	verify(request);
	join_with_locked_range(input, file, false);
}

} // namespace

int main(int argc, char **argv)
{
#if defined(__HERBCEPTIONS__)
	try
#endif
	{
		fixture input;
		fio::nt_positioned_file first{input.path}, second{input.path};
		round_trip(argc > 1 ? argv[1] : nullptr, first);
		reject_invalid(first);
		join_with_locked_range(input, first, false);
		join_with_locked_range(input, first, true);
		join_independent(first, second);
		check_inline_notification(input);
		::std::puts("NT_POSITIONED_BATCH_PASS");
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error)
	{
		return 1;
	}
#endif
}
#undef FAST_IO_POSITIONED_TEST_THROWS
#else
int main()
{}
#endif
