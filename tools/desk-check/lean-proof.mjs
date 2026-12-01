// Trusted Lean 4 proof bundle verifier for Proof Library.
// Enforces: frozen statement from base-branch desk/items/<id>.json, zero sorry/admit,
// zero custom axioms, zero unsafe/FFI/metaprogramming escape hatches, and kernel verification
// via the pinned Lean 4 toolchain (leanprover/lean4:v4.14.0).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { safeText } from './lib/common.mjs';

export const STAGE = 'lean-proof';
// The slot's frozen base definitions (spec.preamble) are compiled from the base branch as this module.
// Contributors import it; they never restate or redefine those definitions.
export const SPEC_MODULE = 'Spec';
export function hasBaseDefinitions(spec) {
  return typeof spec?.preamble === 'string' && spec.preamble.trim().length > 0;
}

export const DEFAULT_ALLOWED_AXIOMS = Object.freeze(['propext', 'Classical.choice', 'Quot.sound']);

// Banned Lean constructs that can bypass soundness, inject axioms, run arbitrary IO/FFI,
// or alter elaboration/macro behavior during verification.
const BANNED_WORD_PATTERNS = [
  { name: 'sorry', re: /\bsorry\b/ },
  { name: 'admit', re: /\badmit\b/ },
  { name: 'sorryAx', re: /\bsorryAx\b/ },
  { name: 'axiom', re: /\baxiom\b/ },
  { name: 'opaque', re: /\bopaque\b/ },
  { name: 'unsafe', re: /\bunsafe\b/ },
  { name: 'partial', re: /\bpartial\b/ },
  { name: 'implemented_by', re: /\bimplemented_by\b/ },
  { name: 'extern', re: /\bextern\b/ },
  { name: 'csimp', re: /\bcsimp\b/ },
  { name: 'macro', re: /\b(?:macro|macro_rules)\b/ },
  { name: 'elab', re: /\b(?:elab|elab_rules)\b/ },
  { name: 'syntax', re: /\b(?:syntax|declare_syntax_cat)\b/ },
  { name: 'set_option', re: /\bset_option\b/ },
  { name: 'Lean metaprogramming', re: /\bLean\.(?:Elab|Meta|Parser|Core|IO|Environment)\b/ },
  { name: 'System/IO escape', re: /\b(?:System\.IO|IO\.FS|IO\.Process|IO\.println|IO\.eprintln)\b/ },
  { name: '#eval', re: /#eval\b/ },
  { name: '#print', re: /#print\b/ },
  { name: 'open Lean', re: /\bopen\s+Lean\b/ },
  // Commands that run code while the file is elaborated, and spellings that slip past the word list.
  { name: 'run_cmd', re: /\brun_(?:cmd|elab|meta|tac)\b/ },
  { name: 'initialize', re: /\b(?:builtin_)?initialize\b/ },
  { name: 'IO', re: /\b(?:E|Base)?IO\b/ },
  { name: 'prelude', re: /\bprelude\b/ },
  { name: 'quoted identifier', re: /[«»]/ },
];

// Checked on the raw text: constructs that would make the comment and string stripper misread the file.
const BANNED_RAW_PATTERNS = [
  { name: 'raw string literal', re: /\br#*"/ },
  { name: 'quote character literal', re: /'\\?"'/ },
];

// Strip Lean line comments (-- ...), nested block comments (/- ... -/), and string literals ("...")
// while preserving newlines so line counts and token boundaries remain accurate.
export function stripLeanCommentsAndStrings(src) {
  let out = '';
  let i = 0;
  let blockDepth = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (blockDepth > 0) {
      if (ch === '/' && next === '-') {
        blockDepth += 1;
        out += '  ';
        i += 2;
      } else if (ch === '-' && next === '/') {
        blockDepth -= 1;
        out += '  ';
        i += 2;
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '-') {
      blockDepth = 1;
      out += '  ';
      i += 2;
      continue;
    }
    if (ch === '-' && next === '-') {
      while (i < n && src[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (ch === '"') {
      out += ' ';
      i += 1;
      while (i < n) {
        if (src[i] === '\\' && i + 1 < n) {
          out += '  ';
          i += 2;
        } else if (src[i] === '"') {
          out += ' ';
          i += 1;
          break;
        } else {
          out += src[i] === '\n' ? '\n' : ' ';
          i += 1;
        }
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function normalizeLeanExpr(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([(),:])\s*/g, '$1')
    .trim();
}

export function countSubstantiveLines(stripped) {
  return stripped.split(/\r?\n/).filter((line) => line.trim().length > 0).length;
}

export function scanBundleFiles(files, spec) {
  if (!Array.isArray(files) || files.length === 0) {
    return { ok: false, reason: 'bundle contains no files' };
  }
  const hasSpec = hasBaseDefinitions(spec);
  const maxFiles = spec.max_files ?? 16;
  const maxBytes = spec.max_bytes ?? 524288;
  if (files.length > maxFiles) {
    return { ok: false, reason: `bundle has ${files.length} files, maximum for this slot is ${maxFiles}` };
  }
  let totalBytes = 0;
  let totalSubstantiveLines = 0;
  let entryFile = null;
  const siblingModules = new Set();

  for (const f of files) {
    if (!f.rel.endsWith('.lean')) {
      return { ok: false, reason: `only .lean files are allowed in a proof bundle (got ${f.rel})` };
    }
    totalBytes += f.bytes ?? Buffer.byteLength(f.text, 'utf8');
    if (totalBytes > maxBytes) {
      return { ok: false, reason: `bundle size ${totalBytes} exceeds slot limit ${maxBytes} bytes` };
    }
    const modName = f.rel.slice(0, -5).replace(/\//g, '.');
    siblingModules.add(modName);
    if (f.rel === 'Proof.lean') entryFile = f;
    if (modName === SPEC_MODULE) {
      return { ok: false, reason: `${f.rel}: the module name ${SPEC_MODULE} is reserved for the slot's frozen base definitions` };
    }
  }

  if (!entryFile) {
    return { ok: false, reason: 'proof bundle must contain Proof.lean as its entry file' };
  }

  for (const f of files) {
    for (const rule of BANNED_RAW_PATTERNS) {
      if (rule.re.test(f.text)) {
        return { ok: false, reason: `${f.rel}: forbidden Lean construct '${rule.name}' is not allowed` };
      }
    }
    const stripped = stripLeanCommentsAndStrings(f.text);
    totalSubstantiveLines += countSubstantiveLines(stripped);

    for (const rule of BANNED_WORD_PATTERNS) {
      if (rule.re.test(stripped)) {
        return { ok: false, reason: `${f.rel}: forbidden Lean construct '${rule.name}' is not allowed` };
      }
    }

    // Only allow imports of sibling modules inside this same bundle (never external/Lean compiler modules).
    for (const match of stripped.matchAll(/^\s*import\s+([^\r\n]+)/gm)) {
      const target = match[1].trim();
      if (target === SPEC_MODULE && hasSpec) continue;
      if (!siblingModules.has(target) || target === 'Proof') {
        return { ok: false, reason: `${f.rel}: forbidden import '${safeText(target, 60)}' (only sibling helper files in this bundle may be imported)` };
      }
    }
  }

  const entryStripped = stripLeanCommentsAndStrings(entryFile.text);
  const declRe = new RegExp(`\\b(?:theorem|lemma)\\s+${spec.declaration_name}\\b`);
  if (!declRe.test(entryStripped)) {
    return { ok: false, reason: `Proof.lean must prove theorem '${spec.declaration_name}'` };
  }

  const minLines = spec.min_proof_lines ?? 2;
  if (totalSubstantiveLines < minLines) {
    return { ok: false, reason: `proof has ${totalSubstantiveLines} substantive lines; this slot requires at least ${minLines}` };
  }

  // Verify structural presence of the frozen statement signature in Proof.lean (defense in depth
  // alongside the kernel type-check in VerifyHarness.lean).
  const normEntry = normalizeLeanExpr(entryStripped);
  const normStmt = normalizeLeanExpr(spec.statement);
  if (!normEntry.includes(normStmt)) {
    return { ok: false, reason: `Proof.lean must state the exact frozen theorem signature for '${spec.declaration_name}' without modification` };
  }

  return {
    ok: true,
    stats: {
      files: files.length,
      bytes: totalBytes,
      lines: totalSubstantiveLines,
    },
  };
}

// Construct a base-branch trusted Lean 4 verification harness.
// Because this file is authored strictly from base-branch desk/items/<id>.json, Lean's kernel
// guarantees that contributor's theorem has a type definitionally identical to the frozen statement
// and reports every axiom it transitively depends on.
export function buildVerifyHarness(spec, contributorModule = 'Proof') {
  // The statement is elaborated against the base-branch Spec module, so a bundle that defines its own
  // version of a frozen definition either fails to import alongside Spec or fails this type check.
  const lines = [
    ...(hasBaseDefinitions(spec) ? [`import ${SPEC_MODULE}`] : []),
    `import ${contributorModule}`,
    '',
    'namespace DeskVerifyHarness',
    '-- Kernel check that the proved theorem matches the frozen statement verbatim',
    `def _desk_statement_check : ${spec.statement} := @${spec.declaration_name}`,
    '#print axioms _desk_statement_check',
    'end DeskVerifyHarness',
    '',
  ];
  return lines.join('\n');
}

// Parse Lean 4 `#print axioms` output strictly.
export function parseAxiomsOutput(stdout, allowedAxioms = DEFAULT_ALLOWED_AXIOMS) {
  const text = String(stdout ?? '');
  if (/declaration uses 'sorry'/i.test(text) || /\bsorryAx\b/.test(text)) {
    return { ok: false, axioms: ['sorryAx'], reason: 'proof depends on sorryAx' };
  }
  const noneMatch = /'_?DeskVerifyHarness\._desk_statement_check'\s+does not depend on any axioms/i.exec(text)
    || /'_desk_statement_check'\s+does not depend on any axioms/i.exec(text);
  if (noneMatch) {
    return { ok: true, axioms: [] };
  }
  const depMatch = /'(?:DeskVerifyHarness\.)?_desk_statement_check'\s+depends on axioms:\s*\[([^\]]*)\]/i.exec(text);
  if (!depMatch) {
    return { ok: false, axioms: null, reason: 'Lean kernel did not emit #print axioms output for _desk_statement_check' };
  }
  const axioms = depMatch[1]
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);
  const allowed = new Set(allowedAxioms);
  const forbidden = axioms.filter((a) => !allowed.has(a));
  if (forbidden.length > 0) {
    return { ok: false, axioms, reason: `proof depends on disallowed axioms: ${forbidden.join(', ')}` };
  }
  return { ok: true, axioms };
}

export function hasLeanBinary(leanBin = 'lean') {
  const res = spawnSync(leanBin, ['--version'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 5_000,
    encoding: 'utf8',
  });
  return !res.error && res.status === 0;
}

export function runLeanKernel({ files, spec, leanBin = 'lean', timeoutMs = 120_000, maxOutputBytes = 65536 }) {
  const workDir = mkdtempSync(join(tmpdir(), 'proof-library-lean-'));
  try {
    // Write every bundle file into workDir.
    for (const f of files) {
      const dest = join(workDir, f.rel);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, f.text, 'utf8');
    }

    const leanEnv = {
      PATH: process.env.PATH || '/opt/lean/bin:/usr/local/bin:/usr/bin:/bin',
      HOME: workDir,
      TMPDIR: workDir,
      LEAN_PATH: workDir,
    };

    // Compile the trusted Spec module (base definitions) first, then helpers, then Proof.lean.
    if (hasBaseDefinitions(spec)) {
      const specPath = join(workDir, `${SPEC_MODULE}.lean`);
      writeFileSync(specPath, `${spec.preamble.trim()}\n`, 'utf8');
      const sr = spawnSync(leanBin, ['-o', join(workDir, `${SPEC_MODULE}.olean`), specPath], {
        cwd: workDir, env: leanEnv, timeout: timeoutMs, maxBuffer: maxOutputBytes, encoding: 'utf8',
      });
      if (sr.error?.code === 'ENOENT') return { ok: false, missingBinary: true, reason: `Lean binary '${leanBin}' not found` };
      if (sr.error || sr.status !== 0) {
        return { ok: false, reason: `the slot's base definitions did not compile: ${safeText((sr.stdout || '') + ' ' + (sr.stderr || '') || String(sr.error?.message), 160)}` };
      }
    }
    const ordered = [
      ...files.filter((f) => f.rel !== 'Proof.lean'),
      ...files.filter((f) => f.rel === 'Proof.lean'),
    ];
    for (const f of ordered) {
      const srcPath = join(workDir, f.rel);
      const oleanPath = srcPath.replace(/\.lean$/, '.olean');
      const r = spawnSync(leanBin, ['-o', oleanPath, srcPath], {
        cwd: workDir,
        env: leanEnv,
        timeout: timeoutMs,
        maxBuffer: maxOutputBytes,
        encoding: 'utf8',
      });
      if (r.error) {
        if (r.error.code === 'ENOENT') return { ok: false, missingBinary: true, reason: `Lean binary '${leanBin}' not found` };
        return { ok: false, reason: `Lean failed while compiling ${f.rel}: ${safeText(r.error.message, 120)}` };
      }
      if (r.signal) {
        return { ok: false, reason: `Lean was stopped by ${r.signal} while compiling ${f.rel} (memory, thread or time limit)` };
      }
      if (r.status !== 0) {
        const msg = safeText(`${r.stdout || ''} ${r.stderr || ''}`.trim(), 160);
        return { ok: false, reason: `Lean rejected ${f.rel}: ${msg || `exit ${r.status}`}` };
      }
      if (/declaration uses 'sorry'/i.test((r.stdout || '') + (r.stderr || ''))) {
        return { ok: false, reason: `Lean reported sorry while compiling ${f.rel}` };
      }
    }

    // Write and type-check the trusted base-branch VerifyHarness.lean.
    const harnessPath = join(workDir, 'VerifyHarness.lean');
    writeFileSync(harnessPath, buildVerifyHarness(spec, 'Proof'), 'utf8');
    const hr = spawnSync(leanBin, [harnessPath], {
      cwd: workDir,
      env: leanEnv,
      timeout: timeoutMs,
      maxBuffer: maxOutputBytes,
      encoding: 'utf8',
    });
    if (hr.error) {
      return { ok: false, reason: `Lean failed on statement verification harness: ${safeText(hr.error.message, 120)}` };
    }
    if (hr.status !== 0) {
      const msg = safeText((hr.stdout || '') + ' ' + (hr.stderr || ''), 160);
      return { ok: false, reason: `Statement check failed: ${msg || `exit ${hr.status}`}` };
    }
    const axiomCheck = parseAxiomsOutput(hr.stdout, spec.allowed_axioms ?? DEFAULT_ALLOWED_AXIOMS);
    if (!axiomCheck.ok) return { ok: false, reason: axiomCheck.reason };
    return { ok: true, axioms: axiomCheck.axioms };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

export function verifyProofBundle({
  itemId, files, spec, bundleSha256 = null, leanBin = 'lean',
  allowStructuralOnly = false, timeoutMs = 120_000,
}) {
  if (!spec || typeof spec !== 'object' || typeof spec.declaration_name !== 'string' || typeof spec.statement !== 'string') {
    return { stage: STAGE, item_id: itemId, accepted: false, reason: `missing theorem spec for ${itemId}` };
  }
  const scan = scanBundleFiles(files, spec);
  if (!scan.ok) {
    return {
      stage: STAGE,
      item_id: itemId,
      ...(bundleSha256 ? { bundle_sha256: bundleSha256 } : {}),
      accepted: false,
      reason: scan.reason,
    };
  }

  const kernel = runLeanKernel({ files, spec, leanBin, timeoutMs });
  if (kernel.missingBinary && allowStructuralOnly) {
    return {
      stage: STAGE,
      item_id: itemId,
      ...(bundleSha256 ? { bundle_sha256: bundleSha256 } : {}),
      accepted: true,
      summary: `${itemId} (${spec.declaration_name}, ${scan.stats.lines} lines, structural check only - run with Lean 4.14.0 for kernel check)`,
      stats: { ...scan.stats, axioms: [], kernel_verified: false },
    };
  }
  if (!kernel.ok) {
    return {
      stage: STAGE,
      item_id: itemId,
      ...(bundleSha256 ? { bundle_sha256: bundleSha256 } : {}),
      accepted: false,
      reason: kernel.reason,
    };
  }
  return {
    stage: STAGE,
    item_id: itemId,
    ...(bundleSha256 ? { bundle_sha256: bundleSha256 } : {}),
    accepted: true,
    summary: `${itemId} (${spec.declaration_name}, ${scan.stats.lines} lines, ${kernel.axioms.length} axioms, Lean 4 kernel verified)`,
    stats: { ...scan.stats, axioms: kernel.axioms, kernel_verified: true },
  };
}
