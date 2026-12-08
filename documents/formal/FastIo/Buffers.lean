/-
  ============================================================================
  FastIo.Buffers: Stream Put-Area Bounds, Reserve/Commit Protocol Safety,
  Bounded Zero-CPO Refresh, & SIMD Padded Input Region Overread Safety
  ============================================================================
-/

namespace FastIo.Buffers

/-- Put-area state modeling `obuffer_begin`, `obuffer_curr`, and `obuffer_end`. -/
structure PutArea where
  begPtr : Nat
  currPtr : Nat
  endPtr : Nat
  valid : begPtr ≤ currPtr ∧ currPtr ≤ endPtr

/-- Remaining writable space in the active put area. -/
def PutArea.avail (p : PutArea) : Nat := p.endPtr - p.currPtr

/-- Total byte capacity of the put area. -/
def PutArea.capacity (p : PutArea) : Nat := p.endPtr - p.begPtr

/-- Reserve protocol memory safety: if `curr + maxReserve ≤ endPtr` and a leaf formatter
    writes `written ≤ maxReserve` code units, the advanced cursor stays within `endPtr` and
    exact remaining space shrinks by `written`.
    Models: `include/fast_io_core_impl/buffer_view.h` (`output_stream_try_reserve_define`, `output_stream_commit_reserved_define`), `include/fast_io_freestanding_impl/io_buffer/output.h` -/
theorem reserve_write_bounds_safe (curr maxReserve written endPtr : Nat)
    (h_cap : curr + maxReserve ≤ endPtr)
    (h_len : written ≤ maxReserve) :
    curr + written ≤ endPtr ∧
    endPtr - (curr + written) + written = endPtr - curr := by
  omega

/-- Committing a reserved slice of `written ≤ req` bytes when `req ≤ p.avail` preserves the
    put-area cursor invariant `begPtr ≤ currPtr' ≤ endPtr` and conserves free plus written bytes.
    Models: `include/fast_io_freestanding_impl/io_buffer/output.h` (`output_stream_try_reserve_define`, `output_stream_commit_reserved_define`) -/
theorem commit_reserved_preserves_put_area (p : PutArea) (req written : Nat)
    (h_req : req ≤ p.avail) (h_written : written ≤ req) :
    let p' : PutArea :=
      { begPtr := p.begPtr
        currPtr := p.currPtr + written
        endPtr := p.endPtr
        valid := by
          have hv := p.valid
          unfold PutArea.avail at h_req
          omega }
    p'.avail + written = p.avail ∧ p.currPtr ≤ p'.currPtr ∧ p'.currPtr ≤ p.endPtr := by
  have hv := p.valid
  unfold PutArea.avail at *
  dsimp
  omega

/-- Single-pass bounded put-area refresh sufficiency: when `total ≤ p.capacity` cannot fit in
    `p.avail`, flushing resets `currPtr' = begPtr`, guaranteeing `total ≤ p'.avail` on retry.
    Models: `include/fast_io_core_impl/operations/printimpl/print_freestanding.h` (`print_semantic_try_zero_cpo_bounded_put_area`) -/
theorem bounded_put_area_refresh_sufficient (p : PutArea) (total : Nat)
    (h_cap : total ≤ p.capacity) :
    let refreshed : PutArea :=
      { begPtr := p.begPtr
        currPtr := p.begPtr
        endPtr := p.endPtr
        valid := by
          have hv := p.valid
          omega }
    total ≤ refreshed.avail := by
  unfold PutArea.capacity PutArea.avail at *
  dsimp
  exact h_cap

/-- SIMD padded contiguous input safety: on a `basic_padded_iregion_view` of logical size `len`
    with physical padding `pad ≥ simdWidth`, every vector load starting at `pos < len` stays
    strictly inside the allocated buffer `[0, len + pad)`.
    Models: `include/fast_io_core_impl/region_view.h` (`basic_padded_iregion_view`, `region_input_padding_define`), `include/fast_io_hosted/file_loaders/posix_file_loader.h` (`padded_iregion_view`) -/
theorem padded_simd_load_safe (pos len pad simdWidth : Nat)
    (h_pos : pos < len) (h_pad : simdWidth ≤ pad) :
    pos + simdWidth < len + pad := by
  omega

/-- Sequential two-slice buffer append conservation: writing `n₁` then `n₂` units into an
    `obuffer` with `n₁ + n₂ ≤ p.avail` leaves `p.avail - (n₁ + n₂)` remaining capacity.
    Models: `include/fast_io_core_impl/buffer_view.h` (`basic_obuffer_view`, `write`) -/
theorem buffer_slice_append_conservation (p : PutArea) (n₁ n₂ : Nat)
    (h_fit : n₁ + n₂ ≤ p.avail) :
    let avail₁ := p.avail - n₁
    let avail₂ := avail₁ - n₂
    avail₂ + n₁ + n₂ = p.avail := by
  dsimp
  omega

end FastIo.Buffers
