#include <fast_io.h>
#include <fast_io_device.h>
#include <concepts>
#include <cstddef>
#include <cstdint>

/*
 * Automated Compile-Time Namespace Hygiene Contract for fast_io:
 *   1. `inline namespace io` (`::fast_io::io`) unifies stream I/O (`print`, `println`, `perr`, `scan`, `transmit`)
 *      and random-access I/O (`print_at`, `println_at`, `scan_at`, `read_at`, `write_at`, `fill_at`, `commit`),
 *      and MUST NOT contain ANY `parallel_*`, `numa_*`, `schedule_*`, `scheduler_*`, or low-level `random_subarena` symbols.
 *   2. `namespace fast_io::parallel` is NON-INLINE and exposes ONLY schedulers, pools, tasks, and pure CPU
 *      parallel algorithms (`work_stealing_pool`, `global_scheduler`, `task_group`, `parallel_for`, `parallel_sort`,
 *      `parallel_merge`, etc.) — ZERO `parallel_random_*`, `parallel_stream_*`, `parallel_transmit`, or `parallel(x)` I/O wrappers!
 *   3. `namespace fast_io::manipulators` (`::fast_io::mnp`) holds ALL semantic hint & topology manipulators:
 *      `mnp::async`, `mnp::parallel`, `mnp::parallel_static`, `mnp::parallel_affinity`, `mnp::parallel_numa`,
 *      `mnp::parallel_streaming`, `mnp::parallel_grained`, `mnp::parallel_pipeline`, `mnp::parallel_records`,
 *      `mnp::parallel_range`, `mnp::parallel_scatter`, `mnp::parallel_fill`, `mnp::parallel_lines`,
 *      `mnp::parallel_lines_ordered`, `mnp::parallel_chunks`, `mnp::parallel_feeder_print`, `mnp::parallel_transcode`, `mnp::at`.
 */

namespace hygiene_sentinel
{
struct absent_in_namespace_tag
{
};

absent_in_namespace_tag async(...);
absent_in_namespace_tag parallel(...);
absent_in_namespace_tag print(...);
absent_in_namespace_tag parallel_for(...);
absent_in_namespace_tag parallel_reduce(...);
absent_in_namespace_tag parallel_invoke(...);
absent_in_namespace_tag parallel_sort(...);
absent_in_namespace_tag parallel_merge(...);
absent_in_namespace_tag parallel_find_first(...);
absent_in_namespace_tag parallel_transform_reduce(...);
absent_in_namespace_tag parallel_exclusive_scan(...);
absent_in_namespace_tag parallel_inclusive_scan(...);
absent_in_namespace_tag parallel_prefix_sum(...);
absent_in_namespace_tag parallel_pipeline(...);
absent_in_namespace_tag parallel_random_copy(...);
absent_in_namespace_tag parallel_random_fill(...);
absent_in_namespace_tag parallel_random_print_records(...);
absent_in_namespace_tag parallel_random_scan_lines(...);
absent_in_namespace_tag parallel_random_scatter_gather(...);
absent_in_namespace_tag parallel_stream_print_records(...);
absent_in_namespace_tag parallel_stream_scan_lines(...);
absent_in_namespace_tag parallel_transmit(...);

absent_in_namespace_tag random_subarena(...);

absent_in_namespace_tag numa_allocate(...);
absent_in_namespace_tag numa_deallocate(...);
absent_in_namespace_tag numa_bind_memory(...);
absent_in_namespace_tag numa_current_node(...);
absent_in_namespace_tag numa_node_count(...);
absent_in_namespace_tag cache_numa_topology(...);
absent_in_namespace_tag schedule_task(...);
absent_in_namespace_tag schedule_task_on_node(...);
absent_in_namespace_tag schedule_detached_task(...);
absent_in_namespace_tag schedule_blocking_io_task(...);
absent_in_namespace_tag schedule_coroutine_batch(...);
absent_in_namespace_tag scheduler_concurrency(...);
absent_in_namespace_tag scheduler_worker_index(...);
absent_in_namespace_tag scheduler_is_single_threaded(...);
absent_in_namespace_tag scheduler_optimal_slab_bytes(...);

inline constexpr absent_in_namespace_tag parallel_for_cpo{};
inline constexpr absent_in_namespace_tag parallel_for_each_cpo{};
inline constexpr absent_in_namespace_tag parallel_reduce_cpo{};
inline constexpr absent_in_namespace_tag parallel_sort_cpo{};
absent_in_namespace_tag parallel_for_each(...);
absent_in_namespace_tag parallel_submit(...);
absent_in_namespace_tag parallel_wait(...);
} // namespace hygiene_sentinel

namespace audit_io_scope
{
using namespace ::fast_io::io;
using namespace ::hygiene_sentinel;

inline void verify_io_cleanliness()
{
	char sbuf[32]{};
	::fast_io::obuffer_view obuf{sbuf, sbuf + 32};
	::fast_io::inline_serial_scheduler sched{};
	::fast_io::native_numa_allocator numa{};
	::std::byte raw[64]{};
	::fast_io::random_arena_view arena{raw, 64u};
	::fast_io::random_const_view cview{raw, 64u};
	int arr[4]{4, 3, 2, 1};
	::std::size_t cnt[2]{1u, 2u};
	::std::size_t off[2]{};
	auto noop_range = [](::std::size_t, ::std::size_t, ::std::size_t) noexcept {};
	auto noop_fn = []() noexcept {};

	// Positive 1: Stream & unified Random I/O ARE in `::fast_io::io`!
	static_assert(::std::same_as<decltype((print)(obuf, "ok")), void>);
	static_assert(::std::same_as<decltype((print_at)(arena, 0u, "x")), ::std::size_t>);
	static_assert(::std::same_as<decltype((println_at)(arena, 0u, "x")), ::std::size_t>);
	::std::uint_least64_t parsed{};
	static_assert(::std::same_as<decltype((scan_at)(cview, 0u, parsed)), ::std::size_t>);
	static_assert(::std::same_as<decltype((write_at)(arena, 0u, raw, 8u)), void>);
	static_assert(::std::same_as<decltype((read_at)(cview, 0u, raw, 8u)), ::std::size_t>);
	static_assert(::std::same_as<decltype((fill_at)(arena, 0u, ::std::byte{0}, 8u)), void>);

	// Negative 1: CPO objects MUST NOT exist in `::fast_io::io`
	static_assert(::std::same_as<decltype(parallel_for_cpo), ::hygiene_sentinel::absent_in_namespace_tag const>);
	static_assert(::std::same_as<decltype(parallel_for_each_cpo), ::hygiene_sentinel::absent_in_namespace_tag const>);
	static_assert(::std::same_as<decltype(parallel_reduce_cpo), ::hygiene_sentinel::absent_in_namespace_tag const>);
	static_assert(::std::same_as<decltype(parallel_sort_cpo), ::hygiene_sentinel::absent_in_namespace_tag const>);

	// Negative 2: Parallel CPU algorithms & deleted `parallel_*` I/O functions MUST NOT exist in `::fast_io::io`
	static_assert(::std::same_as<decltype((parallel_for)(sched, ::fast_io::blocked_range<::std::size_t>{0u, 4u}, noop_range)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_for_each)(sched, arr, [](int &) noexcept {})), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_invoke)(sched, noop_fn, noop_fn)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_sort)(sched, arr, arr + 4)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_merge)(sched, arr, arr + 2, arr + 2, arr + 4, arr)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_find_first)(sched, arr, arr + 4, [](int x) noexcept { return x == 2; })), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_prefix_sum)(sched, cnt, off, 2u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_random_fill)(sched, arena, 0u, ::std::byte{0}, 16u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_random_copy)(sched, arena, 0u, cview, 0u, 16u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_transmit)(sched, arena, cview)), ::hygiene_sentinel::absent_in_namespace_tag>);

	// Negative 3: Low-level `random_subarena`, NUMA, & scheduler operations MUST NOT exist in `::fast_io::io`
	static_assert(::std::same_as<decltype((random_subarena)(arena, 0u, 8u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((numa_allocate)(numa, 0u, 64u, 64u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((cache_numa_topology)(numa)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((scheduler_concurrency)(sched)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((scheduler_is_single_threaded)(sched)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((scheduler_optimal_slab_bytes)(sched)), ::hygiene_sentinel::absent_in_namespace_tag>);
}
} // namespace audit_io_scope

namespace audit_root_fast_io_scope
{
using namespace ::fast_io;
using namespace ::hygiene_sentinel;

inline void verify_parallel_is_not_inline()
{
	int arr[4]{4, 3, 2, 1};
	::fast_io::inline_serial_scheduler sched{};
	// `namespace fast_io::parallel` is NON-inline, so `(parallel_sort)` is NOT injected into `::fast_io`!
	static_assert(::std::same_as<decltype((parallel_sort)(sched, arr, arr + 4)), ::hygiene_sentinel::absent_in_namespace_tag>);
}
} // namespace audit_root_fast_io_scope

namespace audit_parallel_scope
{
using namespace ::fast_io::parallel;
using namespace ::hygiene_sentinel;

inline void verify_parallel_cleanliness()
{
	::fast_io::inline_serial_scheduler sched{};
	::fast_io::native_numa_allocator numa{};
	::std::byte raw[64]{};
	::fast_io::random_arena_view arena{raw, 64u};
	::fast_io::random_const_view cview{raw, 64u};
	int arr[4]{4, 3, 2, 1};
	// Positive: `parallel_sort` IS in `::fast_io::parallel`
	static_assert(::std::same_as<decltype((parallel_sort)(sched, arr, arr + 4)), void>);
	// Negative 1: Deleted `parallel_*` I/O functions and `parallel(x)` hint wrapper MUST NOT exist in `::fast_io::parallel`!
	static_assert(::std::same_as<decltype((parallel)(arena)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_random_fill)(sched, arena, 0u, ::std::byte{0}, 16u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_random_copy)(sched, arena, 0u, cview, 0u, 16u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_transmit)(sched, arena, cview)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((print)(arena, "x")), ::hygiene_sentinel::absent_in_namespace_tag>);
	// Negative 2: Low-level NUMA primitives stay in `::fast_io::operations`, NOT `::fast_io::parallel`
	static_assert(::std::same_as<decltype((numa_allocate)(numa, 0u, 64u, 64u)), ::hygiene_sentinel::absent_in_namespace_tag>);
}
} // namespace audit_parallel_scope

#if defined(__cpp_impl_coroutine) && __has_include(<coroutine>)
namespace audit_async_scope
{
using namespace ::fast_io::async;
using namespace ::hygiene_sentinel;

inline void verify_async_manip_moved_to_mnp()
{
	char sbuf[32]{};
	::fast_io::obuffer_view obuf{sbuf, sbuf + 32};
	// `async(x)` hint manipulator lives in `::fast_io::mnp`, NOT `::fast_io::async`!
	static_assert(::std::same_as<decltype((async)(obuf)), ::hygiene_sentinel::absent_in_namespace_tag>);
}
} // namespace audit_async_scope
#endif

namespace audit_mnp_scope
{
using namespace ::fast_io::mnp;

inline void verify_mnp_semantic_wrappers()
{
	char sbuf[32]{};
	::fast_io::obuffer_view obuf{sbuf, sbuf + 32};
	auto p1{parallel(obuf)};
	auto p2{parallel_static(obuf)};
	auto p3{parallel_streaming(obuf)};
	auto p4{parallel_grained(4096u, obuf)};
	(void)p1;
	(void)p2;
	(void)p3;
	(void)p4;
#if defined(__cpp_impl_coroutine) && __has_include(<coroutine>)
	auto a1{async(obuf)};
	(void)a1;
#endif
}
} // namespace audit_mnp_scope

int main()
{
	audit_io_scope::verify_io_cleanliness();
	audit_root_fast_io_scope::verify_parallel_is_not_inline();
	audit_parallel_scope::verify_parallel_cleanliness();
#if defined(__cpp_impl_coroutine) && __has_include(<coroutine>)
	audit_async_scope::verify_async_manip_moved_to_mnp();
#endif
	audit_mnp_scope::verify_mnp_semantic_wrappers();

	char stream_buf[64]{};
	::fast_io::obuffer_view obuf{stream_buf, stream_buf + 64};
	::fast_io::io::print(obuf, "42");
	::fast_io::print(obuf, "!"); // inline `io`

	::std::byte rand_raw[64]{};
	::fast_io::random_arena_view arena{rand_raw, 64u};
	::std::size_t const end1{::fast_io::io::print_at(arena, 0u, 12345u)};
	::std::size_t const end2{::fast_io::println_at(arena, end1, " ")}; // unified inline `io`!
	::fast_io::random_const_view const cview{rand_raw, end2};
	::std::uint_least64_t v{};
	(void)::fast_io::io::scan_at(cview, 0u, v);
	if (v != 12345u)
	{
		return 1;
	}
	auto const sub{::fast_io::operations::random_subarena(arena, 0u, 8u)};
	if (sub.size() != 8u)
	{
		return 2;
	}

	::fast_io::inline_serial_scheduler sched{};
	if (!::fast_io::operations::scheduler_is_single_threaded(sched))
	{
		return 3;
	}
	int nums[6]{9, 4, 1, 7, 3, 8};
	::fast_io::parallel::parallel_sort(sched, nums, nums + 6);
	::fast_io::parallel::parallel_for(
		sched, ::fast_io::blocked_range<::std::size_t>{0u, 6u},
		[&](::std::size_t b, ::std::size_t e, ::std::size_t) noexcept {
			for (::std::size_t i{b}; i != e; ++i)
			{
				nums[i] += 1;
			}
		});
	if (nums[0] != 2 || nums[5] != 10)
	{
		return 4;
	}
	return 0;
}
