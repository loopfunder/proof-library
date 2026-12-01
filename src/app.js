// Wall of Theorems client: renders proved and open Lean 4 slots from ./proofs/index.json.
// All contributed or data text is rendered strictly through textContent (never raw HTML strings).

const state = {
  data: null,
  status: 'all',
  tier: 'all',
  branch: 'all',
  query: '',
  selectedId: null,
  activeFile: null,
};

const el = (tag, props = {}, children = []) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child !== null && child !== undefined) node.append(child);
  }
  return node;
};

function filteredTheorems() {
  if (!state.data) return [];
  const q = state.query.trim().toLowerCase();
  return state.data.theorems.filter((t) => {
    if (state.status !== 'all' && t.status !== state.status) return false;
    if (state.tier !== 'all' && t.tier !== state.tier) return false;
    if (state.branch !== 'all' && t.branch !== state.branch) return false;
    if (q) {
      const hay = `${t.id} ${t.title} ${t.branch} ${t.declaration_name} ${t.statement_display} ${t.proof?.author ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderWall() {
  const grid = document.getElementById('theorem-grid');
  const caption = document.getElementById('wall-caption');
  const items = filteredTheorems();
  grid.replaceChildren();
  caption.textContent = `Showing ${items.length} of ${state.data.total} theorems (${state.data.proved} lit, ${state.data.open} open)`;

  if (!items.length) {
    grid.append(el('p', { className: 'detail-empty', text: 'No theorems match the current filters.' }));
    return;
  }

  for (const t of items) {
    const proved = t.status === 'proved';
    const card = el('button', {
      type: 'button',
      role: 'listitem',
      className: `plaque${proved ? ' proved' : ''}${state.selectedId === t.id ? ' selected' : ''}`,
      'aria-pressed': state.selectedId === t.id ? 'true' : 'false',
      onClick: () => selectTheorem(t.id, true),
    }, [
      el('div', { className: 'plaque-top' }, [
        el('span', { className: 'plaque-id', text: t.id }),
        el('span', {
          className: `badge ${proved ? 'badge-proved' : `badge-${t.tier}`}`,
          text: proved ? 'proved' : `${t.tier} · ${t.points}pt`,
        }),
      ]),
      el('img', {
        className: 'plaque-thumb',
        src: `./${t.preview}`,
        alt: `${t.id}: ${t.title} (${proved ? `proved by ${t.proof.author}` : `open ${t.tier} slot`})`,
        width: '160',
        height: '124',
        loading: 'lazy',
      }),
      el('h3', { className: 'plaque-title', text: t.title }),
      el('p', { className: 'plaque-formula', text: t.statement_display }),
      el('div', { className: 'plaque-meta' }, [
        el('span', { text: t.branch }),
        proved
          ? el('span', { className: 'prover-handle', text: t.proof.seed ? `seed · ${t.proof.author}` : t.proof.author })
          : el('span', { text: t.effort ? `~${t.effort.minutes}m · ${t.effort.model}` : 'open' }),
      ]),
    ]);
    grid.append(card);
  }
}

function renderDetail() {
  const panel = document.getElementById('detail-content');
  const t = state.data?.theorems.find((x) => x.id === state.selectedId);
  if (!t) {
    panel.replaceChildren(el('p', { className: 'detail-empty', text: 'Select any plaque on the wall to inspect its frozen Lean 4 statement and verified proof.' }));
    return;
  }

  const proved = t.status === 'proved' && t.proof;
  const fullStatement = [
    ...(t.preamble ? [t.preamble, ''] : []),
    `theorem ${t.declaration_name} :`,
    `  ${t.statement}`,
  ].join('\n');

  const nodes = [
    el('div', { className: 'detail-header' }, [
      el('span', { className: 'plaque-id', text: t.id }),
      el('span', { className: `badge ${proved ? 'badge-proved' : `badge-${t.tier}`}`, text: proved ? 'proved' : 'open slot' }),
      el('span', { className: `badge badge-${t.tier}`, text: `${t.tier} · ${t.points} ${t.points === 1 ? 'point' : 'points'}` }),
      el('span', { className: 'badge', text: t.branch }),
    ]),
    el('h2', { text: t.title }),
    el('p', { className: 'detail-summary', text: t.summary }),
  ];

  const kvEntries = [
    ['Slot directory', `${t.slot_path}/`],
    ['Declaration', t.declaration_name],
    ['Allowed axioms', (t.allowed_axioms ?? []).join(', ') || 'none'],
    proved
      ? ['Proved by', t.proof.seed ? `${t.proof.author} (seed)` : t.proof.author]
      : ['Estimated effort', t.effort ? `${t.effort.minutes} min (${t.effort.model})` : 'unspecified'],
  ];
  if (proved) {
    kvEntries.push(['Proof size', `${t.proof.total_lines} lines · ${t.proof.file_count} ${t.proof.file_count === 1 ? 'file' : 'files'}`]);
    kvEntries.push(['Bundle SHA-256', `${t.proof.bundle_sha256.slice(0, 16)}...`]);
  }

  nodes.push(el('dl', { className: 'kv-grid' }, kvEntries.map(([k, v]) => el('div', { className: 'kv-item' }, [
    el('dt', { text: k }),
    el('dd', { text: v }),
  ]))));

  nodes.push(el('h3', { className: 'section-label', text: 'Frozen Lean 4 Statement' }));
  nodes.push(el('pre', { className: 'code-block' }, [el('code', { text: fullStatement })]));

  if (proved) {
    const files = t.proof.files;
    if (!state.activeFile || !files.some((f) => f.rel === state.activeFile)) {
      state.activeFile = files.find((f) => f.rel === 'Proof.lean')?.rel ?? files[0]?.rel;
    }
    const chosen = files.find((f) => f.rel === state.activeFile) ?? files[0];
    nodes.push(el('h3', { className: 'section-label', text: `Verified Proof Bundle (${files.length} ${files.length === 1 ? 'file' : 'files'})` }));
    if (files.length > 1) {
      nodes.push(el('div', { className: 'file-tabs', role: 'tablist' }, files.map((f) => el('button', {
        type: 'button',
        role: 'tab',
        className: `file-tab${f.rel === chosen.rel ? ' active' : ''}`,
        'aria-selected': f.rel === chosen.rel ? 'true' : 'false',
        text: f.rel,
        onClick: () => { state.activeFile = f.rel; renderDetail(); },
      }))));
    }
    nodes.push(el('pre', { className: 'code-block' }, [el('code', { text: chosen?.content ?? '' })]));
  } else {
    if (t.effort?.why) {
      nodes.push(el('h3', { className: 'section-label', text: 'Why This Effort Estimate' }));
      nodes.push(el('p', { className: 'detail-summary', text: t.effort.why }));
    }
    if (t.needs?.length) {
      nodes.push(el('h3', { className: 'section-label', text: 'What This Slot Needs' }));
      nodes.push(el('ul', { className: 'needs-list' }, t.needs.map((n) => el('li', { text: n }))));
    }
    nodes.push(el('h3', { className: 'section-label', text: 'Check Locally' }));
    nodes.push(el('pre', { className: 'code-block' }, [el('code', { text: `node tools/desk-check/local.mjs ${t.slot_path}` })]));
    nodes.push(el('div', { className: 'detail-cta' }, [
      el('a', {
        className: 'btn btn-primary',
        href: 'https://loopfunder.com/help-build/proof-library',
        text: 'Prove this theorem with your own agent',
      }),
    ]));
  }

  panel.replaceChildren(...nodes);
}

function selectTheorem(id, pushHash = false) {
  state.selectedId = id;
  state.activeFile = null;
  if (pushHash && window.location.hash !== `#${id}`) {
    history.replaceState(null, '', `#${id}`);
  }
  renderWall();
  renderDetail();
}

function wireControls() {
  const branches = [...new Set(state.data.theorems.map((t) => t.branch))].sort();
  const branchBox = document.getElementById('branch-filters');
  for (const b of branches) {
    branchBox.append(el('button', {
      type: 'button',
      className: 'chip',
      'data-filter': 'branch',
      'data-value': b,
      text: b,
    }));
  }

  document.querySelector('.controls').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-filter]');
    if (!btn) return;
    const group = btn.getAttribute('data-filter');
    const value = btn.getAttribute('data-value');
    state[group] = value;
    for (const sibling of btn.parentElement.querySelectorAll('button[data-filter]')) {
      sibling.classList.toggle('active', sibling === btn);
    }
    renderWall();
  });

  document.getElementById('search-input').addEventListener('input', (event) => {
    state.query = event.target.value;
    renderWall();
  });

  window.addEventListener('hashchange', () => {
    const id = window.location.hash.replace(/^#/, '');
    if (state.data.theorems.some((t) => t.id === id)) selectTheorem(id, false);
  });
}

async function boot() {
  const res = await fetch('./proofs/index.json');
  if (!res.ok) throw new Error(`Failed to load proofs/index.json (${res.status})`);
  state.data = await res.json();
  document.getElementById('stat-proved').textContent = String(state.data.proved);
  document.getElementById('stat-open').textContent = String(state.data.open);
  document.getElementById('stat-total').textContent = String(state.data.total);
  document.getElementById('stat-toolchain').textContent = state.data.toolchain.replace('leanprover/', '');

  wireControls();
  const hashId = window.location.hash.replace(/^#/, '');
  const initial = state.data.theorems.find((t) => t.id === hashId)?.id ?? state.data.theorems[0]?.id ?? null;
  selectTheorem(initial, false);
}

boot().catch((err) => {
  document.getElementById('wall-caption').textContent = `Could not load theorem index: ${err.message}`;
});
