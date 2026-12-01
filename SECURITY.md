# Security Policy

Proof Library executes contributed Lean 4 code only inside a hardened, secret-free, network-free sandbox container (`--network=none`, `--read-only`, `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, fixed CPU, memory, PID, wall-clock, and output budgets, pinned `@sha256` container image digest pulled before verification).

## Trust boundaries

1. The trusted gate (`tools/desk-check/gate.mjs`) runs from the event base branch and reads the pull request merge snapshot strictly as data.
2. The sandboxed check stage (`tools/desk-check/sandbox.mjs`) mounts inputs and base configuration read-only, strips all environment variables, and collects only a bounded `sandbox-verdict.json` carrying the canonical `bundle_sha256`.
3. The trusted final stage (`tools/desk-check/final.mjs`) re-derives `bundle_sha256` directly from the immutable host-side extracted input files before accepting.
4. Any resource budget overrun, banned Lean construct (`sorry`, `axiom`, `unsafe`, `extern`, `implemented_by`, `macro`, `elab`, `IO`, `set_option`), or statement mismatch is rejected.

Report security issues privately to the Loopfunder maintainers rather than opening a public pull request with exploit payloads.
