/-
  ============================================================================
  FastIo.Numeric.Base64: RFC 4648 Encoded Length Formula, 24-Bit Triplet
  Sextet Split/Reassembly Round-Trip, Padding Quantum Alignment, & Injectivity
  ============================================================================
-/

namespace FastIo.Numeric.Base64

/-- Encoded byte length of an `n`-byte payload under padded RFC 4648 Base64. -/
def encodedLen (n : Nat) : Nat :=
  4 * ((n + 2) / 3)

/-- Encoded Base64 length exactness: `encodedLen n = 4 * ((n + 2) / 3)` satisfies `n ≤ encodedLen n`,
    always emits a multiple of `4` characters (`encodedLen n % 4 = 0`), and provides enough
    3-byte capacity (`n ≤ 3 * (encodedLen n / 4)`).
    Models: `include/fast_io_core_impl/codecvt/base64.h` (`base64_encode`, `base64_encode_blocks`) -/
theorem base64_encoded_len_formula (n : Nat) :
    encodedLen n % 4 = 0 ∧
    n ≤ 3 * (encodedLen n / 4) ∧
    n ≤ encodedLen n := by
  unfold encodedLen
  have hpos : 0 < 4 := by decide
  have hdiv : 4 * ((n + 2) / 3) / 4 = (n + 2) / 3 := by
    rw [Nat.mul_comm]; exact Nat.mul_div_cancel _ hpos
  have hmod : (n + 2) % 3 < 3 := Nat.mod_lt (n + 2) (by decide)
  have hdm := Nat.div_add_mod (n + 2) 3
  refine ⟨by omega, ?_, ?_⟩
  · rw [hdiv]; omega
  · omega

/-- Splits a 24-bit integer `x < 2^24` into four 6-bit Base64 sextets `(s₀, s₁, s₂, s₃)`. -/
def encode24 (x : Nat) : Nat × Nat × Nat × Nat :=
  (x / 262144, (x / 4096) % 64, (x / 64) % 64, x % 64)

/-- Reassembles four 6-bit sextets `(s₀, s₁, s₂, s₃)` into a 24-bit word. -/
def decode24 (s : Nat × Nat × Nat × Nat) : Nat :=
  ((s.1 * 64 + s.2.1) * 64 + s.2.2.1) * 64 + s.2.2.2

/-- 24-bit Base64 triplet round-trip (`base64_encode_blocks` / `base64_decode_blocks`): for every
    `x < 2^24`, all four sextets emitted by `encode24 x` are strictly `< 64` and `decode24 (encode24 x) = x`.
    Models: `include/fast_io_core_impl/codecvt/base64.h` (`base64_encode_blocks`, `base64_decode_blocks`) -/
theorem base64_triplet_sextet_roundtrip (x : Nat) (hx : x < 2 ^ 24) :
    let s := encode24 x
    s.1 < 64 ∧ s.2.1 < 64 ∧ s.2.2.1 < 64 ∧ s.2.2.2 < 64 ∧ decode24 s = x := by
  unfold encode24 decode24
  dsimp
  have hdm64 := Nat.div_add_mod x 64
  have hdm4096 := Nat.div_add_mod (x / 64) 64
  have hdm262144 := Nat.div_add_mod (x / 4096) 64
  have h4096 : (x / 64) / 64 = x / 4096 := by rw [Nat.div_div_eq_div_mul]
  have h262144 : (x / 4096) / 64 = x / 262144 := by rw [Nat.div_div_eq_div_mul]
  rw [h4096] at hdm4096
  rw [h262144] at hdm262144
  omega

/-- Byte-wise Base64 packing equivalence: splitting three bytes `(a, b, c) < 256` into four
    6-bit indices via bit shifts `(a >> 2, ((a & 3) << 4) | (b >> 4), ((b & 15) << 2) | (c >> 6), c & 63)`
    equals `encode24 ((a * 256 + b) * 256 + c)`, and decoding recovers `(a, b, c)`.
    Models: `include/fast_io_core_impl/codecvt/base64.h` (`base64_encode_blocks`, `base64_decode_blocks`) -/
theorem base64_three_bytes_to_four_sextets_equiv (a b c : Nat)
    (ha : a < 256) (hb : b < 256) (hc : c < 256) :
    let s0 := a / 4
    let s1 := (a % 4) * 16 + b / 16
    let s2 := (b % 16) * 4 + c / 64
    let s3 := c % 64
    let w := (a * 256 + b) * 256 + c
    encode24 w = (s0, s1, s2, s3) ∧
    ((s0 * 4 + s1 / 16 = a) ∧
     ((s1 % 16) * 16 + s2 / 4 = b) ∧
     ((s2 % 4) * 64 + s3 = c)) := by
  unfold encode24
  have hw_lt : (a * 256 + b) * 256 + c < 2 ^ 24 := by omega
  have hq0 : ((a * 256 + b) * 256 + c) / 262144 = a / 4 := by omega
  have hq1 : (((a * 256 + b) * 256 + c) / 4096) % 64 = (a % 4) * 16 + b / 16 := by omega
  have hq2 : (((a * 256 + b) * 256 + c) / 64) % 64 = (b % 16) * 4 + c / 64 := by omega
  have hq3 : ((a * 256 + b) * 256 + c) % 64 = c % 64 := by omega
  refine ⟨?_, ?_⟩
  · simp [hq0, hq1, hq2, hq3]
  · refine ⟨by omega, by omega, by omega⟩

/-- Canonical `=` pad character count (`base64_encode::finish`): `padCount (n % 3)` equals `0` for
    aligned inputs (`n % 3 = 0`), `2` when `1` byte remains, and `1` when `2` bytes remain,
    so the final emitted quartet always spans 4 ASCII characters.
    Models: `include/fast_io_core_impl/codecvt/base64.h` (`base64_encode`) -/
theorem base64_padding_count_mod3 (n : Nat) :
    let rem := n % 3
    let pad := if rem = 0 then 0 else 3 - rem
    let active := if rem = 0 then 0 else rem + 1
    (rem = 0 → pad = 0 ∧ active = 0) ∧
    (rem ≠ 0 → active + pad = 4) ∧
    3 * ((n + 2) / 3) = n + pad := by
  intro rem pad active
  have hrem : rem < 3 := Nat.mod_lt n (by decide)
  have hdm := Nat.div_add_mod n 3
  have hdm2 := Nat.div_add_mod (n + 2) 3
  have hmod2 : (n + 2) % 3 < 3 := Nat.mod_lt (n + 2) (by decide)
  have hrem_cases : rem = 0 ∨ rem = 1 ∨ rem = 2 := by omega
  rcases hrem_cases with h0 | h1 | h2
  · have hm2 : (n + 2) % 3 = 2 := by omega
    refine ⟨?_, ?_, ?_⟩ <;> simp [pad, active, h0] <;> omega
  · have hm2 : (n + 2) % 3 = 0 := by omega
    refine ⟨?_, ?_, ?_⟩ <;> simp [pad, active, h1] <;> omega
  · have hm2 : (n + 2) % 3 = 1 := by omega
    refine ⟨?_, ?_, ?_⟩ <;> simp [pad, active, h2] <;> omega

/-- Sextet decoding injectivity: two valid 6-bit Base64 quartets `(a₀, a₁, a₂, a₃)` and
    `(b₀, b₁, b₂, b₃)` decode to the same 24-bit word iff they are componentwise identical.
    Models: `include/fast_io_core_impl/codecvt/base64.h` (`base64_decode_blocks`, `base64_inverse`) -/
theorem base64_decode_sextets_injective
    (a₀ a₁ a₂ a₃ b₀ b₁ b₂ b₃ : Nat)
    (ha : a₀ < 64 ∧ a₁ < 64 ∧ a₂ < 64 ∧ a₃ < 64)
    (hb : b₀ < 64 ∧ b₁ < 64 ∧ b₂ < 64 ∧ b₃ < 64)
    (heq : decode24 (a₀, a₁, a₂, a₃) = decode24 (b₀, b₁, b₂, b₃)) :
    a₀ = b₀ ∧ a₁ = b₁ ∧ a₂ = b₂ ∧ a₃ = b₃ := by
  unfold decode24 at heq
  dsimp at heq
  omega

end FastIo.Numeric.Base64
