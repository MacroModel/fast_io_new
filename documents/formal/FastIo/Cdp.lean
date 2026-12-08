/-
  ============================================================================
  FastIo.Cdp: Concept-Driven Instantiation Programming (CDP),
  Subsumption Partial Order, Pointer Convergence, Semantic Monoid, & 4-Quadrant Dispatch
  ============================================================================
-/

namespace FastIo.Cdp

/-- A concept predicate over a universe `Ty` of concrete C++ object types. -/
def ConceptPred (Ty : Type) := Ty → Prop

/-- Concept `C₁` subsumes `C₂` (`C₁` is at least as specific as `C₂`). -/
def Subsumes {Ty : Type} (C₁ C₂ : ConceptPred Ty) : Prop :=
  ∀ t : Ty, C₁ t → C₂ t

infix:50 " ≼ " => Subsumes

/-- Reflexivity of C++ concept subsumption: every concept `C` subsumes itself.
    Models: `include/fast_io_concept.h` (`printable_object`, `scannable_object`) -/
theorem subsumes_refl {Ty : Type} (C : ConceptPred Ty) : C ≼ C := by
  intro _ h
  exact h

/-- Transitivity of C++ concept subsumption along refinement chains.
    Models: `include/fast_io_concept.h` (`printable_object`, `reserve_printable`) -/
theorem subsumes_trans {Ty : Type} {C₁ C₂ C₃ : ConceptPred Ty}
    (h12 : C₁ ≼ C₂) (h23 : C₂ ≼ C₃) : C₁ ≼ C₃ := by
  intro t h1
  exact h23 t (h12 t h1)

/-- Unique minimal concept dispatch determinism: if two candidate CPO concepts `C₁` and `C₂`
    both accept `t` and each is minimal among satisfied candidates (`C₂ t → C₁ ≼ C₂` and
    `C₁ t → C₂ ≼ C₁`), then `C₁` and `C₂` are extensionally equivalent on every type `x` and
    yield identical subsumption status.
    Models: `include/fast_io_concept.h` (`io_print_forward`, `io_scan_forward`), `include/fast_io_core_impl/concepts/operation.h` (`status_io_print_forwardable`) -/
theorem unique_minimal_dispatch {Ty : Type}
    (C₁ C₂ : ConceptPred Ty) (t : Ty)
    (h1 : C₁ t) (h2 : C₂ t)
    (hmin1 : C₂ t → C₁ ≼ C₂)
    (hmin2 : C₁ t → C₂ ≼ C₁) :
    (∀ x : Ty, C₁ x ↔ C₂ x) ∧ (C₁ ≼ C₂) ∧ (C₂ ≼ C₁) := by
  have h12 : C₁ ≼ C₂ := hmin1 h2
  have h21 : C₂ ≼ C₁ := hmin2 h1
  refine ⟨fun x => ⟨h12 x, h21 x⟩, h12, h21⟩

/-- Pointer-converging canonicalization (`decay : Wrapper → Leaf` with right-inverse `embed`)
    collapses `N` wrappers into a small canonical kernel carrier such as `basic_iregion_view`
    or `basic_obuffer_view_ref`. -/
structure PointerConvergence (Wrapper Leaf : Type) where
  decay : Wrapper → Leaf
  embed : Leaf → Wrapper
  idempotent : ∀ l : Leaf, decay (embed l) = l

/-- Pointer convergence template instantiation saving: for `nTypes ≥ 2` wrapper types and
    `mAlgos ≥ 2` formatting/I/O algorithms, linear `N + M` instantiation never exceeds `N * M`.
    Models: `include/fast_io_core_impl/region_view.h` (`basic_iregion_view`), `include/fast_io_core_impl/buffer_view.h` (`basic_obuffer_view_ref`) -/
theorem pointer_convergence_instantiation_saving (nTypes mAlgos : Nat)
    (hn : 2 ≤ nTypes) (hm : 2 ≤ mAlgos) :
    nTypes + mAlgos ≤ nTypes * mAlgos := by
  cases Nat.le_total nTypes mAlgos with
  | inl _ =>
    have h1 : nTypes + mAlgos ≤ 2 * mAlgos := by omega
    have h2 : 2 * mAlgos ≤ nTypes * mAlgos := Nat.mul_le_mul_right mAlgos hn
    exact Nat.le_trans h1 h2
  | inr _ =>
    have h1 : nTypes + mAlgos ≤ 2 * nTypes := by omega
    have h2 : 2 * nTypes ≤ mAlgos * nTypes := Nat.mul_le_mul_right nTypes hm
    rw [Nat.mul_comm mAlgos nTypes] at h2
    exact Nat.le_trans h1 h2

/-- Semantic manipulator AST (`io_null`, `leaf`, `pack`, `cond`) normalized before dispatch. -/
inductive PrintAst (Tok : Type) where
  | null : PrintAst Tok
  | leaf : Tok → PrintAst Tok
  | pack : PrintAst Tok → PrintAst Tok → PrintAst Tok
  | cond : Bool → PrintAst Tok → PrintAst Tok → PrintAst Tok

/-- Flattens a semantic AST into active leaf tokens, erasing `io_null` and unchosen `cond` arms. -/
def flattenAst {Tok : Type} : PrintAst Tok → List Tok
  | .null => []
  | .leaf x => [x]
  | .pack a b => flattenAst a ++ flattenAst b
  | .cond true a _ => flattenAst a
  | .cond false _ b => flattenAst b

/-- Direct recursive spelling of a semantic AST into a monoid of byte/char chunks. -/
def evalAst {Tok : Type} (spell : Tok → List UInt8) : PrintAst Tok → List UInt8
  | .null => []
  | .leaf x => spell x
  | .pack a b => evalAst spell a ++ evalAst spell b
  | .cond true a _ => evalAst spell a
  | .cond false _ b => evalAst spell b

private theorem foldr_spell_append {Tok : Type} (spell : Tok → List UInt8) (xs ys : List Tok) :
    (xs ++ ys).foldr (fun t acc => spell t ++ acc) [] =
    xs.foldr (fun t acc => spell t ++ acc) [] ++ ys.foldr (fun t acc => spell t ++ acc) [] := by
  induction xs with
  | nil => rfl
  | cons h t ih => simp [List.foldr_cons, ih, List.append_assoc]

/-- Lossless semantic manipulator flattening: flattening `mnp::pack`, `mnp::cond`, and
    `mnp::io_null` prior to buffer dispatch preserves exact output and obeys monoid unit laws.
    Models: `include/fast_io_core_impl/manipulators/pack.h` (`is_pure_io_device_not_printable_impl`), `include/fast_io_core_impl/operations/semantic_composition.h` (`parse_by_scan_semantic_pack_impl`) -/
theorem semantic_pack_monoid_homomorphism {Tok : Type} (spell : Tok → List UInt8)
    (a : PrintAst Tok) :
    evalAst spell a = (flattenAst a).foldr (fun t acc => spell t ++ acc) [] ∧
    flattenAst (.pack .null a) = flattenAst a ∧
    flattenAst (.pack a .null) = flattenAst a := by
  refine ⟨?_, ?_, ?_⟩
  · induction a with
    | null => rfl
    | leaf x => simp [evalAst, flattenAst]
    | pack x y ihx ihy =>
      simp only [evalAst, flattenAst, foldr_spell_append, ihx, ihy]
    | cond b x y ihx ihy =>
      cases b <;> simp [evalAst, flattenAst, ihx, ihy]
  · simp [flattenAst]
  · simp [flattenAst]

/-- Orthogonal 4-quadrant disjoint partition of `(Sync / mnp::async) × (Serial / mnp::parallel*)`:
    every call site selects at least one and at most one dispatch quadrant without ambiguity.
    Models: `include/fast_io_hosted/async/parallel_coro.h` (`issuer_safe_parallel_awaiter`), `include/fast_io_core_impl/manipulators/pack.h` -/
theorem io_four_quadrant_exact_partition (hasAsync hasParallel : Bool) :
    let q00 := (!hasAsync) && (!hasParallel)
    let q01 := (!hasAsync) && hasParallel
    let q10 := hasAsync && (!hasParallel)
    let q11 := hasAsync && hasParallel
    (q00 || q01 || q10 || q11) = true ∧
    ((q00 && q01) = false) ∧ ((q00 && q10) = false) ∧ ((q00 && q11) = false) ∧
    ((q01 && q10) = false) ∧ ((q01 && q11) = false) ∧ ((q10 && q11) = false) := by
  cases hasAsync <;> cases hasParallel <;> decide

/-- Annotated operand AST carrying nested `mnp::async`, `mnp::parallel*`, and `subregion` tags. -/
inductive AnnotatedOperand where
  | raw : AnnotatedOperand
  | asyncWrap : AnnotatedOperand → AnnotatedOperand
  | parallelWrap : AnnotatedOperand → AnnotatedOperand
  | subregionWrap : AnnotatedOperand → AnnotatedOperand

/-- Extracts whether an `mnp::async` wrapper appears anywhere in the decorator stack. -/
def containsAsync : AnnotatedOperand → Bool
  | .raw => false
  | .asyncWrap _ => true
  | .parallelWrap x => containsAsync x
  | .subregionWrap x => containsAsync x

/-- Extracts whether an `mnp::parallel*` wrapper appears anywhere in the decorator stack. -/
def containsParallel : AnnotatedOperand → Bool
  | .raw => false
  | .asyncWrap x => containsParallel x
  | .parallelWrap _ => true
  | .subregionWrap x => containsParallel x

/-- Commutative nesting equivalence of `mnp::async` and `mnp::parallel*`: wrapping in either
    order yields the identical `(true, true)` Quadrant `(1, 1)` intent pair across any operand `x`.
    Models: `include/fast_io_hosted/async/parallel_coro.h` (`issuer_safe_parallel_awaiter`, `submit_compute`) -/
theorem mnp_async_parallel_nesting_commutes (x : AnnotatedOperand) :
    (containsAsync (.asyncWrap (.parallelWrap x)), containsParallel (.asyncWrap (.parallelWrap x))) =
    (containsAsync (.parallelWrap (.asyncWrap x)), containsParallel (.parallelWrap (.asyncWrap x))) ∧
    containsAsync (.asyncWrap (.parallelWrap x)) = true ∧
    containsParallel (.asyncWrap (.parallelWrap x)) = true := by
  simp [containsAsync, containsParallel]

end FastIo.Cdp
