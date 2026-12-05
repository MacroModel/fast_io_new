/** @file @brief Exercises native NT waits, event reuse, and coroutine completion. */
#if defined(_WIN32) && !defined(_WIN32_WINDOWS) && !defined(__CYGWIN__) && !defined(__WINE__)
#include <windows.h>
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format/format.h>
#include <array>
#include <cstdio>
#include <cwchar>
#include <source_location>
#include <string_view>
#include "../scan_outcome.h"

namespace
{

namespace native = ::fast_io::async::details;
namespace nt = ::fast_io::win32::nt;
using handle_guard = ::fast_io::win32::details::handle_guard;

/** @brief Keeps the assertions active in release builds. */
void require(bool result, ::std::source_location where = ::std::source_location::current()) noexcept
{
	if (!result)
	{
		::std::fprintf(stderr, "%s:%u: Windows async invariant failed\n", where.file_name(), where.line());
		::fast_io::fast_terminate();
	}
}

/** @brief Exposes the common wait set for individually controlled native events. */
struct event_wait : native::windows_wait
{
	using windows_wait::add;
};

/** @brief Proves that a later group and a partially ready group retire only signaled objects. */
void check_wait_set()
{
	constexpr unsigned depth{65u};
	::std::array<handle_guard, depth> events;
	::std::array<native::work_request, depth> requests{};
	native::request_queue ready;
	event_wait wait;
	for (unsigned i{}; i != depth; ++i)
	{
		require(nt::NtCreateEvent(&events[i].h, 0x100002u, nullptr, nt::event_type::SynchronizationEvent, 0) == 0);
		requests[i].wait_handle = events[i].h;
		wait.add(requests[i]);
	}

	// Index zero is in the last group because submission prepends to the wait set.
	require(nt::NtSetEvent(events[0].h, nullptr) == 0);
	wait.wait(ready);
	require(!ready.empty() && &ready.pop() == &requests[0] && ready.empty());
	wait.wait(ready, false);
	require(ready.empty());

	// Only the signaled member of a partially ready group may retire.
	require(nt::NtSetEvent(events[32].h, nullptr) == 0);
	wait.wait(ready, false);
	require(!ready.empty() && &ready.pop() == &requests[32] && ready.empty());
	for (unsigned i{1u}; i != depth; ++i)
	{
		if (i != 32u)
		{
			require(nt::NtSetEvent(events[i].h, nullptr) == 0);
		}
	}
	::std::array<bool, depth> retired{};
	retired[0] = retired[32] = true;
	for (unsigned completed{2u}; completed != depth;)
	{
		wait.wait(ready);
		while (!ready.empty())
		{
			auto *item{static_cast<native::work_request *>(&ready.pop())};
			auto const index{static_cast<::std::size_t>(item - requests.data())};
			require(index < depth && !retired[index]);
			retired[index] = true;
			++completed;
		}
	}
}

/** @brief Connects an overlapped byte reader to a synchronous writer for deterministic pending I/O. */
struct test_pipe
{
	handle_guard reader, writer;

	/** @brief Owns a uniquely named pipe for the lifetime of one test. */
	explicit test_pipe(unsigned id, bool overlapped_output = false)
	{
		wchar_t name[96];
		require(::std::swprintf(name, 96, L"\\\\.\\pipe\\fast_io_wait_%lu_%u", ::GetCurrentProcessId(), id) > 0);
		writer.h = ::CreateNamedPipeW(name, PIPE_ACCESS_OUTBOUND | (overlapped_output ? FILE_FLAG_OVERLAPPED : 0u),
									  PIPE_TYPE_BYTE, 1u, 4096u, 4096u, 0u, nullptr);
		require(writer.h != INVALID_HANDLE_VALUE);
		reader.h = ::CreateFileW(name, GENERIC_READ, 0, nullptr, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, nullptr);
		require(reader.h != INVALID_HANDLE_VALUE);
		require(::ConnectNamedPipe(writer.h, nullptr) || ::GetLastError() == ERROR_PIPE_CONNECTED);
	}

	/** @brief Supplies one byte while the issuer retains ownership of its receive range. */
	void write(char value) const noexcept
	{
		DWORD written{};
		require(::WriteFile(writer.h, &value, 1u, &written, nullptr) && written == 1u);
	}
};

/** @brief Alternates inline and pending completions on one issuer, then completes a pending read at EOF. */
void check_event_reuse()
{
	test_pipe pipe{1u};
	native::nt_wait wait;
	native::request_queue ready;
	for (unsigned i{}; i != 128u; ++i)
	{
		char byte{};
		char const marker{static_cast<char>(i)};
		bool const pending{(i & 1u) == 0};
		if (!pending)
		{
			pipe.write(marker);
		}
		native::nt_awaiter request{pipe.reader.h, &byte, 1u, false};
		require(wait.push(request, false) == pending);
		if (pending)
		{
			wait.wait(ready, false);
			require(ready.empty());
			pipe.write(marker);
			wait.wait(ready);
			require(!ready.empty() && &ready.pop() == &request && ready.empty());
		}
		auto const result{request.await_resume()};
		require(result.transferred == 1u && result.error.raise == nullptr && byte == marker);
	}
	char byte{};
	native::nt_awaiter eof{pipe.reader.h, &byte, 1u, false};
	require(wait.push(eof, false));
	pipe.writer.clear();
	wait.wait(ready);
	require(!ready.empty() && &ready.pop() == &eof && ready.empty());
	auto const result{eof.await_resume()};
	require(result.transferred == 0 && result.error.raise == nullptr);
}

/** @brief Exercises the public input and output roots on one native issuer with a worker and an overlapped request. */
void check_public_coroutines() FAST_IO_TEST_THROWS
{
	test_pipe pipe{2u};
	::fast_io::basic_ibuf<::fast_io::nt_io_observer> in{pipe.reader.h};
	::fast_io::nt_io_observer out{pipe.writer.h};
	unsigned value{};
	auto entry{::fast_io::io::scan(::fast_io::mnp::async(in), value)};
	auto payload{::fast_io::io::print(::fast_io::mnp::async(out), "78419\n")};
	native::run(entry, payload);
	entry.get();
	payload.get();
	require(value == 78419u);
	pipe.writer.clear();
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	require(!::fast_io_test::completed_before_eof([&]() FAST_IO_TEST_THROWS {
		::fast_io::io::scan(::fast_io::mnp::async(in), value).get();
	}));
#endif
}

/** @brief Satisfies a pending transfer and then signals logical EOF by closing its peer. */
::fast_io::async::task<void> finish_pipe(test_pipe &pipe)
{
	pipe.write('K');
	pipe.writer.clear();
	co_return;
}

/** @brief Transfers a buffered, selected NT read through publication of its one-byte prefix. */
void check_buffered_transmit() FAST_IO_TEST_THROWS
{
	test_pipe pipe{3u};
	::fast_io::basic_ibuf<::fast_io::nt_io_observer> in{pipe.reader.h};
	char bytes[2]{'!', '!'};
	::fast_io::obuffer_view out{bytes, bytes + 2};
	auto copy{::fast_io::io::transmit(::fast_io::mnp::async(in), out)};
	auto producer{finish_pipe(pipe)};
	native::run(copy, producer);
	require(copy.get().transmitted == 1u);
	producer.get();
	require(out.size() == 1u && bytes[0] == 'K' && bytes[1] == '!');
}

enum class write_operation
{
	print,
	format,
	transmit
};

/** @brief Closes the sending pipe after the entire record has completed or reported an error. */
template <write_operation Operation, typename Buffer>
::fast_io::async::task<void> emit_record(test_pipe &pipe, Buffer &out, ::std::string_view text) FAST_IO_TEST_THROWS
{
	struct closer
	{
		handle_guard &handle;
		~closer()
		{
			handle.clear();
		}
	} close{pipe.writer};
	if constexpr (Operation == write_operation::print)
	{
		co_await ::fast_io::io::print(::fast_io::mnp::async(out), text);
	}
	else if constexpr (Operation == write_operation::format)
	{
		co_await ::fast_io::fmt::print<"{}">(::fast_io::mnp::async(out), text);
	}
	else
	{
		::fast_io::ibuffer_view source{text.data(), text.data() + text.size()};
		auto const transferred{co_await ::fast_io::io::transmit(source, ::fast_io::mnp::async(out))};
		require(transferred.transmitted == text.size());
	}
}

/** @brief Makes a marked buffer exceed the pipe quota and verifies the complete asynchronous write. */
template <write_operation Operation>
void check_output_pressure() FAST_IO_TEST_THROWS
{
	test_pipe pipe{4u + static_cast<unsigned>(Operation), true};
	using input_traits = ::fast_io::basic_io_buffer_traits<::fast_io::buffer_mode::in,
														   ::fast_io::native_global_allocator, char, void, 2048u, 0u>;
	using output_traits = ::fast_io::basic_io_buffer_traits<::fast_io::buffer_mode::out,
															::fast_io::native_global_allocator, void, char, 0u, 128u>;
	::fast_io::basic_io_buffer<::fast_io::nt_io_observer, input_traits> input{pipe.reader.h};
	::fast_io::basic_io_buffer<::fast_io::nt_io_observer, output_traits> output{pipe.writer.h};
	::std::array<char, 32768> source{}, sink{};
	for (::std::size_t i{}; i != source.size(); ++i)
	{
		source[i] = static_cast<char>('A' + i % 26u);
	}
	::fast_io::obuffer_view destination{sink.data(), sink.data() + sink.size()};
	auto copy{::fast_io::io::transmit(::fast_io::mnp::async(input), destination)};
	auto producer{emit_record<Operation>(pipe, output, {source.data(), source.size()})};
	native::run(producer, copy);
	producer.get();
	require(copy.get().transmitted == source.size());
	require(source == sink);
}

/** @brief Verifies that a reused completion mode stays scoped to one live file object. */
void check_native_sequence()
{
	test_pipe pipe{12u};
	::fast_io::nt_io_observer input{pipe.reader.h}, output{pipe.writer.h};
	auto reader{async_input_sequence_define(input)};
	auto writer{async_output_sequence_define(output)};
	auto const unknown{native::nt_open_mode::unqueried};
	::std::byte byte{};
	auto empty{async_read_some_define(reader, &byte, 0u)};
	require(empty.await_ready() && reader.mode == unknown && writer.mode == unknown);
	native::nt_wait wait;
	native::request_queue ready;
	for (unsigned i{}; i != 1024u; ++i)
	{
		auto const pending{(i & 1u) == 0u};
		auto const value{static_cast<char>('a' + i % 26u)};
		if (!pending)
		{
			pipe.write(value);
		}
		auto read{async_read_some_define(reader, &byte, 1u)};
		require(wait.push(read, false) == pending && reader.mode == native::nt_open_mode::overlapped);
		if (pending)
		{
			wait.wait(ready, false);
			require(ready.empty());
			pipe.write(value);
			wait.wait(ready);
			require(!ready.empty() && &ready.pop() == &read && ready.empty());
		}
		auto const done{read.await_resume()};
		require(done.transferred == 1u && done.error.raise == nullptr &&
				byte == static_cast<::std::byte>(value));
	}
	// A fresh direction does not inherit the input handle's completion mode.
	require(writer.classify(1u) == native::nt_open_mode::synchronous);
}

/** @brief Runs both native sequence directions under real pipe backpressure. */
template <typename Observer>
void check_raw_transmit(unsigned id) FAST_IO_TEST_THROWS
{
	test_pipe pipe{id, true};
	Observer input{pipe.reader.h}, output{pipe.writer.h};
	// Exceed one transfer buffer so each coroutine submits more than one native request.
	::std::array<char, 393217u> source, sink{};
	for (::std::size_t i{}; i != source.size(); ++i)
	{
		source[i] = static_cast<char>((i * 73u + (i >> 9u)) & 127u);
	}
	::fast_io::obuffer_view destination{sink.data(), sink.data() + sink.size()};
	auto copy{::fast_io::io::transmit(::fast_io::mnp::async(input), destination)};
	auto producer{emit_record<write_operation::transmit>(pipe, output, {source.data(), source.size()})};
	native::run(copy, producer);
	producer.get();
	require(copy.get().transmitted == source.size() && source == sink);
}

/** @brief Runs the public input and output error and backpressure paths for each exception build. */
void check_end_to_end() FAST_IO_TEST_THROWS
{
	check_public_coroutines();
	check_buffered_transmit();
	check_native_sequence();
	check_raw_transmit<::fast_io::nt_io_observer>(13u);
	check_raw_transmit<::fast_io::win32_io_observer>(14u);
	check_output_pressure<write_operation::print>();
	check_output_pressure<write_operation::format>();
	check_output_pressure<write_operation::transmit>();
}

} // namespace
#endif

/** @brief Runs the Windows NT regression when the target exposes the native APIs. */
int main()
{
#if defined(_WIN32) && !defined(_WIN32_WINDOWS) && !defined(__CYGWIN__) && !defined(__WINE__)
	check_wait_set();
	check_event_reuse();
#if defined(__HERBCEPTIONS__) || defined(__cpp_exceptions) || defined(_CPPUNWIND)
	try
	{
		check_end_to_end();
	}
#if defined(__HERBCEPTIONS__)
	catch throws(::std::error error)
	{
		::std::fprintf(stderr, "Windows async HC error 0x%zx\n", error.code());
		return 1;
	}
#endif
#if defined(__cpp_exceptions) || defined(_CPPUNWIND)
	catch (::fast_io::error error)
	{
		::std::fprintf(stderr, "Windows async C++ error 0x%zx in domain 0x%zx\n", error.code, error.domain);
		return 1;
	}
#endif
#else
	check_end_to_end();
#endif
	::std::puts("FASTIO_WINDOWS_ASYNC_REGRESSION_PASS");
#endif
}
