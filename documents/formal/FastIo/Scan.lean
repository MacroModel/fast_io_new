/-
  ============================================================================
  FastIo.Scan: Contiguous vs Chunked State-Machine Scan Equivalence,
  Current-Chunk Commit Bounds, Scan-Pack Kleisli Laws, & Context State Budgets
  ============================================================================
-/

namespace FastIo.Scan

/-- Dual scan invariance: folding a scanner transition `step` over two consecutive input chunks
    `c₁` and `c₂` equals scanning the concatenated contiguous span `c₁ ++ c₂` (`parse_by_scan`).
    Models: `include/fast_io_core_impl/pr_rsv.h` (`parse_by_scan`), `include/fast_io_core_impl/operations/scan_freestanding.h` -/
theorem state_machine_scan_chunk_invariance {State Tok : Type}
    (step : State → Tok → State) (s : State) (c₁ c₂ : List Tok) :
    (c₁ ++ c₂).foldl step s = c₂.foldl step (c₁.foldl step s) := by
  exact List.foldl_append

/-- Current-chunk iterator commit safety: whenever `first ≤ result ∧ result ≤ last`
    (`scan_iterator_in_current_chunk`), advancing `ibuffer_curr` by `result - first` moves
    within `[first, last]` and cannot exceed the available chunk length `last - first`.
    Models: `include/fast_io_core_impl/concepts/operation.h` (`scan_iterator_in_current_chunk`), `include/fast_io_core_impl/operations/scan_freestanding.h` (`scan_commit_iterator_if_in_current_chunk`) -/
theorem scan_commit_in_chunk_bounds (first result last : Nat)
    (h_in : first ≤ result ∧ result ≤ last) :
    let offset := result - first
    first + offset = result ∧ offset ≤ last - first := by
  omega

/-- Result status of a contiguous scanner step (`ok` with consumed offset, or `failed`). -/
inductive ScanOut (α : Type) where
  | ok : α → Nat → ScanOut α
  | fail : ScanOut α

/-- Kleisli sequencing for `scan_pack` parsers over remaining cursor index `Nat`. -/
def scanBind {α β : Type} (p : Nat → ScanOut α) (k : α → Nat → ScanOut β) (pos : Nat) :
    ScanOut β :=
  match p pos with
  | .ok a pos' => k a pos'
  | .fail => .fail

/-- Associativity of `scan_pack` Kleisli composition (`parse_by_scan_semantic_pack_impl`):
    nested `scan_pack` boundaries flatten identically without changing short-circuit behavior
    or final cursor positions.
    Models: `include/fast_io_core_impl/operations/semantic_composition.h` (`parse_by_scan_semantic_pack_impl`, `parse_by_scan_semantic_impl`) -/
theorem scan_pack_associative_kleisli {α β γ : Type}
    (p : Nat → ScanOut α) (f : α → Nat → ScanOut β) (g : β → Nat → ScanOut γ) (pos : Nat) :
    scanBind (scanBind p f) g pos = scanBind p (fun a q => scanBind (f a) g q) pos := by
  unfold scanBind
  cases p pos with
  | fail => rfl
  | ok a q => rfl

/-- Alignment-aware inline context-state fit: if alignment `1 ≤ align ≤ budget` and
    `stateSize ≤ budget - (align - 1)`, subtracting `align - 1` never underflows and
    Worst-Case aligned state fits inside `budget` (`context_state_inline_v`).
    Models: `include/fast_io_core_impl/scan_context_state.h` (`context_inline_state_budget_bytes`, `context_state_inline_v`) -/
theorem context_state_inline_padding_safe (stateSize align budget : Nat)
    (h_align_pos : 1 ≤ align)
    (h_align_fit : align ≤ budget)
    (h_size : stateSize ≤ budget - (align - 1)) :
    align - 1 ≤ budget ∧ stateSize + (align - 1) ≤ budget := by
  omega

/-- Cold scan-proxy fallback chunk budget safety: choosing
    `chunkMax := min (totalBudget / maxObjSize) maxCount` ensures that every cold pack chunk's
    worst-case aggregate size fits inside `totalBudget` without exceeding `maxCount`.
    Models: `include/fast_io_core_impl/operations/scan_freestanding.h` (`scan_proxy_value_fallback_chunk_max_count`) -/
theorem proxy_chunk_budget_bounded (totalBudget maxObjSize maxCount : Nat)
    (_h_obj : 0 < maxObjSize) :
    let chunkMax := min (totalBudget / maxObjSize) maxCount
    chunkMax ≤ maxCount ∧ chunkMax * maxObjSize ≤ totalBudget := by
  intro chunkMax
  have h1 : chunkMax ≤ totalBudget / maxObjSize := Nat.min_le_left _ _
  have h2 : chunkMax ≤ maxCount := Nat.min_le_right _ _
  have h3 : chunkMax * maxObjSize ≤ (totalBudget / maxObjSize) * maxObjSize :=
    Nat.mul_le_mul_right maxObjSize h1
  have h4 : (totalBudget / maxObjSize) * maxObjSize ≤ totalBudget := by
    rw [Nat.mul_comm]
    exact Nat.mul_div_le totalBudget maxObjSize
  exact ⟨h2, Nat.le_trans h3 h4⟩

end FastIo.Scan
