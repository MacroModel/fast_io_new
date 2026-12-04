#pragma once

/*
 * ============================================================================
 * MULTI-ISA CPU/CACHE/NUMA TOPOLOGY, SINGLE-THREAD FALLBACK, WORK-STEALING,
 * ELASTIC BLOCKING-I/O POOL, & COROUTINE TASK SCHEDULING CONCEPT HIERARCHY
 * ============================================================================
 *
 * Formal Foundations (Theorems 15 – 21):
 * --------------------------------------
 * 1. Theorem 15 (Dekker Spin-Futex Liveness & Zero-Syscall Hot Path):
 *    Under sequentially consistent Dekker handshaking between `wake_epoch`
 *    and `parked_workers`, zero `futex_wake` syscalls execute while workers
 *    spin, and no wakeup can ever be lost across sleep transitions.
 *
 * 2. Theorem 16 & 17 (Two-Pass Prefix-Sum & Ordered NUMA Slab Stream Commit):
 *    Variable-length parallel formatters/transcoders map shard `k` bijectively
 *    onto `[O_k, O_k + L_k)` where `O_k = sum_{j < k} L_j`, guaranteeing output
 *    byte-for-byte identical to single-threaded execution.
 *
 * 3. Theorem 18 (Single-Thread Fallback Zero-Overhead Exactness):
 *    Whenever `scheduler_is_single_threaded(S)` holds (`P <= 1`, `N <= G`,
 *    `if consteval`, `__SINGLE_THREAD__`, `wasm32`, or `inline_serial_scheduler`),
 *    parallel/coroutine pipelines bypass Pass-1 length scans, slab allocations,
 *    and coroutine suspensions, executing in 1 pass directly into the target.
 *
 * 4. Theorem 19 (3-Tier Hierarchical CCX/L3 -> NUMA -> Cross-Socket Stealing):
 *    Given interconnect costs `c_local < c_ccx < c_numa < c_remote`, probing
 *    victims strictly in tier order `(Local Deque -> Same L3 Cluster -> Same
 *    NUMA Node -> Remote NUMA Node)` strictly bounds expected coherence traffic
 *    below flat uniform/ring stealing on multi-CCD/multi-socket servers.
 *
 * 5. Theorem 20 (ISA Destructive-Interference & SMT Cache-Budget Non-Eviction):
 *    Aligning per-worker atomics to `L_ISA = max(cacheline, prefetch_pair)`
 *    (`256B` on IBM `s390x`, `128B` on Apple Silicon / POWER10 / x86 spatial
 *    prefetcher, `64B` on compact RV64/ARM) prevents false sharing on every ISA;
 *    bounding worker slab size to `clamp(L2 / (2 * W_SMT), 32 KiB, 512 KiB)`
 *    prevents sibling SMT-2/4/8 threads from self-evicting shared L2 cache.
 *
 * 6. Theorem 21 (Unified Async Thread-Pool & Elastic Blocking Compensation):
 *    Routing all opaque async operations (`workers`, `windows_wait`,
 *    `close_async_unmap`, coroutine transcoders) onto the shared work-stealing
 *    pool with elastic blocking-I/O compensation eliminates per-request OS
 *    thread creation (`O(N * c_clone)` -> `0` hot-path thread spawns) while
 *    guaranteeing deadlock freedom when `K` blocking readers wait on a writer.
 */

namespace fast_io
{

/** @brief Target Instruction Set Architecture (ISA) classification for multi-threading & cache tuning. */
enum class cpu_isa_kind : unsigned char
{
	unknown = 0,
	x86_64 = 1,
	x86_32 = 2,
	aarch64 = 3,
	arm32 = 4,
	riscv64 = 5,
	ppc64 = 6,
	s390x = 7,
	loongarch64 = 8,
	wasm32 = 9
};

/** @brief Hardware memory-consistency model governing atomic RMW, fence, and NT-store barriers. */
enum class isa_memory_model_kind : unsigned char
{
	/** @brief Strictly single-threaded sequential execution (`__SINGLE_THREAD__`, `wasm32` without atomics, 16-bit). */
	single_thread_seq = 0,
	/** @brief Total Store Ordering (`x86_64`, `x86_32`, `IBM s390x` z/Architecture): acquire/release are free on normal loads/stores. */
	tso_strong = 1,
	/** @brief Weakly-ordered ARMv8/v9 (`AArch64` LDAPR/STLR + LSE `ldadd`, requires `dmb ishst` after `STNP` non-temporal stores!). */
	rcpc_lse_weak = 2,
	/** @brief Weakly-ordered RISC-V RVWMO / PowerISA / LoongArch (`fence` / `lwsync` / `dbar`, higher AMO/LL-SC contention cost). */
	rvwmo_weak = 3
};

/** @brief Compile-time destructive interference alignment covering 64B, 128B (Apple M-series / POWER / x86 pair), and 256B (`s390x`). */
inline constexpr ::std::size_t hardware_destructive_interference_align{
#if defined(__s390x__) || defined(__zarch__) || defined(__SYSC_ZARCH__)
	256u
#elif defined(__x86_64__) || defined(_M_X64) || defined(__aarch64__) || defined(_M_ARM64) || \
	defined(__powerpc64__) || defined(__ppc64__) || defined(_ARCH_PPC64) || defined(__loongarch64)
	128u
#else
	64u
#endif
};

[[nodiscard]] inline constexpr cpu_isa_kind detect_compile_time_isa() noexcept
{
#if defined(__x86_64__) || defined(_M_X64)
	return cpu_isa_kind::x86_64;
#elif defined(__i386__) || defined(_M_IX86)
	return cpu_isa_kind::x86_32;
#elif defined(__aarch64__) || defined(_M_ARM64)
	return cpu_isa_kind::aarch64;
#elif defined(__arm__) || defined(_M_ARM)
	return cpu_isa_kind::arm32;
#elif defined(__riscv) && (__riscv_xlen == 64)
	return cpu_isa_kind::riscv64;
#elif defined(__powerpc64__) || defined(__ppc64__) || defined(_ARCH_PPC64)
	return cpu_isa_kind::ppc64;
#elif defined(__s390x__) || defined(__zarch__)
	return cpu_isa_kind::s390x;
#elif defined(__loongarch64)
	return cpu_isa_kind::loongarch64;
#elif defined(__wasm__)
	return cpu_isa_kind::wasm32;
#else
	return cpu_isa_kind::unknown;
#endif
}

[[nodiscard]] inline constexpr isa_memory_model_kind detect_compile_time_memory_model() noexcept
{
#if defined(__SINGLE_THREAD__) || defined(FAST_IO_SINGLE_THREAD) || defined(__pdp11__) || defined(__AVR__) || defined(__MSDOS__)
	return isa_memory_model_kind::single_thread_seq;
#elif defined(__x86_64__) || defined(_M_X64) || defined(__i386__) || defined(_M_IX86) || defined(__s390x__) || defined(__zarch__)
	return isa_memory_model_kind::tso_strong;
#elif defined(__aarch64__) || defined(_M_ARM64)
	return isa_memory_model_kind::rcpc_lse_weak;
#elif defined(__wasm__) && !defined(__EMSCRIPTEN_PTHREADS__)
	return isa_memory_model_kind::single_thread_seq;
#else
	return isa_memory_model_kind::rvwmo_weak;
#endif
}

/** @brief Hardware ISA, cacheline/page/SMT hierarchy, L3 CCX cluster, and NUMA topology descriptor. */
struct cache_numa_topology_info
{
	cpu_isa_kind isa{detect_compile_time_isa()};
	isa_memory_model_kind memory_model{detect_compile_time_memory_model()};
	::std::size_t logical_cpus{1u};
	::std::size_t physical_cores{1u};
	::std::size_t smt_degree{1u};
	::std::size_t l3_clusters{1u};
	::std::size_t numa_nodes{1u};
	::std::size_t os_page_bytes{
#if defined(__APPLE__) && (defined(__aarch64__) || defined(_M_ARM64))
		16384u
#else
		4096u
#endif
	};
	::std::size_t cacheline_bytes{
#if defined(__s390x__) || defined(__zarch__)
		256u
#elif (defined(__APPLE__) && (defined(__aarch64__) || defined(_M_ARM64))) || \
	defined(__powerpc64__) || defined(__ppc64__) || defined(_ARCH_PPC64)
		128u
#else
		64u
#endif
	};
	::std::size_t destructive_interference_bytes{hardware_destructive_interference_align};
	::std::size_t aarch64_dczva_bytes{0u};
	::std::size_t l1d_bytes{49152u};
	::std::size_t l2_bytes{2u * 1024u * 1024u};
	::std::size_t l3_bytes{32u * 1024u * 1024u};
	::std::size_t hugepage_bytes{2u * 1024u * 1024u};
	::std::size_t non_temporal_threshold_bytes{16u * 1024u * 1024u};
	::std::size_t optimal_slab_bytes{262144u};
	::std::uint_least32_t adaptive_spin_iterations{4096u};
	bool has_asymmetric_cores{false};

	/** @brief Recomputes cache-budget, non-temporal threshold, and ISA-calibrated spin counts from raw topology fields. */
	inline constexpr void recompute_derived_thresholds() noexcept
	{
		if (logical_cpus == 0u)
		{
			logical_cpus = 1u;
		}
		if (smt_degree == 0u)
		{
			smt_degree = 1u;
		}
		if (physical_cores == 0u)
		{
			physical_cores = (logical_cpus + smt_degree - 1u) / smt_degree;
			if (physical_cores == 0u)
			{
				physical_cores = 1u;
			}
		}
		if (numa_nodes == 0u)
		{
			numa_nodes = 1u;
		}
		if (l3_clusters < numa_nodes)
		{
			l3_clusters = numa_nodes;
		}
		if (destructive_interference_bytes < cacheline_bytes)
		{
			destructive_interference_bytes = cacheline_bytes;
		}
		// Theorem 14: Non-temporal store bypass wins once write span exceeds half of last-level cache per socket.
		::std::size_t const effective_llc{l3_bytes != 0u ? l3_bytes : (l2_bytes * 4u)};
		non_temporal_threshold_bytes = effective_llc >= (4u * 1024u * 1024u)
										   ? (effective_llc / 2u)
										   : (2u * 1024u * 1024u);

		// Theorem 20: Bound per-worker slab to `L2 / (2 * smt_degree)` clamped to `[32 KiB, 512 KiB]`
		// so SMT-2/4/8 sibling threads never evict each other's L2 working set!
		::std::size_t const l2_budget{(l2_bytes != 0u ? l2_bytes : 524288u) / (2u * smt_degree)};
		::std::size_t slab_pow2{32768u};
		while (slab_pow2 < 524288u && (slab_pow2 * 2u) <= l2_budget)
		{
			slab_pow2 *= 2u;
		}
		optimal_slab_bytes = slab_pow2;

		// Single-core or single-thread environment MUST NEVER spin (prevents starving producer on 1 vCPU!).
		if (logical_cpus <= 1u || memory_model == isa_memory_model_kind::single_thread_seq)
		{
			adaptive_spin_iterations = 0u;
		}
		else
		{
			// Calibrate ~60-90 us spin window per ISA pause latency, scaled inversely by SMT contention degree:
			::std::uint_least32_t base_spins{4096u};
			switch (isa)
			{
			case cpu_isa_kind::x86_64:
			case cpu_isa_kind::x86_32:
				base_spins = 8192u; // `_mm_pause` ~65-140 cycles on Zen4 / Raptor Lake
				break;
			case cpu_isa_kind::aarch64:
			case cpu_isa_kind::arm32:
				base_spins = 3072u; // paired `isb + yield` (~25-35 cycles pipeline throttle without bus chatter)
				break;
			case cpu_isa_kind::ppc64:
			case cpu_isa_kind::s390x:
				base_spins = 2048u; // SMT-4/8 `or 27,27,27` priority yield
				break;
			case cpu_isa_kind::riscv64:
			case cpu_isa_kind::loongarch64:
				base_spins = 4096u; // `Zihintpause` / `dbar`
				break;
			default:
				base_spins = 2048u;
				break;
			}
			::std::uint_least32_t const scaled{
				static_cast<::std::uint_least32_t>(base_spins / static_cast<::std::uint_least32_t>(smt_degree))};
			adaptive_spin_iterations = scaled < 256u ? 256u : scaled;
		}
	}
};

/** @brief Canonical multi-ISA hardware profiles for cross-architecture simulation, testing, and tuning. */
namespace isa_topology_presets
{

[[nodiscard]] inline constexpr cache_numa_topology_info x86_64_hybrid_raptor_lake() noexcept
{
	cache_numa_topology_info t{};
	t.isa = cpu_isa_kind::x86_64;
	t.memory_model = isa_memory_model_kind::tso_strong;
	t.logical_cpus = 32u;
	t.physical_cores = 24u;
	t.smt_degree = 2u;
	t.l3_clusters = 1u;
	t.numa_nodes = 1u;
	t.os_page_bytes = 4096u;
	t.cacheline_bytes = 64u;
	t.destructive_interference_bytes = 128u;
	t.l1d_bytes = 49152u;
	t.l2_bytes = 2u * 1024u * 1024u;
	t.l3_bytes = 36u * 1024u * 1024u;
	t.has_asymmetric_cores = true;
	t.recompute_derived_thresholds();
	return t;
}

[[nodiscard]] inline constexpr cache_numa_topology_info x86_64_epyc_multi_ccd_numa() noexcept
{
	cache_numa_topology_info t{};
	t.isa = cpu_isa_kind::x86_64;
	t.memory_model = isa_memory_model_kind::tso_strong;
	t.logical_cpus = 128u;
	t.physical_cores = 64u;
	t.smt_degree = 2u;
	t.l3_clusters = 8u; // 8 CCDs x 32 MiB L3 across 4 NUMA nodes
	t.numa_nodes = 4u;
	t.os_page_bytes = 4096u;
	t.cacheline_bytes = 64u;
	t.destructive_interference_bytes = 128u;
	t.l1d_bytes = 32768u;
	t.l2_bytes = 1024u * 1024u;
	t.l3_bytes = 32u * 1024u * 1024u;
	t.recompute_derived_thresholds();
	return t;
}

[[nodiscard]] inline constexpr cache_numa_topology_info aarch64_apple_m4_128b_16k() noexcept
{
	cache_numa_topology_info t{};
	t.isa = cpu_isa_kind::aarch64;
	t.memory_model = isa_memory_model_kind::rcpc_lse_weak;
	t.logical_cpus = 16u;
	t.physical_cores = 16u; // 12P + 4E, no SMT
	t.smt_degree = 1u;
	t.l3_clusters = 2u; // P-cluster + E-cluster
	t.numa_nodes = 1u;
	t.os_page_bytes = 16384u; // 16 KiB pages
	t.cacheline_bytes = 128u; // 128B coherence line!
	t.destructive_interference_bytes = 128u;
	t.aarch64_dczva_bytes = 128u;
	t.l1d_bytes = 131072u;
	t.l2_bytes = 16u * 1024u * 1024u;
	t.l3_bytes = 32u * 1024u * 1024u; // SLC
	t.has_asymmetric_cores = true;
	t.recompute_derived_thresholds();
	return t;
}

[[nodiscard]] inline constexpr cache_numa_topology_info aarch64_neoverse_graviton_64k() noexcept
{
	cache_numa_topology_info t{};
	t.isa = cpu_isa_kind::aarch64;
	t.memory_model = isa_memory_model_kind::rcpc_lse_weak;
	t.logical_cpus = 96u;
	t.physical_cores = 96u;
	t.smt_degree = 1u;
	t.l3_clusters = 4u;
	t.numa_nodes = 2u;
	t.os_page_bytes = 65536u; // 64 KiB enterprise ARM64 pages
	t.cacheline_bytes = 64u;
	t.destructive_interference_bytes = 128u;
	t.aarch64_dczva_bytes = 64u;
	t.l1d_bytes = 65536u;
	t.l2_bytes = 2u * 1024u * 1024u;
	t.l3_bytes = 64u * 1024u * 1024u;
	t.hugepage_bytes = 2u * 1024u * 1024u;
	t.recompute_derived_thresholds();
	return t;
}

[[nodiscard]] inline constexpr cache_numa_topology_info riscv64_rvwmo_cluster() noexcept
{
	cache_numa_topology_info t{};
	t.isa = cpu_isa_kind::riscv64;
	t.memory_model = isa_memory_model_kind::rvwmo_weak;
	t.logical_cpus = 64u;
	t.physical_cores = 64u;
	t.smt_degree = 1u;
	t.l3_clusters = 8u; // 8 x 8-core clusters
	t.numa_nodes = 2u;
	t.os_page_bytes = 4096u;
	t.cacheline_bytes = 64u;
	t.destructive_interference_bytes = 64u;
	t.l1d_bytes = 32768u;
	t.l2_bytes = 524288u; // 512 KiB L2 per core/cluster -> clamps slab to 256 KiB!
	t.l3_bytes = 16u * 1024u * 1024u;
	t.recompute_derived_thresholds();
	return t;
}

[[nodiscard]] inline constexpr cache_numa_topology_info ppc64_power10_smt8() noexcept
{
	cache_numa_topology_info t{};
	t.isa = cpu_isa_kind::ppc64;
	t.memory_model = isa_memory_model_kind::rvwmo_weak;
	t.logical_cpus = 128u;
	t.physical_cores = 16u;
	t.smt_degree = 8u; // SMT-8 sharing 2 MiB L2 -> slab shrinks to 128 KiB to avoid L2 thrashing!
	t.l3_clusters = 4u;
	t.numa_nodes = 2u;
	t.os_page_bytes = 65536u;
	t.cacheline_bytes = 128u;
	t.destructive_interference_bytes = 128u;
	t.l1d_bytes = 49152u;
	t.l2_bytes = 2u * 1024u * 1024u;
	t.l3_bytes = 64u * 1024u * 1024u;
	t.recompute_derived_thresholds();
	return t;
}

[[nodiscard]] inline constexpr cache_numa_topology_info s390x_zarch_256b() noexcept
{
	cache_numa_topology_info t{};
	t.isa = cpu_isa_kind::s390x;
	t.memory_model = isa_memory_model_kind::tso_strong;
	t.logical_cpus = 64u;
	t.physical_cores = 32u;
	t.smt_degree = 2u;
	t.l3_clusters = 4u;
	t.numa_nodes = 2u;
	t.os_page_bytes = 4096u;
	t.cacheline_bytes = 256u; // 256-byte cacheline on IBM z/Architecture!
	t.destructive_interference_bytes = 256u;
	t.l1d_bytes = 131072u;
	t.l2_bytes = 4u * 1024u * 1024u;
	t.l3_bytes = 128u * 1024u * 1024u;
	t.recompute_derived_thresholds();
	return t;
}

[[nodiscard]] inline constexpr cache_numa_topology_info single_core_fallback() noexcept
{
	cache_numa_topology_info t{};
	t.logical_cpus = 1u;
	t.physical_cores = 1u;
	t.smt_degree = 1u;
	t.l3_clusters = 1u;
	t.numa_nodes = 1u;
	t.memory_model = isa_memory_model_kind::single_thread_seq;
	t.recompute_derived_thresholds();
	return t;
}

} // namespace isa_topology_presets

/** @brief Scheduling strategy inspired by Intel oneTBB partitioners and OpenMP `schedule(...)` clauses. */
enum class parallel_schedule_kind : unsigned char
{
	/** @brief OpenMP `schedule(static, grain)`: deterministic contiguous/aligned partition, minimal steal traffic. */
	static_balanced = 0,
	/** @brief Hierarchical CCX/NUMA Chase-Lev work-stealing: dynamic load balancing for hybrid P/E-cores & irregular tasks. */
	work_stealing = 1,
	/** @brief OpenMP `schedule(guided, grain)`: exponentially decaying chunk sizes `max(grain, rem / (2 * P))`. */
	guided = 2,
	/** @brief NUMA home-node & L3-cluster affinity partition: binds shard `k` to worker & memory on local NUMA node. */
	numa_affinity = 3
};

/** @brief Splittable half-open index range `[first, last)` with minimum grain size (TBB `blocked_range` analogue). */
template <::std::unsigned_integral Index = ::std::size_t>
struct blocked_range
{
	using value_type = Index;
	Index first{};
	Index last{};
	Index grain_size{1u};

	inline constexpr blocked_range() noexcept = default;
	inline constexpr blocked_range(Index f, Index l, Index g = 1u) noexcept
		: first(f), last(l), grain_size(g == 0u ? 1u : g)
	{
	}

	[[nodiscard]] inline constexpr Index begin() const noexcept
	{
		return first;
	}
	[[nodiscard]] inline constexpr Index end() const noexcept
	{
		return last;
	}
	[[nodiscard]] inline constexpr Index size() const noexcept
	{
		return last >= first ? (last - first) : Index{0u};
	}
	[[nodiscard]] inline constexpr Index grain() const noexcept
	{
		return grain_size;
	}
	[[nodiscard]] inline constexpr bool empty() const noexcept
	{
		return first >= last;
	}
	[[nodiscard]] inline constexpr bool is_divisible() const noexcept
	{
		return size() > grain_size;
	}

	/** @brief Splits `[first, last)` at midpoint; `this` keeps `[first, mid)` and returns `[mid, last)`. */
	[[nodiscard]] inline constexpr blocked_range split() noexcept
	{
		Index const mid{static_cast<Index>(first + (last - first) / 2u)};
		Index const old_last{last};
		last = mid;
		return {mid, old_last, grain_size};
	}
};

/** @brief Pointer-converged range body callback signature (`(ctx, chunk_begin, chunk_end, worker_slot)`). */
using parallel_range_leaf_fn = void (*)(void *, ::std::size_t, ::std::size_t, ::std::size_t) noexcept;

/** @brief Pointer-converged task/coroutine callback signature (`(ctx, worker_slot)`). */
using parallel_task_leaf_fn = void (*)(void *, ::std::size_t) noexcept;

namespace details
{
/** @brief Hosted hook submitting fire-and-forget cleanup tasks (e.g. `close_async_unmap`) onto `global_parallel_scheduler()`. */
inline bool submit_global_detached_task(parallel_task_leaf_fn fn, void *ctx) noexcept;
} // namespace details

/** @brief Concept: Provider exposing hardware ISA, cacheline, SMT, L3 cluster, & NUMA topology. */
template <typename T>
concept cache_topology_provider = requires(T const &t) {
	{ cache_numa_topology_define(t) } noexcept -> ::std::same_as<cache_numa_topology_info>;
};

/** @brief Concept: NUMA-aware memory allocator and VMA node binder. */
template <typename A>
concept numa_allocator_device =
	cache_topology_provider<A> &&
	requires(A &a, ::std::size_t node, ::std::size_t bytes, ::std::size_t align, void *ptr) {
		{ numa_node_count_define(a) } noexcept -> ::std::same_as<::std::size_t>;
		{ numa_current_node_define(a) } noexcept -> ::std::same_as<::std::size_t>;
		{ numa_allocate_define(a, node, bytes, align) } noexcept -> ::std::same_as<void *>;
		{ numa_deallocate_define(a, ptr, bytes, align) } noexcept;
		{ numa_bind_memory_define(a, ptr, bytes, node) } noexcept -> ::std::same_as<bool>;
	};

/** @brief Concept: Pointer-converging data-parallel scheduler (TBB/OpenMP-capable, with single-thread fallback). */
template <typename S>
concept parallel_range_scheduler = requires(
	S &s, S const &cs, ::std::size_t first, ::std::size_t last, ::std::size_t grain,
	parallel_schedule_kind kind, parallel_range_leaf_fn fn, void *ctx) {
	{ scheduler_concurrency_define(cs) } noexcept -> ::std::same_as<::std::size_t>;
	{ scheduler_worker_index_define(cs) } noexcept -> ::std::same_as<::std::size_t>;
	{ parallel_for_range_define(s, first, last, grain, kind, fn, ctx) } noexcept;
};

/** @brief Concept: Compile-time statically single-threaded fallback scheduler (`0` atomics, `0` threads, `0` slabs). */
template <typename S>
concept single_thread_fallback_scheduler =
	parallel_range_scheduler<S> &&
	requires(S const &cs) {
		{ scheduler_compile_time_single_thread_define(cs) } noexcept -> ::std::same_as<::std::true_type>;
	};

/** @brief Concept: Hierarchical CCX/L3-cluster and NUMA locality-aware scheduler (Theorem 19). */
template <typename S>
concept hierarchical_locality_scheduler =
	parallel_range_scheduler<S> &&
	cache_topology_provider<S> &&
	requires(S const &cs, ::std::size_t worker_slot) {
		{ scheduler_worker_l3_cluster_define(cs, worker_slot) } noexcept -> ::std::same_as<::std::size_t>;
		{ scheduler_worker_numa_node_define(cs, worker_slot) } noexcept -> ::std::same_as<::std::size_t>;
	};

/** @brief Concept: Work-stealing scheduler supporting zero-allocation coroutine/task resumption. */
template <typename S>
concept coroutine_task_scheduler =
	parallel_range_scheduler<S> &&
	requires(S &s, parallel_task_leaf_fn fn, void *ctx, ::std::size_t numa_node) {
		{ schedule_task_define(s, fn, ctx) } noexcept;
		{ schedule_task_on_node_define(s, numa_node, fn, ctx) } noexcept;
	};

/** @brief Concept: Scheduler supporting bulk/batch coroutine continuation submission with 1 wakeup (Theorem 21). */
template <typename S>
concept coroutine_batch_scheduler =
	coroutine_task_scheduler<S> &&
	requires(S &s, void *const *coro_addrs, ::std::size_t count) {
		{ schedule_coroutine_batch_define(s, coro_addrs, count) } noexcept;
	};

/** @brief Concept: Scheduler supporting tracked fire-and-forget background cleanup tasks (`close_async_unmap`). */
template <typename S>
concept detached_background_scheduler =
	coroutine_task_scheduler<S> &&
	requires(S &s, parallel_task_leaf_fn fn, void *ctx) {
		{ schedule_detached_task_define(s, fn, ctx) } noexcept -> ::std::same_as<bool>;
	};

/** @brief Concept: Elastic scheduler supporting potentially-blocking kernel I/O fallback tasks without pool deadlock. */
template <typename S>
concept blocking_io_task_scheduler =
	coroutine_task_scheduler<S> &&
	requires(S &s, parallel_task_leaf_fn fn, void *ctx) {
		{ schedule_blocking_io_task_define(s, fn, ctx) } noexcept -> ::std::same_as<bool>;
	};

/**
 * @brief Freestanding zero-overhead single-threaded fallback scheduler (`inline_serial_scheduler` / `single_thread_scheduler`).
 * @details Satisfies `single_thread_fallback_scheduler`, `hierarchical_locality_scheduler`, `coroutine_batch_scheduler`,
 *          `detached_background_scheduler`, and `blocking_io_task_scheduler` inline with zero atomics or heap allocations.
 */
struct inline_serial_scheduler
{
	cache_numa_topology_info topo{isa_topology_presets::single_core_fallback()};

	inline constexpr inline_serial_scheduler() noexcept = default;

	inline constexpr explicit inline_serial_scheduler(
		[[maybe_unused]] ::std::size_t requested_threads,
		cache_numa_topology_info const &custom_topo = isa_topology_presets::single_core_fallback()) noexcept
		: topo(custom_topo)
	{
		topo.logical_cpus = 1u;
		topo.physical_cores = 1u;
		topo.smt_degree = 1u;
		topo.adaptive_spin_iterations = 0u;
	}

	[[nodiscard]] inline constexpr cache_numa_topology_info const &topology() const noexcept
	{
		return topo;
	}
	[[nodiscard]] inline constexpr ::std::size_t concurrency() const noexcept
	{
		return 1u;
	}
	[[nodiscard]] inline constexpr ::std::size_t current_worker_slot() const noexcept
	{
		return 0u;
	}
};

using single_thread_scheduler = inline_serial_scheduler;

inline constexpr ::std::true_type scheduler_compile_time_single_thread_define(inline_serial_scheduler const &) noexcept
{
	return {};
}

inline constexpr cache_numa_topology_info cache_numa_topology_define(inline_serial_scheduler const &s) noexcept
{
	return s.topo;
}

inline constexpr ::std::size_t scheduler_concurrency_define(inline_serial_scheduler const &) noexcept
{
	return 1u;
}

inline constexpr ::std::size_t scheduler_worker_index_define(inline_serial_scheduler const &) noexcept
{
	return 0u;
}

inline constexpr ::std::size_t scheduler_worker_l3_cluster_define(inline_serial_scheduler const &, ::std::size_t) noexcept
{
	return 0u;
}

inline constexpr ::std::size_t scheduler_worker_numa_node_define(inline_serial_scheduler const &, ::std::size_t) noexcept
{
	return 0u;
}

inline void parallel_for_range_define(
	inline_serial_scheduler &, ::std::size_t first, ::std::size_t last,
	[[maybe_unused]] ::std::size_t grain, [[maybe_unused]] parallel_schedule_kind kind,
	parallel_range_leaf_fn fn, void *ctx) noexcept
{
	if (first < last)
	{
		fn(ctx, first, last, 0u);
	}
}

inline void schedule_task_define(inline_serial_scheduler &, parallel_task_leaf_fn fn, void *ctx) noexcept
{
	fn(ctx, 0u);
}

inline void schedule_task_on_node_define(
	inline_serial_scheduler &, [[maybe_unused]] ::std::size_t numa_node,
	parallel_task_leaf_fn fn, void *ctx) noexcept
{
	fn(ctx, 0u);
}

inline constexpr bool schedule_detached_task_define(
	inline_serial_scheduler &, [[maybe_unused]] parallel_task_leaf_fn fn, [[maybe_unused]] void *ctx) noexcept
{
	return false;
}

inline constexpr bool schedule_blocking_io_task_define(
	inline_serial_scheduler &, [[maybe_unused]] parallel_task_leaf_fn fn, [[maybe_unused]] void *ctx) noexcept
{
	return false;
}

namespace operations
{

template <cache_topology_provider T>
[[nodiscard]] inline constexpr cache_numa_topology_info cache_numa_topology(T const &t) noexcept
{
	return cache_numa_topology_define(t);
}

/** @brief Adaptive per-worker slab byte budget respecting SMT L2 sharing (`Theorem 20`). */
template <typename S>
[[nodiscard]] inline constexpr ::std::size_t scheduler_optimal_slab_bytes(S const &s) noexcept
{
	if constexpr (cache_topology_provider<S>)
	{
		::std::size_t const b{cache_numa_topology_define(s).optimal_slab_bytes};
		return b != 0u ? b : 262144u;
	}
	else
	{
		return 262144u;
	}
}

/** @brief Returns `true` at compile-time or runtime when `s` executes strictly on 1 thread (`Theorem 18`). */
template <parallel_range_scheduler S>
[[nodiscard]] inline constexpr bool scheduler_is_single_threaded(S const &s) noexcept
{
	if constexpr (single_thread_fallback_scheduler<S>)
	{
		return true;
	}
	else
	{
		return scheduler_concurrency_define(s) <= 1u;
	}
}

template <numa_allocator_device A>
[[nodiscard]] inline ::std::size_t numa_node_count(A &a) noexcept
{
	return numa_node_count_define(a);
}

template <numa_allocator_device A>
[[nodiscard]] inline ::std::size_t numa_current_node(A &a) noexcept
{
	return numa_current_node_define(a);
}

template <numa_allocator_device A>
[[nodiscard]] inline void *numa_allocate(
	A &a, ::std::size_t node, ::std::size_t bytes,
	::std::size_t align = hardware_destructive_interference_align) noexcept
{
	return numa_allocate_define(a, node, bytes, align);
}

template <numa_allocator_device A>
inline void numa_deallocate(
	A &a, void *ptr, ::std::size_t bytes,
	::std::size_t align = hardware_destructive_interference_align) noexcept
{
	numa_deallocate_define(a, ptr, bytes, align);
}

template <numa_allocator_device A>
inline bool numa_bind_memory(A &a, void *ptr, ::std::size_t bytes, ::std::size_t node) noexcept
{
	return numa_bind_memory_define(a, ptr, bytes, node);
}

template <parallel_range_scheduler S>
[[nodiscard]] inline constexpr ::std::size_t scheduler_concurrency(S const &s) noexcept
{
	return scheduler_concurrency_define(s);
}

template <parallel_range_scheduler S>
[[nodiscard]] inline constexpr ::std::size_t scheduler_worker_index(S const &s) noexcept
{
	return scheduler_worker_index_define(s);
}

/**
 * @brief Pointer-converging `parallel_for`: erases lambda `Body` into `(parallel_range_leaf_fn, void*)` at boundary!
 * @details Zero-overhead inline single-thread fallback when `scheduler_is_single_threaded(sched)` or `range.size() <= grain`.
 */
template <parallel_range_scheduler S, typename Body>
	requires(::std::invocable<Body &, ::std::size_t, ::std::size_t, ::std::size_t> ||
			 ::std::invocable<Body &, blocked_range<::std::size_t>> ||
			 ::std::invocable<Body &, ::std::size_t>)
inline constexpr void parallel_for(
	S &sched, blocked_range<::std::size_t> range, Body &&body,
	parallel_schedule_kind kind = parallel_schedule_kind::work_stealing) noexcept
{
	if (range.empty())
	{
		return;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		if constexpr (::std::invocable<Body &, ::std::size_t, ::std::size_t, ::std::size_t>)
		{
			body(range.first, range.last, 0u);
		}
		else if constexpr (::std::invocable<Body &, blocked_range<::std::size_t>>)
		{
			body(range);
		}
		else
		{
			for (::std::size_t i{range.first}; i != range.last; ++i)
			{
				body(i);
			}
		}
		return;
	}
	// Theorem 18 Single-Thread Fast Path: skip function-pointer type erasure altogether!
	if (scheduler_is_single_threaded(sched) || range.size() <= range.grain())
	{
		if constexpr (::std::invocable<Body &, ::std::size_t, ::std::size_t, ::std::size_t>)
		{
			body(range.first, range.last, scheduler_worker_index_define(sched));
		}
		else if constexpr (::std::invocable<Body &, blocked_range<::std::size_t>>)
		{
			body(range);
		}
		else
		{
			for (::std::size_t i{range.first}; i != range.last; ++i)
			{
				body(i);
			}
		}
		return;
	}
	auto *body_ptr{__builtin_addressof(body)};
	using body_ref_t = decltype(*body_ptr);
	parallel_range_leaf_fn const leaf{
		[](void *raw, ::std::size_t b, ::std::size_t e, ::std::size_t worker_idx) noexcept {
			auto &fn{*static_cast<::std::remove_reference_t<body_ref_t> *>(raw)};
			if constexpr (::std::invocable<body_ref_t, ::std::size_t, ::std::size_t, ::std::size_t>)
			{
				fn(b, e, worker_idx);
			}
			else if constexpr (::std::invocable<body_ref_t, blocked_range<::std::size_t>>)
			{
				fn(blocked_range<::std::size_t>{b, e, e - b});
			}
			else
			{
				for (::std::size_t i{b}; i != e; ++i)
				{
					fn(i);
				}
			}
		}};
	parallel_for_range_define(
		sched, range.first, range.last, range.grain_size, kind, leaf,
		const_cast<void *>(static_cast<void const *>(body_ptr)));
}

/** @brief Deterministic parallel reduction with ISA-exact cacheline padding (`hardware_destructive_interference_align`). */
template <parallel_range_scheduler S, typename Value, typename MapRangeFn, typename CombineFn>
[[nodiscard]] inline constexpr Value parallel_reduce(
	S &sched, blocked_range<::std::size_t> range, Value identity,
	MapRangeFn &&map_fn, CombineFn &&combine_fn,
	parallel_schedule_kind kind = parallel_schedule_kind::work_stealing) noexcept
{
	if (range.empty())
	{
		return identity;
	}
#if (__cplusplus >= 202302L) && defined(__cpp_if_consteval) && __cpp_if_consteval >= 202106L
	if consteval
#else
	if (::std::is_constant_evaluated())
#endif
	{
		return map_fn(range.begin(), range.end(), identity);
	}
	if (scheduler_is_single_threaded(sched) || range.size() <= range.grain())
	{
		return map_fn(range.begin(), range.end(), identity);
	}
	::std::size_t const workers{scheduler_concurrency_define(sched)};
	constexpr ::std::size_t max_slots{256u};
	::std::size_t const nslots{workers < max_slots ? workers : max_slots};
	struct alignas(hardware_destructive_interference_align) padded_acc
	{
		Value val;
		bool touched;
	};
	padded_acc partials[max_slots];
	for (::std::size_t i{}; i != nslots; ++i)
	{
		partials[i].val = identity;
		partials[i].touched = false;
	}
	parallel_for(
		sched, range,
		[&](::std::size_t b, ::std::size_t e, ::std::size_t wid) noexcept {
			::std::size_t const slot{wid % nslots};
			partials[slot].val = map_fn(b, e, partials[slot].val);
			partials[slot].touched = true;
		},
		kind);
	Value acc{identity};
	for (::std::size_t i{}; i != nslots; ++i)
	{
		if (partials[i].touched)
		{
			acc = combine_fn(acc, partials[i].val);
		}
	}
	return acc;
}

/** @brief C++23 `static operator()` zero-`this` CPO functor for `parallel_for`. */
struct parallel_for_fn
{
	template <parallel_range_scheduler S, typename Body>
	FAST_IO_STATIC_CALL_OPERATOR inline constexpr void operator()(
		S &sched, blocked_range<::std::size_t> range, Body &&body,
		parallel_schedule_kind kind = parallel_schedule_kind::work_stealing) FAST_IO_STATIC_CALL_CONST noexcept
	{
		parallel_for(sched, range, static_cast<Body &&>(body), kind);
	}
};
inline constexpr parallel_for_fn parallel_for_cpo{};

/** @brief C++23 `static operator()` zero-`this` CPO functor for `parallel_reduce`. */
struct parallel_reduce_fn
{
	template <parallel_range_scheduler S, typename Value, typename MapRangeFn, typename CombineFn>
	[[nodiscard]] FAST_IO_STATIC_CALL_OPERATOR inline constexpr Value operator()(
		S &sched, blocked_range<::std::size_t> range, Value identity,
		MapRangeFn &&map_fn, CombineFn &&combine_fn,
		parallel_schedule_kind kind = parallel_schedule_kind::work_stealing) FAST_IO_STATIC_CALL_CONST noexcept
	{
		return parallel_reduce(
			sched, range, static_cast<Value &&>(identity), static_cast<MapRangeFn &&>(map_fn),
			static_cast<CombineFn &&>(combine_fn), kind);
	}
};
inline constexpr parallel_reduce_fn parallel_reduce_cpo{};

template <coroutine_task_scheduler S>
inline void schedule_task(S &sched, parallel_task_leaf_fn fn, void *ctx) noexcept
{
	schedule_task_define(sched, fn, ctx);
}

template <coroutine_task_scheduler S>
inline void schedule_task_on_node(S &sched, ::std::size_t numa_node, parallel_task_leaf_fn fn, void *ctx) noexcept
{
	schedule_task_on_node_define(sched, numa_node, fn, ctx);
}

template <detached_background_scheduler S>
[[nodiscard]] inline bool schedule_detached_task(S &sched, parallel_task_leaf_fn fn, void *ctx) noexcept
{
	return schedule_detached_task_define(sched, fn, ctx);
}

template <blocking_io_task_scheduler S>
[[nodiscard]] inline bool schedule_blocking_io_task(S &sched, parallel_task_leaf_fn fn, void *ctx) noexcept
{
	return schedule_blocking_io_task_define(sched, fn, ctx);
}

} // namespace operations

inline namespace io
{
using ::fast_io::operations::cache_numa_topology;
using ::fast_io::operations::numa_allocate;
using ::fast_io::operations::numa_bind_memory;
using ::fast_io::operations::numa_current_node;
using ::fast_io::operations::numa_deallocate;
using ::fast_io::operations::numa_node_count;
using ::fast_io::operations::parallel_for;
using ::fast_io::operations::parallel_for_cpo;
using ::fast_io::operations::parallel_reduce;
using ::fast_io::operations::parallel_reduce_cpo;
using ::fast_io::operations::schedule_blocking_io_task;
using ::fast_io::operations::schedule_detached_task;
using ::fast_io::operations::schedule_task;
using ::fast_io::operations::schedule_task_on_node;
using ::fast_io::operations::scheduler_concurrency;
using ::fast_io::operations::scheduler_is_single_threaded;
using ::fast_io::operations::scheduler_optimal_slab_bytes;
using ::fast_io::operations::scheduler_worker_index;
} // namespace io

} // namespace fast_io
