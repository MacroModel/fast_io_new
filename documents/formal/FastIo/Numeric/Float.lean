/-
  ============================================================================
  FastIo.Numeric.Float: Decimal Cohort Normalization, `trim_trailing_zeros`
  Shrinkage & Value Preservation, & Shortest Round-Trip Interval Uniqueness
  ============================================================================
-/

namespace FastIo.Numeric.Float

/-- Decimal floating representation `mantissa * 10 ^ exponent`. -/
structure DecCohort where
  mantissa : Nat
  exponent : Int
  deriving DecidableEq

/-- Single cohort normalization step factoring one factor of 10 (`trim_trailing_zeros`). -/
def cohortStep (c : DecCohort) : DecCohort :=
  if c.mantissa % 10 = 0 then
    { mantissa := c.mantissa / 10, exponent := c.exponent + 1 }
  else
    c

/-- Canonical cohort step strict shrinkage: factoring trailing powers of 10 (`10 * m ↦ m`)
    strictly reduces positive mantissas (`m < 10 * m`), guaranteeing termination.
    Models: `include/fast_io_unit/floating/da/impl.h` (`trim_trailing_zeros`) -/
theorem cohort_step_strictly_shrinks (m : Nat) (hm : 0 < m) :
    m < 10 * m := by
  omega

/-- Cohort step value invariance: when `0 < c.mantissa` and `10 ∣ c.mantissa`, `cohortStep c`
    strictly shrinks `mantissa`, advances `exponent` by `1`, and preserves exact mathematical value
    over non-negative exponents `e`.
    Models: `include/fast_io_unit/floating/da/impl.h` (`trim_trailing_zeros`), `include/fast_io_unit/floating/dragonbox/impl.h` (`dragonbox_correct_shortest_roundtrip`) -/
theorem cohort_step_value_invariance (m : Nat) (e : Nat)
    (hm : 0 < m) (hdiv : m % 10 = 0) :
    let c : DecCohort := { mantissa := m, exponent := (e : Int) }
    let c' := cohortStep c
    c'.mantissa < c.mantissa ∧
    c'.exponent = c.exponent + 1 ∧
    c'.mantissa * 10 ^ (e + 1) = c.mantissa * 10 ^ e := by
  intro c c'
  have hcond : c.mantissa % 10 = 0 := hdiv
  have hq : m / 10 * 10 = m := by
    have hdm := Nat.div_add_mod m 10
    rw [hdiv, Nat.add_zero, Nat.mul_comm] at hdm
    exact hdm
  refine ⟨?_, ?_, ?_⟩
  · simp [c', cohortStep, hcond, c]; omega
  · simp [c', cohortStep, hcond, c]
  · simp only [c', cohortStep, hcond, ite_true, c]
    rw [Nat.pow_succ]
    calc (m / 10) * (10 ^ e * 10)
        = (m / 10 * 10) * 10 ^ e := by rw [Nat.mul_comm (10 ^ e) 10, ← Nat.mul_assoc]
      _ = m * 10 ^ e := by rw [hq]

/-- Bounded recursive trailing-zero trimmer (`trim_trailing_zeros`). -/
def trimTrailingZeros (c : DecCohort) : DecCohort :=
  if _h : 0 < c.mantissa ∧ c.mantissa % 10 = 0 then
    have _ : c.mantissa / 10 < c.mantissa := Nat.div_lt_self (by omega) (by decide)
    trimTrailingZeros { mantissa := c.mantissa / 10, exponent := c.exponent + 1 }
  else
    c
termination_by c.mantissa

/-- Canonical trailing-zero elimination soundness: for every positive mantissa `0 < c.mantissa`,
    `trimTrailingZeros c` produces a positive canonical representative not divisible by `10`
    (`res.mantissa % 10 ≠ 0`) and `res.mantissa ≤ c.mantissa`.
    Models: `include/fast_io_unit/floating/da/impl.h` (`trim_trailing_zeros`), `include/fast_io_unit/floating/dragonbox/impl.h` (`dragonbox_correct_shortest_roundtrip`) -/
theorem trim_trailing_zeros_canonical (c : DecCohort) (hpos : 0 < c.mantissa) :
    let res := trimTrailingZeros c
    0 < res.mantissa ∧ res.mantissa ≤ c.mantissa ∧ res.mantissa % 10 ≠ 0 := by
  induction hn : c.mantissa using Nat.strongRecOn generalizing c with
  | ind m ih =>
    unfold trimTrailingZeros
    split
    · rename_i hcond
      have hdiv_lt : c.mantissa / 10 < m := by
        rw [← hn]; exact Nat.div_lt_self (by omega) (by decide)
      have hdiv_pos : 0 < c.mantissa / 10 := by omega
      obtain ⟨h1, h2, h3⟩ := ih (c.mantissa / 10) hdiv_lt
        { mantissa := c.mantissa / 10, exponent := c.exponent + 1 } hdiv_pos rfl
      refine ⟨h1, ?_, h3⟩
      omega
    · rename_i hnot
      omega

/-- Integer-form shortest-roundtrip interval uniqueness (`dragonbox_correct_shortest_roundtrip`):
    for any scaled rounding interval `(lo, hi)` of width `hi - lo ≤ 10 ^ k`, there is at most one
    integer mantissa `d` satisfying `lo < d * 10 ^ k < hi`.
    Models: `include/fast_io_unit/floating/dragonbox/impl.h` (`dragonbox_correct_shortest_roundtrip`, `dragonbox_decimal_roundtrips_to`), `include/fast_io_unit/floating/precise_size.h` (`floating_precise_shortest_size`) -/
theorem shortest_roundtrip_interval_unique (lo hi k d₁ d₂ : Nat)
    (hwidth : hi - lo ≤ 10 ^ k)
    (h1 : lo < d₁ * 10 ^ k ∧ d₁ * 10 ^ k < hi)
    (h2 : lo < d₂ * 10 ^ k ∧ d₂ * 10 ^ k < hi) :
    d₁ = d₂ := by
  rcases Nat.lt_trichotomy d₁ d₂ with hlt | heq | hgt
  · have h12 : d₁ + 1 ≤ d₂ := hlt
    have hmul : d₁ * 10 ^ k + 10 ^ k ≤ d₂ * 10 ^ k := by
      have : (d₁ + 1) * 10 ^ k ≤ d₂ * 10 ^ k := Nat.mul_le_mul_right (10 ^ k) h12
      rw [Nat.add_mul, Nat.one_mul] at this
      exact this
    omega
  · exact heq
  · have h21 : d₂ + 1 ≤ d₁ := hgt
    have hmul : d₂ * 10 ^ k + 10 ^ k ≤ d₁ * 10 ^ k := by
      have : (d₂ + 1) * 10 ^ k ≤ d₁ * 10 ^ k := Nat.mul_le_mul_right (10 ^ k) h21
      rw [Nat.add_mul, Nat.one_mul] at this
      exact this
    omega

/-- DA_BT prealigned endpoint bracket soundness (`compute_binary32_da_bt`): if prealigned
    decimal endpoints `[d_lo, d_hi]` lie strictly inside the scaled binary rounding interval
    `(v_lo, v_hi)` at decimal scale `10^k`, then every candidate `d` in `[d_lo, d_hi]` falls
    inside `(v_lo, v_hi)` and if `10 ∣ d`, `d / 10` at scale `10^(k + 1)` preserves the exact point.
    Models: `include/fast_io_unit/floating/da/compute.h` (`compute_binary32_da_bt`, `verify_da_bt_binary32_prealigned_endpoints`) -/
theorem da_bt_endpoint_bracket_sound (v_lo v_hi d_lo d_hi d k : Nat)
    (h_lo : v_lo < d_lo * 10 ^ k)
    (h_hi : d_hi * 10 ^ k < v_hi)
    (h_cand : d_lo ≤ d ∧ d ≤ d_hi) :
    v_lo < d * 10 ^ k ∧ d * 10 ^ k < v_hi ∧
    (d % 10 = 0 → (d / 10) * 10 ^ (k + 1) = d * 10 ^ k) := by
  have h1 : d_lo * 10 ^ k ≤ d * 10 ^ k := Nat.mul_le_mul_right _ h_cand.1
  have h2 : d * 10 ^ k ≤ d_hi * 10 ^ k := Nat.mul_le_mul_right _ h_cand.2
  refine ⟨by omega, by omega, ?_⟩
  intro hmod
  have hq : d / 10 * 10 = d := by
    have hdm := Nat.div_add_mod d 10
    rw [hmod, Nat.add_zero, Nat.mul_comm] at hdm
    exact hdm
  rw [Nat.pow_succ]
  calc (d / 10) * (10 ^ k * 10)
      = (d / 10 * 10) * 10 ^ k := by rw [Nat.mul_comm (10 ^ k) 10, ← Nat.mul_assoc]
    _ = d * 10 ^ k := by rw [hq]

end FastIo.Numeric.Float
