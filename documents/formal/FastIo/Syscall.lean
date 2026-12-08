/-
  ============================================================================
  FastIo.Syscall: Scatter Syscall Coalescing, Scalar Run Accumulation,
  Non-Temporal Cache-Bypass Traffic Bound, & 9-Way S/P/R Transmit Byte Conservation
  ============================================================================
-/

namespace FastIo.Syscall

/-- Cost of staging `bytes` into an L1D stack buffer plus issuing 1 scalar `write` syscall. -/
def coalescedScalarWriteCost (cWrite cMemcpyPerByte bytes : Nat) : Nat :=
  cWrite + bytes * cMemcpyPerByte

/-- Cost of importing `k` `iovec`/`WSABUF` descriptors plus issuing 1 vectored `writev` syscall. -/
def vectoredWritevCost (cWritev cIovec k : Nat) : Nat :=
  cWritev + k * cIovec

/-- Single-descriptor scatter degeneracy (`k = 1`): bypassing `writev`/`pwritev` directly to
    scalar `write`/`pwrite` strictly beats `vectoredWritevCost` whenever `iovec` import costs `> 0`.
    Models: `include/fast_io_core_impl/concepts/platform_strategy.h` (`scatter_write_strategy_stream`), `include/fast_io_core_impl/operations/writeimpl/scatterbytes.h` (`scatter_write_some_bytes_cold_impl`) -/
theorem single_scatter_bypass_dominates_writev (cWrite cIovec : Nat) (hc : 0 < cIovec) :
    cWrite < vectoredWritevCost cWrite cIovec 1 := by
  unfold vectoredWritevCost
  omega

/-- Platform scatter coalescing optimality: whenever `bytes * cMemcpy + cWrite ≤ cWritev + k * cIovec`,
    stack-coalescing into one scalar `write` dominates or ties vectored `writev`.
    Models: `include/fast_io_core_impl/concepts/platform_strategy.h` (`scatter_write_strategy_policy`), `include/fast_io_core_impl/operations/writeimpl/scatterbytes.h` (`scatter_write_some_bytes_cold_impl`) -/
theorem scatter_coalesce_optimal (cWrite cMemcpy bytes cWritev cIovec k : Nat)
    (h_thresh : bytes * cMemcpy + cWrite ≤ cWritev + k * cIovec) :
    coalescedScalarWriteCost cWrite cMemcpy bytes ≤ vectoredWritevCost cWritev cIovec k := by
  unfold coalescedScalarWriteCost vectoredWritevCost
  omega

/-- Greedy scalar-only run coalescing (`scatter_io_capability::scalar_only`): when total size of
    `k ≥ 2` scatter segments fits inside stack run window `W` (`total ≤ W`), flushing executes in
    `1` syscall (`1 < k`), saving `k - 1` kernel transitions.
    Models: `include/fast_io_core_impl/concepts/platform_strategy.h` (`scatter_io_capability`), `include/fast_io_core_impl/operations/writeimpl/scatterbytes.h` (`scatter_write_some_bytes_cold_impl`) -/
theorem scalar_run_coalesce_single_syscall (segLens : List Nat) (W : Nat)
    (hk : 2 ≤ segLens.length)
    (hfit : segLens.foldl (· + ·) 0 ≤ W) :
    let coalescedSyscalls := if segLens.foldl (· + ·) 0 ≤ W then 1 else segLens.length
    coalescedSyscalls = 1 ∧ coalescedSyscalls < segLens.length := by
  intro coalescedSyscalls
  have h1 : coalescedSyscalls = 1 := by simp [coalescedSyscalls, hfit]
  omega

/-- DRAM bus traffic for Write-Back write-allocate (`WB + RFO`) vs Non-Temporal streaming stores. -/
def wbDramTraffic (bytes : Nat) : Nat := 2 * bytes
def ntDramTraffic (bytes : Nat) : Nat := bytes

/-- Non-temporal cache-bypass 2x DRAM traffic reduction: for any positive payload `bytes > 0`,
    non-temporal stores (`VMOVNTDQ` / `STNP`) incur strictly half the DRAM traffic of WB stores.
    Models: `include/fast_io_core_impl/operations/parallel/isa_kernels.h` (`isa_non_temporal_copy`), `include/fast_io_core_impl/operations/region/impl.h` (`non_temporal_copy_bytes_leaf`) -/
theorem non_temporal_halves_dram_traffic (bytes : Nat) (hb : 0 < bytes) :
    ntDramTraffic bytes < wbDramTraffic bytes ∧
    wbDramTraffic bytes = 2 * ntDramTraffic bytes := by
  unfold ntDramTraffic wbDramTraffic
  omega

/-- State of an `xytransmit` (`S/P/R → S/P/R`) transfer loop tracking transferred and remaining bytes. -/
structure TransmitState where
  inPos : Nat
  outPos : Nat
  transferred : Nat
  remaining : Nat

/-- Executes one bounded transfer step of `k ≤ st.remaining` bytes across any `S/P/R` pair. -/
def transmitStep (st : TransmitState) (k : Nat) : TransmitState :=
  let n := min k st.remaining
  { inPos := st.inPos + n
    outPos := st.outPos + n
    transferred := st.transferred + n
    remaining := st.remaining - n }

/-- 9-way `xytransmit` byte conservation: across an arbitrary sequence of chunk transfers
    `chunks : List Nat`, total transferred bytes plus remaining unconsumed bytes equals the initial
    `totalBytes`, and input/output offsets advance by the exact same transferred total.
    Models: `include/fast_io_core_impl/operations/transmitimpl/models.h` (`sptransmit`, `srtransmit`, `prtransmit`, `rrtransmit`) -/
theorem xytransmit_chunk_byte_conservation (chunks : List Nat) (in₀ out₀ totalBytes : Nat) :
    let init : TransmitState := { inPos := in₀, outPos := out₀, transferred := 0, remaining := totalBytes }
    let final := chunks.foldl transmitStep init
    final.transferred + final.remaining = totalBytes ∧
    final.inPos = in₀ + final.transferred ∧
    final.outPos = out₀ + final.transferred := by
  suffices h : ∀ (st : TransmitState),
      (st.transferred + st.remaining = totalBytes ∧
       st.inPos = in₀ + st.transferred ∧ st.outPos = out₀ + st.transferred) →
      let res := chunks.foldl transmitStep st
      res.transferred + res.remaining = totalBytes ∧
      res.inPos = in₀ + res.transferred ∧
      res.outPos = out₀ + res.transferred by
    exact h { inPos := in₀, outPos := out₀, transferred := 0, remaining := totalBytes } (by simp)
  intro st inv
  induction chunks generalizing st with
  | nil => exact inv
  | cons k rest ih =>
    apply ih
    unfold transmitStep
    dsimp
    omega

/-- Cross-domain grain-split byte conservation: splitting a transfer of `totalBytes` into
    `totalBytes / grainBytes` aligned grains of size `grainBytes > 0` plus tail `totalBytes % grainBytes`
    conserves exact total bytes transferred.
    Models: `include/fast_io_core_impl/operations/transmitimpl/models.h` (`pptransmit`, `rrtransmit`) -/
theorem transmit_grain_split_conservation
    (totalBytes grainBytes : Nat)
    (_hgrain : 0 < grainBytes) :
    grainBytes * (totalBytes / grainBytes) + totalBytes % grainBytes = totalBytes := by
  exact Nat.div_add_mod totalBytes grainBytes

end FastIo.Syscall
