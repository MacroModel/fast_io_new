/-
  ============================================================================
  FastIo.Parallel: Work-Stealing Pool Safety, PMD/Cacheline Disjointness,
  Two-Pass Prefix-Sum Exactness, Single-Thread Fallback, 3-Tier NUMA Stealing,
  Monotone Delimiter-Snap, Packed Bounds, SIMD Sort, & Hybrid P/E Core Bounds
  ============================================================================
-/

namespace FastIo.Parallel

/-- Dekker / SeqCst spin-aware futex wakeup safety (`parallel::basic_work_stealing_pool`):
    if the producer publishes work (`tPubWrite < tPubReadParks`) and the worker increments
    `parked_workers` before re-checking work (`tWkrIncParks < tWkrCheckWork`), then whenever the
    producer observes zero parked workers (`tPubReadParks ≤ tWkrIncParks`), the worker necessarily
    observes the published work (`tPubWrite < tWkrCheckWork`) and never misses a wakeup.
    Models: `include/fast_io_core_impl/concepts/parallel_io.h`, `include/fast_io_hosted/threads/scheduler/work_stealing_pool.h` (`basic_work_stealing_pool`) -/
theorem dekker_spin_futex_no_lost_wakeup
    (tPubWrite tPubReadParks tWkrIncParks tWkrCheckWork : Nat)
    (h_prod_order : tPubWrite < tPubReadParks)
    (h_wkr_order : tWkrIncParks < tWkrCheckWork)
    (h_prod_saw_zero_parked : tPubReadParks ≤ tWkrIncParks) :
    tPubWrite < tWkrCheckWork := by
  omega

/-- 2 MiB PMD / THP page-table lock disjointness: distinct 2 MiB-aligned shard indices
    `s₁ ≠ s₂` map to strictly distinct PMD page-table entries `(s * 2^21 + off) / 2^21 = s`,
    eliminating kernel `pmd_lock` / `pte_lock` contention during parallel `MAP_SHARED` faults.
    Models: `include/fast_io_core_impl/operations/parallel/impl.h`, `include/fast_io_hosted/threads/scheduler/topology_numa.h` -/
theorem pmd_aligned_shards_disjoint_ptlocks
    (s₁ s₂ off₁ off₂ : Nat)
    (hs : s₁ ≠ s₂)
    (ho1 : off₁ < 2097152)
    (ho2 : off₂ < 2097152) :
    (s₁ * 2097152 + off₁) / 2097152 ≠ (s₂ * 2097152 + off₂) / 2097152 := by
  have hpmd : 0 < 2097152 := by decide
  have h1 : (s₁ * 2097152 + off₁) / 2097152 = s₁ := by
    rw [Nat.mul_comm, Nat.mul_add_div hpmd, Nat.div_eq_of_lt ho1, Nat.add_zero]
  have h2 : (s₂ * 2097152 + off₂) / 2097152 = s₂ := by
    rw [Nat.mul_comm, Nat.mul_add_div hpmd, Nat.div_eq_of_lt ho2, Nat.add_zero]
  rw [h1, h2]
  exact hs

/-- Exclusive prefix sum of tile lengths starting at accumulator `acc`. -/
def exclusivePrefixAux : List Nat → Nat → List (Nat × Nat)
  | [], _ => []
  | len :: rest, acc => (acc, len) :: exclusivePrefixAux rest (acc + len)

/-- Exclusive prefix sum `[O₀, L₀), [O₁, L₁), ...` starting at `0`. -/
def exclusivePrefix (lengths : List Nat) : List (Nat × Nat) :=
  exclusivePrefixAux lengths 0

private theorem exclusivePrefixAux_length (lengths : List Nat) (acc : Nat) :
    (exclusivePrefixAux lengths acc).length = lengths.length := by
  induction lengths generalizing acc with
  | nil => rfl
  | cons _ rest ih => simp [exclusivePrefixAux, ih]

private theorem exclusivePrefixAux_get (lengths : List Nat) (acc i : Nat)
    (hi : i < lengths.length) :
    ∃ h : i < (exclusivePrefixAux lengths acc).length,
      ((exclusivePrefixAux lengths acc)[i]'h).1 = acc + ((lengths.take i).foldl (· + ·) 0) ∧
      ((exclusivePrefixAux lengths acc)[i]'h).2 = lengths[i]'hi := by
  induction lengths generalizing acc i with
  | nil => contradiction
  | cons len rest ih =>
    cases i with
    | zero =>
      refine ⟨by simp [exclusivePrefixAux], ?_, ?_⟩ <;> simp [exclusivePrefixAux]
    | succ k =>
      have hk : k < rest.length := by simpa using hi
      obtain ⟨h_len, h1, h2⟩ := ih (acc + len) k hk
      have hlen' : k + 1 < (exclusivePrefixAux (len :: rest) acc).length := by
        simp [exclusivePrefixAux, h_len]
      refine ⟨hlen', ?_, ?_⟩
      · simp only [exclusivePrefixAux, List.getElem_cons_succ, List.take_succ_cons, List.foldl_cons]
        rw [h1]
        clear h1 h2 hlen' h_len hk ih
        suffices hsum : ∀ (xs : List Nat) (a b : Nat),
            xs.foldl (· + ·) (a + b) = a + xs.foldl (· + ·) b by
          have h0 : 0 + len = len := Nat.zero_add len
          rw [h0]
          have h1 := hsum (List.take k rest) len 0
          rw [Nat.add_zero] at h1
          omega
        intro xs a b
        induction xs generalizing a b with
        | nil => simp
        | cons x t iht =>
          simp only [List.foldl_cons]
          have := iht a (b + x)
          rw [Nat.add_assoc a b x]
          exact this
      · simp [exclusivePrefixAux, h2]

/-- Two-pass parallel prefix-sum adjacency: adjacent output intervals `(O_k, L_k)` and
    `(O_{k+1}, L_{k+1})` abut with `O_k + L_k = O_{k+1}` without gaps or overlaps.
    Models: `include/fast_io_core_impl/operations/parallel/impl.h` (`parallel_prefix_sum`) -/
theorem prefix_sum_adjacent_abut (l₁ l₂ : Nat) (rest : List Nat) (base : Nat) :
    ∃ tail, exclusivePrefixAux (l₁ :: l₂ :: rest) base =
      (base, l₁) :: (base + l₁, l₂) :: tail := by
  refine ⟨exclusivePrefixAux rest (base + l₁ + l₂), rfl⟩

/-- Two-pass parallel prefix-sum index exactness: for every tile `i < lengths.length`, its assigned
    output offset `(exclusivePrefix lengths)[i].1` equals the exact sum of preceding tile lengths
    `lengths.take i`, and its length `(exclusivePrefix lengths)[i].2` equals `lengths[i]`.
    Models: `include/fast_io_core_impl/operations/parallel/impl.h` (`parallel_prefix_sum`) -/
theorem prefix_sum_index_exact (lengths : List Nat) (i : Nat) (hi : i < lengths.length) :
    ∃ h : i < (exclusivePrefix lengths).length,
      ((exclusivePrefix lengths)[i]'h).1 = (lengths.take i).foldl (· + ·) 0 ∧
      ((exclusivePrefix lengths)[i]'h).2 = lengths[i]'hi := by
  obtain ⟨h, h1, h2⟩ := exclusivePrefixAux_get lengths 0 i hi
  simp only [Nat.zero_add] at h1
  exact ⟨h, h1, h2⟩

/-- Two-pass parallel prefix-sum total conservation: summing all assigned output lengths in
    `exclusivePrefix lengths` recovers the exact sequential sum of `lengths`.
    Models: `include/fast_io_core_impl/operations/parallel/impl.h` (`parallel_prefix_sum`) -/
theorem prefix_sum_total_exact (lengths : List Nat) :
    ((exclusivePrefix lengths).map Prod.snd).foldl (· + ·) 0 = lengths.foldl (· + ·) 0 := by
  suffices h : ∀ (acc s : Nat),
      ((exclusivePrefixAux lengths acc).map Prod.snd).foldl (· + ·) s = lengths.foldl (· + ·) s by
    exact h 0 0
  intro acc s
  induction lengths generalizing acc s with
  | nil => rfl
  | cons len rest ih =>
    simp [exclusivePrefixAux, ih]

/-- Active window bytes consumed across `k` slabs of capacity `slabBytes` from `rem` bytes. -/
def windowBytesSum (rem slabBytes : Nat) : Nat → Nat
  | 0 => 0
  | k + 1 =>
    let used := windowBytesSum rem slabBytes k
    used + min (rem - used) slabBytes

/-- Bounded-window ordered slab memory bound: committing at most `winTiles` slabs of capacity
    `slabBytes` from remaining stream length `rem` bounds active scratch allocation to both
    `≤ winTiles * slabBytes` and `≤ rem` regardless of total stream size.
    Models: `include/fast_io_core_impl/operations/parallel/impl.h` (`scheduler_optimal_slab_bytes`) -/
theorem ordered_window_memory_bounded (winTiles slabBytes rem : Nat) :
    windowBytesSum rem slabBytes winTiles ≤ winTiles * slabBytes ∧
    windowBytesSum rem slabBytes winTiles ≤ rem := by
  induction winTiles with
  | zero => simp [windowBytesSum]
  | succ k ih =>
    simp only [windowBytesSum]
    have h1 := ih.1
    have h2 := ih.2
    have hmul : (k + 1) * slabBytes = k * slabBytes + slabBytes := Nat.succ_mul k slabBytes
    omega

/-- Single-pass inline serial prefix scan executed when `scheduler_is_single_threaded(sched)` holds. -/
def singlePassPrefix (lengths : List Nat) (acc : Nat := 0) : List (Nat × Nat) :=
  match lengths with
  | [] => []
  | len :: rest => (acc, len) :: singlePassPrefix rest (acc + len)

/-- Single-thread fallback exact equivalence: the 1-pass inline serial scan yields the identical
    `(offset, length)` schedule as the 2-pass parallel prefix-sum algorithm for every input list.
    Models: `include/fast_io_core_impl/operations/parallel/impl.h` (`scheduler_is_single_threaded`, `parallel_prefix_sum`) -/
theorem single_thread_fallback_exact_equiv (lengths : List Nat) (acc : Nat) :
    singlePassPrefix lengths acc = exclusivePrefixAux lengths acc := by
  induction lengths generalizing acc with
  | nil => rfl
  | cons len rest ih => simp [singlePassPrefix, exclusivePrefixAux, ih]

/-- Single-thread fallback strict work reduction: for non-empty `n > 0` with per-item scan cost
    `cScan > 0`, 1-pass execution `n * cWork` is strictly cheaper than 2-pass parallel execution.
    Models: `include/fast_io_core_impl/concepts/parallel_io.h`, `include/fast_io_core_impl/operations/parallel/impl.h` (`scheduler_is_single_threaded`) -/
theorem single_thread_fallback_strict_work_reduction
    (n cWork cScan cSlab : Nat)
    (hn : 0 < n) (hscan : 0 < cScan) :
    n * cWork < n * cWork + n * cScan + cSlab := by
  have hpos : 0 < n * cScan := Nat.mul_pos hn hscan
  omega

/-- 3-tier hierarchical CCX/NUMA stealing interconnect optimality: given ordered latencies
    `cCCX < cNUMA < cRemote`, shifting steals from remote/NUMA tiers into CCX strictly reduces
    total interconnect latency compared with flat uniform stealing.
    Models: `include/fast_io_core_impl/concepts/parallel_io.h`, `include/fast_io_hosted/threads/scheduler/work_stealing_pool.h` (`basic_work_stealing_pool`) -/
theorem three_tier_locality_steal_strictly_dominates
    (cCCX cNUMA cRemote a₁ a₂ a₃ b₁ b₂ b₃ : Nat)
    (h_lat1 : cCCX < cNUMA)
    (h_lat2 : cNUMA < cRemote)
    (h_sum : a₁ + a₂ + a₃ = b₁ + b₂ + b₃)
    (h_ccx : b₁ ≤ a₁)
    (h_rem : a₃ ≤ b₃)
    (h_strict : b₁ < a₁ ∨ a₃ < b₃) :
    a₁ * cCCX + a₂ * cNUMA + a₃ * cRemote <
      b₁ * cCCX + b₂ * cNUMA + b₃ * cRemote := by
  let d1 := a₁ - b₁
  let d3 := b₃ - a₃
  have ha1 : a₁ = b₁ + d1 := (Nat.add_sub_of_le h_ccx).symm
  have hb3 : b₃ = a₃ + d3 := (Nat.add_sub_of_le h_rem).symm
  have hb2 : a₂ + d1 = b₂ + d3 := by omega
  have hd1 : d1 * cCCX ≤ d1 * cNUMA := Nat.mul_le_mul_left d1 (Nat.le_of_lt h_lat1)
  have hd3 : d3 * cNUMA ≤ d3 * cRemote := Nat.mul_le_mul_left d3 (Nat.le_of_lt h_lat2)
  have hmul1 : a₁ * cCCX = b₁ * cCCX + d1 * cCCX := by rw [ha1, Nat.add_mul]
  have hmul2 : a₂ * cNUMA + d1 * cNUMA = b₂ * cNUMA + d3 * cNUMA := by
    rw [← Nat.add_mul, ← Nat.add_mul, hb2]
  have hmul3 : b₃ * cRemote = a₃ * cRemote + d3 * cRemote := by rw [hb3, Nat.add_mul]
  cases h_strict with
  | inl h_ccx_lt =>
    have hpos1 : 0 < d1 := Nat.sub_pos_of_lt h_ccx_lt
    have hstrict1 : d1 * cCCX < d1 * cNUMA := Nat.mul_lt_mul_of_pos_left h_lat1 hpos1
    omega
  | inr h_rem_lt =>
    have hpos3 : 0 < d3 := Nat.sub_pos_of_lt h_rem_lt
    have hstrict3 : d3 * cNUMA < d3 * cRemote := Nat.mul_lt_mul_of_pos_left h_lat2 hpos3
    omega

/-- Multi-ISA 64B / 128B / 256B cacheline false-sharing freedom: aligning per-worker structures
    to `lineBytes > 0` (`hardware_destructive_interference_align`) ensures distinct worker slots
    `w₁ ≠ w₂` inhabit disjoint coherence lines for all interior field offsets `< lineBytes`.
    Models: `include/fast_io_core_impl/concepts/parallel_io.h` (`hardware_destructive_interference_align`), `include/fast_io_hosted/threads/scheduler/work_stealing_pool.h` (`worker_shard_cursor`) -/
theorem multi_isa_cacheline_no_false_sharing
    (w₁ w₂ off₁ off₂ lineBytes : Nat)
    (hline : 0 < lineBytes) (hw : w₁ ≠ w₂)
    (ho1 : off₁ < lineBytes) (ho2 : off₂ < lineBytes) :
    (w₁ * lineBytes + off₁) / lineBytes ≠ (w₂ * lineBytes + off₂) / lineBytes := by
  have h1 : (w₁ * lineBytes + off₁) / lineBytes = w₁ := by
    rw [Nat.mul_comm, Nat.mul_add_div hline, Nat.div_eq_of_lt ho1, Nat.add_zero]
  have h2 : (w₂ * lineBytes + off₂) / lineBytes = w₂ := by
    rw [Nat.mul_comm, Nat.mul_add_div hline, Nat.div_eq_of_lt ho2, Nat.add_zero]
  rw [h1, h2]
  exact hw

/-- SMT-aware per-worker L2 slab non-eviction bound: bounding each thread's slab to
    `slabBytes ≤ l2Bytes / (2 * smtDegree)` ensures all `smtDegree` sibling SMT threads fit
    jointly within `l2Bytes / 2`, preventing sibling L2 capacity thrashing.
    Models: `include/fast_io_core_impl/concepts/parallel_io.h` (`cache_numa_topology_info`, `scheduler_optimal_slab_bytes`) -/
theorem smt_l2_slab_fits_half_l2
    (l2Bytes smtDegree slabBytes : Nat)
    (_hsmt : 0 < smtDegree)
    (hslab : slabBytes ≤ l2Bytes / (2 * smtDegree)) :
    smtDegree * slabBytes ≤ l2Bytes / 2 := by
  have hmul : smtDegree * slabBytes ≤ smtDegree * (l2Bytes / (2 * smtDegree)) :=
    Nat.mul_le_mul_left smtDegree hslab
  have hdiv : smtDegree * (l2Bytes / (2 * smtDegree)) ≤ l2Bytes / 2 := by
    have h2 : 2 * (smtDegree * (l2Bytes / (2 * smtDegree))) ≤ l2Bytes := by
      calc
        2 * (smtDegree * (l2Bytes / (2 * smtDegree)))
            = (2 * smtDegree) * (l2Bytes / (2 * smtDegree)) := by rw [Nat.mul_assoc]
        _ ≤ l2Bytes := Nat.mul_div_le l2Bytes (2 * smtDegree)
    omega
  exact Nat.le_trans hmul hdiv

/-- Recursive sum of lengths of adjacent monotone cuts `cut 0 ≤ cut 1 ≤ ... ≤ cut k`. -/
def monotoneShardLenSum (cut : Nat → Nat) : Nat → Nat
  | 0 => 0
  | k + 1 => monotoneShardLenSum cut k + (cut (k + 1) - cut k)

private theorem monotone_delimiter_snap_exact_partition
    (cut : Nat → Nat)
    (hmono : ∀ i, cut i ≤ cut (i + 1)) :
    ∀ p, cut 0 ≤ cut p ∧ monotoneShardLenSum cut p = cut p - cut 0
  | 0 => by simp [monotoneShardLenSum]
  | k + 1 => by
    have ih := monotone_delimiter_snap_exact_partition cut hmono k
    have hstep := hmono k
    constructor
    · omega
    · simp [monotoneShardLenSum, ih.2]
      omega

/-- Parallel monotone delimiter-snap shard coverage: for any monotone snapped cut schedule
    (`snap_after_delim`) with `cut 0 = 0` and `cut p = n`, the `p` shards sum to `n` and any two
    distinct shards `i < j` are disjoint (`cut (i + 1) ≤ cut j`).
    Models: `include/fast_io_core_impl/operations/parallel/impl.h` (`snap_after_delim`, `region_scan_lines`, `region_scan_lines_ordered`) -/
theorem monotone_delimiter_snap_total_bytes
    (cut : Nat → Nat) (p n : Nat)
    (hmono : ∀ i, cut i ≤ cut (i + 1))
    (h0 : cut 0 = 0) (hp : cut p = n) :
    monotoneShardLenSum cut p = n ∧
    (∀ i j, i < j → cut (i + 1) ≤ cut j) := by
  have h := (monotone_delimiter_snap_exact_partition cut hmono p).2
  rw [h0, hp, Nat.sub_zero] at h
  refine ⟨h, ?_⟩
  intro i j hij
  induction j with
  | zero => omega
  | succ k ih =>
    have hcase : i + 1 = k + 1 ∨ i + 1 ≤ k := by omega
    cases hcase with
    | inl heq => rw [heq]; exact Nat.le_refl _
    | inr hle =>
      have h1 : i < k := by omega
      have h2 := ih h1
      have h3 := hmono k
      omega

/-- Packed 64-bit double-ended split-stealing conservation (`claim_front_packed` and
    `steal_half_back_packed`): front claiming guarantees strict progress and span conservation, and
    half-back stealing splits `[cur, fin)` into disjoint non-empty `[cur, mid)` and `[mid, fin)`.
    Models: `include/fast_io_hosted/threads/scheduler/work_stealing_pool.h` (`claim_front_packed`, `steal_half_back_packed`) -/
theorem packed_split_steal_conservation
    (cur fin grain min_grain : Nat)
    (hle : cur ≤ fin) :
    let c := min (cur + grain) fin
    (cur ≤ c ∧ c ≤ fin ∧ (c - cur) + (fin - c) = fin - cur) ∧
    (0 < grain → cur < fin → cur < c) ∧
    (0 < min_grain → 2 * min_grain ≤ fin - cur →
      let half := (fin - cur) / 2
      let mid := fin - half
      cur < mid ∧ mid < fin ∧ min_grain ≤ half ∧ min_grain ≤ mid - cur ∧
      (mid - cur) + (fin - mid) = fin - cur) := by
  refine ⟨?_, ?_, ?_⟩
  · omega
  · intro hg hlt; omega
  · intro hm hspan; omega

/-- 32+32 packed atomic word bijection for `worker_shard_cursor::packed_bounds`: encoding
    `(cur, fin)` as `cur + fin * 2^32` uniquely recovers both bounds when `cur < 2^32`.
    Models: `include/fast_io_hosted/threads/scheduler/work_stealing_pool.h` (`worker_shard_cursor`, `pack_rel_bounds`) -/
theorem packed_bounds_u32_bijection
    (cur fin : Nat) (hcur : cur < 2 ^ 32) :
    let packed := cur + fin * (2 ^ 32)
    packed % (2 ^ 32) = cur ∧ packed / (2 ^ 32) = fin := by
  intro packed
  have hpos : 0 < 2 ^ 32 := by decide
  constructor
  · rw [Nat.add_mul_mod_self_right, Nat.mod_eq_of_lt hcur]
  · rw [Nat.add_mul_div_right cur fin hpos, Nat.div_eq_of_lt hcur, Nat.zero_add]

/-- Parallel co-rank diagonal merge segment length exactness: for adjacent cuts `i₀ + j₀ = d₀` and
    `i₁ + j₁ = d₁` with `i₀ ≤ i₁` and `j₀ ≤ j₁`, the merged output count equals `d₁ - d₀`.
    Models: `include/fast_io_core_impl/operations/parallel/impl.h` (`corank_split_u`) -/
theorem co_rank_merge_segment_exact_length
    (i₀ j₀ i₁ j₁ d₀ d₁ : Nat)
    (hd0 : i₀ + j₀ = d₀) (hd1 : i₁ + j₁ = d₁)
    (hi : i₀ ≤ i₁) (hj : j₀ ≤ j₁) :
    (i₁ - i₀) + (j₁ - j₀) = d₁ - d₀ := by
  omega

/-- Two-sided SIMD slack partition safety and conservation (`ymm_partition_lt_u64` / `vqsort`):
    preloaded slack `2 * B` with `2 * W ≤ B` ensures advancing the tighter side keeps `≥ W`
    readable elements on both sides and conserves total slack after committing `k` left and `W - k`
    right elements.
    Models: `include/fast_io_core_impl/operations/parallel/simd_sort.h` (`generic_simd_vqsort_loop`, `ymm_partition_lt_u64`) -/
theorem simd_two_sided_slack_partition_invariant
    (lWrite lRead rRead rWrite W B k : Nat)
    (hw : 0 < W) (hb : 2 * W ≤ B) (hk : k ≤ W)
    (hl : lWrite ≤ lRead) (hr : rRead ≤ rWrite)
    (hmid : lRead + W ≤ rRead)
    (hslack : (lRead - lWrite) + (rWrite - rRead) = 2 * B) :
    (lRead - lWrite ≤ rWrite - rRead →
      let lRead' := lRead + W
      W ≤ lRead' - lWrite ∧ W ≤ rWrite - rRead ∧ 2 * W ≤ rWrite - lWrite ∧
      (lRead' - (lWrite + k)) + ((rWrite - (W - k)) - rRead) = 2 * B) ∧
    (rWrite - rRead < lRead - lWrite →
      let rRead' := rRead - W
      W ≤ lRead - lWrite ∧ W ≤ rWrite - rRead' ∧ 2 * W ≤ rWrite - lWrite ∧
      (lRead - (lWrite + k)) + ((rWrite - (W - k)) - rRead') = 2 * B) := by
  constructor
  · intro hle; refine ⟨?_, ?_, ?_, ?_⟩ <;> omega
  · intro hlt; refine ⟨?_, ?_, ?_, ?_⟩ <;> omega

/-- Two-lane SIMD compare-exchange `(min a b, max a b)`. -/
def cmpSwap (a b : Nat) : Nat × Nat :=
  (min a b, max a b)

/-- 4-lane bitonic merge network modeling `v128_bitonic_merge_2x4_u32`: merges two ascending
    halves `(a₀ ≤ a₁)` and `(b₀ ≤ b₁)` presented in bitonic order `(a₀, a₁, b₁, b₀)`. -/
def bitonicMerge4 (a₀ a₁ b₁ b₀ : Nat) : Nat × Nat × Nat × Nat :=
  let (p₀, q₀) := cmpSwap a₀ b₁
  let (p₁, q₁) := cmpSwap a₁ b₀
  let (r₀, r₁) := cmpSwap p₀ p₁
  let (r₂, r₃) := cmpSwap q₀ q₁
  (r₀, r₁, r₂, r₃)

/-- 4-lane SIMD bitonic merge network soundness (`v128_bitonic_merge_2x4_u32`): given two
    individually sorted 2-lane registers `a₀ ≤ a₁` and `b₀ ≤ b₁`, `bitonicMerge4 a₀ a₁ b₁ b₀`
    produces a globally sorted 4-tuple `(r₀ ≤ r₁ ≤ r₂ ≤ r₃)` conserving exact lane sum.
    Models: `include/fast_io_core_impl/operations/parallel/simd_sort.h` (`v128_bitonic_merge_2x4_u32`, `generic_simd_timsort_driver`) -/
theorem bitonic_minmax_step_ordered (a₀ a₁ b₀ b₁ : Nat)
    (ha : a₀ ≤ a₁) (hb : b₀ ≤ b₁) :
    let (r₀, r₁, r₂, r₃) := bitonicMerge4 a₀ a₁ b₁ b₀
    r₀ ≤ r₁ ∧ r₁ ≤ r₂ ∧ r₂ ≤ r₃ ∧ r₀ + r₁ + r₂ + r₃ = a₀ + a₁ + b₀ + b₁ := by
  unfold bitonicMerge4 cmpSwap
  dsimp
  omega

/-- Hybrid P-core / E-core physical core count bounds (`cache_numa_topology_info`): with `pThreads > 0`,
    `eThreads > 0`, and `smt ∈ {1, 2}`, estimating `pPhys = (pThreads + smt - 1) / smt` ensures
    `2 ≤ pPhys + eThreads ≤ pThreads + eThreads`.
    Models: `include/fast_io_core_impl/concepts/parallel_io.h` (`cache_numa_topology_info`), `include/fast_io_hosted/threads/scheduler/topology_numa.h` (`probe_x86_isa_and_cpuid_fallback`) -/
theorem hybrid_pe_core_bounds
    (pThreads eThreads smt : Nat)
    (hp : 0 < pThreads) (he : 0 < eThreads)
    (hsmt : smt = 1 ∨ smt = 2) :
    let pPhys := (pThreads + smt - 1) / smt
    let phys := pPhys + eThreads
    2 ≤ phys ∧ phys ≤ pThreads + eThreads := by
  intro pPhys phys
  cases hsmt with
  | inl h1 => subst h1; dsimp [phys, pPhys]; omega
  | inr h2 => subst h2; dsimp [phys, pPhys]; omega

end FastIo.Parallel
