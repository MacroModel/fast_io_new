/-
  ============================================================================
  FastIo.Numeric.Utf8: UTF-8 Scalar Width & Monotonicity, Exhaustive 256-Byte
  Lead-Byte Tag Classification, UTF-16 Surrogate Exclusion, & Surrogate Round-Trip
  ============================================================================
-/

namespace FastIo.Numeric.Utf8

/-- UTF-8 byte length required for scalar value `cp` (`unicode_width<char8_t>`). -/
def utf8ByteLen (cp : Nat) : Nat :=
  if cp < 0x80 then 1
  else if cp < 0x800 then 2
  else if cp < 0x10000 then 3
  else 4

/-- Exact UTF-8 scalar width bounds (`1 ≤ utf8ByteLen cp ≤ 4`) and branch-free sum equivalence
    with `1 + (cp ≥ 0x80) + (cp ≥ 0x800) + (cp ≥ 0x10000)` (`unicode_width`).
    Models: `include/fast_io_core_impl/codecvt/unicode.h` (`unicode_width`) -/
theorem utf8_width_range (cp : Nat) :
    1 ≤ utf8ByteLen cp ∧ utf8ByteLen cp ≤ 4 ∧
    utf8ByteLen cp =
      1 + (if 0x80 ≤ cp then 1 else 0) + (if 0x800 ≤ cp then 1 else 0) + (if 0x10000 ≤ cp then 1 else 0) := by
  unfold utf8ByteLen
  by_cases h1 : cp < 0x80 <;> by_cases h2 : cp < 0x800 <;> by_cases h3 : cp < 0x10000 <;>
    simp [h1, h2, h3] <;> omega

/-- Monotonicity of UTF-8 byte length: larger scalar values never require fewer UTF-8 bytes.
    Models: `include/fast_io_core_impl/codecvt/unicode.h` (`unicode_width`) -/
theorem utf8_width_monotone (cp₁ cp₂ : Nat) (hle : cp₁ ≤ cp₂) :
    utf8ByteLen cp₁ ≤ utf8ByteLen cp₂ := by
  unfold utf8ByteLen
  by_cases h1 : cp₁ < 0x80 <;> by_cases h2 : cp₁ < 0x800 <;> by_cases h3 : cp₁ < 0x10000 <;>
  by_cases g1 : cp₂ < 0x80 <;> by_cases g2 : cp₂ < 0x800 <;> by_cases g3 : cp₂ < 0x10000 <;>
    simp [h1, h2, h3, g1, g2, g3] <;> omega

/-- RFC 3629 / `unicode_decode` lead-byte classification tag. -/
inductive LeadClass where
  | one : LeadClass
  | two : LeadClass
  | three : LeadClass
  | four : LeadClass
  | invalidOrCont : LeadClass
  deriving DecidableEq

/-- Expected sequence byte count for a `LeadClass`. -/
def LeadClass.width : LeadClass → Nat
  | .one => 1
  | .two => 2
  | .three => 3
  | .four => 4
  | .invalidOrCont => 0

/-- Classifies any byte `b` as a UTF-8 lead byte (`1..4`) or continuation/illegal lead (`0`). -/
def classifyLeadByte (b : UInt8) : LeadClass :=
  if b < 0x80 then .one
  else if b < 0xC2 then .invalidOrCont
  else if b < 0xE0 then .two
  else if b < 0xF0 then .three
  else if b ≤ 0xF4 then .four
  else .invalidOrCont

/-- Bit-mask specification of RFC 3629 valid UTF-8 lead tags across all 256 byte values. -/
def specLeadWidth (b : UInt8) : Nat :=
  if (b &&& 0x80) == 0 then 1
  else if (b &&& 0xE0) == 0xC0 then (if b < 0xC2 then 0 else 2)
  else if (b &&& 0xF0) == 0xE0 then 3
  else if (b &&& 0xF8) == 0xF0 then (if b > 0xF4 then 0 else 4)
  else 0

/-- Exhaustive 256-value equivalence between `unicode_decode`'s range check `classifyLeadByte`
    and UTF-8 bit-prefix masking `specLeadWidth`, rejecting continuation bytes (`0x80..0xBF`),
    overlong leads (`0xC0..0xC1`), and out-of-range leads (`0xF5..0xFF`).
    Models: `include/fast_io_core_impl/codecvt/unicode.h` (`unicode_decode`) -/
theorem utf8_lead_byte_classifies_length :
    ∀ b : UInt8, (classifyLeadByte b).width = specLeadWidth b := by
  decide

/-- First emitted UTF-8 byte for any valid Unicode scalar `cp ≤ 0x10FFFF` (`unicode_emit`). -/
def emitUtf8LeadByte (cp : Nat) : UInt8 :=
  let w := utf8ByteLen cp
  if w = 1 then UInt8.ofNat cp
  else if w = 2 then UInt8.ofNat (0xC0 + cp / 64)
  else if w = 3 then UInt8.ofNat (0xE0 + cp / 4096)
  else UInt8.ofNat (0xF0 + cp / 262144)

private theorem toNat_ofNat_lt (n : Nat) (hn : n < 256) :
    (UInt8.ofNat n).toNat = n := by
  change n % 256 = n
  exact Nat.mod_eq_of_lt hn

/-- Encode-decode lead-byte consistency: for every valid scalar value `cp ≤ 0x10FFFF`, the lead
    byte emitted by `unicode_emit` classifies via `classifyLeadByte` to the exact width
    `utf8ByteLen cp`.
    Models: `include/fast_io_core_impl/codecvt/unicode.h` (`unicode_emit`, `unicode_decode`, `unicode_width`) -/
theorem utf8_encode_decode_lead_consistent (cp : Nat) (hcp : cp ≤ 0x10FFFF) :
    (classifyLeadByte (emitUtf8LeadByte cp)).width = utf8ByteLen cp := by
  unfold emitUtf8LeadByte utf8ByteLen classifyLeadByte LeadClass.width
  by_cases h1 : cp < 0x80
  · simp only [h1, ite_true]
    have hb : (UInt8.ofNat cp).toNat = cp := toNat_ofNat_lt cp (by omega)
    have hlt80 : UInt8.ofNat cp < 0x80 := by
      change (UInt8.ofNat cp).toNat < (0x80 : UInt8).toNat
      rw [hb]; decide
    simp [hlt80]
  · by_cases h2 : cp < 0x800
    · simp only [h1, h2, ite_false, ite_true]
      have hb : (UInt8.ofNat (0xC0 + cp / 64)).toNat = 0xC0 + cp / 64 :=
        toNat_ofNat_lt _ (by omega)
      have hge80 : ¬(UInt8.ofNat (0xC0 + cp / 64) < 0x80) := by
        change ¬((UInt8.ofNat (0xC0 + cp / 64)).toNat < (0x80 : UInt8).toNat); omega
      have hgeC2 : ¬(UInt8.ofNat (0xC0 + cp / 64) < 0xC2) := by
        change ¬((UInt8.ofNat (0xC0 + cp / 64)).toNat < (0xC2 : UInt8).toNat); omega
      have hltE0 : UInt8.ofNat (0xC0 + cp / 64) < 0xE0 := by
        change (UInt8.ofNat (0xC0 + cp / 64)).toNat < (0xE0 : UInt8).toNat; omega
      rw [if_neg hge80, if_neg hgeC2, if_pos hltE0]
    · by_cases h3 : cp < 0x10000
      · simp only [h1, h2, h3, ite_false, ite_true]
        have hb : (UInt8.ofNat (0xE0 + cp / 4096)).toNat = 0xE0 + cp / 4096 :=
          toNat_ofNat_lt _ (by omega)
        have hge80 : ¬(UInt8.ofNat (0xE0 + cp / 4096) < 0x80) := by
          change ¬((UInt8.ofNat (0xE0 + cp / 4096)).toNat < (0x80 : UInt8).toNat); omega
        have hgeC2 : ¬(UInt8.ofNat (0xE0 + cp / 4096) < 0xC2) := by
          change ¬((UInt8.ofNat (0xE0 + cp / 4096)).toNat < (0xC2 : UInt8).toNat); omega
        have hgeE0 : ¬(UInt8.ofNat (0xE0 + cp / 4096) < 0xE0) := by
          change ¬((UInt8.ofNat (0xE0 + cp / 4096)).toNat < (0xE0 : UInt8).toNat); omega
        have hltF0 : UInt8.ofNat (0xE0 + cp / 4096) < 0xF0 := by
          change (UInt8.ofNat (0xE0 + cp / 4096)).toNat < (0xF0 : UInt8).toNat; omega
        rw [if_neg hge80, if_neg hgeC2, if_neg hgeE0, if_pos hltF0]
      · simp only [h1, h2, h3, ite_false]
        have hb : (UInt8.ofNat (0xF0 + cp / 262144)).toNat = 0xF0 + cp / 262144 :=
          toNat_ofNat_lt _ (by omega)
        have hge80 : ¬(UInt8.ofNat (0xF0 + cp / 262144) < 0x80) := by
          change ¬((UInt8.ofNat (0xF0 + cp / 262144)).toNat < (0x80 : UInt8).toNat); omega
        have hgeC2 : ¬(UInt8.ofNat (0xF0 + cp / 262144) < 0xC2) := by
          change ¬((UInt8.ofNat (0xF0 + cp / 262144)).toNat < (0xC2 : UInt8).toNat); omega
        have hgeE0 : ¬(UInt8.ofNat (0xF0 + cp / 262144) < 0xE0) := by
          change ¬((UInt8.ofNat (0xF0 + cp / 262144)).toNat < (0xE0 : UInt8).toNat); omega
        have hgeF0 : ¬(UInt8.ofNat (0xF0 + cp / 262144) < 0xF0) := by
          change ¬((UInt8.ofNat (0xF0 + cp / 262144)).toNat < (0xF0 : UInt8).toNat); omega
        have hleF4 : UInt8.ofNat (0xF0 + cp / 262144) ≤ 0xF4 := by
          change (UInt8.ofNat (0xF0 + cp / 262144)).toNat ≤ (0xF4 : UInt8).toNat; omega
        rw [if_neg hge80, if_neg hgeC2, if_neg hgeE0, if_neg hgeF0, if_pos hleF4]

/-- UTF-16 surrogate exclusion and `unicode_decode` 0xED guard: a 16-bit code unit `uc` is a
    UTF-16 surrogate (`is_utf16_surrogate`: `0xD800 ≤ uc ≤ 0xDFFF`) iff `0xD800 ≤ uc ∧ uc - 0xD800 < 2048`;
    furthermore, any 3-byte UTF-8 sequence `(0xED, b, c)` with `b < 0xA0` decodes strictly below `0xD800`.
    Models: `include/fast_io_core_impl/codecvt/utf.h` (`is_utf16_surrogate`, `get_utf_code_units`), `include/fast_io_core_impl/codecvt/unicode.h` (`unicode_decode`) -/
theorem utf16_surrogate_exclusion_and_u16_units (uc b c : Nat)
    (hb_cont : 0x80 ≤ b ∧ b < 0xA0) (_hc_cont : 0x80 ≤ c ∧ c ≤ 0xBF) :
    ((0xD800 ≤ uc ∧ uc ≤ 0xDFFF) ↔ (0xD800 ≤ uc ∧ uc - 0xD800 < 2048)) ∧
    ((0xED % 16) * 4096 + (b % 64) * 64 + (c % 64) < 0xD800) := by
  constructor <;> omega

/-- UTF-16 surrogate pair encode/decode round-trip (`unicode_emit` and `utf16_surrogate_to_utf32`):
    every astral scalar `0x10000 ≤ cp ≤ 0x10FFFF` splits into a valid high surrogate
    `[0xD800, 0xDBFF]` and low surrogate `[0xDC00, 0xDFFF]` that reassemble identically to `cp`.
    Models: `include/fast_io_core_impl/codecvt/utf.h` (`is_utf16_high_surrogate`, `is_utf16_low_surrogate`, `utf16_surrogate_to_utf32`), `include/fast_io_core_impl/codecvt/unicode.h` (`unicode_emit`, `unicode_decode`) -/
theorem utf16_surrogate_pair_roundtrip (cp : Nat)
    (hlo : 0x10000 ≤ cp) (hhi : cp ≤ 0x10FFFF) :
    let rem := cp - 0x10000
    let high := 0xD800 + rem / 1024
    let low := 0xDC00 + rem % 1024
    (0xD800 ≤ high ∧ high ≤ 0xDBFF) ∧
    (0xDC00 ≤ low ∧ low ≤ 0xDFFF) ∧
    0x10000 + (high - 0xD800) * 1024 + (low - 0xDC00) = cp := by
  intro rem high low
  have hdm := Nat.div_add_mod rem 1024
  refine ⟨by omega, by omega, by omega⟩

end FastIo.Numeric.Utf8
