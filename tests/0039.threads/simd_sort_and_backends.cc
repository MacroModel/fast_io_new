#include <fast_io.h>
#include <fast_io_dsal/vector.h>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <limits>
#include <random>
#include <string>
#include <vector>

namespace
{

inline void verify(bool cond) noexcept
{
	if (!cond) [[unlikely]]
	{
		::fast_io::fast_terminate();
	}
}

// Custom user-defined pluggable scheduler modeling `fast_io::parallel::backend` via ADL CPOs
struct custom_counting_backend
{
	::std::atomic<::std::size_t> range_calls{};
};

inline ::std::size_t scheduler_concurrency_define(custom_counting_backend const &) noexcept
{
	return 4u;
}

inline ::std::size_t scheduler_worker_index_define(custom_counting_backend const &) noexcept
{
	return 0u;
}

inline ::fast_io::cache_numa_topology_info cache_numa_topology_define(custom_counting_backend const &) noexcept
{
	return ::fast_io::isa_topology_presets::aarch64_apple_m4_128b_16k();
}

inline void parallel_for_range_define(
	custom_counting_backend &b, ::std::size_t first, ::std::size_t last,
	::std::size_t, ::fast_io::parallel::schedule_kind,
	::fast_io::parallel::range_leaf_fn fn, void *ctx) noexcept
{
	b.range_calls.fetch_add(1u, ::std::memory_order_relaxed);
	if (first < last)
	{
		fn(ctx, first, last, 0u);
	}
}

static_assert(::fast_io::parallel::backend<custom_counting_backend>);
static_assert(::fast_io::simd_memory_accelerator<::fast_io::active_isa_simd_tag>);
static_assert(::fast_io::simd_sort_accelerator<::fast_io::active_isa_simd_tag>);

void test_topology_and_isa_accelerators()
{
	auto const &topo{::fast_io::parallel::native_hardware_topology()};
	verify(topo.logical_cpus >= 1u);
	verify(topo.physical_cores >= 1u);
	verify(topo.physical_cores <= topo.logical_cpus);
	verify(topo.cacheline_bytes >= 32u);
	verify(topo.optimal_slab_bytes >= 32768u && topo.optimal_slab_bytes <= 524288u);
	if (topo.has_asymmetric_cores)
	{
		verify(topo.p_core_threads > 0u && topo.e_core_threads > 0u);
		verify(topo.p_core_threads + topo.e_core_threads <= topo.logical_cpus);
	}

	// Test `isa_kernels.h` Concept + CPOs across unaligned, small, and LLC-bypassing spans
	::fast_io::cache_aligned_numa_buffer src(512u * 1024u + 37u);
	::fast_io::cache_aligned_numa_buffer dst(512u * 1024u + 37u);
	::fast_io::operations::isa_non_temporal_fill(src.data(), ::std::byte{0x5Au}, src.size());
	::fast_io::operations::isa_non_temporal_copy(dst.data(), src.data(), src.size());
	::fast_io::operations::isa_non_temporal_fence();
	verify(::std::memcmp(dst.data(), src.data(), src.size()) == 0);

	alignas(64)::std::byte tile_src[256]{};
	alignas(64)::std::byte tile_dst[256]{};
	for (::std::size_t i{}; i != 256u; ++i)
	{
		tile_src[i] = static_cast<::std::byte>(i ^ 0xA5u);
	}
	::fast_io::operations::isa_tile_stream_store(tile_dst, tile_src, 256u);
	::fast_io::operations::isa_non_temporal_fence();
	verify(::std::memcmp(tile_dst, tile_src, 256u) == 0);
}

void test_pluggable_backends()
{
	custom_counting_backend usr{};
	::std::vector<char> payload(131072u, 'K');
	::std::vector<char> out(524288u);
	::fast_io::obuffer_view ob{out.data(), out.data() + out.size()};

	// 1. Mid-call stream-order backend switching via `mnp::parallel_enter(...)` + per-item `mnp::parallel_on(...)`
	::fast_io::io::print(
		ob,
		::fast_io::mnp::parallel_enter(::fast_io::parallel::fast_io_parallel),
		::fast_io::mnp::as_bytes(payload.data(), payload.size()),
		"|",
		::fast_io::mnp::parallel_enter(usr),
		::fast_io::mnp::parallel_records(2048u, 8u, [](::fast_io::obuffer_view &v, ::std::size_t i) noexcept {
			::fast_io::io::print(v, i & 7u);
		}),
		"|", ::fast_io::mnp::parallel(::fast_io::parallel::serial_parallel, ::fast_io::mnp::as_bytes(payload.data(), 1024u)));

	verify(usr.range_calls.load(::std::memory_order_relaxed) >= 1u);
	verify(ob.size() == payload.size() + 1u + 2048u + 1u + 1024u);

	// 2. Scoped & global default backend switching (`scoped_default_backend`, `parallel_global_enter`, `reset_default_backend`)
	::std::size_t const before{usr.range_calls.load(::std::memory_order_relaxed)};
	{
		::fast_io::parallel::scoped_default_backend guard{usr};
		verify(::fast_io::parallel::has_custom_default_backend());
		ob.clear();
		::fast_io::io::print(
			::fast_io::mnp::parallel(ob),
			::fast_io::mnp::parallel_records(2048u, 8u, [](::fast_io::obuffer_view &v, ::std::size_t i) noexcept {
				::fast_io::io::print(v, i & 3u);
			}));
		verify(usr.range_calls.load(::std::memory_order_relaxed) > before);
	}
	verify(!::fast_io::parallel::has_custom_default_backend());

	ob.clear();
	::fast_io::io::print(ob, ::fast_io::mnp::parallel_global_enter(usr), "GLOBAL_ENTER");
	verify(::fast_io::parallel::has_custom_default_backend());
	::fast_io::parallel::reset_default_backend();
	verify(!::fast_io::parallel::has_custom_default_backend());
}

template <typename T, typename Cmp = ::std::less<>>
void check_all_sorts(::std::vector<T> const &src, Cmp cmp = {})
{
	::std::vector<T> ref{src};
	::std::sort(ref.begin(), ref.end(), cmp);

	{
		::std::vector<T> a{src};
		::fast_io::operations::simd_vqsort(a, cmp);
		verify(a == ref);
	}
	{
		::std::vector<T> b{src};
		::fast_io::operations::simd_timsort(b, cmp);
		verify(b == ref);
	}
	{
		::std::vector<T> c{src};
		::fast_io::parallel::parallel_qsort(c, cmp);
		verify(c == ref);
	}
	{
		::std::vector<T> d{src};
		::fast_io::parallel::parallel_timsort(d, cmp);
		verify(d == ref);
	}
	{
		::std::vector<T> e{src};
		::fast_io::parallel::parallel_sort(e, cmp);
		verify(e == ref);
	}
}

void test_simd_vqsort_and_timsort()
{
	::std::mt19937_64 rng{0x20261205ULL};
	::std::size_t const sizes[]{0u, 1u, 2u, 3u, 7u, 8u, 9u, 15u, 16u, 17u, 31u, 32u, 33u, 63u, 64u, 65u, 127u, 128u, 129u, 513u, 4099u, 36007u};

	for (::std::size_t n : sizes)
	{
		::std::vector<::std::uint64_t> u64(n);
		::std::vector<::std::int64_t> s64(n);
		::std::vector<::std::uint32_t> u32(n);
		::std::vector<::std::int32_t> s32(n);
		::std::vector<::std::uint16_t> u16(n);
		::std::vector<::std::int8_t> s8(n);
		::std::vector<double> dbl(n);
		::std::vector<float> flt(n);

		for (::std::size_t i{}; i != n; ++i)
		{
			::std::uint64_t const r{rng()};
			u64[i] = r;
			s64[i] = static_cast<::std::int64_t>(r);
			u32[i] = static_cast<::std::uint32_t>(r >> 15u);
			s32[i] = static_cast<::std::int32_t>(u32[i]);
			u16[i] = static_cast<::std::uint16_t>(r & 0xFFFFu);
			s8[i] = static_cast<::std::int8_t>(r & 0xFFu);
			dbl[i] = (i % 23u == 0u) ? -0.0 : ((i % 29u == 0u) ? +0.0 : static_cast<double>(static_cast<::std::int64_t>(r >> 11u)) * 0.25);
			flt[i] = static_cast<float>(static_cast<::std::int32_t>(r >> 40u)) * 0.5f;
		}

		check_all_sorts(u64, ::std::less<>{});
		check_all_sorts(u64, ::std::greater<>{});
		check_all_sorts(s64, ::std::less<>{});
		check_all_sorts(s64, ::std::greater<>{});
		check_all_sorts(u32, ::std::less<>{});
		check_all_sorts(u32, ::std::greater<>{});
		check_all_sorts(s32, ::std::less<>{});
		check_all_sorts(u16, ::std::less<>{});
		check_all_sorts(s8, ::std::less<>{});
		check_all_sorts(s8, ::std::greater<>{});
		check_all_sorts(dbl, ::std::less<>{});
		check_all_sorts(dbl, ::std::greater<>{});
		check_all_sorts(flt, ::std::less<>{});

		// Structured distributions: already-sorted, strictly-reversed, all-equal, heavy duplicates, mostly-sorted
		::std::vector<::std::uint64_t> sorted{u64};
		::std::sort(sorted.begin(), sorted.end());
		check_all_sorts(sorted);
		::std::reverse(sorted.begin(), sorted.end());
		check_all_sorts(sorted);

		::std::vector<::std::uint64_t> eq(n, 0xCAFEBABEULL);
		check_all_sorts(eq);

		::std::vector<::std::uint64_t> mostly(n);
		for (::std::size_t i{}; i != n; ++i)
		{
			mostly[i] = (i * 9u) ^ ((i % 32u == 0u) ? (rng() & 0xFFFu) : 0u);
		}
		check_all_sorts(mostly);
	}

	// Verify NaN fallback safety (must neither crash nor corrupt non-NaN values)
	{
		::std::vector<double> nan_vec{3.0, -1.0, ::std::numeric_limits<double>::quiet_NaN(), 2.0, -0.0, +0.0};
		::fast_io::operations::simd_vqsort(nan_vec, [](double a, double b) noexcept {
			bool const na{::std::isnan(a)}, nb{::std::isnan(b)};
			if (na != nb)
			{
				return !na;
			}
			return !na && (a < b);
		});
		verify(nan_vec[0] == -1.0 && ::std::isnan(nan_vec.back()));
	}
}

} // namespace

int main()
{
	test_topology_and_isa_accelerators();
	test_pluggable_backends();
	test_simd_vqsort_and_timsort();
	return 0;
}
