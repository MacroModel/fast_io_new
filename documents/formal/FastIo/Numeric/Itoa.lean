/-
  ============================================================================
  FastIo.Numeric.Itoa: Decimal Digit-Length Specification, JEAIII 32-Bit Length
  Tree Equivalence, & General Base 2..36 Digit-Count Bounds (`chars_len`)
  ============================================================================
-/

namespace FastIo.Numeric.Itoa

/-- Exact decimal digit count specification (`decDigits 0 = 1`, `decDigits n = 1 + decDigits (n / 10)` for `n ≥ 10`). -/
def decDigits (n : Nat) : Nat :=
  if _h : n < 10 then
    1
  else
    have _ : n / 10 < n := Nat.div_lt_self (by omega) (by decide)
    1 + decDigits (n / 10)
termination_by n

/-- Decimal digit-count invariant: `1 ≤ decDigits n`, `n < 10 ^ decDigits n`, and for every
    positive `0 < n`, `10 ^ (decDigits n - 1) ≤ n`.
    Models: `include/fast_io_core_impl/integers/itoa_precise_length.h` (`itoa_precise_digit_count`), `include/fast_io_core_impl/utils.h` (`chars_len`) -/
theorem decDigits_bounds (n : Nat) :
    1 ≤ decDigits n ∧
    n < 10 ^ decDigits n ∧
    (0 < n → 10 ^ (decDigits n - 1) ≤ n) := by
  induction n using Nat.strongRecOn with
  | ind m ih =>
    unfold decDigits
    by_cases hlt : m < 10
    · simp only [hlt, dite_true]
      refine ⟨by decide, ?_, fun hpos => ?_⟩
      · change m < 10; exact hlt
      · change 1 ≤ m; omega
    · simp only [hlt, dite_false]
      have hdiv_lt : m / 10 < m := Nat.div_lt_self (by omega) (by decide)
      have hpos : 0 < m / 10 := by omega
      obtain ⟨h1, hupper, hlower⟩ := ih (m / 10) hdiv_lt
      have hlow := hlower hpos
      refine ⟨by omega, ?_, ?_⟩
      · have hpow : 10 ^ (1 + decDigits (m / 10)) = 10 * 10 ^ decDigits (m / 10) := by
          rw [Nat.add_comm, Nat.pow_succ, Nat.mul_comm]
        rw [hpow]
        omega
      · intro _
        have hsub : 1 + decDigits (m / 10) - 1 = (decDigits (m / 10) - 1) + 1 := by omega
        rw [hsub, Nat.pow_succ, Nat.mul_comm]
        omega

/-- Branch-accurate model of `itoa_jeaiii_decimal_digits_u32` from `itoa_precise_length.h`. -/
def jeaiiiDigitsU32 (value : Nat) : Nat :=
  if value < 10000 then
    if value < 100 then
      if value < 10 then 1 else 2
    else
      if value < 1000 then 3 else 4
  else if value < 1000000 then
    if value < 100000 then 5 else 6
  else if value < 100000000 then
    if value < 10000000 then 7 else 8
  else
    if value < 1000000000 then 9 else 10

/-- 32-bit JEAIII decimal length bounds: for every `value < 2^32`, `jeaiiiDigitsU32 value` lies
    in `[1, 10]`, satisfies `value < 10 ^ jeaiiiDigitsU32 value`, and for `0 < value` satisfies
    `10 ^ (jeaiiiDigitsU32 value - 1) ≤ value`.
    Models: `include/fast_io_core_impl/integers/itoa_precise_length.h` (`itoa_jeaiii_decimal_digits_u32`), `include/fast_io_core_impl/integers/jeaiii_method.h` (`jeaiii_main_len`) -/
theorem jeaiii_u32_len_exact (value : Nat) (h32 : value < 2 ^ 32) :
    1 ≤ jeaiiiDigitsU32 value ∧
    jeaiiiDigitsU32 value ≤ 10 ∧
    value < 10 ^ jeaiiiDigitsU32 value ∧
    (0 < value → 10 ^ (jeaiiiDigitsU32 value - 1) ≤ value) := by
  unfold jeaiiiDigitsU32
  by_cases h4 : value < 10000
  · simp only [h4, ite_true]
    by_cases h2 : value < 100
    · simp only [h2, ite_true]
      by_cases h1 : value < 10
      · simp only [h1, ite_true]; exact ⟨by decide, by decide, by decide + revert, fun _ => by decide + revert⟩
      · simp only [h1, ite_false]; exact ⟨by decide, by decide, by omega, fun _ => by omega⟩
    · simp only [h2, ite_false]
      by_cases h3 : value < 1000
      · simp only [h3, ite_true]; exact ⟨by decide, by decide, by omega, fun _ => by omega⟩
      · simp only [h3, ite_false]; exact ⟨by decide, by decide, by omega, fun _ => by omega⟩
  · simp only [h4, ite_false]
    by_cases h6 : value < 1000000
    · simp only [h6, ite_true]
      by_cases h5 : value < 100000
      · simp only [h5, ite_true]; exact ⟨by decide, by decide, by omega, fun _ => by omega⟩
      · simp only [h5, ite_false]; exact ⟨by decide, by decide, by omega, fun _ => by omega⟩
    · simp only [h6, ite_false]
      by_cases h8 : value < 100000000
      · simp only [h8, ite_true]
        by_cases h7 : value < 10000000
        · simp only [h7, ite_true]; exact ⟨by decide, by decide, by omega, fun _ => by omega⟩
        · simp only [h7, ite_false]; exact ⟨by decide, by decide, by omega, fun _ => by omega⟩
      · simp only [h8, ite_false]
        by_cases h9 : value < 1000000000
        · simp only [h9, ite_true]; exact ⟨by decide, by decide, by omega, fun _ => by omega⟩
        · simp only [h9, ite_false]; exact ⟨by decide, by decide, by omega, fun _ => by omega⟩

private theorem decDigits_unique_pos (n d : Nat) (hpos : 0 < n)
    (hlow : 10 ^ (d - 1) ≤ n) (hup : n < 10 ^ d) :
    d = decDigits n := by
  obtain ⟨h1, hub, hlb⟩ := decDigits_bounds n
  have hlb' := hlb hpos
  have hlt_or_gt : d < decDigits n ∨ decDigits n < d ∨ d = decDigits n := by omega
  rcases hlt_or_gt with hlt | hgt | heq
  · have hpow : 10 ^ d ≤ 10 ^ (decDigits n - 1) :=
      Nat.pow_le_pow_right (by decide) (by omega)
    omega
  · have hpow : 10 ^ decDigits n ≤ 10 ^ (d - 1) :=
      Nat.pow_le_pow_right (by decide) (by omega)
    omega
  · exact heq

/-- Exact equivalence between `itoa_jeaiii_decimal_digits_u32` and `decDigits`: for every
    32-bit unsigned integer `value < 2^32`, the branch-tree digit detector returns `decDigits value`.
    Models: `include/fast_io_core_impl/integers/jeaiii_method.h` (`jeaiii_main_len`), `include/fast_io_core_impl/integers/itoa_precise_length.h` (`itoa_jeaiii_decimal_digits_u32`) -/
theorem jeaiii_u32_matches_decDigits (value : Nat) (h32 : value < 2 ^ 32) :
    jeaiiiDigitsU32 value = decDigits value := by
  cases value with
  | zero =>
    have h1 : jeaiiiDigitsU32 0 = 1 := rfl
    have h2 : decDigits 0 = 1 := by unfold decDigits; simp
    rw [h1, h2]
  | succ k =>
    obtain ⟨_, _, hup, hlow⟩ := jeaiii_u32_len_exact (k + 1) h32
    exact decDigits_unique_pos (k + 1) (jeaiiiDigitsU32 (k + 1)) (by omega) (hlow (by omega)) hup

/-- General radix `b` (`b ≥ 2`) digit count (`chars_len<base>`). -/
def baseDigits (b n : Nat) : Nat :=
  if _h : 2 ≤ b ∧ b ≤ n then
    have _ : n / b < n := Nat.div_lt_self (by omega) (by omega)
    1 + baseDigits b (n / b)
  else
    1
termination_by n

/-- General base `b ≥ 2` digit-count bounds (`chars_len<base>`): `1 ≤ baseDigits b n`,
    `n < b ^ baseDigits b n`, and for `0 < n`, `b ^ (baseDigits b n - 1) ≤ n`.
    Models: `include/fast_io_core_impl/utils.h` (`chars_len`), `include/fast_io_core_impl/integers/impl.h` -/
theorem base_digits_bounds (b n : Nat) (hb : 2 ≤ b) :
    1 ≤ baseDigits b n ∧
    n < b ^ baseDigits b n ∧
    (0 < n → b ^ (baseDigits b n - 1) ≤ n) := by
  induction n using Nat.strongRecOn with
  | ind m ih =>
    unfold baseDigits
    split
    · rename_i hcond
      have hdiv_lt : m / b < m := Nat.div_lt_self (by omega) (by omega)
      have hdiv_pos : 0 < m / b := Nat.div_pos hcond.2 (by omega)
      obtain ⟨h1, hupper, hlower⟩ := ih (m / b) hdiv_lt
      have hlow := hlower hdiv_pos
      refine ⟨by omega, ?_, ?_⟩
      · have hpow : b ^ (1 + baseDigits b (m / b)) = b * b ^ baseDigits b (m / b) := by
          rw [Nat.add_comm, Nat.pow_succ, Nat.mul_comm]
        rw [hpow]
        have hlt_mul : m / b * b + m % b < b ^ baseDigits b (m / b) * b := by
          have hrem : m % b < b := Nat.mod_lt m (by omega)
          have hsub : m / b + 1 ≤ b ^ baseDigits b (m / b) := by omega
          calc m / b * b + m % b < m / b * b + b := by omega
            _ = (m / b + 1) * b := by rw [Nat.add_mul, Nat.one_mul]
            _ ≤ b ^ baseDigits b (m / b) * b := Nat.mul_le_mul_right b hsub
        have hdm : m / b * b + m % b = m := by
          rw [Nat.mul_comm]; exact Nat.div_add_mod m b
        rw [hdm] at hlt_mul
        rw [Nat.mul_comm] at hlt_mul
        exact hlt_mul
      · intro _
        have hsub : 1 + baseDigits b (m / b) - 1 = (baseDigits b (m / b) - 1) + 1 := by omega
        rw [hsub, Nat.pow_succ]
        have hmul : b ^ (baseDigits b (m / b) - 1) * b ≤ (m / b) * b :=
          Nat.mul_le_mul_right b hlow
        have hdm : (m / b) * b ≤ m := by
          rw [Nat.mul_comm]; exact Nat.mul_div_le m b
        exact Nat.le_trans hmul hdm
    · rename_i hnot
      have hmlt : m < b := by omega
      refine ⟨by decide, ?_, fun hpos => ?_⟩
      · simpa using hmlt
      · simp; omega

/-- `mnp::base` (`2 ≤ b ≤ 36`) and decimal (`b = 10`) 64-bit digit-count upper bounds:
    any `n < 2^64` fits in at most `64` digits in every base `2..36` and at most `20` decimal digits.
    Models: `include/fast_io_core_impl/integers/impl.h`, `include/fast_io_core_impl/integers/itoa_precise_length.h` (`itoa_precise_digit_count`) -/
theorem base_digits_u64_upper_bound (b n : Nat) (hb : 2 ≤ b) (_hb_max : b ≤ 36) (h64 : n < 2 ^ 64) :
    baseDigits b n ≤ 64 ∧ decDigits n ≤ 20 := by
  constructor
  · cases n with
    | zero =>
      unfold baseDigits
      have hnot : ¬(2 ≤ b ∧ b ≤ 0) := by omega
      simp [hnot]
    | succ k =>
      cases Nat.le_or_gt (baseDigits b (k + 1)) 64 with
      | inl hle => exact hle
      | inr hgt =>
        obtain ⟨_, _, hlow⟩ := base_digits_bounds b (k + 1) hb
        have hpow_n : b ^ (baseDigits b (k + 1) - 1) ≤ k + 1 := hlow (by omega)
        have hpow_b : 2 ^ 64 ≤ b ^ (baseDigits b (k + 1) - 1) := by
          have h1 : 2 ^ 64 ≤ 2 ^ (baseDigits b (k + 1) - 1) :=
            Nat.pow_le_pow_right (by decide) (by omega)
          have h2 : 2 ^ (baseDigits b (k + 1) - 1) ≤ b ^ (baseDigits b (k + 1) - 1) :=
            Nat.pow_le_pow_left hb _
          exact Nat.le_trans h1 h2
        omega
  · cases n with
    | zero =>
      unfold decDigits; simp
    | succ k =>
      cases Nat.le_or_gt (decDigits (k + 1)) 20 with
      | inl hle => exact hle
      | inr hgt =>
        obtain ⟨_, _, hlow⟩ := decDigits_bounds (k + 1)
        have hpow_n : 10 ^ (decDigits (k + 1) - 1) ≤ k + 1 := hlow (by omega)
        have hpow_10 : 2 ^ 64 ≤ 10 ^ (decDigits (k + 1) - 1) := by
          have h1 : 10 ^ 20 ≤ 10 ^ (decDigits (k + 1) - 1) :=
            Nat.pow_le_pow_right (by decide) (by omega)
          have h2 : 2 ^ 64 ≤ 10 ^ 20 := by decide
          exact Nat.le_trans h2 h1
        omega

end FastIo.Numeric.Itoa
