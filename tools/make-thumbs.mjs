// Deterministic SVG thumbnail generator for Proof Library (Spec 25 Part 3).
// Produces thumbs/<id>.svg for every proved theorem and thumbs/slot-<id>.svg for every open slot.
// Standard library only, no network, each SVG under 20 KB and readable at 160 px.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndexData } from './registry/registry-format.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const THUMBS_DIR = join(ROOT, 'thumbs');

const BRANCH_COLORS = {
  'Number Theory': { accent: '#d99b26', glow: '#f4c762', tint: '#2a2214' },
  Algebra: { accent: '#5ca9e6', glow: '#9ad0f8', tint: '#152230' },
  Combinatorics: { accent: '#48b885', glow: '#84e0b4', tint: '#14261f' },
  'Logic & Sets': { accent: '#b97cf0', glow: '#d8b2fa', tint: '#21182c' },
  Inequalities: { accent: '#e07a5f', glow: '#f3aa95', tint: '#2a1a16' },
};

const TIER_DOTS = { starter: 1, standard: 2, showcase: 3 };

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapLine(text, maxChars = 24) {
  const words = String(text ?? '').split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + (cur ? ' ' : '') + w).length > maxChars && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length === 2) break;
    } else {
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  if (cur && lines.length < 2) lines.push(cur);
  return lines;
}

export function renderTheoremThumb(t) {
  const palette = BRANCH_COLORS[t.branch] ?? BRANCH_COLORS['Number Theory'];
  const proved = t.status === 'proved';
  const dots = TIER_DOTS[t.tier] ?? 1;
  const titleLines = wrapLine(t.title, 22);
  const formula = t.statement_display.length > 30 ? `${t.statement_display.slice(0, 29)}...` : t.statement_display;

  const dotSvgs = Array.from({ length: 3 }, (_, i) => {
    const cx = 136 + i * 8;
    const fill = i < dots ? palette.accent : 'none';
    const stroke = palette.accent;
    return `<circle cx="${cx}" cy="18" r="2.6" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`;
  }).join('');

  // Geometric motif reflecting proof structure (lit bars for proved lines, dashed ghost for open slot).
  const motif = proved
    ? Array.from({ length: Math.min(7, Math.max(3, Math.ceil((t.proof?.total_lines ?? 6) / 3))) }, (_, i) => {
        const w = 38 + ((i * 23 + t.id.charCodeAt(3) * 7) % 72);
        const y = 76 + i * 6;
        const x = 14 + (i % 3) * 8;
        return `<rect x="${x}" y="${y}" width="${w}" height="3" rx="1.5" fill="${palette.glow}" opacity="${(0.45 + (i % 3) * 0.2).toFixed(2)}"/>`;
      }).join('')
    : `<rect x="14" y="76" width="132" height="28" rx="4" fill="none" stroke="${palette.accent}" stroke-width="1" stroke-dasharray="4 3" opacity="0.55"/>
       <text x="80" y="94" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8.5" fill="${palette.glow}" opacity="0.75">OPEN THEOREM SLOT</text>`;

  const footer = proved
    ? `PROVED BY ${esc(t.proof?.author ?? 'seed').toUpperCase()}`
    : `${esc(t.tier).toUpperCase()} · ${t.points} PT${t.points === 1 ? '' : 'S'}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 124" width="160" height="124" role="img" aria-label="${esc(t.id)} ${esc(t.title)}">
  <rect x="1" y="1" width="158" height="122" rx="8" fill="${proved ? palette.tint : '#131720'}" stroke="${palette.accent}" stroke-width="${proved ? '1.8' : '1'}" stroke-opacity="${proved ? '0.95' : '0.45'}"/>
  <rect x="1" y="1" width="158" height="4" rx="2" fill="${palette.accent}" opacity="${proved ? '1' : '0.35'}"/>
  <text x="12" y="21" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" font-weight="700" fill="${palette.glow}">${esc(t.id)}</text>
  ${dotSvgs}
  <text x="12" y="38" font-family="system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="600" fill="#f3f5f8">${esc(titleLines[0] ?? '')}</text>
  ${titleLines[1] ? `<text x="12" y="51" font-family="system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="600" fill="#d7dde8">${esc(titleLines[1])}</text>` : ''}
  <text x="12" y="66" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="7.5" fill="#9fb0c7">${esc(formula)}</text>
  ${motif}
  <text x="12" y="116" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="7.5" font-weight="600" fill="${proved ? palette.glow : '#8c99ad'}">${footer}</text>
</svg>\n`;
}

export function generateThumbs(root = ROOT, preloaded = null) {
  const dir = join(root, 'thumbs');
  mkdirSync(dir, { recursive: true });
  const data = preloaded ?? buildIndexData(root, { local: true });
  let count = 0;
  for (const t of data.theorems) {
    const fileName = t.status === 'proved' ? `${t.id}.svg` : `slot-${t.id}.svg`;
    const svg = renderTheoremThumb(t);
    if (Buffer.byteLength(svg, 'utf8') >= 20_000) throw new Error(`thumbnail ${fileName} exceeds 20 KB`);
    writeFileSync(join(dir, fileName), svg, 'utf8');
    count += 1;
  }
  return count;
}

if (import.meta.main) {
  const n = generateThumbs(ROOT);
  console.log(`Generated ${n} SVG thumbnails in thumbs/.`);
}
