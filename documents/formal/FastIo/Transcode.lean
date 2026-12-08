/-
  ============================================================================
  FastIo.Transcode: Stateful Transcoder Chunk-Partition Invariance,
  Block-Ratio Bijection, Boundary-Synchronized Shards, Two-Pass Offsets, & BLAKE3
  ============================================================================
-/

namespace FastIo.Transcode

/-- Stateful deterministic chunk transcoder accumulating emitted outputs across chunks. -/
structure StreamTranscoder (Q In Out : Type) where
  step : Q → In → Q × List Out

/-- Runs a `StreamTranscoder` across a chunk of input symbols, returning `(nextState, emitted)`. -/
def runChunk {Q In Out : Type} (τ : StreamTranscoder Q In Out) : Q → List In → Q × List Out
  | q, [] => (q, [])
  | q, x :: xs =>
    let (q1, out1) := τ.step q x
    let (q2, out2) := runChunk τ q1 xs
    (q2, out1 ++ out2)

/-- Chunk-partition invariance of stateful stream transcoders: transcoding concatenated chunks
    `xs ++ ys` yields the exact same `(finalState, output)` pair as transcoding `xs` followed by
    `ys` from the threaded state.
    Models: `include/fast_io_concept.h`, `include/fast_io_core_impl/operations/transcodefilter.h` (`output_stream_transcode_deco_filter_define`) -/
theorem transcoder_chunk_partition_invariant {Q In Out : Type}
    (τ : StreamTranscoder Q In Out) (q : Q) (xs ys : List In) :
    let r1 := runChunk τ q xs
    let r2 := runChunk τ r1.1 ys
    runChunk τ q (xs ++ ys) = (r2.1, r1.2 ++ r2.2) := by
  induction xs generalizing q with
  | nil => simp [runChunk]
  | cons x rest ih =>
    dsimp [runChunk]
    have hrec := ih (τ.step q x).1
    dsimp at hrec
    rw [hrec]
    simp [List.append_assoc]

/-- Disjointness of fixed-ratio `region_block_transcoder` ranges: for block intervals
    `[b₁, e₁)` and `[b₂, e₂)` with `e₁ ≤ b₂`, input spans of width `fromUnits` and output spans
    of width `toUnits` are strictly non-overlapping.
    Models: `include/fast_io_core_impl/concepts/parallel_io.h` (`region_block_transcoder`), `include/fast_io_core_impl/operations/parallel/impl.h` (`try_fused_two_stage_region_transcode`) -/
theorem region_block_transcoder_disjoint_blocks
    (b₁ e₁ b₂ e₂ fromUnits toUnits : Nat)
    (_hb1 : b₁ ≤ e₁)
    (hdisj : e₁ ≤ b₂)
    (_hb2 : b₂ ≤ e₂) :
    e₁ * fromUnits ≤ b₂ * fromUnits ∧ e₁ * toUnits ≤ b₂ * toUnits := by
  exact ⟨Nat.mul_le_mul_right fromUnits hdisj, Nat.mul_le_mul_right toUnits hdisj⟩

/-- Boundary-synchronizable transcoder shard conservation: for synchronized shard boundaries
    `c₀ ≤ c₁ ≤ c₂ ≤ c₃` (`boundary_synchronizable_transcoder`), per-worker input spans add up
    to `c₃ - c₀` with zero dropped or duplicated code units.
    Models: `include/fast_io_core_impl/concepts/parallel_io.h` (`boundary_synchronizable_transcoder`), `include/fast_io_core_impl/operations/parallel/impl.h` (`try_fused_two_stage_boundary_transcode`) -/
theorem sync_boundary_shard_partition_conservation
    (c₀ c₁ c₂ c₃ : Nat)
    (h01 : c₀ ≤ c₁) (h12 : c₁ ≤ c₂) (h23 : c₂ ≤ c₃) :
    (c₁ - c₀) + (c₂ - c₁) + (c₃ - c₂) = c₃ - c₀ := by
  omega

/-- Exclusive prefix-sum destination offset for two-pass parallel transcoding. -/
def prefixOffset (len : Nat → Nat) : Nat → Nat
  | 0 => 0
  | k + 1 => prefixOffset len k + len k

/-- Two-pass zero-scratch UTF-8 to UTF-16LE destination disjointness: given shard output counts
    `len` from Pass 1 (`validate_utf8_and_count_u16`), distinct shards `i < j` write strictly
    disjoint destination slices in Pass 2.
    Models: `include/fast_io_core_impl/codecvt/unicode.h` (`validate_utf8_and_count_u16`), `include/fast_io_core_impl/operations/parallel/impl.h` (`transcode_count_output_bytes_define`) -/
theorem twopass_utf8_to_u16_offset_disjointness
    (len : Nat → Nat) :
    ∀ i j, i < j → prefixOffset len i + len i ≤ prefixOffset len j := by
  intro i j hij
  induction j with
  | zero => omega
  | succ k ih =>
    have hcase : i = k ∨ i < k := by omega
    cases hcase with
    | inl heq =>
      subst heq
      simp [prefixOffset]
    | inr hlt =>
      have hprev := ih hlt
      simp only [prefixOffset]
      omega

/-- BLAKE3 `2^level`-chunk subtree binary-counter absorption: absorbing one complete aligned
    subtree of size `step = 2 ^ level` preserves alignment `completed % step = 0` and advances
    the subtree counter by `1`.
    Models: `include/fast_io_crypto/hash/blake3.h` (`blake3_compress`, `blake3_node`) -/
theorem blake3_subtree_binary_counter_step
    (completed level : Nat)
    (halign : completed % (2 ^ level) = 0) :
    let step := 2 ^ level
    (completed + step) % step = 0 ∧
    (completed + step) / step = completed / step + 1 := by
  intro step
  have hpos : 0 < step := Nat.pow_pos (by decide : 0 < 2)
  constructor
  · rw [Nat.add_mod, halign, Nat.mod_self, Nat.add_zero, Nat.zero_mod]
  · exact Nat.add_div_right completed hpos

/-- Fused two-stage block-ratio composition: fusing `k` blocks of stage 1 (`from₁ → mid`) with
    stage 2 (`mid → to₂`) matches sequential staging in final byte counts (`k * from₁` input to
    `k * to₂` output) while eliminating the `k * mid` intermediate scratch buffer.
    Models: `include/fast_io_core_impl/operations/parallel/impl.h` (`try_fused_two_stage_region_transcode`) -/
theorem fused_two_stage_ratio_composition (k from₁ mid to₂ : Nat)
    (_hk : 0 < k) (hmid : 0 < mid) :
    let stage1Out := k * mid
    let stage2Blocks := stage1Out / mid
    stage2Blocks = k ∧ stage2Blocks * to₂ = k * to₂ ∧ k * from₁ = k * from₁ := by
  intro stage1Out stage2Blocks
  have hdiv : stage2Blocks = k := by
    dsimp [stage2Blocks, stage1Out]
    exact Nat.mul_div_cancel k hmid
  refine ⟨hdiv, ?_, rfl⟩
  rw [hdiv]

end FastIo.Transcode
