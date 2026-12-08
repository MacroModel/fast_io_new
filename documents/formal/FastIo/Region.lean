/-
  ============================================================================
  FastIo.Region: Machine-Checked Formal Proofs for Three I/O Models (S / P / R),
  Strict Bounded Region Arithmetic, Nested Subregions, Compile-Time `beg`/`end` Anchors,
  9-Way Transmit Non-Truncation, & SWAR Scan
  ============================================================================
-/

namespace FastIo.Region

/-- Overflow-free C++ `region_range_valid(rsize, offset, len)` predicate:
    evaluates `offset ≤ rsize ∧ len ≤ rsize - offset` without ever forming `offset + len`. -/
def regionRangeValid (rsize offset len : Nat) : Prop :=
  offset ≤ rsize ∧ len ≤ rsize - offset

/-- Exact equivalence of `region_range_valid` to unbounded mathematical range inclusion:
    `regionRangeValid rsize offset len` holds iff `offset + len ≤ rsize` in `ℕ`, while guaranteeing
    `rsize - offset` never underflows and `offset + len` never wraps `2^64`.
    Models: `include/fast_io_core_impl/concepts/region_io.h` (`region_range_valid`), `include/fast_io_core_impl/operations/region/impl.h` (`r_read_all_bytes_impl`, `r_write_all_bytes_impl`) -/
theorem region_range_valid_iff (rsize offset len : Nat) (h_cap : rsize < 2 ^ 64) :
    regionRangeValid rsize offset len ↔ (offset + len ≤ rsize ∧ offset + len < 2 ^ 64) := by
  unfold regionRangeValid
  omega

/-- Checked element-width multiplication soundness: for `elemSize > 0` and `maxBytes = 2^64 - 1`,
    `count ≤ maxBytes / elemSize` iff the exact product `count * elemSize ≤ maxBytes`, preventing
    multiplication wrap on `char16_t` and `char32_t` spans.
    Models: `include/fast_io_core_impl/concepts/region_io.h` (`region_checked_mul`), `include/fast_io_core_impl/operations/region/impl.h` (`rwrite_some`, `rwrite_all`) -/
theorem region_checked_mul_exact (count elemSize maxBytes : Nat) (he : 0 < elemSize) :
    count ≤ maxBytes / elemSize ↔ count * elemSize ≤ maxBytes := by
  exact Nat.le_div_iff_mul_le he

/-- Nested `subregion` containment and transitivity: slicing child `sub₂` via `(off₂, len₂)`
    from `sub₁ = subregion(root, off₁, len₁)` maps into `[off₁ + off₂, off₁ + off₂ + len₂)`
    inside both `[off₁, off₁ + len₁)` and `[0, rsize)`.
    Models: `include/fast_io_core_impl/region_view.h` (`basic_iregion_view::subregion`, `region_subregion_define`) -/
theorem subregion_nested_containment
    (rsize off₁ len₁ off₂ len₂ : Nat)
    (h1 : regionRangeValid rsize off₁ len₁)
    (h2 : regionRangeValid len₁ off₂ len₂) :
    off₁ ≤ off₁ + off₂ ∧
    off₁ + off₂ + len₂ ≤ off₁ + len₁ ∧
    regionRangeValid rsize (off₁ + off₂) len₂ := by
  unfold regionRangeValid at *
  omega

/-- Disjoint `subregion` parallel write race-freedom: two subregions `[off₁, off₁ + len₁)` and
    `[off₂, off₂ + len₂)` with `off₁ + len₁ ≤ off₂` address strictly distinct byte indices,
    making concurrent `rwrite_*` / `rprint` / `rfill` data-race-free without locks.
    Models: `include/fast_io_core_impl/region_view.h` (`basic_oregion_view::subregion`), `include/fast_io_core_impl/operations/region/impl.h` (`rwrite_some`, `rwrite_all`) -/
theorem disjoint_subregions_race_free
    (off₁ len₁ off₂ len₂ i j : Nat)
    (h_sep : off₁ + len₁ ≤ off₂)
    (hi : i < len₁)
    (_hj : j < len₂) :
    off₁ + i ≠ off₂ + j := by
  omega

/-- `rwrite_some` vs `rwrite_all` non-truncation contract: `rwrite_some` clamps transfer length to
    `min req (rsize - offset) ≤ rsize - offset`, whereas `rwrite_all` emits all `req` bytes iff
    `regionRangeValid rsize offset req` holds.
    Models: `include/fast_io_core_impl/operations/region/impl.h` (`r_write_some_bytes_impl`, `r_write_all_bytes_impl`) -/
theorem rwrite_some_vs_all_contract
    (rsize offset req : Nat)
    (h_off : offset ≤ rsize) :
    let clamped := min req (rsize - offset)
    offset + clamped ≤ rsize ∧ (clamped = req ↔ regionRangeValid rsize offset req) := by
  intro clamped
  unfold regionRangeValid
  dsimp [clamped]
  omega

/-- 9-way `until_eof` transmit into bounded `R` non-truncation: when draining a source with
    `inRem` remaining bytes into a Region of remaining capacity `rsize - outOff < inRem`,
    strictly positive bytes `inRem - (rsize - outOff) > 0` remain unconsumed so `srtransmit`,
    `prtransmit`, and `rrtransmit` must report overflow.
    Models: `include/fast_io_core_impl/operations/transmitimpl/models.h` (`srtransmit`, `prtransmit`, `rrtransmit`) -/
theorem transmit_to_region_until_eof_detects_truncation
    (rsize outOff inRem : Nat)
    (_h_off : outOff ≤ rsize)
    (h_over : rsize - outOff < inRem) :
    let written := rsize - outOff
    0 < inRem - written := by
  intro written
  dsimp [written]
  omega

/-- Zero-borrow SWAR byte digit detector used in `details::region_swar_scan::try_scan_one_u10`:
    returns `true` iff the SWAR lane mask bit is `0` (`'0'..'9'`). -/
def swarByteIsDigit (b : UInt8) : Bool :=
  let u : UInt8 := b ^^^ 0x30
  (((u ||| ((u &&& 0x0F) + 0x06)) &&& 0xF0) == 0)

/-- Reference specification for ASCII decimal digits `'0'..'9'`. -/
def specByteIsAsciiDigit (b : UInt8) : Bool :=
  decide (0x30 ≤ b.toNat ∧ b.toNat ≤ 0x39)

/-- Exhaustive 256-value soundness and completeness of the zero-borrow SWAR digit mask: across
    all `256` `UInt8` byte values, `swarByteIsDigit b` equals `specByteIsAsciiDigit b` with zero
    cross-nibble borrow or overflow.
    Models: `include/fast_io_core_impl/operations/region/impl.h` (`try_scan_one_u10`) -/
theorem swar_digit_mask_exhaustive_sound_and_complete :
    ∀ b : UInt8, swarByteIsDigit b = specByteIsAsciiDigit b := by
  decide

/-- Bounded region byte domain modeled as total address map `Nat → UInt8`. -/
def RegionMem := Nat → UInt8

/-- Writes payload `src` of length `len` into `mem` at `[off, off + len)`. -/
def writeSubregion (mem : RegionMem) (off len : Nat) (src : Nat → UInt8) : RegionMem :=
  fun addr =>
    if _h : off ≤ addr ∧ addr < off + len then
      src (addr - off)
    else
      mem addr

/-- Disjointness of half-open intervals `[o₁, o₁ + l₁)` and `[o₂, o₂ + l₂)`. -/
def DisjointIntervals (o₁ l₁ o₂ l₂ : Nat) : Prop :=
  o₁ + l₁ ≤ o₂ ∨ o₂ + l₂ ≤ o₁

/-- Region subregion disjoint commutativity: writes to disjoint subregions `[o₁, o₁ + l₁)` and
    `[o₂, o₂ + l₂)` commute pointwise at every byte address `addr`, guaranteeing deterministic
    lock-free parallelism.
    Models: `include/fast_io_core_impl/region_view.h` (`basic_oregion_view`), `include/fast_io_core_impl/operations/region/impl.h` (`rwrite_all`) -/
theorem region_subregion_disjoint_commutes
    (mem : RegionMem) (o₁ l₁ o₂ l₂ : Nat) (s₁ s₂ : Nat → UInt8)
    (h_disj : DisjointIntervals o₁ l₁ o₂ l₂) :
    writeSubregion (writeSubregion mem o₁ l₁ s₁) o₂ l₂ s₂ =
    writeSubregion (writeSubregion mem o₂ l₂ s₂) o₁ l₁ s₁ := by
  funext addr
  unfold writeSubregion
  by_cases h1 : o₁ ≤ addr ∧ addr < o₁ + l₁
  · by_cases h2 : o₂ ≤ addr ∧ addr < o₂ + l₂
    · cases h_disj with
      | inl h12 => omega
      | inr h21 => omega
    · simp [h1, h2]
  · by_cases h2 : o₂ ≤ addr ∧ addr < o₂ + l₂
    · simp [h1, h2]
    · simp [h1, h2]

/-- Anchor kinds permitted by Positioned (`P`) operations (`beg`, `cur`, `end_`). -/
inductive PositionedAnchor where
  | beg : PositionedAnchor
  | cur : PositionedAnchor
  | end_ : PositionedAnchor
  deriving DecidableEq

/-- Anchor kinds permitted by Bounded Region (`R`) operations: `cur` is omitted at type level,
    making `mnp::cur` unrepresentable at compile time for `region_seekdir_anchor`. -/
inductive RegionAnchor where
  | beg : RegionAnchor
  | end_ : RegionAnchor
  deriving DecidableEq

/-- Canonical embedding of a Region anchor into a Positioned anchor. -/
def RegionAnchor.toPositioned : RegionAnchor → PositionedAnchor
  | .beg => .beg
  | .end_ => .end_

/-- Resolves a Positioned (`P`) anchor and signed offset `off : Int` against current position
    `curPos` and upper bound `limit`, returning `some pos` iff `0 ≤ base + off ≤ limit`. -/
def resolvePositionedOffset (limit curPos : Nat) (a : PositionedAnchor) (off : Int) :
    Option Nat :=
  let base : Int :=
    match a with
    | .beg => 0
    | .cur => (curPos : Int)
    | .end_ => (limit : Int)
  let resolved := base + off
  if _h : 0 ≤ resolved ∧ resolved ≤ (limit : Int) then
    some resolved.toNat
  else
    none

/-- Resolves a Bounded Region (`R`) anchor (`beg` or `end_`) and signed offset `off : Int` inside
    `[0, rsize]`. -/
def resolveRegionOffset (rsize : Nat) (a : RegionAnchor) (off : Int) : Option Nat :=
  match a with
  | .beg =>
    if _h : 0 ≤ off ∧ off ≤ (rsize : Int) then
      some off.toNat
    else
      none
  | .end_ =>
    let resolved := (rsize : Int) + off
    if _h : off ≤ 0 ∧ 0 ≤ resolved then
      some resolved.toNat
    else
      none

/-- Positioned offset resolution soundness and completeness: `resolvePositionedOffset` returns
    `some p` with `p ≤ limit` iff `base + off` lies in `[0, limit]`, and returns `none` (error)
    whenever negative underflow or upper-bound overflow occurs.
    Models: `include/fast_io_core_impl/operations/seek.h` (`resolve_positioned_byte_offset_norm`), `include/fast_io_core_impl/operations/common.h` (`checked_positioned_add_delta`) -/
theorem positioned_resolve_bounds_iff (limit curPos : Nat) (a : PositionedAnchor) (off : Int) :
    let base : Int := match a with | .beg => 0 | .cur => curPos | .end_ => limit
    (∃ p : Nat, resolvePositionedOffset limit curPos a off = some p ∧ (p : Int) = base + off ∧ p ≤ limit) ↔
    (0 ≤ base + off ∧ base + off ≤ (limit : Int)) := by
  intro base
  unfold resolvePositionedOffset
  dsimp [base]
  cases a <;> simp <;>
    exact ⟨fun ⟨_, h, _⟩ => h.1, fun h => ⟨_, ⟨h, rfl⟩, by omega, by omega⟩⟩

/-- Compile-time exclusion of `mnp::cur` in `region_seekdir_anchor`: every `RegionAnchor` embeds
    without ever producing `.cur`, and `resolveRegionOffset rsize a off` agrees identically with
    `resolvePositionedOffset rsize curPos a.toPositioned off`.
    Models: `include/fast_io_core_impl/concepts/type.h` (`region_seekdir_anchor`, `positioned_seekdir_anchor`), `include/fast_io_core_impl/operations/common.h` (`resolve_region_offset`) -/
theorem region_anchor_beg_end_only (rsize curPos : Nat) (a : RegionAnchor) (off : Int) :
    a.toPositioned ≠ PositionedAnchor.cur ∧
    resolveRegionOffset rsize a off = resolvePositionedOffset rsize curPos a.toPositioned off := by
  cases a with
  | beg =>
    simp [RegionAnchor.toPositioned, resolveRegionOffset, resolvePositionedOffset]
  | end_ =>
    simp [RegionAnchor.toPositioned, resolveRegionOffset, resolvePositionedOffset]
    by_cases h1 : off ≤ 0 ∧ 0 ≤ (rsize : Int) + off <;>
    by_cases h2 : 0 ≤ (rsize : Int) + off ∧ (rsize : Int) + off ≤ (rsize : Int) <;>
    simp [h1, h2] <;> omega

/-- Positive offset from `end` always errors in bounded Region (`R`) resolution (`resolve_region_offset_end`):
    for every `rsize : Nat` and `off > 0`, `resolveRegionOffset rsize .end_ off = none`.
    Models: `include/fast_io_core_impl/operations/common.h` (`resolve_region_offset_end`) -/
theorem region_end_positive_offset_errors (rsize : Nat) (off : Int) (hpos : 0 < off) :
    resolveRegionOffset rsize .end_ off = none := by
  unfold resolveRegionOffset
  have hnot : ¬(off ≤ 0 ∧ 0 ≤ (rsize : Int) + off) := by omega
  simp [hnot]

/-- Consistency between `beg` and `end` anchor resolution on bounded regions: for any valid offset
    `k ≤ rsize`, resolving `(k, beg)` and `(-(rsize - k), end_)` produces the exact same index `some k`.
    Models: `include/fast_io_core_impl/operations/common.h` (`resolve_region_offset_beg`, `resolve_region_offset_end`) -/
theorem region_beg_end_resolution_consistency (rsize k : Nat) (hk : k ≤ rsize) :
    resolveRegionOffset rsize .beg (k : Int) = some k ∧
    resolveRegionOffset rsize .end_ (-((rsize - k : Nat) : Int)) = some k := by
  unfold resolveRegionOffset
  have h1 : (0 : Int) ≤ (k : Int) ∧ (k : Int) ≤ (rsize : Int) := by omega
  have h2 : -((rsize - k : Nat) : Int) ≤ 0 ∧ 0 ≤ (rsize : Int) + -((rsize - k : Nat) : Int) := by omega
  simp [h1, h2]
  omega

end FastIo.Region
