/-
  ============================================================================
  FastIo.Numeric.Atoi: Overflow Guard Equivalence, Positional `foldl`
  Accumulation Correctness, `parse_code` Ok vs Overflow Classification
  ============================================================================
-/

namespace FastIo.Numeric.Atoi

/-- Overflow-free decimal accumulator guard equivalence: for any decimal digit `d ≤ maxVal`,
    checking `acc ≤ (maxVal - d) / 10` before multiplying by `10` holds iff `acc * 10 + d ≤ maxVal`.
    Models: `include/fast_io_core_impl/integers/sto/sto_contiguous.h` (`scan_int_contiguous_none_simd_space_part_check_overflow_impl`) -/
theorem atoi_overflow_guard_iff (acc d maxVal : Nat) (hd : d ≤ maxVal) :
    acc ≤ (maxVal - d) / 10 ↔ acc * 10 + d ≤ maxVal := by
  have hdiv : acc ≤ (maxVal - d) / 10 ↔ acc * 10 ≤ maxVal - d :=
    Nat.le_div_iff_mul_le (by decide)
  omega

/-- Exact equivalence of `sto_contiguous`'s `risky_value` / `risky_digit` overflow test:
    for `base > 0` and digit `d < base`, `acc > maxVal / base ∨ (acc = maxVal / base ∧ d > maxVal % base)`
    holds iff `acc * base + d > maxVal`.
    Models: `include/fast_io_core_impl/integers/sto/sto_contiguous.h` (`scan_int_contiguous_none_simd_space_part_check_overflow_impl`) -/
theorem atoi_risky_digit_guard_iff (acc d base maxVal : Nat)
    (hb : 0 < base) (hd : d < base) :
    (maxVal / base < acc ∨ (acc = maxVal / base ∧ maxVal % base < d)) ↔
    maxVal < acc * base + d := by
  have hdm : maxVal / base * base + maxVal % base = maxVal := by
    rw [Nat.mul_comm]; exact Nat.div_add_mod maxVal base
  constructor
  · intro h
    cases h with
    | inl hgt =>
      have h1 : (maxVal / base + 1) * base ≤ acc * base :=
        Nat.mul_le_mul_right base hgt
      have h2 : maxVal < (maxVal / base + 1) * base := by
        have hm : maxVal % base < base := Nat.mod_lt maxVal hb
        rw [Nat.add_mul, Nat.one_mul]
        omega
      omega
    | inr heq =>
      rw [heq.1]
      omega
  · intro hlt
    cases Nat.lt_or_ge (maxVal / base) acc with
    | inl hgt => exact Or.inl hgt
    | inr hle =>
      cases Nat.lt_or_eq_of_le hle with
      | inl hlt_q =>
        have h1 : (acc + 1) * base ≤ (maxVal / base) * base :=
          Nat.mul_le_mul_right base hlt_q
        rw [Nat.add_mul, Nat.one_mul] at h1
        omega
      | inr heq_q =>
        right
        refine ⟨heq_q, ?_⟩
        rw [heq_q] at hlt
        omega

/-- Single-step radix-`b` Horner accumulator (`sto_mul_base_add`). -/
def accStep (b acc d : Nat) : Nat := acc * b + d

/-- Positional radix-`b` digit-list value (`foldl (accStep b) 0`). -/
def evalDigits (b : Nat) (ds : List Nat) : Nat :=
  ds.foldl (accStep b) 0

/-- Positional accumulator correctness (`sto_mul_base_add`): folding `accStep b` from initial
    accumulator `acc` over digit list `ds` computes `acc * b ^ ds.length + evalDigits b ds`.
    Models: `include/fast_io_core_impl/integers/sto/sto_contiguous.h` (`sto_mul_base_add`) -/
theorem atoi_foldl_positional_value (b : Nat) (ds : List Nat) (acc : Nat) :
    ds.foldl (accStep b) acc = acc * b ^ ds.length + evalDigits b ds := by
  induction ds generalizing acc with
  | nil => simp [evalDigits]
  | cons d rest ih =>
    simp only [List.foldl_cons, evalDigits, List.length_cons]
    have h1 := ih (accStep b acc d)
    have h2 := ih (accStep b 0 d)
    unfold evalDigits at h2
    rw [h1, h2]
    simp only [accStep, Nat.zero_mul, Nat.zero_add, Nat.pow_succ]
    rw [Nat.add_mul, Nat.mul_assoc]
    have hcomm : acc * (b ^ rest.length * b) = acc * b * b ^ rest.length := by
      rw [Nat.mul_comm (b ^ rest.length) b, ← Nat.mul_assoc]
    rw [hcomm]
    omega

/-- Result status modeled after `fast_io::parse_code`. -/
inductive ParseCode where
  | ok : ParseCode
  | invalid : ParseCode
  | overflow : ParseCode
  deriving DecidableEq

/-- Checked integer scanner modeling `sto_contiguous` overflow/invalid classification. -/
def parseDigitsChecked (b maxVal : Nat) (ds : List Nat) : Nat × ParseCode :=
  let rec go (acc : Nat) : List Nat → Nat × ParseCode
    | [] => (acc, .ok)
    | d :: rest =>
      if d ≥ b then
        (acc, .invalid)
      else if maxVal / b < acc ∨ (acc = maxVal / b ∧ maxVal % b < d) then
        (acc, .overflow)
      else
        go (accStep b acc d) rest
  go 0 ds

/-- Exact classification of `parse_code::ok` vs `parse_code::overflow` for valid radix-`b`
    digit sequences `ds`: `parseDigitsChecked b maxVal ds` returns `(evalDigits b ds, .ok)` iff
    `evalDigits b ds ≤ maxVal`, and returns `(_, .overflow)` iff `maxVal < evalDigits b ds`.
    Models: `include/fast_io_core_impl/parse_code.h` (`parse_code`), `include/fast_io_core_impl/integers/sto/sto_contiguous.h` (`scan_int_contiguous_none_simd_space_part_check_overflow_impl`) -/
theorem atoi_parse_code_ok_vs_overflow (b maxVal : Nat) (hb : 0 < b) (ds : List Nat)
    (hvalid : ∀ d ∈ ds, d < b) :
    (parseDigitsChecked b maxVal ds = (evalDigits b ds, .ok) ↔ evalDigits b ds ≤ maxVal) ∧
    ((parseDigitsChecked b maxVal ds).2 = .overflow ↔ maxVal < evalDigits b ds) := by
  suffices h : ∀ (acc : Nat), acc ≤ maxVal →
      ((parseDigitsChecked.go b maxVal acc ds = (ds.foldl (accStep b) acc, .ok) ↔
          ds.foldl (accStep b) acc ≤ maxVal) ∧
       ((parseDigitsChecked.go b maxVal acc ds).2 = .overflow ↔
          maxVal < ds.foldl (accStep b) acc)) by
    exact h 0 (Nat.zero_le maxVal)
  intro acc hacc
  induction ds generalizing acc with
  | nil =>
    simp [parseDigitsChecked.go, hacc]
    omega
  | cons d rest ih =>
    have hd : d < b := hvalid d List.mem_cons_self
    have hrest : ∀ x ∈ rest, x < b := fun x hx => hvalid x (List.mem_cons_of_mem _ hx)
    dsimp [parseDigitsChecked.go, List.foldl_cons]
    have hnot_ge : ¬(d ≥ b) := by omega
    simp only [hnot_ge, ite_false]
    by_cases hov : maxVal / b < acc ∨ (acc = maxVal / b ∧ maxVal % b < d)
    · simp only [hov, ite_true]
      have hgt : maxVal < accStep b acc d :=
        (atoi_risky_digit_guard_iff acc d b maxVal hb hd).1 hov
      have hfold_ge : accStep b acc d ≤ rest.foldl (accStep b) (accStep b acc d) := by
        have hpos := atoi_foldl_positional_value b rest (accStep b acc d)
        have hbpow : 1 ≤ b ^ rest.length := Nat.pow_pos hb
        have hle : accStep b acc d * 1 ≤ accStep b acc d * b ^ rest.length :=
          Nat.mul_le_mul_left _ hbpow
        omega
      constructor
      · constructor
        · intro hpair; injection hpair with _ hc; contradiction
        · intro hle; omega
      · constructor
        · intro _; omega
        · intro _; rfl
    · simp only [hov, ite_false]
      have hle_step : accStep b acc d ≤ maxVal := by
        cases Nat.le_or_gt (accStep b acc d) maxVal with
        | inl hle => exact hle
        | inr hgt =>
          have hlt : maxVal < acc * b + d := by unfold accStep at hgt; exact hgt
          exact False.elim (hov ((atoi_risky_digit_guard_iff acc d b maxVal hb hd).2 hlt))
      exact ih hrest (accStep b acc d) hle_step

/-- Leading-zero invariance: prepending a leading `'0'` digit neither alters the accumulated value
    `evalDigits b` nor changes `ok`/`overflow` classification in `parseDigitsChecked`.
    Models: `include/fast_io_core_impl/integers/sto/sto_contiguous.h` (`scan_int_contiguous_none_simd_space_part_check_overflow_impl`) -/
theorem atoi_leading_zero_invariance (b maxVal : Nat) (hb : 0 < b) (ds : List Nat) :
    evalDigits b (0 :: ds) = evalDigits b ds ∧
    parseDigitsChecked b maxVal (0 :: ds) = parseDigitsChecked b maxVal ds := by
  constructor
  · simp [evalDigits, accStep]
  · unfold parseDigitsChecked
    dsimp [parseDigitsChecked.go]
    have h1 : ¬(0 ≥ b) := by omega
    have h2 : ¬(maxVal / b < 0 ∨ (0 = maxVal / b ∧ maxVal % b < 0)) := by
      rintro (h | ⟨_, h⟩) <;> exact Nat.not_lt_zero _ h
    simp [h1, h2, accStep]

end FastIo.Numeric.Atoi
