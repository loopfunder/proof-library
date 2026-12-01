// Project-owned registry formatter for Proof Library.
// Builds proofs/index.json covering all 43 theorem slots (proved seeds/contributions + open slots).
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeBundleDigest, decodeUtf8, loadProject, readBaseJson } from '../desk-check/lib/common.mjs';
import { countSubstantiveLines, stripLeanCommentsAndStrings } from '../desk-check/lean-proof.mjs';
import { addedCredit, credit } from './history.mjs';
import { generateThumbs } from '../make-thumbs.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PROOFS_DIR = join(ROOT, 'proofs');
const ITEMS_DIR = join(ROOT, 'desk/items');
const INDEX_PATH = join(PROOFS_DIR, 'index.json');
const SEED_AUTHOR = 'proof-library';

export { handleFrom, parseLog } from './history.mjs';

export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
}

export function addedBy(relPath, cwd = ROOT) {
  return addedCredit(`proofs/${relPath}`, cwd);
}

function collectBundleFiles(slotDir, prefix = '') {
  const out = [];
  for (const name of readdirSync(slotDir).sort()) {
    const abs = join(slotDir, name);
    const st = lstatSync(abs);
    if (st.isSymbolicLink() || name.startsWith('.')) continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (st.isDirectory()) {
      out.push(...collectBundleFiles(abs, rel));
    } else if (st.isFile() && rel.endsWith('.lean')) {
      const buf = readFileSync(abs);
      const decoded = decodeUtf8(buf);
      if (decoded.reason) throw new Error(`${rel}: ${decoded.reason}`);
      out.push({
        rel,
        bytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
        lines: countSubstantiveLines(stripLeanCommentsAndStrings(decoded.text)),
        content: decoded.text,
      });
    }
  }
  out.sort((a, b) => Buffer.compare(Buffer.from(a.rel, 'utf8'), Buffer.from(b.rel, 'utf8')));
  return out;
}

export function buildIndexData(root = ROOT, { local = false } = {}) {
  const project = loadProject(join(root, 'desk/project.json'));
  const kit = readBaseJson(join(root, 'desk/kit.json'));
  const seedSet = new Set(kit.seedIds ?? []);
  const itemsDir = join(root, 'desk/items');
  const proofsDir = join(root, 'proofs');
  const itemFiles = readdirSync(itemsDir).filter((f) => /^t\d{3}\.json$/.test(f)).sort();

  const theorems = [];
  let provedCount = 0;

  for (const file of itemFiles) {
    const item = readBaseJson(join(itemsDir, file), { unsignedIntegers: false });
    const id = item.item_id;
    const slotDir = join(proofsDir, id);
    const proved = existsSync(slotDir) && lstatSync(slotDir).isDirectory();
    let proof = null;
    if (proved) {
      const files = collectBundleFiles(slotDir);
      if (files.length > 0) {
        provedCount += 1;
        let author = seedSet.has(id) ? SEED_AUTHOR : 'contributor';
        if (!local && !seedSet.has(id)) {
          const rec = addedCredit(`proofs/${id}/Proof.lean`, root);
          const resolved = credit(rec, project.desk_bot_id);
          if (resolved) author = resolved;
        }
        const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
        const totalLines = files.reduce((sum, f) => sum + f.lines, 0);
        proof = {
          author,
          seed: seedSet.has(id),
          bundle_sha256: computeBundleDigest(files),
          total_bytes: totalBytes,
          total_lines: totalLines,
          file_count: files.length,
          files: files.map((f) => ({
            rel: f.rel,
            bytes: f.bytes,
            lines: f.lines,
            sha256: f.sha256,
            content: f.content,
          })),
        };
      }
    }
    theorems.push({
      id,
      title: item.title,
      branch: item.spec.branch,
      tier: item.spec.tier,
      points: item.points,
      slot_path: item.slot_path,
      declaration_name: item.spec.declaration_name,
      statement_display: item.spec.statement_display,
      preamble: item.spec.preamble,
      statement: item.spec.statement,
      allowed_axioms: item.spec.allowed_axioms,
      summary: item.detail?.summary ?? '',
      effort: item.detail?.effort ?? null,
      needs: item.detail?.needs ?? [],
      preview: proof ? `thumbs/${id}.svg` : `thumbs/slot-${id}.svg`,
      status: proof ? 'proved' : 'open',
      proof,
    });
  }

  return {
    project: project.slug,
    toolchain: 'leanprover/lean4:v4.14.0',
    capability_rung: project.capability_rung ?? 1,
    total: theorems.length,
    proved: provedCount,
    open: theorems.length - provedCount,
    theorems,
  };
}

export function main() {
  const local = process.argv.includes('--local');
  const data = buildIndexData(ROOT, { local });
  writeFileSync(INDEX_PATH, `${JSON.stringify(data, null, 2)}\n`);
  const thumbs = generateThumbs(ROOT, data);
  console.log(`Wrote proofs/index.json (${data.proved} proved, ${data.open} open, ${data.total} total) and ${thumbs} thumbnails.`);
}
