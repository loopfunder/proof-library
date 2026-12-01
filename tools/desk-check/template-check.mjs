// Project-owned local and registry check adapter for proof-library.
import { join } from 'node:path';
import { readBaseJson } from './lib/common.mjs';
import { hasLeanBinary, verifyProofBundle } from './lean-proof.mjs';

export async function runTemplateCheck(submission) {
  const item = readBaseJson(join(submission.root, 'desk/items', `${submission.itemId}.json`), { unsignedIntegers: false });
  const leanAvailable = hasLeanBinary('lean');
  // Use real Lean 4 kernel whenever available; fall back to structural check for offline local/Pages builds.
  return verifyProofBundle({
    itemId: submission.itemId,
    files: submission.files,
    spec: item.spec,
    bundleSha256: submission.bundleSha256,
    leanBin: 'lean',
    allowStructuralOnly: !leanAvailable,
  });
}
