# Unified Parallel I/O, Multi-ISA Acceleration, Pluggable Backends & SIMD Sorting Report

## 1. Public interfaces

| Namespace | Public interface |
| --- | --- |
| `fast_io::parallel` | `work_stealing_pool`, `global_scheduler()`, `blocked_range`, `task_group`, `mpsc_strand_mailbox` and `feeder` manage CPU work. Algorithms include `parallel_for`, `parallel_reduce`, `parallel_sort` and `parallel_pipeline`. Choose a backend with `set_default_backend` or `scoped_default_backend`. |
| `fast_io::async` | `task<T>` represents an operation that can suspend. Use `co_await` or `.get()` for its result, `wait_all` to join independent operations, and `basic_tick_wheel_scheduler` for $O(1)$ delayed/repeating timers. |
| `fast_io::operations` | Primitive Stream (`read_*`, `write_*`, `scatter_read_*`, `scatter_write_*`), Positioned (`pread_*`, `pwrite_*`, `scatter_pread_*`, `scatter_pwrite_*`, `pfill`, `ptranscode`), and Bounded Region (`rread_*`, `rwrite_*`, `scatter_rread_*`, `scatter_rwrite_*`, `rfill`, `rtranscode`, `subregion`, `commit`, `iregion`, `padded_iregion`, `oregion`, `ioregion`, `establish_file_region`) operations, plus `simd_vqsort` and `simd_timsort`. |
| `fast_io::io` | High-level Stream (`print`, `println`, `scan`), Positioned (`pprint`, `pprintln`, `pscan`), Region (`rprint`, `rprintln`, `rscan`), and unified 9-way `{S,P,R} -> {S,P,R}` transfer facades (`transmit*`, `sptransmit*`, `srtransmit*`, `pstransmit*`, `pptransmit*`, `prtransmit*`, `rstransmit*`, `rptransmit*`, `rrtransmit*`). |
| `fast_io::mnp` | `async(ep)` requests an awaitable operation. `parallel(pool, ep)` requests multi-threaded partitioning. `parallel_enter`, `parallel_on`, `parallel_records`, `parallel_scatter`, `parallel_relocated_scatter` and `parallel_pipeline` describe field-level parallel topology. |

### Choosing an execution mode

The four calls below write into disjoint parts of a bounded `ioregion_view`. The pool belongs to the caller. An asynchronous call borrows the byte buffer through completion. [Complete example](../examples/0045.parallel/positioned_io.cc)

```cpp
namespace ops = fast_io::operations;
namespace mnp = fast_io::mnp;

ops::rwrite_all(out, 0, data, size);
ops::rwrite_all(mnp::async(out), size, data, size).get();
ops::rwrite_all(mnp::parallel(pool, out), 2 * size, data, size);
ops::rwrite_all(mnp::async(mnp::parallel(pool, out)), 3 * size, data, size).get();
```

For a CPU reduction, pass the pool and a `parallel::blocked_range` directly to `parallel::parallel_reduce`. The call returns the combined value once its workers finish. An I/O coroutine can use `co_await fast_io::operations::pread_all(mnp::async(file), offset, buffer, size)` to await a positioned read, or `fast_io::operations::rread_all(mnp::async(reg), offset, buffer, size)` on a strictly bounded region. A caller with independent reads can pass them to `async::wait_all`. [Thread-pool reduction](../examples/0045.parallel/reduce.cc) · [Batched file reads](../examples/0044.async/positioned_file.cc) · [Stream / Positioned / Region models](../examples/0044.async/stream_positioned_region_models.cc)

A coroutine that needs the numeric result can await `async::invoke([&pool] { return sum_on_workers(pool, 100000); })`. The task owns the callable and delivers its return value or exception to the caller. The issuer may run a callable inline. The captured pool controls how the reduction partitions the range. [Awaiting a CPU algorithm before writing its result](../examples/0044.async/sort_and_write.cc)

Single-thread SIMD sorting is available as `fast_io::operations::simd_vqsort` and `fast_io::operations::simd_timsort`. The parallel sorting algorithms can use these routines inside a worker.

### Migrating existing calls

| Previous spelling | Current spelling |
| --- | --- |
| `fast_io::blocked_range<I>`, `fast_io::global_parallel_scheduler()` | `fast_io::parallel::blocked_range<I>`, `fast_io::parallel::global_scheduler()` |
| `co_await async::parallel_compute(fn)` | `co_await async::invoke(fn)` |
| Positioned file read/write at explicit offset | `fast_io::operations::pread_all(mnp::async(file), off, p, n)` / `pwrite_all(...)` |
| Bounded `[0, size)` memory or established file region | `fast_io::operations::rread_all(reg, off, p, n)` / `rwrite_all(...)` / `io::rprint(...)` / `io::rscan(...)` |
| `io::handshake(mnp::async(session))` | `io::handshake(mnp::async(session))` |
| `using namespace fast_io::iomnp` | Qualify primitives with `fast_io::operations`, facades with `fast_io::io`, and manipulators with `fast_io::mnp`. |

### 1.1 Formal C++20 Concepts & ADL CPOs (Replacing Ad-Hoc Hooks)

- **`simd_memory_accelerator<Tag>` (`isa_kernels.h`)**:
  - `isa_non_temporal_copy_define(tag, dst, src, bytes)`
  - `isa_non_temporal_fill_define(tag, dst, byte_val, bytes)`
  - `isa_tile_stream_store_define(tag, dst, aligned_tile, bytes)`
  - `isa_non_temporal_fence_define(tag)`
- **`simd_sort_accelerator<Tag>` & `simd_sortable_value<T>` (`simd_sort.h`)**:
  - `isa_simd_vqsort_u64_define` / `isa_simd_vqsort_u32_define` (Intel `x86-simd-sort`-inspired in-register bitonic networks + hardware `vpcompressq`/`svcompact`/`vcompress` or single-permute bi-directional two-sided slack partition).
  - `isa_simd_timsort_u64_define` / `isa_simd_timsort_u32_define` / `isa_simd_merge_lo_u64_define` (Newly invented SIMD-TimSort: vectorized monotonic/strictly-descending run boundary detector + hybrid binary/SIMD-bitonic `minrun` booster + Chhugani in-register bitonic merge + SIMD exponential vector galloping + formally verified 4-run de Gouw invariant).
  - Order-preserving unsigned bijection converges all 14 scalar types (`int8..64`, `uint8..64`, `float`, `double`, `char*`) and both `std::less` / `std::greater` onto two outlined (`NOINLINE`) `u32`/`u64` kernels, keeping `.text` compact.
- **`exact_two_pass_transcoder<Engine>` (`utf_wire.h`, `parallel/impl.h`)**:
  - `transcode_count_output_bytes_define` + `transcode_validated_emit_bytes_define` enable zero-scratch 2-pass parallel UTF-8 ↔ UTF-16LE/BE transcoding regardless of header inclusion order.
- **`parallel::transcode_absorbable_sink<S, Engine, Out>` (`blake3.h`, `digest_format.h`)**:
  - `parallel_absorb_region_transcode_define` fuses `region_block_transcoder` decryption (`aes_ctr`, `base64_decode`) directly into 16 KiB L1D-resident BLAKE3 Merkle subtrees with zero intermediate DRAM buffers.
- **`parallel::backend<B>` & Type-Erased `parallel::executor_ref` (`concepts/parallel_io.h`, `external_backends.h`)**:
  - Collapses `Kernels × Schedulers` template instantiations into a single 16-byte `(ctx, vtable)` `parallel::executor_ref` instantiation per `(Src, Dst)`.
  - Supports mid-call stream-order switching (`io::print(out, mnp::parallel_enter(parallel::fast_io_parallel), a, b, mnp::parallel_enter(parallel::tbb_parallel), c, d)`), single-item routing (`mnp::parallel_on(backend, item)`), and global default switching (`mnp::parallel_global_enter(backend)`, `parallel::set_default_backend(backend)`, `parallel::scoped_default_backend`).
  - Auto-discovered via `#__has_include` (`<omp.h>` under `_OPENMP`, `<oneapi/tbb/parallel_for.h>` / `<tbb/parallel_for.h>`) with templated CPOs so unused backends incur **zero** `.text` codegen and **zero** `-ltbb` link dependencies.

### 1.2 Cross-Platform OS Hybrid Topology (`P-core` / `E-core`) & Futex Backends

- **Windows NT (`nt_scheduler_backend` priority)**: `nt_query_system_information(SystemLogicalProcessorInformationEx = 107)` (`RelationProcessorCore`, `EfficiencyClass` P/E asymmetry, `RelationNumaNode`, `RelationCache`) + `RtlGetCurrentProcessorNumberEx` + `RtlWaitOnAddress` / `RtlWakeAddressAll` + `RtlCreateUserThread` + `NtAllocateVirtualMemory`.
- **Windows Win32 (`win32_scheduler_backend`)**: `GetLogicalProcessorInformationEx` + `GetCurrentProcessorNumberEx` + `WaitOnAddress` + `VirtualAlloc`.
- **Linux (`posix_scheduler_backend`)**: `/sys/devices/cpu_core/cpus` & `cpu_atom/cpus` + ARM64 `cpu_capacity` + Zen4/Zen4c `cpuinfo_max_freq` + `p_core_mask` + x86 CPUID/XGETBV (`AVX2`/`AVX-512`) + `/proc/self/auxv` (`AT_HWCAP`/`AT_HWCAP2` for `NEON`/`SVE`/`SVE2`/`SME`/`SME2`) + `FUTEX_WAIT_BITSET_PRIVATE`.
- **macOS / Darwin**: `hw.nperflevels`, `hw.perflevel0.logicalcpu` (P-core), `hw.perflevel1.logicalcpu` (E-core), `hw.optional.arm.FEAT_SME` / `FEAT_SME2` + Darwin kernel `__ulock_wait` / `__ulock_wake`.
- **FreeBSD / OpenBSD / NetBSD / DragonFlyBSD / WASI**: `kern.smp.*`, `vm.ndomains`, per-CPU `dev.cpu.%u.freq_levels` P/E asymmetry + `_umtx_op(UMTX_OP_WAIT_UINT_PRIVATE)`; OpenBSD `HW_NCPUONLINE` + `<sys/futex.h>` `futex(FUTEX_WAIT)`.

---

## 2. Benchmark, Binary Size, Emulator (Intel SDE & QEMU AArch64) & VTune Results

**Host Hardware**: Intel Core i9-14900HX (Raptor Lake Hybrid: 8 P-cores × 2 SMT + 16 E-cores = 24 physical / 32 logical CPUs (`p_core_threads=16`, `e_core_threads=16`, `p_core_mask=0xffff`), 2 MiB L2, 36 MiB L3), Linux 6.17, Clang 23 / GCC 16 (`-std=c++23 -O3 -march=native`).

### 2.1 Compile Speed, Compiler Memory, & Binary Footprint (`M1`–`M13` Full Suite)

| Metric | Value | Optimization Driver |
|---|---:|---|
| Full 13-Benchmark Suite Compile Time (`-O3 -fopenmp`) | **`15.26 s`** | `parallel::executor_ref` template convergence + `FAST_IO_PARALLEL_NOINLINE` + `else`-pruned stacked `basic_otranscoder` instantiation |
| Peak Compiler RSS | **`626.6 MB`** | Eliminated exponential `Kernels × Schedulers` and dead nested-transcoder AST blowup |
| `sizeof(parallel::work_stealing_pool)` | **`9,728 B`** (was `139,776 B`) | **14.4x smaller** via lazy heap allocation of `range_shards_arena` |
| Total Binary `.bss` Size | **`11,081 B` (`10.8 KiB`)** | Zero static multi-hundred-KiB global arenas |

### 2.2 Full Orthogonal Composition + SIMD Sort + Pluggable Backend Matrix (`M1`–`M13`)

| Benchmark | `(0,0)` Sync-Serial | `(0,1)` Sync-Parallel | `(1,1)` Async-Parallel | Speedup |
|---|---:|---:|---:|---:|
| `M1` 2-Layer `base64+aes_ctr` (48 MiB) | `21.621 ms` (`2.17 GiB/s`) | **`2.709 ms` (`17.31 GiB/s`)** | **`2.449 ms` (`19.14 GiB/s`)** | **8.83x** |
| `M2` 3-Layer `u8→u16+b64+aes` (32 MiB) | `43.145 ms` (`0.72 GiB/s`) | **`3.823 ms` (`8.17 GiB/s`)** | **`4.082 ms` (`7.66 GiB/s`)** | **11.29x** |
| `M3` 3-Layer `itranscoder` Decode (74 MiB wire) | `37.694 ms` (`1.97 GiB/s`) | **`3.630 ms` (`20.41 GiB/s`)** | **`3.636 ms` (`20.37 GiB/s`)** | **10.39x** |
| `M4` `itrans[aes+b64dec] → otrans[b64enc+aes]` | `17.831 ms` (`3.51 GiB/s`) | **`4.535 ms` (`13.78 GiB/s`)** | **`3.790 ms` (`16.49 GiB/s`)** | **4.70x** |
| `M5` L1D-Fused `itrans[aes] → blake3_context` | `39.833 ms` (`1.57 GiB/s`) | **`8.659 ms` (`7.22 GiB/s`)** | **`8.839 ms` (`7.07 GiB/s`)** | **4.60x** |
| `M6` Stacked `to_crlf(cond_utf8_gbk)` (32 MiB) | `56.213 ms` (`0.56 GiB/s`) | **`15.431 ms` (`2.03 GiB/s`)** | **`17.306 ms` (`1.81 GiB/s`)** | **3.64x** |
| `M7` `mnp::pack` × `left/right/middle` × `cond` (2M) | `33.839 ms` (`1.49 GiB/s`) | **`4.919 ms` (`10.22 GiB/s`)** | **`4.898 ms` (`10.27 GiB/s`)** | **6.91x** |
| `M8` `pack(hdr + 48M bytes + 32M blake3_xof)` | `27.750 ms` (`2.82 GiB/s`) | **`3.482 ms` (`22.44 GiB/s`)** | **`3.537 ms` (`22.08 GiB/s`)** | **7.97x** |
| `M9` `scan_pack + scan_cond + lines_ordered` (2M) | `15.731 ms` (`2.32 GiB/s`) | **`2.257 ms` (`16.15 GiB/s`)** | **`2.256 ms` (`16.15 GiB/s`)** | **6.97x** |
| `M10` `rfill + rrtransmit_all` Streaming (128 MiB) | `5.898 ms` (`21.19 GiB/s`) | **`4.319 ms` (`28.94 GiB/s`)** | **`4.631 ms` (`26.99 GiB/s`)** | **1.37x** |
| `M11` 10M `uint64_t` Random Sort (80 MiB) | `567.31 ms` (`std::sort`) / **`187.95 ms` (`simd_vqsort` 1T, `3.02x`)** | **`21.75–24.15 ms` (`parallel_sort` Radix+vQSort)** | — | **23.5x – 33.3x** (up from `6.26x`) |
| `M12` 10M `uint64_t` 64-Runs / 99.5% Sorted / Reversed | `309.40 / 303.35 / 87.01 ms` (`std::sort`) / **`135.28 / 132.60 / 13.43 ms` (`simd_timsort` 1T)** | **`35.14 / 37.65 / 3.36 ms` (`parallel_sort` Auto-TimSort)** | — | **8.81x / 8.06x / 46.67x** |
| `M13` Pluggable Backend Switch (`48 MiB`) | — | `fast_io`: `9.481 ms` vs `OpenMP`: `9.417 ms` | — | **1.00x parity (zero vtable overhead)** |

### 2.3 Intel SDE 10.8.0 (`sde64 -spr -mix`) & QEMU AArch64 (`-cpu max`) Verification

- **Intel SDE Sapphire Rapids (`-spr`) AVX-512 Verification (`262,144 × uint64_t`)**:
  - Verified bit-exact across `uint64_t`, `uint32_t`, `double`, reversed, and mostly-sorted edge sizes (`0..65537`).
  - Dynamic instruction reduction on Random `uint64_t`: Scalar `44,946,161` → **AVX-512 `vqsort` `19,000,878` (`2.37x` fewer dynamic instructions**, retiring `3,574,288` `VPCOMPRESSQ` + `5,441,256` `VPMINUQ`/`VPMAXUQ` + `3,539,040` `VPCMPUQ` with zero branch mispredictions in `1..64`-lane ZMM leaves).
  - AVX-512 `simd_timsort` verified bit-exact with `876,048` `VPMINUQ`/`VPMAXUQ` + `124,460` `VPCMPUQ` ZMM vector merge/gallop operations.
- **QEMU AArch64 (`qemu-aarch64 -cpu max`) Live Execution**:
  - Freestanding static ARM64 ELF64 binaries compiled and executed live for **`NEON` (`-march=armv8-a`)**, **`SVE` (`-march=armv8.2-a+sve`)**, **`SVE2` (`-march=armv9-a+sve2`)**, and **`SME2` (`-march=armv9-a+sve2+sme2`)** — all 4 passed bit-exact `simd_vqsort` and `simd_timsort` verification (`QEMU_AARCH64_SIMD_SORT_OK`).
- **13-Target Cross-ISA Compiler Cleanliness (`-Wall -Wextra -Werror`)**:
  - Verified clean across `x86_64` (`AVX-512`, `AVX2`, `SSE2`), `aarch64` (`NEON`, `SVE`, `SVE2`, `SME2`), `arm-none-eabi`, `riscv64` (`RV64GCV`), `loongarch64` (`LASX`), `powerpc64le` (`POWER10 VSX`), `s390x` (`z15 VX`), and `wasm32` (`SIMD128`).

### 2.4 Intel VTune 2026.4 HW Hotspots & Hybrid `perf stat` (`--mode=parallel`)

- **Effective Physical Core Utilization**: **`37.1%` (`8.914 / 24`)**, **Spin Time**: **`0 s`**, **Paused Time**: **`0 s`**, **Overall CPI**: **`0.576`**.
- **Kernel-Level Hardware CPI**:
  - `utf8_gbk_engine` (`M6`): **`CPI = 0.136`** (`80.1%` pipeline slot efficiency)
  - `utf_wire` 2-pass direct (`M3`): **`CPI = 0.176`** (`79.2%` pipeline slot efficiency)
  - `ymm_partition_lt_u64` (`simd_vqsort`): **`CPI = 0.344`** (`2.91 IPC`)
  - `blake3_avx2_eight_words`: **`CPI = 0.405`** (`2.47 IPC`)
  - `ymm_leaf_sort_u64` (`simd_vqsort`): **`CPI = 0.672`** (`1.49 IPC`)
  - `ymm_timsort_merge_lo_u64` (`simd_timsort`): **`CPI = 0.740`** (`1.35 IPC`)
- **Hybrid PMU (`perf stat -d`)**: `12.599` CPUs utilized across `2.388 s`, `cpu_core` branch miss rate **`0.90%`**, `cpu_atom` branch miss rate **`0.72%`**, `tma_bad_speculation = 2.9%`, `cpu_core` L1D miss rate **`1.39%`**.

---

## 3. Formal Verification (`documents/formal/FastIoProofs.lean`)

Verified with Lean 4.36.0 (`0` errors, `0` warnings, `0 sorry`) across **34 machine-checked theorems**, including:
- **Theorem 31 (`simd_two_sided_slack_partition_invariant`)**: Non-overlap and exact `2 * B` slack conservation of bi-directional SIMD `vqsort` partitioning.
- **Theorem 32 (`simd_bitonic_merge_step_soundness`)**: Upper-bound soundness of Chhugani in-register SIMD bitonic merging (`v_lo ≤ min(A[pa+W], B[pb])`).
- **Theorem 33 (`corank_shard_length_conservation`)**: Exact output length conservation `(ia₁ - ia₀) + (ib₁ - ib₀) = d₁ - d₀` across parallel Co-Rank merge shards.
- **Theorem 34 (`hybrid_pe_core_bounds`)**: Physical-to-logical core bounds `2 ≤ phys ≤ pThreads + eThreads` on asymmetric P-core / E-core architectures.
