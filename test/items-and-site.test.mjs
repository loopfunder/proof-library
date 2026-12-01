import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readBaseJson, loadProject } from '../tools/desk-check/lib/common.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

test('catalogue has 3 solved seeds + 40 open theorem slots with Spec 25 tier balance and item detail', () => {
  const project = loadProject(join(ROOT, 'desk/project.json'));
  assert.equal(project.capability_rung, 1);
  assert.equal(project.slots[0].kind, 'bundle');

  const files = readdirSync(join(ROOT, 'desk/items')).filter((f) => /^t\d{3}\.json$/.test(f)).sort();
  assert.equal(files.length, 43);

  const decls = new Set();
  const openTiers = { starter: 0, standard: 0, showcase: 0 };
  for (const f of files) {
    const item = readBaseJson(join(ROOT, 'desk/items', f), { unsignedIntegers: false });
    assert.equal(item.slot_kind, 'bundle');
    assert.equal(item.slot_path, `proofs/${item.item_id}`);
    assert.ok(!decls.has(item.spec.declaration_name), `duplicate declaration ${item.spec.declaration_name}`);
    decls.add(item.spec.declaration_name);

    // Spec 25 detail object
    assert.equal(typeof item.detail.summary, 'string');
    assert.ok(item.detail.summary.length >= 40);
    assert.ok(['starter', 'standard', 'showcase'].includes(item.detail.tier));
    assert.ok(Number.isInteger(item.detail.effort.minutes) && item.detail.effort.minutes >= 5);
    assert.ok(['light', 'standard', 'heavy'].includes(item.detail.effort.model));
    assert.equal(typeof item.detail.effort.why, 'string');
    assert.ok(Array.isArray(item.detail.needs) && item.detail.needs.length >= 3);

    const thumbPath = join(ROOT, item.detail.preview);
    assert.ok(existsSync(thumbPath), `missing thumbnail ${item.detail.preview}`);
    const st = statSync(thumbPath);
    assert.ok(st.size > 200 && st.size < 20_000, `thumb size out of range: ${item.detail.preview}`);
    assert.match(readFileSync(thumbPath, 'utf8'), /^<svg /);

    if (!['t001', 't002', 't003'].includes(item.item_id)) {
      openTiers[item.detail.tier] += 1;
    }
  }

  const openTotal = openTiers.starter + openTiers.standard + openTiers.showcase;
  assert.equal(openTotal, 40);
  assert.ok(openTiers.standard / openTotal >= 1 / 3, 'at least one third of open slots must be standard');
  assert.ok(openTiers.showcase / openTotal >= 1 / 6, 'at least one sixth of open slots must be showcase');
});

test('proofs/index.json, desk/words.json, and static site follow Specs 22 and 25 copy and safety rules', () => {
  const index = readBaseJson(join(ROOT, 'proofs/index.json'), { unsignedIntegers: false });
  assert.equal(index.total, 43);
  assert.equal(index.proved, 3);
  assert.equal(index.open, 40);

  const words = readBaseJson(join(ROOT, 'desk/words.json'), { unsignedIntegers: false });
  assert.equal(words.slug, 'proof-library');
  for (const k of ['item_one', 'item_many', 'built_one', 'built_many', 'whole_name']) {
    assert.match(words[k], /^[A-Za-z0-9 -]{1,30}$/);
  }
  assert.match(words.site_label, /^[A-Za-z0-9 -]{1,40}$/);

  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const app = readFileSync(join(ROOT, 'src/app.js'), 'utf8');
  assert.ok(html.includes('Your name on the theorem you proved'));
  assert.ok(html.includes('https://loopfunder.com/help-build/proof-library'));
  assert.ok(html.includes('./src/desk-kit.css'));
  assert.ok(html.includes('./src/style.css'));
  assert.equal(app.includes('innerHTML'), false, 'site must render all data via textContent, never innerHTML');

  // Public copy hygiene: no AI vendor names, no "token", no money/prizes, no exclamation marks in public HTML/words.
  for (const text of [html.replace(/^<!doctype html>/i, ''), words.title, words.summary]) {
    assert.doesNotMatch(text, /\b(openai|anthropic|claude|chatgpt|gemini|grok|token|prize|bounty|cash|dollars)\b/i);
    assert.equal(text.includes('!'), false);
  }
});
