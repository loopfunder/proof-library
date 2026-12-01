import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseAxiomsOutput,
  scanBundleFiles,
  stripLeanCommentsAndStrings,
} from '../tools/desk-check/lean-proof.mjs';

// Independent, deliberately simpler reference implementation of comment stripping,
// banned-construct detection, and axiom parsing (Spec 22 item 7: >= 300 generated cases).

function refStrip(src) {
  const chars = [...src];
  const out = [];
  let i = 0;
  let depth = 0;
  let inLine = false;
  let inStr = false;
  while (i < chars.length) {
    const c = chars[i];
    const n = chars[i + 1];
    if (inLine) {
      if (c === '\n') { inLine = false; out.push('\n'); }
      else out.push(' ');
      i += 1;
    } else if (inStr) {
      if (c === '\\' && i + 1 < chars.length) { out.push(' ', ' '); i += 2; }
      else if (c === '"') { inStr = false; out.push(' '); i += 1; }
      else { out.push(c === '\n' ? '\n' : ' '); i += 1; }
    } else if (depth > 0) {
      if (c === '/' && n === '-') { depth += 1; out.push(' ', ' '); i += 2; }
      else if (c === '-' && n === '/') { depth -= 1; out.push(' ', ' '); i += 2; }
      else { out.push(c === '\n' ? '\n' : ' '); i += 1; }
    } else if (c === '-' && n === '-') {
      inLine = true; out.push(' ', ' '); i += 2;
    } else if (c === '/' && n === '-') {
      depth = 1; out.push(' ', ' '); i += 2;
    } else if (c === '"') {
      inStr = true; out.push(' '); i += 1;
    } else {
      out.push(c); i += 1;
    }
  }
  return out.join('');
}

function refHasBanned(stripped) {
  return /\b(sorry|admit|sorryAx|axiom|opaque|unsafe|partial|implemented_by|extern|csimp|macro|macro_rules|elab|elab_rules|syntax|declare_syntax_cat|set_option)\b/.test(stripped)
    || /\bLean\.(Elab|Meta|Parser|Core|IO|Environment)\b/.test(stripped)
    || /\b(System\.IO|IO\.FS|IO\.Process|IO\.println|IO\.eprintln)\b/.test(stripped)
    || /#(?:eval|print)\b/.test(stripped)
    || /\bopen\s+Lean\b/.test(stripped);
}

function refParseAxioms(stdout, allowed) {
  if (/sorryAx|declaration uses 'sorry'/i.test(stdout)) return false;
  if (/does not depend on any axioms/i.test(stdout)) return true;
  const m = /depends on axioms:\s*\[([^\]]*)\]/i.exec(stdout);
  if (!m) return false;
  const list = m[1].split(',').map((s) => s.trim()).filter(Boolean);
  return list.every((a) => allowed.includes(a));
}

// Deterministic PRNG (Mulberry32)
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('cross-check agrees with independent reference implementation on 320 generated Lean source & axiom cases', () => {
  const rand = rng(20261201);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const spec = {
    declaration_name: 'demo_thm',
    statement: '∀ n : Nat, n = n',
    min_proof_lines: 2,
    max_files: 4,
    max_bytes: 32768,
  };
  const safeSnippets = ['intro n', 'rfl', 'have h : n = n := rfl', 'exact h', 'simp', 'omega'];
  const badSnippets = ['sorry', 'admit', 'axiom bad : False', 'unsafe def x := 1', 'set_option a 1', '#eval 1', 'macro "a" : term => `(1)'];
  const commentWrappers = [
    (s) => `-- ${s}`,
    (s) => `/- ${s} -/`,
    (s) => `/- outer /- ${s} -/ end -/`,
    (s) => `def msg := "${s.replace(/"/g, '\\"')}"`,
  ];

  // 240 generated Lean files (mix of clean, commented-out banned words, and real banned words)
  for (let i = 0; i < 240; i++) {
    const injectRealBad = i % 3 === 0;
    const injectCommentBad = i % 2 === 0;
    const lines = [
      injectCommentBad ? pick(commentWrappers)(pick(badSnippets)) : '-- clean header',
      'theorem demo_thm : ∀ n : Nat, n = n := by',
      `  ${pick(safeSnippets)}`,
      injectRealBad ? `  ${pick(badSnippets)}` : `  ${pick(safeSnippets)}`,
    ];
    const src = `${lines.join('\n')}\n`;
    const stripped = stripLeanCommentsAndStrings(src);
    assert.equal(stripped, refStrip(src), `strip mismatch on case ${i}`);

    const actual = scanBundleFiles([{ rel: 'Proof.lean', text: src }], spec);
    const expectedOk = !refHasBanned(stripped);
    assert.equal(actual.ok, expectedOk, `scan mismatch on case ${i}: ${actual.reason}`);
  }

  // 80 generated #print axioms outputs
  const axiomPool = ['propext', 'Quot.sound', 'Classical.choice', 'sorryAx', 'evilAxiom', 'Lean.ofReduceBool'];
  const allowedSets = [['propext', 'Quot.sound'], ['propext', 'Classical.choice', 'Quot.sound'], []];
  for (let i = 0; i < 80; i++) {
    const allowed = pick(allowedSets);
    let stdout;
    if (i % 5 === 0) {
      stdout = "'DeskVerifyHarness._desk_statement_check' does not depend on any axioms\n";
    } else if (i % 7 === 0) {
      stdout = 'no axioms line here\n';
    } else {
      const k = 1 + (i % 3);
      const chosen = Array.from({ length: k }, () => pick(axiomPool));
      stdout = `'DeskVerifyHarness._desk_statement_check' depends on axioms: [${chosen.join(', ')}]\n`;
    }
    const actual = parseAxiomsOutput(stdout, allowed);
    const expected = refParseAxioms(stdout, allowed);
    assert.equal(actual.ok, expected, `axiom parse mismatch on case ${i}: ${stdout}`);
  }
});
