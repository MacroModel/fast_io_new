#include <cstddef>

#if !__STDC_HOSTED__
namespace fast_io
{

/** @brief Supplies the test board's fixed arena through fast_io's freestanding allocator contract. */
class custom_global_allocator
{
	alignas(::std::max_align_t) static inline unsigned char arena[16384]{};
	static inline ::std::size_t offset{}, live{};

public:
	/** @brief Allocates aligned frames and transfer buffers without an OS or C library. */
	static void *allocate(::std::size_t bytes) noexcept
	{
		constexpr auto alignment{alignof(::std::max_align_t)};
		auto const first{(offset + alignment - 1u) / alignment * alignment};
		if (first > sizeof(arena) || bytes > sizeof(arena) - first)
		{
			__builtin_trap();
		}
		offset = first + bytes;
		++live;
		return arena + first;
	}

	/** @brief Recycles the entire arena when the last frame and buffer have been destroyed. */
	static void deallocate(void *) noexcept
	{
		if (--live == 0)
		{
			offset = 0;
		}
	}
};

} // namespace fast_io
#define FAST_IO_BUFFER_SIZE 256
#endif

#include <fast_io_freestanding.h>
#include <fast_io_format/format.h>

namespace
{

/** @brief Detects accidental public scheduler overloads through ordinary lookup and raw-task ADL. */
namespace public_lookup
{
using namespace ::fast_io::async;
using ::fast_io::mnp::async;

template <typename T>
concept has_run = requires(T &job) { run(job); };
template <typename T>
concept has_run_with = requires(T &job) { run_with([] {}, job); };
template <typename T>
concept exposes_frame = requires(T &job) { job.phase_task(); };

static_assert(!has_run<task<int>> && !has_run_with<task<int>>);
using print_job = decltype(::fast_io::io::print(async(::std::declval<::fast_io::obuffer_view &>()), 1u));
static_assert(!has_run<print_job> && !has_run_with<print_job>);
static_assert(!exposes_frame<print_job>);
} // namespace public_lookup

/** @brief Checks freestanding contracts even in optimized builds. */
void check(bool success)
{
	if (!success)
	{
		::fast_io::fast_terminate();
	}
}

/** @brief Checks the original base and byte count supplied to a sized-only board allocator. */
struct sized_frame_arena
{
	alignas(::std::max_align_t) static inline ::std::byte storage[64u + alignof(::std::max_align_t) * 8u];
	static inline ::std::size_t live{};

	/** @brief Reserves enough backing storage for the test frame and any alignment padding. */
	static void *allocate(::std::size_t n) noexcept
	{
		check(!live && n <= sizeof(storage));
		live = n;
		return storage;
	}

	/** @brief Validates the exact backing allocation, including the prefix used by the adapter. */
	static void deallocate_n(void *p, ::std::size_t n) noexcept
	{
		check(p == storage && n == live && live != 0);
		live = 0;
	}
};

/** @brief Exercises both fundamental and extended frame alignment on the selected provider and a sized-only board. */
void frame_storage()
{
	using board = ::fast_io::generic_allocator_adapter<sized_frame_arena>;
	constexpr ::std::size_t alignments[]{alignof(::std::max_align_t), 4u * alignof(::std::max_align_t)};
	for (auto alignment : alignments)
	{
		constexpr ::std::size_t bytes{17};
		auto verify = [=](void *p) {
			check(reinterpret_cast<::std::uintptr_t>(p) % alignment == 0);
			auto *field{static_cast<::std::byte *>(p)};
			field[0] = ::std::byte{1};
			field[bytes - 1u] = ::std::byte{2};
		};
		auto *p{::fast_io::async::details::allocate_frame<board>(bytes, alignment)};
		verify(p);
		::fast_io::async::details::deallocate_frame<board>(p);
		check(sized_frame_arena::live == 0);

		p = ::fast_io::async::details::allocate_frame(bytes, alignment);
		verify(p);
		::fast_io::async::details::deallocate_frame(p);
	}
}

/** @brief Models a controller whose completion interrupt is dispatched by an application-owned single-threaded pump. */
struct controller
{
	::std::coroutine_handle<> pending{};
	unsigned polls{}, finishes{};
	char data[32]{};
	::std::size_t written{};
};

/** @brief Supplies an output-only observer with an asynchronous byte-write customization. */
struct serial_output
{
	using output_char_type = char;
	controller *port;
};

/** @brief Normalizes the serial endpoint without exposing it as a printable payload. */
constexpr serial_output output_stream_ref_define(serial_output port) noexcept
{
	return port;
}

/** @brief Completes the temporary serial message only after the controller released its final byte range. */
inline void output_stream_finish_define(serial_output port) noexcept
{
	check(!port.port->pending);
	++port.port->finishes;
}
} // namespace

/** @brief Requires checked finish when this completion-only observer is passed as an owned temporary. */
template <>
inline constexpr bool fast_io::temporary_output_finish_enabled<serial_output> = true;

namespace
{
/** @brief Submits one short write and keeps the caller's byte range live until the next interrupt. */
struct serial_write
{
	controller *port;
	::std::byte const *source;
	::std::size_t bytes;

	/** @brief Requires a separately delivered completion for every nonempty request. */
	constexpr bool await_ready() const noexcept
	{
		return bytes == 0;
	}

	/** @brief Arms the simulated peripheral and suspends the issuing coroutine. */
	bool await_suspend(::std::coroutine_handle<> continuation) const noexcept
	{
		check(!port->pending);
		port->pending = continuation;
		return true;
	}

	/** @brief Publishes at most two bytes of progress, forcing the caller to handle short writes. */
	auto await_resume() const noexcept -> ::fast_io::async::byte_completion
	{
		auto count{bytes < 2 ? bytes : 2u};
		for (::std::size_t i{}; i != count; ++i)
		{
			check(port->written < sizeof(port->data));
			port->data[port->written++] = static_cast<char>(source[i]);
		}
		return {count, {}};
	}
};

/** @brief Implements the platform-independent byte completion protocol for the simulated peripheral. */
constexpr serial_write async_write_some_define(serial_output port, ::std::byte const *first, ::std::size_t size) noexcept
{
	return {port.port, first, size};
}

static_assert(::fast_io::async::native_output<serial_output>);
static_assert(!::fast_io::async::input_device<serial_output>);
static_assert(!::fast_io::async::io_device<char const (&)[4]>);

/** @brief Tracks the shared cursors and direct-provider invocations for one board transfer. */
struct pair_state
{
	char const *current;
	char const *end;
	unsigned requests{}, tasks{};
};

/** @brief Admits the task-only, request-only, and overlapping provider sets independently. */
template <unsigned Providers>
struct pair_input
{
	using input_char_type = char;
	pair_state *state;
};

/** @brief The board provides its transfer request for this direction when the matching serial output is bound. */
template <unsigned Providers>
constexpr auto async_input_levels_define(::fast_io::io_type_t<pair_input<Providers>>) noexcept
{
	return ::fast_io::async::file_points<::fast_io::async::point_kind::transport>{};
}

/** @brief Borrows the cursor so native and fallback operations observe the same committed prefix. */
template <unsigned Providers>
constexpr auto input_stream_ref_define(pair_input<Providers> source) noexcept
{
	return source;
}

/** @brief Reads any suffix left after the native phase declined further progress. */
template <unsigned Providers>
char *read_some_underflow_define(pair_input<Providers> source, char *first, char *last) noexcept
{
	while (first != last && source.state->current != source.state->end)
	{
		*first++ = *source.state->current++;
	}
	return first;
}

/** @brief Keeps a deferred one-character transfer in its caller's frame until the board pump resumes it. */
struct pair_request
{
	pair_state *source;
	controller *sink;

	/** @brief Forces one real suspension even when both endpoints have available storage. */
	constexpr bool await_ready() const noexcept
	{
		return false;
	}

	/** @brief Publishes this continuation to the same board pump used for the short native writes. */
	bool await_suspend(::std::coroutine_handle<> handle) noexcept
	{
		check(!sink->pending);
		sink->pending = handle;
		return true;
	}

	/** @brief Commits exactly one element and returns its count to the generic suffix transfer. */
	::fast_io::async::transfer_completion await_resume() const noexcept
	{
		++source->requests;
		sink->data[sink->written++] = *source->current++;
		return {{1}, false, {}};
	}
};

/** @brief Exposes the nonthrowing request provider when the input advertises it. */
template <unsigned Providers>
	requires((Providers & 1u) != 0)
constexpr pair_request async_transmit_until_eof_request_define(pair_input<Providers> in, serial_output out) noexcept
{
	return {in.state, out.port};
}

/** @brief Provides the preexisting task customization independently of the request protocol. */
template <unsigned Providers>
	requires((Providers & 2u) != 0)::fast_io::async::task<::fast_io::async::transfer_completion>
async_transmit_until_eof_define(pair_input<Providers> in, serial_output out)
{
	++in.state->tasks;
	out.port->data[out.port->written++] = *in.state->current++;
	co_return ::fast_io::async::transfer_completion{{1}, false, {}};
}

static_assert(::fast_io::async::native_transfer_request<pair_input<1>, serial_output>);
static_assert(!::fast_io::async::native_transfer_request<pair_input<2>, serial_output>);
static_assert(::fast_io::async::direct_transfer<pair_input<2>, serial_output>);

/** @brief Exercises public transmit through a real suspension and verifies exact fallback offsets. */
template <unsigned Providers>
void check_pair_provider()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	constexpr char message[]{"abc"};
	pair_state source{message, message + 3};
	controller destination{};
	auto task{::fast_io::io::transmit(::fast_io::mnp::async(pair_input<Providers>{&source}), ::fast_io::mnp::async(serial_output{&destination}))};
	::fast_io::async::details::run_with([&] {
		auto handle{destination.pending};
		check(static_cast<bool>(handle));
		destination.pending = {};
		handle.resume();
	},
										task);
	check(task.get().transmitted == 3 && source.current == source.end && destination.finishes == 1);
	check(destination.written == 3 && destination.data[0] == 'a' && destination.data[1] == 'b' && destination.data[2] == 'c');
	check(source.requests == ((Providers & 1u) != 0) && source.tasks == ((Providers & 1u) == 0));
}


/** @brief Records cooperative scheduling order across an actual suspension without an OS wait primitive. */
::fast_io::async::task<int> cooperate(int &order, int id)
{
	order = order * 10 + id;
	co_await ::fast_io::async::details::yield();
	order = order * 10 + id;
	co_return id;
}

/** @brief Fails if an always-runnable peer prevents the controller's external event from being polled. */
::fast_io::async::task<void> wait_for_write(controller &port)
{
	for (unsigned turns{}; port.written == 0; ++turns)
	{
		check(turns < 16);
		co_await ::fast_io::async::details::yield();
	}
}

/** @brief Verifies single-thread progress, injected completion delivery and device-independent print and transfer. */
void exercise()
#if defined(__HERBCEPTIONS__)
	throws
#endif
{
	frame_storage();
	check_pair_provider<1>();
	check_pair_provider<2>();
	check_pair_provider<3>();
	int order{};
	// Empty batches must leave both the ready queue and a caller-supplied pump untouched.
	::fast_io::async::details::run();
	::fast_io::async::details::run_with([&order] { ++order; });
	auto one{cooperate(order, 1)};
	auto two{cooperate(order, 2)};
	::fast_io::async::details::run(one, two);
	check(order == 1212 && one.get() == 1 && two.get() == 2);

	controller port{};
	serial_output output{&port};
	auto print{::fast_io::io::print(::fast_io::mnp::async(output), "x=", 123)};
	auto poll{[&port] {
		auto resume{port.pending};
		check(static_cast<bool>(resume));
		port.pending = {};
		++port.polls;
		resume.resume();
	}};
	auto peer{wait_for_write(port)};
	auto pump = [&](bool may_block) noexcept {
		if (port.pending)
		{
			poll();
		}
		else
		{
			check(!may_block);
		}
	};
	::fast_io::async::details::run_with(pump, print, peer);
	peer.get();
	print.get();
	check(port.written == 5 && port.polls == 3);

	constexpr char suffix[]{"!"};
	::fast_io::ibuffer_view source{suffix, suffix + 1};
	auto copy{::fast_io::io::transmit(source, ::fast_io::mnp::async(output))};
	::fast_io::async::details::run_with(poll, copy);
	check(copy.get().transmitted == 1 && port.polls == 4);
	::fast_io::ibuffer_view second{suffix, suffix + 1};
	auto both{::fast_io::io::transmit(::fast_io::mnp::async(second), ::fast_io::mnp::async(output))};
	::fast_io::async::details::run_with(poll, both);
	check(both.get().transmitted == 1 && port.polls == 5);
	constexpr char expected[]{"x=123!!"};
	for (::std::size_t i{}; i != sizeof(expected) - 1; ++i)
	{
		check(port.data[i] == expected[i]);
	}

	// A completion-only temporary must retain its native write path and finish exactly once.
	auto finished{::fast_io::io::print(::fast_io::mnp::async(serial_output{&port}), "?")};
	::fast_io::async::details::run_with(poll, finished);
	finished.get();
	check(port.written == 8 && port.data[7] == '?' && port.finishes == 1);

	constexpr char16_t digits[]{u'4', u'2'};
	::fast_io::u16ibuffer_view input{digits, digits + 2};
	int value{};
	::fast_io::io::scan(::fast_io::mnp::async(input), value).get();
	check(value == 42);
	// A statement drives its synchronous-only device on a board with no background issuer.
	::fast_io::u16ibuffer_view second_input{digits, digits + 2};
	value = 0;
	::fast_io::io::scan(::fast_io::mnp::async(second_input), value);
	check(value == 42);

	auto formatted{::fast_io::fmt::print<"{}={}">(::fast_io::mnp::async(output), "y", value)};
	::fast_io::async::details::run_with(pump, formatted);
	formatted.get();
	check(port.written == 12 && port.data[8] == 'y' && port.data[9] == '=' &&
		  port.data[10] == '4' && port.data[11] == '2');
	check(::fast_io::to<unsigned>(1u, value) == 142u);
	check(::fast_io::fmt::to<"{}{}", unsigned>(1u, value) == 142u);
}

} // namespace

/** @brief Provides the same entry point to a bare-metal startup shim or an ordinary hosted test runner. */
extern "C" int fast_io_async_contract()
{
#if defined(__HERBCEPTIONS__)
	try
	{
		exercise();
	}
	catch throws(::std::error)
	{
		return 1;
	}
#else
	exercise();
#endif
	return 0;
}

/** @brief Runs the contract under the repository's ordinary test runner. */
int main()
{
	return fast_io_async_contract();
}
