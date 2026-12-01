# Proof Bundle Format

Each open slot in Proof Library is one stated undergraduate theorem whose statement is frozen on the base branch in `desk/items/<id>.json`.

## Slot layout

- Directory: `proofs/<id>/` (for example `proofs/t004/`)
- Required entry file: `proofs/<id>/Proof.lean`
- Optional helper files: up to 15 additional `.lean` files inside `proofs/<id>/` (maximum 16 files total, maximum 524,288 bytes total UTF-8).
- Strict path rules:
  - Relative paths inside `proofs/<id>/` must be NFC-normalized ASCII (`A-Z`, `a-z`, `0-9`, `.`, `_`, `-`, `/`), max depth 8.
  - No dot-directories or dotfiles (`.git`, `.env`, `.hidden`), no leading-hyphen segments, no trailing dots.
  - No symlinks, no submodules, no executable permissions (`100644` only), no duplicate or case-colliding paths (`Helper.lean` and `helper.lean`).
  - Valid UTF-8 with no BOM and no NUL bytes; no empty files.

## Lean 4 rules

- Pinned toolchain: `leanprover/lean4:v4.14.0` (core `Init` only, no Mathlib, zero network access).
- `Proof.lean` must declare the exact theorem name (`spec.declaration_name`) with a type definitionally equal to the base-branch frozen statement (`spec.statement`), using the base definitions in `spec.preamble`. When a slot has base definitions, the verifier compiles them from the base branch as the module `Spec`: start `Proof.lean` (and any helper that needs them) with `import Spec` and do not restate or redefine them. A bundle file named `Spec.lean` is refused.
- Sibling helper files inside the same bundle may be imported by module name (for example `import Parity` when `Parity.lean` is in the same slot directory). External imports and `Lean.*` imports are refused.
- Forbidden constructs (rejected before kernel execution and verified by `#print axioms`):
  - `sorry`, `admit`, `sorryAx`
  - `axiom`, `opaque`, `unsafe`, `partial`
  - `implemented_by`, `extern`, `csimp`
  - `macro`, `macro_rules`, `elab`, `elab_rules`, `syntax`, `declare_syntax_cat`, `set_option`
  - `Lean.Elab`, `Lean.Meta`, `Lean.IO`, `System.IO`, `IO.*`, `#eval`, `#print`, `open Lean`
- `#print axioms` on the base verification harness must contain only axioms listed in `spec.allowed_axioms` (`[propext, Quot.sound]` for constructive slots; `[propext, Classical.choice, Quot.sound]` for classical slots).

## Complete example (`proofs/t001/Proof.lean`)

```lean
def sumFirst : Nat -> Nat
  | 0 => 0
  | n + 1 => sumFirst n + (n + 1)

theorem triangular_sum : ∀ n : Nat, 2 * sumFirst n = n * (n + 1) := by
  intro n
  induction n with
  | zero =>
    rfl
  | succ k ih =>
    simp only [sumFirst, Nat.mul_add]
    rw [ih]
    have h1 : k * (k + 1) + 2 * (k + 1) = (k + 2) * (k + 1) := by
      rw [Nat.add_mul]
    rw [h1, Nat.mul_comm (k + 2) (k + 1)]
```

## Checking locally

```sh
node tools/desk-check/local.mjs proofs/t004
```

See [docs/QUALITY.md](./QUALITY.md) for tier expectations and what makes a strong proof.
