// Container entry point executed by sandbox.mjs inside the --network=none Lean 4 container.
// Reads immutable inputs from /work/input (or DESK_INPUT_DIR) and frozen theorem spec from
// /work/base/desk/items/<id>.json (or DESK_BASE_DIR), invokes the real pinned Lean 4 kernel
// (never structural-only), and writes ONLY sandbox-verdict.json into /work/out (or DESK_OUT_DIR).
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { computeBundleDigest, decodeUtf8, isMainModule, ITEM_ID_RE, readBaseJson, safeText } from './lib/common.mjs';
import { STAGE, verifyProofBundle } from './lean-proof.mjs';

function loadInputDir(root, prefix = '') {
  const out = [];
  for (const name of readdirSync(root).sort()) {
    const full = join(root, name);
    const st = lstatSync(full);
    if (st.isSymbolicLink()) throw new Error('symlink found in sandbox input');
    const rel = prefix ? `${prefix}/${name}` : name;
    if (st.isDirectory()) {
      out.push(...loadInputDir(full, rel));
    } else if (st.isFile()) {
      const buf = readFileSync(full);
      const decoded = decodeUtf8(buf);
      if (decoded.reason) throw new Error(`${rel}: ${decoded.reason}`);
      out.push({
        rel,
        bytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
        text: decoded.text,
      });
    }
  }
  return out;
}

export function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: { 'lean-bin': { type: 'string' } }, strict: false });
  const inputDir = process.env.DESK_INPUT_DIR || '/work/input';
  const baseDir = process.env.DESK_BASE_DIR || '/work/base';
  const outDir = process.env.DESK_OUT_DIR || '/work/out';
  const itemId = process.env.DESK_ITEM_ID || '';
  const leanBin = values['lean-bin'] || process.env.DESK_LEAN_BIN || 'lean';

  if (!ITEM_ID_RE.test(itemId)) {
    throw new Error('missing or invalid DESK_ITEM_ID');
  }
  const files = loadInputDir(inputDir);
  const bundleSha256 = computeBundleDigest(files);
  const item = readBaseJson(join(baseDir, 'desk/items', `${itemId}.json`), { unsignedIntegers: false });
  const verdict = verifyProofBundle({
    itemId,
    files,
    spec: item.spec,
    bundleSha256,
    leanBin,
    allowStructuralOnly: false, // Hosted sandbox NEVER accepts without real Lean kernel execution.
  });
  writeFileSync(join(outDir, 'sandbox-verdict.json'), `${JSON.stringify(verdict, null, 2)}\n`);
  return verdict.accepted ? 0 : 1;
}

if (isMainModule(import.meta)) {
  try {
    process.exitCode = main();
  } catch (error) {
    const outDir = process.env.DESK_OUT_DIR || '/work/out';
    const itemId = process.env.DESK_ITEM_ID || 'unknown';
    const verdict = {
      stage: STAGE,
      item_id: itemId,
      bundle_sha256: process.env.DESK_BUNDLE_SHA256 || '',
      accepted: false,
      reason: safeText(error.message, 180),
    };
    try { writeFileSync(join(outDir, 'sandbox-verdict.json'), `${JSON.stringify(verdict, null, 2)}\n`); } catch { /* ignore */ }
    process.exitCode = 1;
  }
}
