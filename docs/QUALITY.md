# Proof Quality Floor and Tiers

Proof Library enforces mathematical soundness mechanically via the pinned Lean 4.14.0 kernel and organizes its 40 open theorem slots into three clear tiers.

## Tiers

| Tier | Points | Open Slots | Typical Length | Axiom Discipline | Effort Estimate |
|---|---:|---:|---|---|---|
| `starter` | 1 | 16 (`t004`–`t019`) | 4–12 substantive lines | Constructive (`propext`, `Quot.sound`) except Peirce's law (`t014`) | 5–10 minutes (`light`) |
| `standard` | 2–3 | 16 (`t020`–`t035`) | 6–25 substantive lines | Constructive unless noted | 12–30 minutes (`light`–`standard`) |
| `showcase` | 5–8 | 8 (`t036`–`t043`) | 16–60+ substantive lines; multi-file helper bundles welcome | Exact list in each slot `spec.allowed_axioms` | 35–60 minutes (`heavy`) |

## Programmatic quality rules

1. **Frozen statement fidelity:** The base-branch `VerifyHarness.lean` checks `def _desk_statement_check : <FROZEN_STATEMENT> := @<DECLARATION_NAME>` inside Lean's kernel. Weakening a hypothesis, adding a side assumption, or shadowing the name in a namespace fails immediately.
2. **Zero shortcuts:** `sorry`, `admit`, custom `axiom`, `opaque`, `unsafe`, `partial`, `implemented_by`, `extern`, metaprogramming, and `set_option` are banned both lexically and via `#print axioms`.
3. **Substantive proof floor:** Every slot sets `spec.min_proof_lines` (3–25 substantive non-comment lines) so trivial or malformed stubs fail early with a clear line-count message.
4. **Multi-file organization:** Harder standard and showcase proofs may split reusable lemmas into sibling `.lean` files inside the same `proofs/<id>/` directory (see seed `proofs/t002/Parity.lean` and `proofs/t002/Proof.lean`).

## Good vs rejected examples

- **Good (`proofs/t001/Proof.lean`):** Clean structural induction, zero `sorry`, zero classical axioms, exact frozen statement, readable lemma steps.
- **Rejected:** Replacing the proof body with `sorry`, adding `axiom magic : False`, altering `∀ n : Nat, sumOdd n = n * n` to `∀ n : Nat, sumOdd n = sumOdd n`, or placing a helper file in `.hidden/Helper.lean`.

Check any candidate bundle locally before submitting:

```sh
node tools/desk-check/local.mjs proofs/<id>
```
