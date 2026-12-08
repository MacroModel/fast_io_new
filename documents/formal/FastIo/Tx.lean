/-
  ============================================================================
  FastIo.Tx: Transactional I/O (`atomic_record`), All-or-Nothing Commit Invariant,
  CRC32C-Framed `write_batch` Length Accounting, Savepoint Rollback, & CRC Masking
  ============================================================================
-/

namespace FastIo.Tx

/-- Byte-addressed storage model of bounded capacity `size` for `atomic_record`. -/
structure TxStorage where
  size : Nat
  mem : Nat → UInt8

/-- Result of attempting an atomic record write `[off, off + payload.length)` on `TxStorage`. -/
def atomicRecordWrite (st : TxStorage) (off : Nat) (payload : List UInt8) :
    Bool × TxStorage :=
  if off + payload.length ≤ st.size then
    let mem' := fun addr =>
      if h : off ≤ addr ∧ addr < off + payload.length then
        payload[addr - off]'(by omega)
      else
        st.mem addr
    (true, { size := st.size, mem := mem' })
  else
    (false, st)

/-- All-or-nothing `atomic_record` invariant: either `off + payload.length ≤ st.size` and every
    byte in `[off, off + payload.length)` equals `payload` while bytes outside remain unchanged,
    or the write fails cleanly and `st'.mem` equals `st.mem` everywhere (zero partial commit).
    Models: `include/fast_io_core_impl/concepts/transactional_io.h` (`atomic_record`), `include/fast_io_core_impl/operations/transactional/impl.h` (`rollback_guard`, `pprint_tx_endpoint_impl`) -/
theorem atomic_record_all_or_nothing (st : TxStorage) (off : Nat) (payload : List UInt8) :
    let (ok, st') := atomicRecordWrite st off payload
    (ok = true →
      off + payload.length ≤ st.size ∧
      (∀ i (hi : i < payload.length), st'.mem (off + i) = payload[i]'hi) ∧
      (∀ addr, addr < off ∨ off + payload.length ≤ addr → st'.mem addr = st.mem addr)) ∧
    (ok = false → st' = st) := by
  unfold atomicRecordWrite
  by_cases hfit : off + payload.length ≤ st.size
  · simp [hfit]
    refine ⟨?_, ?_⟩
    · intro i hi
      simp [hi]
    · intro addr hout hin
      omega
  · simp [hfit]

/-- Operations appended to `tx::basic_write_batch`: `put` (tag 1 + two le32 lengths + key + val)
    or `erase` (tag 0 + one le32 length + key). -/
inductive BatchOp where
  | put : Nat → Nat → BatchOp
  | erase : Nat → BatchOp

/-- Wire byte size of a single serialized record in `basic_write_batch`. -/
def BatchOp.wireBytes : BatchOp → Nat
  | .put kLen vLen => 9 + kLen + vLen
  | .erase kLen => 5 + kLen

/-- Abstract state of `tx::basic_write_batch` with fixed 12-byte CRC32C frame header. -/
structure BatchState where
  totalBytes : Nat
  recCount : Nat
  hdrValid : 12 ≤ totalBytes

/-- Appends one batch operation to `BatchState`. -/
def appendBatchOp (b : BatchState) (op : BatchOp) : BatchState :=
  { totalBytes := b.totalBytes + op.wireBytes
    recCount := b.recCount + 1
    hdrValid := by have h := b.hdrValid; omega }

/-- Payload bytes of a `BatchState` (`totalBytes - 12`). -/
def BatchState.payloadBytes (b : BatchState) : Nat :=
  b.totalBytes - 12

/-- `tx::write_batch` frame length accounting: starting from the 12-byte frame header and
    appending `ops`, total frame length equals `12 + sum(wireBytes)`, `record_count = ops.length`,
    and the verified header payload length `totalBytes - 12` matches exact appended payload bytes.
    Models: `include/fast_io_core_impl/operations/transactional/impl.h` (`basic_write_batch`, `verify_write_batch_frame_impl`) -/
theorem write_batch_frame_length_accounting (ops : List BatchOp) :
    let init : BatchState := { totalBytes := 12, recCount := 0, hdrValid := by decide }
    let final := ops.foldl appendBatchOp init
    final.totalBytes = 12 + final.payloadBytes ∧
    final.recCount = ops.length ∧
    final.payloadBytes = (ops.map BatchOp.wireBytes).foldl (· + ·) 0 := by
  suffices h : ∀ (b : BatchState) (acc : Nat),
      b.totalBytes = 12 + b.payloadBytes →
      let res := ops.foldl appendBatchOp b
      res.totalBytes = 12 + res.payloadBytes ∧
      res.recCount = b.recCount + ops.length ∧
      res.payloadBytes + acc = b.payloadBytes + (ops.map BatchOp.wireBytes).foldl (· + ·) acc by
    have h0 := h { totalBytes := 12, recCount := 0, hdrValid := by decide } 0 (by decide)
    simp only [BatchState.payloadBytes] at h0 ⊢
    simpa using h0
  intro b acc hb
  induction ops generalizing b acc with
  | nil =>
    simp [BatchState.payloadBytes] at hb ⊢
    omega
  | cons op rest ih =>
    dsimp [List.foldl, List.map]
    have hb' : (appendBatchOp b op).totalBytes = 12 + (appendBatchOp b op).payloadBytes := by
      simp [appendBatchOp, BatchState.payloadBytes]
      have hv := b.hdrValid
      omega
    have hrec := ih (appendBatchOp b op) (acc + op.wireBytes) hb'
    simp [appendBatchOp, BatchState.payloadBytes] at hrec ⊢
    have hv := b.hdrValid
    omega

/-- `write_batch_savepoint` snapshot and `rollback_to` invariant: appending arbitrary operations
    after capturing a savepoint `sp` and rolling back to `sp` restores the exact byte offset and
    record count recorded at `sp`.
    Models: `include/fast_io_core_impl/concepts/transactional_io.h` (`write_batch_savepoint`), `include/fast_io_core_impl/operations/transactional/impl.h` (`basic_write_batch`) -/
theorem write_batch_savepoint_rollback_inv (b : BatchState) (ops : List BatchOp) :
    let sp := (b.totalBytes, b.recCount)
    let after := ops.foldl appendBatchOp b
    let rolledBack : BatchState :=
      if sp.1 ≤ after.totalBytes then
        { totalBytes := sp.1, recCount := sp.2, hdrValid := b.hdrValid }
      else after
    sp.1 ≤ after.totalBytes ∧
    rolledBack.totalBytes = b.totalBytes ∧
    rolledBack.recCount = b.recCount := by
  have hmono : ∀ (s : BatchState), s.totalBytes ≤ (ops.foldl appendBatchOp s).totalBytes := by
    intro s
    induction ops generalizing s with
    | nil => exact Nat.le_refl _
    | cons op rest ih =>
      have hstep : s.totalBytes ≤ (appendBatchOp s op).totalBytes := by
        simp [appendBatchOp]
      exact Nat.le_trans hstep (ih (appendBatchOp s op))
  have hle : b.totalBytes ≤ (ops.foldl appendBatchOp b).totalBytes := hmono b
  simp [hle]

/-- Durability levels ordered from weakest (`none`) to strongest (`pmemPersist`). -/
def durabilityRank : Nat → Nat
  | n => n

/-- Compile-time `tx_spec` wrapper configuration (`atomicRecord`, `batchCommit`, `durability`). -/
structure TxSpec where
  atomicRecord : Bool
  batchCommit : Bool
  durability : Nat
  deriving DecidableEq

/-- Merges nested `mnp::tx::*` wrappers via `Spec | InnerSpec`. -/
def mergeTxSpec (a b : TxSpec) : TxSpec :=
  { atomicRecord := a.atomicRecord || b.atomicRecord
    batchCommit := a.batchCommit || b.batchCommit
    durability := max a.durability b.durability }

/-- Nested `tx_spec` composition is associative and idempotent on both semantic flags and
    durability lattice height (`extract_tx_spec`).
    Models: `include/fast_io_core_impl/concepts/transactional_io.h` (`tx_spec`, `extract_tx_spec`) -/
theorem tx_spec_merge_associative_idempotent (a b c : TxSpec) :
    mergeTxSpec (mergeTxSpec a b) c = mergeTxSpec a (mergeTxSpec b c) ∧
    mergeTxSpec a a = a := by
  constructor
  · cases a; cases b; cases c
    simp [mergeTxSpec, Bool.or_assoc, Nat.max_assoc]
  · cases a
    simp [mergeTxSpec, Bool.or_self]

/-- LevelDB/RocksDB 32-bit CRC32C masking (`((crc >> 15) | (crc << 17)) + 0xa282ead8` mod `2^32`). -/
def maskCrc32c (crc : Nat) : Nat :=
  let rot := (crc / 32768) + (crc % 32768) * 131072
  (rot + 0xa282ead8) % 2 ^ 32

/-- Exact inverse unmasking (`((masked - 0xa282ead8) >> 17) | ((masked - 0xa282ead8) << 15)`). -/
def unmaskCrc32c (masked : Nat) : Nat :=
  let rot := (masked + 2 ^ 32 - 0xa282ead8 % 2 ^ 32) % 2 ^ 32
  (rot / 131072) + (rot % 131072) * 32768

/-- Round-trip invertibility of 32-bit CRC32C masking used in `tx::write_batch` frame verification:
    for any 32-bit digest `crc < 2 ^ 32`, `unmaskCrc32c (maskCrc32c crc) = crc`.
    Models: `include/fast_io_core_impl/operations/transactional/isa_persist_crc32c.h` (`mask_crc32c`, `unmask_crc32c`), `include/fast_io_core_impl/operations/transactional/impl.h` (`verify_write_batch_frame_impl`) -/
theorem crc32c_mask_unmask_roundtrip (crc : Nat) (hc : crc < 2 ^ 32) :
    unmaskCrc32c (maskCrc32c crc) = crc := by
  unfold unmaskCrc32c maskCrc32c
  let q := crc / 32768
  let r := crc % 32768
  have hdiv : q * 32768 + r = crc := by
    rw [Nat.mul_comm]
    exact Nat.div_add_mod crc 32768
  have hr : r < 32768 := Nat.mod_lt crc (by decide)
  have hq : q < 131072 := by omega
  have hrot_lt : q + r * 131072 < 2 ^ 32 := by omega
  have hsub : ((q + r * 131072 + 0xa282ead8) % 2 ^ 32 + 2 ^ 32 - 0xa282ead8 % 2 ^ 32) % 2 ^ 32 =
      q + r * 131072 := by
    omega
  change (( ( (q + r * 131072 + 0xa282ead8) % 2 ^ 32 + 2 ^ 32 - 0xa282ead8 % 2 ^ 32 ) % 2 ^ 32 ) / 131072) +
    (( ( (q + r * 131072 + 0xa282ead8) % 2 ^ 32 + 2 ^ 32 - 0xa282ead8 % 2 ^ 32 ) % 2 ^ 32 ) % 131072) * 32768 = crc
  rw [hsub]
  have hp : 0 < 131072 := by decide
  have hdiv2 : (q + r * 131072) / 131072 = r := by
    rw [Nat.add_mul_div_right q r hp, Nat.div_eq_of_lt hq, Nat.zero_add]
  have hmod2 : (q + r * 131072) % 131072 = q := by
    rw [Nat.add_mul_mod_self_right, Nat.mod_eq_of_lt hq]
  rw [hdiv2, hmod2]
  omega

end FastIo.Tx
