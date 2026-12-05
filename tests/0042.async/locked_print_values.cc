/** @file @brief Checks atomic publication of a record containing asynchronous values on a lockable output. */
#include <fast_io.h>
#include <fast_io_format/format.h>
#include "../scan_outcome.h"
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <string_view>
#include <thread>

namespace locked_print_values
{
namespace fio = ::fast_io;
namespace ax = fio::async;

constexpr ::std::size_t window{4096u};
constexpr ::std::size_t payload_size{3u * window + 37u};
constexpr ::std::size_t record_size{payload_size + 4u};
constexpr ::std::size_t short_limit{113u};
constexpr ::std::size_t writes_per_record{(record_size + short_limit - 1u) / short_limit};

void check(bool valid, char const *description) noexcept
{
	if (!valid)
	{
		::std::fputs(description, stderr);
		::std::fputc('\n', stderr);
		::std::abort();
	}
}

template <typename Predicate>
void wait_until(Predicate ready, char const *description) noexcept
{
	auto const deadline{::std::chrono::steady_clock::now() + ::std::chrono::seconds{10}};
	while (!ready())
	{
		check(::std::chrono::steady_clock::now() < deadline, description);
		::std::this_thread::yield();
	}
}

struct checked_mutex
{
	static inline thread_local checked_mutex *held{};
	::std::mutex native;
	::std::atomic_bool first_write{}, contended{};
	::std::size_t acquisitions{}, releases{};

	bool try_lock() noexcept
	{
		check(held == nullptr, "recursive output lock");
		if (!native.try_lock())
		{
			return false;
		}
		held = this;
		++acquisitions;
		return true;
	}

	void lock() noexcept
	{
		if (!try_lock())
		{
			if (first_write.load(::std::memory_order_acquire))
			{
				contended.store(true, ::std::memory_order_release);
			}
			native.lock();
			held = this;
			++acquisitions;
		}
	}

	void unlock() noexcept
	{
		check(held == this, "unlock must run on the locking thread");
		++releases;
		held = nullptr;
		native.unlock();
	}
};

struct sink
{
	using output_char_type = char;

	::std::array<char, 2u * record_size + 1u> bytes{};
	checked_mutex *mutex{};
	::std::size_t size{}, writes{};
	::std::atomic_uint async_writes{};
	::std::thread::id first_writer{};
	bool require_contention{};
};

struct sink_ref
{
	using output_char_type = char;
	sink *ptr;
};

constexpr sink_ref output_stream_ref_define(sink &value) noexcept
{
	return {&value};
}

constexpr sink_ref output_stream_ref_define(sink_ref value) noexcept
{
	return value;
}

using output = fio::basic_general_io_lockable_nonmovable<sink, checked_mutex>;
using output_ref = fio::basic_general_io_lockable_ref<sink, checked_mutex>;

// Exercise the whole-record rule even when the observer and producer opt in to prefixes.
constexpr bool async_output_accepts_prefixes_define(output_ref) noexcept
{
	return true;
}

static_assert(ax::prefix_output<output_ref>);

char const *write_some_overflow_define(sink_ref ref, char const *first, char const *last) noexcept
{
	auto &out{*ref.ptr};
	auto &mutex{*out.mutex};
	check(checked_mutex::held == &mutex, "physical write must hold the output mutex");
	check(mutex.acquisitions == out.size / record_size + 1u, "one lock generation per record");
	auto const offered{static_cast<::std::size_t>(last - first)};
	check(offered == record_size - out.size % record_size, "writer receives the full remaining record");
	auto const written{::std::min(short_limit, offered)};
	check(written < out.bytes.size() - out.size, "output must stay within the canary");
	if (out.size == 0)
	{
		out.first_writer = ::std::this_thread::get_id();
	}
	::std::copy_n(first, written, out.bytes.data() + out.size);
	out.size += written;
	if (++out.writes == 1u && out.require_contention)
	{
		// Keep the first record locked after its first fragment while the other writer attempts the same mutex.
		mutex.first_write.store(true, ::std::memory_order_release);
		wait_until([&] { return mutex.contended.load(::std::memory_order_acquire); }, "second writer did not contend");
	}
	return first + written;
}

struct immediate_completion
{
	ax::byte_completion result;
	bool await_ready() const noexcept
	{
		return true;
	}
	bool await_suspend(::std::coroutine_handle<>) const noexcept
	{
		return false;
	}
	ax::byte_completion await_resume() const noexcept
	{
		return result;
	}
};

immediate_completion async_write_some_define(sink_ref ref, ::std::byte const *, ::std::size_t size) noexcept
{
	++ref.ptr->async_writes;
	return {{size, {}}};
}

static_assert(ax::awaitable_output<sink_ref>);

struct field
{
	char seed;
	::std::size_t size{payload_size};
};

struct cursor
{
	::std::size_t written{}, checkpoints{};
};

constexpr field async_print_capture_define(fio::io_reserve_type_t<char, field>, field value) noexcept
{
	return value;
}

constexpr auto async_print_cursor_type(fio::io_reserve_type_t<char, field>) noexcept
{
	return fio::io_type<cursor>;
}

constexpr auto async_print_points_define(fio::io_reserve_type_t<char, field>) noexcept
{
	return ax::value_points<2, ax::value_dependency{0, 1}>{};
}

constexpr ::std::true_type async_print_prefixes_define(fio::io_reserve_type_t<char, field>) noexcept
{
	return {};
}

static_assert(ax::prefix_print_producer<char, field>);

constexpr char payload_byte(char seed, ::std::size_t offset) noexcept
{
	return static_cast<char>('a' + (offset + static_cast<unsigned>(seed)) % 26u);
}

ax::value_print_step<char *> async_print_step_define(fio::io_reserve_type_t<char, field>,
													 cursor &state, field value, char *first, char *last) noexcept
{
	auto const checkpoint{(state.checkpoints + 1u) * window};
	auto const limit{state.checkpoints < 2u ? ::std::min(value.size, checkpoint) : value.size};
	auto const n{::std::min(static_cast<::std::size_t>(last - first), limit - state.written)};
	for (::std::size_t i{}; i != n; ++i)
	{
		first[i] = payload_byte(value.seed, state.written + i);
	}
	state.written += n;
	if (state.written == value.size)
	{
		return {first + n, true};
	}
	if (state.checkpoints < 2u && state.written == checkpoint)
	{
		return {first + n, false, ax::value_checkpoint::reached(state.checkpoints++)};
	}
	return {first + n, false};
}

template <bool Exact, ::std::size_t Padding = 0>
struct direct_field
{
	::std::array<char, Padding> padding{};
};

template <bool Exact, ::std::size_t Padding, typename Ref>
void print_define(fio::io_reserve_type_t<char, direct_field<Exact, Padding>>, Ref, direct_field<Exact, Padding> const &) noexcept
{
}

template <::std::size_t Padding>
void print_define(fio::io_reserve_type_t<char, direct_field<true, Padding>>, sink_ref, direct_field<true, Padding> const &) noexcept
{
}

template <::std::size_t Padding>
::std::true_type print_requires_exact_ref_define(fio::io_reserve_type_t<char, direct_field<true, Padding>>, fio::io_type_t<sink_ref>);

template <typename Output, typename Direct>
concept supports_print = requires(Output &&out, Direct &direct) {
	fio::io::print(static_cast<Output &&>(out), direct, ::fast_io::mnp::async(field{'x'}));
};

template <typename Output, typename Direct>
concept supports_format = requires(Output &&out, Direct &direct) {
	fio::fmt::print<"{}{}">(static_cast<Output &&>(out), direct, ::fast_io::mnp::async(field{'x'}));
};

using marked_output = decltype(::fast_io::mnp::async(::std::declval<output &>()));
static_assert(fio::print_requires_exact_ref<char, sink_ref, direct_field<true>>);
static_assert(!fio::print_requires_exact_ref<char, output_ref, direct_field<true>>);
static_assert(supports_print<output &, direct_field<false>> && supports_print<marked_output, direct_field<false>>);
static_assert(supports_format<output &, direct_field<false>> && supports_format<marked_output, direct_field<false>>);
static_assert(!supports_print<output &, direct_field<true>> && !supports_print<marked_output, direct_field<true>>);
static_assert(!supports_format<output &, direct_field<true>> && !supports_format<marked_output, direct_field<true>>);

using large_direct_field = direct_field<true, 64>;
using large_portable_field = direct_field<false, 64>;
using large_parameter = fio::parameter<large_direct_field &>;
namespace print_defs = fio::operations::defines;
static_assert(::std::same_as<print_defs::print_freestanding_named_normalized_run_t<char, large_direct_field &>,
							 print_defs::print_freestanding_named_normalized_run<large_parameter>>);
static_assert(fio::print_requires_exact_ref<char, sink_ref, large_parameter>);
static_assert(supports_print<output &, large_portable_field> && supports_print<marked_output, large_portable_field>);
static_assert(supports_format<output &, large_portable_field> && supports_format<marked_output, large_portable_field>);
static_assert(!supports_print<output &, large_direct_field> && !supports_print<marked_output, large_direct_field>);
static_assert(!supports_format<output &, large_direct_field> && !supports_format<marked_output, large_direct_field>);

// The annotated sibling cannot hide an endpoint-specific formatter inside a synchronous control.
template <bool Exact>
using conditional_field = decltype(fio::mnp::cond(true, direct_field<Exact>{}, fio::io_null));
template <bool Exact>
using packed_field = decltype(fio::mnp::pack(direct_field<Exact>{}, "x"));
template <bool Exact>
using padded_field = decltype(fio::mnp::right(packed_field<Exact>{}, 4u));

static_assert(!supports_print<output &, conditional_field<true>> && supports_print<output &, conditional_field<false>>);
static_assert(!supports_print<marked_output, packed_field<true>> && supports_print<marked_output, packed_field<false>>);
static_assert(!supports_format<output &, padded_field<true>> && supports_format<output &, padded_field<false>>);

template <bool Marked>
decltype(auto) endpoint(output &out) noexcept
{
	if constexpr (Marked)
	{
		return ::fast_io::mnp::async(out);
	}
	else
	{
		return (out);
	}
}

template <bool Format, bool Marked>
auto print_record(output &out, char seed)
{
	if constexpr (Format)
	{
		return fio::fmt::print<"<{}:{}>">(endpoint<Marked>(out), "F", ::fast_io::mnp::async(field{seed}));
	}
	else
	{
		return fio::io::print(endpoint<Marked>(out), "<I:", ::fast_io::mnp::async(field{seed}), ">");
	}
}

template <auto Point, typename Job>
ax::task<void> observe(Job &job)
{
	auto status{co_await job.template when<Point>()};
	check(status.state(Point) == ax::point_state::complete, "formatter checkpoint completes");
}

void check_counts(output const &out, ::std::size_t records) noexcept
{
	check(out.handle.size == records * record_size, "complete output length");
	check(out.handle.writes == records * writes_per_record, "expected short write count");
	check(out.handle.bytes[out.handle.size] == '\0', "output canary");
	check(out.handle.async_writes.load() == 0, "locked writer uses the ordinary leaf");
	check(out.mutex.acquisitions == records && out.mutex.releases == records, "one lock and unlock per nonempty record");
}

void check_record(sink const &out, ::std::size_t index, ::std::string_view prefix, char seed) noexcept
{
	auto const first{out.bytes.data() + index * record_size};
	auto const payload{first + prefix.size()};
	check(::std::string_view{first, prefix.size()} == prefix, "record prefix and order");
	for (::std::size_t i{}; i != payload_size; ++i)
	{
		check(payload[i] == payload_byte(seed, i), "complete record payload and byte order");
	}
	check(payload[payload_size] == '>', "record suffix");
}

void check_private(output &out) noexcept
{
	::std::thread probe([&] {
		wait_until([&] { return out.mutex.native.try_lock(); }, "formatter suspended with the output mutex held");
		check_counts(out, 0);
		out.mutex.native.unlock();
	});
	probe.join();
}

template <bool Format, bool Marked>
void check_suspensions() FAST_IO_TEST_THROWS
{
	output out;
	out.handle.mutex = &out.mutex;
	auto job{print_record<Format, Marked>(out, 's')};
	observe<ax::argument_subpoint<1, 0>>(job).get();
	check(job.state(ax::argument_point<1>) == ax::point_state::pending, "first checkpoint precedes argument completion");
	check_private(out);
	observe<ax::argument_subpoint<1, 1>>(job).get();
	check(job.state(ax::argument_point<1>) == ax::point_state::pending, "second checkpoint precedes argument completion");
	check_private(out);
	job.get();
	check(job.state(ax::argument_point<1>) == ax::point_state::complete, "argument completion");
	check(job.state(ax::output_point<0>) == ax::point_state::complete, "output completion");
	check_counts(out, 1);
	check_record(out.handle, 0, Format ? "<F:" : "<I:", 's');
}

template <bool Marked, bool Format>
void write_from_thread(output &out, char seed) noexcept
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		print_record<Format, Marked>(out, seed).get();
#if defined(__HERBCEPTIONS__)
	}
	catch throws(::std::error)
	{
		check(false, "unexpected Herbceptions error from writer");
	}
#endif
}

template <bool FirstMarked>
void check_contended()
{
	output out;
	out.handle.mutex = &out.mutex;
	out.handle.require_contention = true;
	::std::thread second([&] {
		wait_until([&] { return out.mutex.first_write.load(::std::memory_order_acquire); }, "first writer did not enter the sink");
		write_from_thread<!FirstMarked, true>(out, 'b');
	});
	write_from_thread<FirstMarked, false>(out, 'a');
	second.join();
	check(out.mutex.contended.load(), "real mutex contention");
	check_counts(out, 2);
	check_record(out.handle, 0, "<I:", 'a');
	check_record(out.handle, 1, "<F:", 'b');
}

template <bool Marked>
void check_empty() FAST_IO_TEST_THROWS
{
	output out;
	out.handle.mutex = &out.mutex;
	fio::io::print(endpoint<Marked>(out), ::fast_io::mnp::async(field{'x', 0})).get();
	fio::fmt::print<"{}">(endpoint<Marked>(out), ::fast_io::mnp::async(field{'x', 0})).get();
	check_counts(out, 0);
}

void check_worker_dispatch() FAST_IO_TEST_THROWS
{
#if defined(__linux__) && __has_include(<poll.h>) && defined(__NR_read) && defined(__NR_write) && defined(__NR_close) && \
	!defined(__SINGLE_THREAD__) && !defined(__NEWLIB__) && !defined(FAST_IO_DISABLE_ASYNC_WORKERS) && __has_include(<pthread.h>) && \
	(!defined(_POSIX_THREADS) || _POSIX_THREADS >= 0)
	auto const issuer{::std::this_thread::get_id()};
	output standalone, first, second, observed;
	for (auto *out : {&standalone, &first, &second, &observed})
	{
		out->handle.mutex = &out->mutex;
	}

	print_record<false, true>(standalone, 'j').get();
	check_counts(standalone, 1);
	check(standalone.handle.first_writer == issuer, "a private get writes on the issuer");

	auto a{print_record<false, true>(first, 'a')};
	auto b{print_record<true, true>(second, 'b')};
	ax::details::run(a, b);
	a.get();
	b.get();
	check_counts(first, 1);
	check_counts(second, 1);
	check(first.handle.first_writer != issuer && second.handle.first_writer != issuer, "batched jobs write on workers");

	auto job{print_record<true, true>(observed, 'o')};
	observe<ax::output_point<0>>(job).get();
	job.get();
	check_counts(observed, 1);
	check(observed.handle.first_writer != issuer, "an output-point waiter leaves the issuer available");
#endif
}

void exercise() FAST_IO_TEST_THROWS
{
	check_suspensions<false, false>();
	check_suspensions<false, true>();
	check_suspensions<true, false>();
	check_suspensions<true, true>();
	check_contended<false>();
	check_contended<true>();
	check_empty<false>();
	check_empty<true>();
	check_worker_dispatch();
}
} // namespace locked_print_values

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		locked_print_values::exercise();
#if defined(__HERBCEPTIONS__)
	}
	catch throws(::std::error)
	{
		return 1;
	}
#endif
}
