#include <fast_io.h>
#include <fast_io_device.h>
#include <concepts>
#include <cstddef>
#include <cstdint>

#if defined(__HERBCEPTIONS__)
#define FAST_IO_HERBCEPTIONS_THROWS throws
#else
#define FAST_IO_HERBCEPTIONS_THROWS
#endif

// Parenthesized function names disable ADL. The fallback overload makes a
// misplaced export detectable by ordinary namespace lookup.
namespace hygiene_sentinel
{
struct absent_in_namespace_tag
{
};

absent_in_namespace_tag async(...);
absent_in_namespace_tag parallel(...);
absent_in_namespace_tag print(...);
absent_in_namespace_tag print_at(...);
absent_in_namespace_tag parallel_compute(...);
absent_in_namespace_tag random_read_at(...);
absent_in_namespace_tag simd_vqsort(...);
absent_in_namespace_tag advance_tick(...);
absent_in_namespace_tag schedule_on(...);
template <typename>
using blocked_range = absent_in_namespace_tag;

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

absent_in_namespace_tag rread_some(...);
absent_in_namespace_tag rwrite_all(...);
absent_in_namespace_tag rfill(...);
absent_in_namespace_tag rtranscode(...);
absent_in_namespace_tag subregion(...);
absent_in_namespace_tag commit(...);
absent_in_namespace_tag iregion(...);
absent_in_namespace_tag oregion(...);
absent_in_namespace_tag ioregion(...);
absent_in_namespace_tag establish_file_region(...);
absent_in_namespace_tag pread_some(...);
absent_in_namespace_tag pread_all(...);
absent_in_namespace_tag pwrite_some(...);
absent_in_namespace_tag pwrite_all(...);
absent_in_namespace_tag pfill(...);
absent_in_namespace_tag ptranscode(...);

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

inline void verify_io_cleanliness() FAST_IO_HERBCEPTIONS_THROWS
{
	namespace mnp = ::fast_io::mnp;
	char sbuf[32]{};
	::fast_io::obuffer_view obuf{sbuf, sbuf + 32};
	::fast_io::parallel::inline_serial_scheduler sched{};
	::fast_io::native_numa_allocator numa{};
	::std::byte raw[64]{};
	::fast_io::byte_ioregion_view arena{raw, 64u};
	::fast_io::byte_iregion_view cview{raw, 64u};
	::fast_io::native_file pfile{::fast_io::io_temp};
	int arr[4]{4, 3, 2, 1};
	::std::size_t cnt[2]{1u, 2u};
	::std::size_t off[2]{};
	auto noop_range = [](::std::size_t, ::std::size_t, ::std::size_t) noexcept {};
	auto noop_fn = []() noexcept {};

	// Positive 1: High-level print/scan/9-way `*transmit*` facades ARE in `::fast_io::io`!
	static_assert(::std::same_as<decltype((print)(obuf, "ok")), void>);
	static_assert(::std::same_as<decltype((rprint)(arena, mnp::beg(0u), "x")), ::std::size_t>);
	static_assert(::std::same_as<decltype((rprintln)(arena, mnp::beg(0u), "x")), ::std::size_t>);
	::std::uint_least64_t parsed{};
	static_assert(::std::same_as<decltype((rscan)(cview, mnp::beg(0u), parsed)), ::std::size_t>);
	static_assert(::std::same_as<decltype((pprint)(pfile, mnp::beg(0), "x")), ::fast_io::intfpos_t>);
	static_assert(::std::same_as<decltype((pprint)(pfile, "x")), ::fast_io::intfpos_t>);
	static_assert(::std::same_as<decltype((pprintln)(pfile, mnp::beg(0), "x")), ::fast_io::intfpos_t>);
	static_assert(::std::same_as<decltype((pprintln)(pfile, "x")), ::fast_io::intfpos_t>);
	static_assert(::std::same_as<decltype((pscan)(pfile, mnp::beg(0), parsed)), ::fast_io::intfpos_t>);
	static_assert(::std::same_as<decltype((pscan)(pfile, parsed)), ::fast_io::intfpos_t>);
	::fast_io::ibuffer_view ibuf{sbuf, sbuf + 32};
	static_assert(::std::same_as<decltype((sptransmit)(ibuf, pfile, mnp::beg(0))), ::fast_io::transmit_result>);
	static_assert(::std::same_as<decltype((sptransmit)(ibuf, pfile)), ::fast_io::transmit_result>);
	static_assert(::std::same_as<decltype((rrtransmit)(cview, mnp::beg(0u), arena, mnp::beg(0u))), ::fast_io::transmit_result>);
	static_assert(::std::same_as<decltype((print_at)(arena, mnp::beg(0u), "x")), ::hygiene_sentinel::absent_in_namespace_tag>);

	// Negative 0: Primitive read/write/fill/transcode/subregion/commit operations MUST live in `::fast_io::operations`, NOT `::fast_io::io`!
	static_assert(::std::same_as<decltype((rwrite_all)(arena, mnp::beg(0u), raw, 8u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((rread_some)(cview, mnp::beg(0u), raw, 8u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((rfill)(arena, mnp::beg(0u), 8u, ::std::byte{0})), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((subregion)(arena, mnp::beg(0u), 8u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((commit)(arena, 8u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((pread_all)(pfile, mnp::beg(0), raw, 8u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((pwrite_all)(pfile, mnp::beg(0), raw, 8u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((pfill)(pfile, mnp::beg(0), 8u, ::std::byte{0})), ::hygiene_sentinel::absent_in_namespace_tag>);

	// Negative 1: CPO objects MUST NOT exist in `::fast_io::io`
	static_assert(::std::same_as<decltype(parallel_for_cpo), ::hygiene_sentinel::absent_in_namespace_tag const>);
	static_assert(::std::same_as<decltype(parallel_for_each_cpo), ::hygiene_sentinel::absent_in_namespace_tag const>);
	static_assert(::std::same_as<decltype(parallel_reduce_cpo), ::hygiene_sentinel::absent_in_namespace_tag const>);
	static_assert(::std::same_as<decltype(parallel_sort_cpo), ::hygiene_sentinel::absent_in_namespace_tag const>);

	// Negative 2: Parallel CPU algorithms & deleted `parallel_*` I/O functions MUST NOT exist in `::fast_io::io`
	static_assert(::std::same_as<decltype((parallel_for)(sched, ::fast_io::parallel::blocked_range<::std::size_t>{0u, 4u}, noop_range)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_for_each)(sched, arr, [](int &) noexcept {})), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_invoke)(sched, noop_fn, noop_fn)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_sort)(sched, arr, arr + 4)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_merge)(sched, arr, arr + 2, arr + 2, arr + 4, arr)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_find_first)(sched, arr, arr + 4, [](int x) noexcept { return x == 2; })), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_prefix_sum)(sched, cnt, off, 2u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_random_fill)(sched, arena, 0u, ::std::byte{0}, 16u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_random_copy)(sched, arena, 0u, cview, 0u, 16u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((parallel_transmit)(sched, arena, cview)), ::hygiene_sentinel::absent_in_namespace_tag>);

	// Negative 3: Low-level `establish_file_region`, `ioregion`, NUMA, & scheduler operations MUST NOT exist in `::fast_io::io`
	static_assert(::std::same_as<decltype((establish_file_region)(pfile, 0, 8u)), ::hygiene_sentinel::absent_in_namespace_tag>);
	static_assert(::std::same_as<decltype((ioregion)(raw, 64u)), ::hygiene_sentinel::absent_in_namespace_tag>);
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
	static_assert(::std::same_as<blocked_range<unsigned>, ::hygiene_sentinel::absent_in_namespace_tag>);
	int arr[4]{4, 3, 2, 1};
	::fast_io::parallel::inline_serial_scheduler sched{};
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
	::fast_io::parallel::inline_serial_scheduler sched{};
	::fast_io::native_numa_allocator numa{};
	::std::byte raw[64]{};
	::fast_io::byte_ioregion_view arena{raw, 64u};
	::fast_io::byte_iregion_view cview{raw, 64u};
	int arr[4]{4, 3, 2, 1};
	static_assert(::fast_io::parallel::scheduler<decltype(sched)>);
	static_assert(::std::same_as<decltype((simd_vqsort)(arr, arr + 4)), ::hygiene_sentinel::absent_in_namespace_tag>);
	::fast_io::async::tick_wheel_scheduler timer{};
	static_assert(::std::same_as<decltype((advance_tick)(timer)), ::hygiene_sentinel::absent_in_namespace_tag>);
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

inline void verify_async_scope()
{
	char sbuf[32]{};
	::fast_io::obuffer_view obuf{sbuf, sbuf + 32};
	using absent = ::hygiene_sentinel::absent_in_namespace_tag;
	static_assert(::std::same_as<decltype((parallel_compute)([]() noexcept {})), absent>);
	static_assert(::std::same_as<decltype((schedule_on)(::std::declval<::fast_io::parallel::work_stealing_pool &>())), absent>);
	static_assert(::std::same_as<decltype((print)(obuf, 1)), absent>);
	::fast_io::byte_iregion_view src{};
	static_assert(::std::same_as<decltype((random_read_at)(src, 0u, sbuf, 0u)), absent>);
	static_assert(::std::same_as<decltype(::fast_io::async::wait_all()), void>);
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
	static_assert(::fast_io::parallel::annotated_operand<decltype(p1)>);
	auto p2{parallel_static(obuf)};
	auto p3{parallel_streaming(obuf)};
	auto p4{parallel_grained(4096u, obuf)};
	(void)p1;
	(void)p2;
	(void)p3;
	(void)p4;
#if defined(__cpp_impl_coroutine) && __has_include(<coroutine>)
	auto a1{async(obuf)};
	static_assert(::fast_io::async::annotated_operand<decltype(a1)>);
	static_assert(::std::same_as<decltype(a1), ::fast_io::mnp::basic_async<::fast_io::async::point_selection<>, decltype(obuf) &>>);
	static_assert(!::fast_io::details::has_parallel_intent<decltype(a1)>);
	static_assert(!::fast_io::async::details::has_async_intent<decltype(p1)>);
#endif
}
} // namespace audit_mnp_scope

namespace audit_operations_scope
{
using namespace ::fast_io::operations;
using namespace ::hygiene_sentinel;

inline void verify_operations_primitives() FAST_IO_HERBCEPTIONS_THROWS
{
	namespace mnp = ::fast_io::mnp;
	::std::byte raw[64]{};
	::fast_io::byte_ioregion_view arena{raw, 64u};
	::fast_io::byte_iregion_view cview{raw, 64u};
	::fast_io::native_file pfile{::fast_io::io_temp};

	static_assert(::std::same_as<decltype((rwrite_all)(arena, mnp::beg(0u), raw, 8u)), void>);
	static_assert(::std::same_as<decltype((rread_some)(cview, mnp::beg(0u), raw, 8u)), ::std::size_t>);
	static_assert(::std::same_as<decltype((rfill)(arena, mnp::beg(0u), 8u, ::std::byte{0})), ::std::size_t>);
	static_assert(::std::same_as<decltype((subregion)(arena, mnp::beg(0u), 8u)), ::fast_io::byte_ioregion_view>);
	static_assert(::std::same_as<decltype((pread_all)(pfile, mnp::beg(0), raw, 8u)), void>);
	static_assert(::std::same_as<decltype((pwrite_all)(pfile, mnp::beg(0), raw, 8u)), void>);
	static_assert(::std::same_as<decltype((pfill)(pfile, mnp::beg(0), 8u, ::std::byte{0})), ::fast_io::intfpos_t>);
	static_assert(::std::same_as<decltype((print)(arena, "x")), ::hygiene_sentinel::absent_in_namespace_tag>);
}
} // namespace audit_operations_scope

int main()
{
#if defined(__HERBCEPTIONS__)
	try
	{
#endif
		audit_io_scope::verify_io_cleanliness();
		audit_operations_scope::verify_operations_primitives();
		audit_root_fast_io_scope::verify_parallel_is_not_inline();
		audit_parallel_scope::verify_parallel_cleanliness();
#if defined(__cpp_impl_coroutine) && __has_include(<coroutine>)
		audit_async_scope::verify_async_scope();
#endif
		audit_mnp_scope::verify_mnp_semantic_wrappers();

		char stream_buf[64]{};
		::fast_io::obuffer_view obuf{stream_buf, stream_buf + 64};
		::fast_io::io::print(obuf, "42");
		::fast_io::print(obuf, "!"); // inline `io`

		::std::byte rand_raw[64]{};
		::fast_io::byte_ioregion_view arena{rand_raw, 64u};
		::std::size_t const end1{::fast_io::io::rprint(arena, ::fast_io::mnp::beg(0u), 12345u)};
		::std::size_t const end2{::fast_io::rprintln(arena, ::fast_io::mnp::beg(end1), " ")}; // unified inline `io`!
		::fast_io::byte_iregion_view const cview{rand_raw, end2};
		::std::uint_least64_t v{};
		(void)::fast_io::io::rscan(cview, ::fast_io::mnp::beg(0u), v);
		if (v != 12345u)
		{
			return 1;
		}
		auto const sub{::fast_io::operations::subregion(arena, ::fast_io::mnp::beg(0u), 8u)};
		if (sub.size() != 8u)
		{
			return 2;
		}

		::fast_io::parallel::inline_serial_scheduler sched{};
		if (!::fast_io::operations::scheduler_is_single_threaded(sched))
		{
			return 3;
		}
		int nums[6]{9, 4, 1, 7, 3, 8};
		::fast_io::parallel::parallel_sort(sched, nums, nums + 6);
		::fast_io::parallel::parallel_for(
			sched, ::fast_io::parallel::blocked_range<::std::size_t>{0u, 6u},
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
#if defined(__HERBCEPTIONS__)
	}
	catch throws(::std::error)
	{
		return 99;
	}
#endif
	return 0;
}
