# Authoring conventions for the fast_io Lean project

These rules keep `documents/web/tools/gen-lean.mjs` able to index the proofs.

* Toolchain: Lean 4.36.0, **core only** (no Mathlib, no Std/Batteries). Build with
  `lake build` inside `documents/formal/`. In this sandbox use
  `PATH=$HOME/.elan/toolchains/fastio-lean-4.36.0/bin:$PATH lake build`.
* One module per area: `FastIo/<Area>.lean`, namespace `FastIo.<Area>` (e.g. `FastIo.Numeric.Itoa`).
* **Indexed theorems** = every non-`private` `theorem` declared at top level of a module.
  Helper lemmas that are not interesting for readers must be `private theorem`.
* Every indexed theorem has a `/-- … -/` doc comment that
  1. states the property informally in one or two sentences, and
  2. contains a line `Models: ` followed by one or more repo-relative C++ paths in backticks,
     optionally with the function name, e.g.
     ``Models: `include/fast_io_core_impl/integers/jeaiii_method.h` (`jeaiii_main_len`)``.
     The generator extracts every backticked token that starts with `include/`, `documents/`,
     `benchmark/` or `examples/` as a source reference.
* No `sorry`, no `axiom`, no `native_decide` (if unavoidable, add it to the "native_decide" list
  in `README.md` and justify). Prefer `decide` / `by omega` / structural induction.
* No vacuous statements: a theorem must not merely restate a hypothesis (`h : P ⊢ P`),
  must not be `x ≤ x`, and must refer to a definition that models real code.
* Localized texts live in `theorems.i18n.json` (core areas) and `theorems.numeric.i18n.json`
  (numeric area): `{ "<full theorem name>": { "title": {zh-CN,zh-TW,en,ja,de}, "explain": {…} } }`.
