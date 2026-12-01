import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  buildVerifyHarness,
  parseAxiomsOutput,
  scanBundleFiles,
  stripLeanCommentsAndStrings,
  verifyProofBundle,
} from '../tools/desk-check/lean-proof.mjs';
import { readBaseJson, loadProject } from '../tools/desk-check/lib/common.mjs';
import { readLocalBundle } from '../tools/desk-check/local.mjs';
import { evaluateGate, writeGateArtifacts } from '../tools/desk-check/gate.mjs';
import { runSandboxStage } from '../tools/desk-check/sandbox.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PROJECT = loadProject(join(ROOT, 'desk/project.json'));

function makeTmp(t) {
  const dir = mkdtempSync(join(ROOT, '.kit-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeMockLean(dir, bodyScript) {
  const p = join(dir, 'mock-lean');
  writeFileSync(p, `#!/bin/sh\n${bodyScript}\n`, { mode: 0o755 });
  chmodSync(p, 0o755);
  return p;
}

function loadItem(id) {
  return readBaseJson(join(ROOT, 'desk/items', `${id}.json`), { unsignedIntegers: false });
}

test('all three solved seeds (including multi-file t002) and all three tier witnesses pass structural & mock-kernel checks', t => {
  const tmp = makeTmp(t);
  const mockLean = writeMockLean(tmp, `
    for arg in "$@"; do
      case "$arg" in
        *VerifyHarness.lean)
          echo "'DeskVerifyHarness._desk_statement_check' depends on axioms: [propext, Quot.sound]"
          exit 0
          ;;
      esac
    done
    exit 0
  `);

  for (const id of ['t001', 't002', 't003']) {
    const bundle = readLocalBundle(ROOT, join(ROOT, 'proofs', id), PROJECT);
    const item = loadItem(id);
    const v = verifyProofBundle({
      itemId: id,
      files: bundle.files,
      spec: item.spec,
      bundleSha256: bundle.bundleSha256,
      leanBin: mockLean,
      allowStructuralOnly: false,
    });
    assert.equal(v.accepted, true, `${id}: ${v.reason}`);
    assert.equal(v.stats.kernel_verified, true);
    assert.deepEqual(v.stats.axioms, ['propext', 'Quot.sound']);
  }

  for (const id of ['t004', 't020', 't043']) {
    const text = readFileSync(join(ROOT, 'witnesses', id, 'Proof.lean'), 'utf8');
    const item = loadItem(id);
    const v = verifyProofBundle({
      itemId: id,
      files: [{ rel: 'Proof.lean', bytes: Buffer.byteLength(text, 'utf8'), text }],
      spec: item.spec,
      leanBin: mockLean,
      allowStructuralOnly: false,
    });
    assert.equal(v.accepted, true, `witness ${id}: ${v.reason}`);
  }
});

test('scanner strips nested comments and strings accurately and rejects every banned construct and cheat', () => {
  const item = loadItem('t004');
  const goodText = readFileSync(join(ROOT, 'witnesses/t004/Proof.lean'), 'utf8');

  // Comments mentioning sorry or axiom inside nested block comments do not trigger false positives.
  const commented = `/- outer /- nested sorry axiom unsafe -/ still comment -/\n-- line comment sorry\n${goodText}`;
  assert.equal(scanBundleFiles([{ rel: 'Proof.lean', text: commented }], item.spec).ok, true);

  // Every banned Lean construct is rejected.
  const cheats = [
    ['sorry', goodText.replace('omega', 'sorry')],
    ['admit', goodText.replace('omega', 'admit')],
    ['axiom', `axiom cheat : False\n${goodText}`],
    ['opaque', `opaque sneaky : Nat := 0\n${goodText}`],
    ['unsafe', `unsafe def u : Nat := 0\n${goodText}`],
    ['partial', `partial def loop (n : Nat) : Nat := loop n\n${goodText}`],
    ['implemented_by', `@[implemented_by foo]\n${goodText}`],
    ['extern', `@[extern "c_func"]\n${goodText}`],
    ['macro', `macro "m" : tactic => \`(tactic| rfl)\n${goodText}`],
    ['elab', `elab "e" : tactic => pure ()\n${goodText}`],
    ['set_option', `set_option maxHeartbeats 999999999\n${goodText}`],
    ['IO', `def bad := System.IO.println "x"\n${goodText}`],
    ['#eval', `#eval 1 + 1\n${goodText}`],
    ['run_cmd', `run_cmd pure ()\n${goodText}`],
    ['run_elab', `run_elab pure ()\n${goodText}`],
    ['initialize', `initialize pure ()\n${goodText}`],
    ['open IO', `open IO in\ndef w := FS.writeFile\n${goodText}`],
    ['quoted IO', `def w := «IO».«FS».writeFile\n${goodText}`],
    ['prelude', `prelude\n${goodText}`],
    ['raw string desync', `def s := r#"a"b"#\n${goodText}`],
    ['quote char desync', `def c := '"'\n${goodText}`],
    ['external import', `import Mathlib.Data.Nat.Basic\n${goodText}`],
    ['Lean import', `import Lean.Elab.Tactic\n${goodText}`],
    ['altered statement', goodText.replace('∀ n : Nat, sumOdd n = n * n', '∀ n : Nat, sumOdd n = sumOdd n')],
    ['missing declaration', goodText.replace('sum_odd_eq_sq', 'other_name')],
  ];
  for (const [label, src] of cheats) {
    const r = scanBundleFiles([{ rel: 'Proof.lean', text: src }], item.spec);
    assert.equal(r.ok, false, `cheat '${label}' must be rejected`);
  }

  // Missing Proof.lean or non-.lean file rejected.
  assert.equal(scanBundleFiles([{ rel: 'Helper.lean', text: goodText }], item.spec).ok, false);
  assert.equal(scanBundleFiles([{ rel: 'Proof.lean', text: goodText }, { rel: 'notes.txt', text: 'hi' }], item.spec).ok, false);

  // The base definitions arrive as the trusted Spec module: a bundle may import it but never supply it,
  // and a slot without base definitions has no Spec to import.
  assert.match(goodText, /^import Spec$/m);
  const forged = scanBundleFiles([{ rel: 'Proof.lean', text: goodText }, { rel: 'Spec.lean', text: 'def sumOdd (n : Nat) : Nat := n * n' }], item.spec);
  assert.equal(forged.ok, false);
  assert.match(forged.reason, /reserved/);
  const plain = loadItem('t003');
  const seed3 = readFileSync(join(ROOT, 'proofs/t003/Proof.lean'), 'utf8');
  assert.equal(scanBundleFiles([{ rel: 'Proof.lean', text: seed3 }], plain.spec).ok, true);
  assert.equal(scanBundleFiles([{ rel: 'Proof.lean', text: `import Spec\n${seed3}` }], plain.spec).ok, false);
  const harness = buildVerifyHarness(item.spec, 'Proof');
  assert.match(harness, /^import Spec\nimport Proof\n/);
  assert.doesNotMatch(harness, /def sumOdd/);
  assert.doesNotMatch(buildVerifyHarness(plain.spec, 'Proof'), /import Spec/);
});

test('kernel axiom check and statement harness reject sorryAx, custom axioms, classical axioms on constructive slots, and compile errors', t => {
  const tmp = makeTmp(t);
  const item = loadItem('t004');
  const text = readFileSync(join(ROOT, 'witnesses/t004/Proof.lean'), 'utf8');
  const files = [{ rel: 'Proof.lean', bytes: Buffer.byteLength(text, 'utf8'), text }];

  const harness = buildVerifyHarness(item.spec, 'Proof');
  assert.match(harness, /import Proof/);
  assert.match(harness, /def _desk_statement_check :/);
  assert.match(harness, /#print axioms _desk_statement_check/);

  // 0 axioms passes.
  assert.equal(parseAxiomsOutput("'DeskVerifyHarness._desk_statement_check' does not depend on any axioms").ok, true);
  // sorryAx fails.
  assert.equal(parseAxiomsOutput("'DeskVerifyHarness._desk_statement_check' depends on axioms: [propext, sorryAx]").ok, false);
  // Classical.choice fails on constructive slot.
  assert.equal(parseAxiomsOutput("'DeskVerifyHarness._desk_statement_check' depends on axioms: [propext, Classical.choice]", ['propext', 'Quot.sound']).ok, false);
  // Custom axiom fails.
  assert.equal(parseAxiomsOutput("'DeskVerifyHarness._desk_statement_check' depends on axioms: [myCustomAxiom]").ok, false);
  // Missing output fails.
  assert.equal(parseAxiomsOutput('compiled ok without printing axioms').ok, false);

  // Mock lean emitting custom axiom -> rejected.
  const evilLean = writeMockLean(tmp, `echo "'DeskVerifyHarness._desk_statement_check' depends on axioms: [evilAxiom]"; exit 0`);
  const rEvil = verifyProofBundle({ itemId: 't004', files, spec: item.spec, leanBin: evilLean, allowStructuralOnly: false });
  assert.equal(rEvil.accepted, false);
  assert.match(rEvil.reason, /disallowed axioms: evilAxiom/);

  // Mock lean failing type check on VerifyHarness.lean -> rejected.
  const failLean = writeMockLean(tmp, `echo "type mismatch" >&2; exit 1`);
  const rFail = verifyProofBundle({ itemId: 't004', files, spec: item.spec, leanBin: failLean, allowStructuralOnly: false });
  assert.equal(rFail.accepted, false);

  // Missing lean binary when allowStructuralOnly=false -> rejected (fail-closed!).
  const rMissing = verifyProofBundle({ itemId: 't004', files, spec: item.spec, leanBin: join(tmp, 'no-such-lean'), allowStructuralOnly: false });
  assert.equal(rMissing.accepted, false);
});

test('end-to-end Gate -> Sandbox (sandbox-entry.mjs) -> verdict hash verification works with pinned Lean harness', async t => {
  const tmp = makeTmp(t);
  const mockLean = writeMockLean(tmp, `
    for arg in "$@"; do
      case "$arg" in
        *VerifyHarness.lean)
          echo "'DeskVerifyHarness._desk_statement_check' depends on axioms: [propext, Quot.sound]"
          exit 0
          ;;
      esac
    done
    exit 0
  `);
  const proofBuf = readFileSync(join(ROOT, 'witnesses/t004/Proof.lean'));
  const oid = 'd'.repeat(40);
  const gateRes = evaluateGate({
    project: PROJECT,
    nameStatus: 'A\0proofs/t004/Proof.lean\0',
    title: 't004',
    pr: {},
    seedIds: ['t001', 't002', 't003'],
    git: {
      entryAt: () => ({ mode: '100644', type: 'blob', oid }),
      existsOnBase: () => false,
      size: () => proofBuf.length,
      read: () => proofBuf,
    },
  });
  assert.equal(gateRes.ok, true, gateRes.reason);
  const gate = writeGateArtifacts(tmp, gateRes);

  const entryPath = join(ROOT, 'tools/desk-check/sandbox-entry.mjs');
  const okRun = await runSandboxStage({
    project: PROJECT,
    gate,
    outDir: tmp,
    baseDir: ROOT,
    mode: 'local',
    localCommand: [process.execPath, entryPath, '--lean-bin', mockLean],
  });
  assert.equal(okRun.ok, true, okRun.verdict?.reason);
  assert.equal(okRun.verdict.bundle_sha256, gate.bundle_sha256);
  assert.equal(okRun.verdict.item_id, 't004');
  assert.equal(okRun.verdict.stage, 'lean-proof');

  // Without a Lean binary inside sandbox-entry.mjs, sandbox MUST fail closed!
  const outFail = makeTmp(t);
  const gate2 = writeGateArtifacts(outFail, gateRes);
  const failRun = await runSandboxStage({
    project: PROJECT,
    gate: gate2,
    outDir: outFail,
    baseDir: ROOT,
    mode: 'local',
    localCommand: [process.execPath, entryPath, '--lean-bin', join(tmp, 'missing-lean')],
  });
  assert.equal(failRun.ok, false);
  assert.equal(failRun.verdict.accepted, false);
});
