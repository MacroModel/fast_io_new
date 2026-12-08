/-
  ============================================================================
  FastIo.Async: Submission/Completion Ring Batching, Causal Partial-Order
  Observation Points, Monotonic Status Transitions, Single-Issuer Coroutine Safety,
  Elastic Blocking-I/O Compensation, & Ping-Pong Double-Buffer Disjointness
  ============================================================================
-/

namespace FastIo.Async

/-- Number of batched ring submission syscalls (`io_uring_enter` / `NtSubmitIoRing` / `kevent`)
    required to submit `nOps` operations on a ring of queue depth `qDepth`. -/
def ringBatchSyscalls (nOps qDepth : Nat) : Nat :=
  (nOps + qDepth - 1) / qDepth

/-- `submission_completion_ring` batching syscall reduction: for queue depth `qDepth ≥ 2` and
    `nOps ≥ qDepth`, batched ring submission uses strictly fewer than `nOps` syscalls.
    Models: `include/fast_io_core_impl/concepts/platform_strategy.h` (`submission_completion_ring`, `ring_enter_define`), `include/fast_io_hosted/async/uring.h` (`uring`), `include/fast_io_hosted/async/nt.h` (`nt_general_ioring`), `include/fast_io_hosted/async/kqueue.h` (`kqueue_wait`) -/
theorem ring_batch_strictly_reduces_syscalls (nOps qDepth : Nat)
    (hq : 2 ≤ qDepth) (hn : qDepth ≤ nOps) :
    ringBatchSyscalls nOps qDepth < nOps := by
  unfold ringBatchSyscalls
  have h1 : nOps + qDepth - 1 < nOps * qDepth := by
    have hmul : 2 * nOps ≤ nOps * qDepth := by
      rw [Nat.mul_comm 2 nOps]
      exact Nat.mul_le_mul_left nOps hq
    omega
  exact (Nat.div_lt_iff_lt_mul (by omega)).2 h1

/-- `submission_completion_ring` full batch coverage: for positive `qDepth > 0`, `ringBatchSyscalls`
    submits at least `nOps` operations (`nOps ≤ qDepth * ringBatchSyscalls nOps qDepth`) and is minimal
    whenever `0 < nOps`.
    Models: `include/fast_io_core_impl/concepts/platform_strategy.h` (`submission_completion_ring`, `ring_stage_define`) -/
theorem ring_batch_covers_all_ops (nOps qDepth : Nat)
    (hq : 0 < qDepth) (hn : 0 < nOps) :
    nOps ≤ qDepth * ringBatchSyscalls nOps qDepth ∧
    qDepth * (ringBatchSyscalls nOps qDepth - 1) < nOps := by
  unfold ringBatchSyscalls
  have hge1 : 1 ≤ (nOps + qDepth - 1) / qDepth := by
    apply (Nat.le_div_iff_mul_le hq).2
    omega
  have hrem := Nat.div_add_mod (nOps + qDepth - 1) qDepth
  have hmod : (nOps + qDepth - 1) % qDepth < qDepth := Nat.mod_lt _ hq
  constructor
  · omega
  · have hmul : qDepth * ((nOps + qDepth - 1) / qDepth - 1) + qDepth =
        qDepth * ((nOps + qDepth - 1) / qDepth) := by
      have hk : ((nOps + qDepth - 1) / qDepth - 1) + 1 = (nOps + qDepth - 1) / qDepth := by omega
      calc qDepth * ((nOps + qDepth - 1) / qDepth - 1) + qDepth
          = qDepth * (((nOps + qDepth - 1) / qDepth - 1) + 1) := by rw [Nat.mul_add, Nat.mul_one]
        _ = qDepth * ((nOps + qDepth - 1) / qDepth) := by rw [hk]
    have hdiv_le : qDepth * ((nOps + qDepth - 1) / qDepth) ≤ nOps + qDepth - 1 := by omega
    omega

/-- Monotonic lifecycle status of an async observation point (`point_state`). -/
inductive PointStatus where
  | unreached : PointStatus
  | started : PointStatus
  | skipped : PointStatus
  | failed : PointStatus
  deriving DecidableEq

/-- Valid single-step transition of an observation point: only `unreached` can transition into
    a terminal state, and terminal states remain immutable. -/
def validStatusStep (s s' : PointStatus) : Prop :=
  s = .unreached ∨ s' = s

/-- Multi-step transition closure over `PointStatus`. -/
inductive StatusReach : PointStatus → PointStatus → Prop where
  | refl (s : PointStatus) : StatusReach s s
  | step {a b c : PointStatus} : validStatusStep a b → StatusReach b c → StatusReach a c

/-- Observation point monotonicity: once an observation point reaches any terminal status
    (`started`, `skipped`, or `failed`), no sequence of transitions can revert it to `unreached`
    or overwrite it with a different status (`when_started`).
    Models: `include/fast_io_core_impl/concepts/async_order.h` (`point_dependency`), `include/fast_io_core_impl/concepts/async.h` (`point_state`), `include/fast_io_freestanding_impl/async/basic_async.h` (`when_started`) -/
theorem point_status_monotone_transition {a b : PointStatus}
    (hreach : StatusReach a b) (ha : a ≠ .unreached) :
    b = a := by
  induction hreach with
  | refl _ => rfl
  | step hab _ ih =>
    cases hab with
    | inl h_un => exact absurd h_un ha
    | inr heq =>
      subst heq
      exact ih ha

/-- Causal soundness of strict partial-order observation DAG `(P, <)` (`valid_point_order`):
    if `<` is irreflexive and transitive, and history respects causal precedence (`lt p q` implies
    `p` became `started` or `skipped` before `q` started), then `<` is asymmetric and a `failed`
    or `unreached` predecessor `p` prevents downstream `q` from reaching `started`.
    Models: `include/fast_io_core_impl/concepts/async_order.h` (`point_dependency`, `point_dependencies`), `include/fast_io_core_impl/concepts/async.h` (`point_state`) -/
theorem observation_point_causal_order_sound {Point : Type}
    (lt : Point → Point → Prop)
    (h_irrefl : ∀ p, ¬ lt p p)
    (h_trans : ∀ p q r, lt p q → lt q r → lt p r)
    (hist : Point → PointStatus)
    (h_causal : ∀ p q, lt p q → hist q = .started → hist p = .started ∨ hist p = .skipped) :
    (∀ p q, lt p q → ¬ lt q p) ∧
    (∀ p q, lt p q → (hist p = .failed ∨ hist p = .unreached) → hist q ≠ .started) := by
  constructor
  · intro p q hpq hqp
    exact h_irrefl p (h_trans p q p hpq hqp)
  · intro p q hpq hp_bad hq_start
    have hok := h_causal p q hpq hq_start
    cases hp_bad with
    | inl hf => cases hok <;> simp_all
    | inr hu => cases hok <;> simp_all

/-- Execution step of a `SINGLE_ISSUER` ring + worker pool (`issuer_safe_parallel_awaiter`):
    workers only run compute and enqueue completion tokens, while only the issuer thread polls the
    MPSC completion queue and submits follow-up ring SQEs. -/
inductive RingActorStep (workerTid issuerTid : Nat) where
  | workerCompute : RingActorStep workerTid issuerTid
  | enqueueMpsc : RingActorStep workerTid issuerTid
  | pollAndSubmitSqe : RingActorStep workerTid issuerTid

/-- State tracking pending MPSC completions and recorded SQE submission thread IDs. -/
structure SingleIssuerState where
  pendingCompletions : Nat
  submitTids : List Nat

/-- State transition preserving `IORING_SETUP_SINGLE_ISSUER`. -/
def stepSingleIssuer {w i : Nat} (st : SingleIssuerState) : RingActorStep w i → SingleIssuerState
  | .workerCompute => st
  | .enqueueMpsc => { st with pendingCompletions := st.pendingCompletions + 1 }
  | .pollAndSubmitSqe =>
    if st.pendingCompletions > 0 then
      { pendingCompletions := st.pendingCompletions - 1, submitTids := i :: st.submitTids }
    else
      st

/-- Coroutine `SINGLE_ISSUER` ring thread safety: across any trace of worker computations, MPSC
    completion postings, and issuer poll resumptions starting from empty `submitTids`, every
    submitted SQE executes strictly on `issuerTid`.
    Models: `include/fast_io_hosted/async/uring.h` (`uring`), `include/fast_io_hosted/async/parallel_coro.h` (`issuer_safe_parallel_awaiter`, `submit_compute`) -/
theorem coroutine_resume_preserves_single_issuer
    (workerTid issuerTid : Nat) (trace : List (RingActorStep workerTid issuerTid)) :
    let init : SingleIssuerState := { pendingCompletions := 0, submitTids := [] }
    let final := trace.foldl stepSingleIssuer init
    ∀ tid ∈ final.submitTids, tid = issuerTid := by
  suffices h : ∀ (st : SingleIssuerState),
      (∀ tid ∈ st.submitTids, tid = issuerTid) →
      ∀ tid ∈ (trace.foldl stepSingleIssuer st).submitTids, tid = issuerTid by
    exact h { pendingCompletions := 0, submitTids := [] } (by simp)
  intro st inv
  induction trace generalizing st with
  | nil => exact inv
  | cons act rest ih =>
    apply ih
    cases act with
    | workerCompute => exact inv
    | enqueueMpsc => exact inv
    | pollAndSubmitSqe =>
      dsimp [stepSingleIssuer]
      by_cases hp : st.pendingCompletions > 0
      · simp only [hp, ite_true, List.mem_cons]
        intro tid hmem
        cases hmem with
        | inl heq => exact heq
        | inr htail => exact inv tid htail
      · simp only [hp, ite_false]
        exact inv

/-- Unified async work-stealing pool and elastic blocking-I/O deadlock freedom: maintaining the
    compensation invariant `blockedCount < baseWorkers + spawnedStandby` guarantees at least one
    unblocked worker remains available to execute continuations (`workers`).
    Models: `include/fast_io_hosted/async/worker.h` (`workers`) -/
theorem elastic_blocking_io_progress_no_deadlock
    (baseWorkers spawnedStandby blockedCount : Nat)
    (_hbase : 1 ≤ baseWorkers)
    (h_elastic : blockedCount < baseWorkers + spawnedStandby) :
    1 ≤ (baseWorkers + spawnedStandby) - blockedCount := by
  omega

/-- Double-buffered ping-pong asynchronous range pipeline slot disjointness: adjacent batches
    `b` and `b + 1` always target distinct slots `b % 2 ≠ (b + 1) % 2`, bounding live buffers
    strictly to `2` slots without lock contention (`ping_pong_buf`).
    Models: `include/fast_io_core_impl/operations/parallel/impl.h` (`ping_pong_buf`) -/
theorem ping_pong_pipeline_slot_disjointness (b : Nat) :
    b % 2 ≠ (b + 1) % 2 ∧
    (b + 2) % 2 = b % 2 ∧
    (b % 2 < 2) := by
  omega

end FastIo.Async
