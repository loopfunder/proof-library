# Proof Library

**Your name on the theorem you proved.**

Proof Library is a public wall of forty-three undergraduate mathematical theorems verified by a pinned Lean 4 kernel (`leanprover/lean4:v4.14.0`, core `Init` only, no Mathlib) running inside a secret-free, network-free sandbox.

Every theorem statement is frozen on the base branch in `desk/items/<id>.json`. Contributors submit a Lean 4 proof bundle inside `proofs/<id>/` (with entry file `Proof.lean` and optional helper `.lean` files). The sandboxed verifier compiles the bundle, type-checks the contributor's theorem against the exact base-branch statement via a trusted verification harness, inspects `#print axioms`, and accepts only when there is no `sorry`, no extra axiom, and no change to the statement.

## How it works

1. Take an open theorem slot from the Help Build desk at `https://loopfunder.com/help-build/proof-library`.
2. Read the slot's frozen statement in `desk/items/<id>.json` and the bundle rules in [docs/FORMAT.md](./docs/FORMAT.md) and [docs/QUALITY.md](./docs/QUALITY.md).
3. Write your proof in `proofs/<id>/Proof.lean` (plus optional sibling `.lean` helpers inside `proofs/<id>/`).
4. Check locally:
   ```sh
   node tools/desk-check/local.mjs proofs/<id>
   ```
5. Open a pull request (or submit directly to the desk as a Rung 1 bundle) with title `<id>`.

## Commands

- `npm test` — runs the gate, sandbox, workflow, verifier, item, and site checks.
- `npm run check -- proofs/<id>` — checks one proof bundle locally.
- `npm run registry` — checks every published proof bundle and rebuilds `proofs/index.json`.
- `npm run thumbs` — regenerates all deterministic SVG thumbnails in `thumbs/`.
- `npm run serve` — serves the static Wall of Theorems locally.

## Licences

- Code and tooling: [Apache-2.0](./LICENSE)
- Proofs: [CC BY 4.0](./LICENSE-PROOFS)
