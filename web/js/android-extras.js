'use strict';

/*
 * Extras for the Android build: a stick drift test and a per-controller history.
 * History lives in localStorage and is keyed by the controller's serial / address.
 */

const KEY = 'dsToolsHistory';
const MAX_PER_CONTROLLER = 100;
const SAMPLE_MS = 20;
const DURATION_MS = 10000;

let ctx = null; // { getController, getCirc }

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const pct = (v, d = 1) => (v * 100).toFixed(d) + ' %';

function loadDb() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
}

function saveDb(db) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { console.warn('History not saved', e); }
}

async function controllerId() {
  const c = ctx.getController();
  if (!c) return null;
  let model = 'Controller';
  let serial = '';
  try { model = c.getModel(); } catch (e) { /* keep default */ }
  try {
    const inner = c.currentController || c;
    serial = String((c.getSerialNumber ? await c.getSerialNumber() : await inner.getSerialNumber()) || '');
  } catch (e) { /* clones may not report one */ }
  return { id: `${model}:${serial || 'unknown'}`, model, serial };
}

async function record(type, data = {}) {
  try {
    const who = await controllerId();
    if (!who) return;
    const db = loadDb();
    const slot = db[who.id] || (db[who.id] = { model: who.model, serial: who.serial, entries: [] });
    slot.entries.push({ t: Date.now(), type, data });
    if (slot.entries.length > MAX_PER_CONTROLLER) slot.entries.splice(0, slot.entries.length - MAX_PER_CONTROLLER);
    saveDb(db);
  } catch (e) {
    console.warn('History error', e);
  }
}

function circData() {
  try {
    const { l, r } = ctx.getCirc();
    const out = {};
    if (Number.isFinite(l) && l > 0) out.l = +l.toFixed(1);
    if (Number.isFinite(r) && r > 0) out.r = +r.toFixed(1);
    return Object.keys(out).length ? out : null;
  } catch (e) {
    return null; // history is optional, never let it affect a calibration
  }
}

export function recordSaved() {
  try { record('save', { circ: circData() }); } catch (e) { /* history only */ }
}

export function attachExtras(ctrl) {
  const wrap = (name, type) => {
    const orig = ctrl[name];
    if (typeof orig !== 'function' || orig.__dsWrapped) return;
    const wrapped = async function (...args) {
      const res = await orig.apply(this, args);
      try {
        if (!(res && (res.ok === false || res.error))) {
          record(type, type === 'range' ? { circ: circData() } : {});
        }
      } catch (e) { /* history only */ }
      return res;
    };
    wrapped.__dsWrapped = true;
    ctrl[name] = wrapped;
  };
  wrap('calibrateSticksEnd', 'center');
  wrap('calibrateRangeEnd', 'range');
}

/* ------------------------------ drift test ------------------------------ */

function stats(samples, kx, ky) {
  const n = samples.length;
  let mx = 0;
  let my = 0;
  samples.forEach((s) => { mx += s[kx]; my += s[ky]; });
  mx /= n;
  my /= n;
  let jitter = 0;
  samples.forEach((s) => { jitter = Math.max(jitter, Math.hypot(s[kx] - mx, s[ky] - my)); });
  return { x: mx, y: my, off: Math.hypot(mx, my), jit: jitter };
}

function ensureModal() {
  let el = document.getElementById('driftModal');
  if (el) return el;
  el = document.createElement('div');
  el.className = 'modal fade';
  el.id = 'driftModal';
  el.tabIndex = -1;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `
    <div class="modal-dialog modal-dialog-centered">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">Drift test</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
        </div>
        <div class="modal-body" id="driftBody"></div>
        <div class="modal-footer" id="driftFooter"></div>
      </div>
    </div>`;
  document.body.appendChild(el);
  return el;
}

function verdict(l, r) {
  const off = Math.max(l.off, r.off);
  const jit = Math.max(l.jit, r.jit);
  const lines = [];
  if (off < 0.015) lines.push('Both sticks rest close to center.');
  else if (off < 0.04) lines.push('Slight offset. A center calibration should fix it.');
  else lines.push('Large offset. Run a center calibration. If it comes back, the stick itself is worn.');
  if (jit > 0.02) lines.push('The reading is noisy at rest. Calibration cannot remove noise; that points to the stick or sensor.');
  return lines;
}

function resultRow(name, s) {
  return `<tr><th scope="row">${name}</th><td>${pct(s.x, 2)}</td><td>${pct(s.y, 2)}</td>
    <td>${pct(s.off, 2)}</td><td>${pct(s.jit, 2)}</td></tr>`;
}

export async function startDriftTest() {
  const c = ctx.getController();
  const body0 = document.getElementById('driftBody');
  const el = ensureModal();
  const body = document.getElementById('driftBody') || body0;
  const footer = document.getElementById('driftFooter');
  const modal = bootstrap.Modal.getOrCreateInstance(el);
  let timer = null;

  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  el.addEventListener('hidden.bs.modal', stop, { once: true });

  const intro = () => {
    body.innerHTML = '<p class="mb-0">Put the controller down and let go of both sticks. Don\u2019t touch it for 10 seconds.</p>';
    footer.innerHTML = '<button type="button" class="btn btn-success" id="driftStart">Start</button>';
    document.getElementById('driftStart').onclick = run;
  };

  const run = () => {
    if (!c || !c.button_states || !c.button_states.sticks) {
      body.innerHTML = '<p class="mb-0">No stick data yet. Move a stick once and try again.</p>';
      footer.innerHTML = '';
      return;
    }
    const samples = [];
    const t0 = Date.now();
    footer.innerHTML = '';
    body.innerHTML = `<p>Keep still\u2026</p>
      <div class="progress" role="progressbar" aria-label="Drift test progress"><div class="progress-bar" id="driftBar" style="width:0%"></div></div>`;
    timer = setInterval(async () => {
      const st = c.button_states.sticks;
      samples.push({ lx: st.left.x, ly: st.left.y, rx: st.right.x, ry: st.right.y });
      const p = Math.min(1, (Date.now() - t0) / DURATION_MS);
      const bar = document.getElementById('driftBar');
      if (bar) bar.style.width = `${Math.round(p * 100)}%`;
      if (p >= 1) { stop(); await finish(samples); }
    }, SAMPLE_MS);
  };

  const finish = async (samples) => {
    const l = stats(samples, 'lx', 'ly');
    const r = stats(samples, 'rx', 'ry');
    let prev = null;
    try {
      const who = await controllerId();
      const entries = (loadDb()[who.id] || { entries: [] }).entries.filter((e) => e.type === 'drift');
      prev = entries.length ? entries[entries.length - 1] : null;
    } catch (e) { /* no comparison */ }
    const round = (s) => ({ x: +s.x.toFixed(4), y: +s.y.toFixed(4), off: +s.off.toFixed(4), jit: +s.jit.toFixed(4) });
    record('drift', { l: round(l), r: round(r) });

    const cmp = prev
      ? `<p class="mb-0 mt-2 text-secondary">Previous test: left ${pct(prev.data.l.off, 2)}, right ${pct(prev.data.r.off, 2)} offset.</p>`
      : '';
    body.innerHTML = `
      <div class="table-responsive"><table class="table table-sm ds-drift-table mb-2">
        <thead><tr><th></th><th>X</th><th>Y</th><th>Offset</th><th>Jitter</th></tr></thead>
        <tbody>${resultRow('Left', l)}${resultRow('Right', r)}</tbody>
      </table></div>
      <p class="mb-0">${verdict(l, r).map(esc).join(' ')}</p>${cmp}
      <p class="mb-0 mt-2 text-secondary" style="font-size:12px">Values are a share of full stick travel. Offset is the average position; jitter is the largest swing around it.</p>`;
    footer.innerHTML = '<button type="button" class="btn btn-outline-primary" id="driftAgain">Run again</button>';
    document.getElementById('driftAgain').onclick = intro;
  };

  intro();
  modal.show();
}

/* ------------------------------- history -------------------------------- */

const LABELS = { center: 'Center calibration', range: 'Range calibration', save: 'Saved to controller', drift: 'Drift test' };

function detail(e) {
  const d = e.data || {};
  if (e.type === 'drift') {
    return `Left ${pct(d.l.off, 2)} (jitter ${pct(d.l.jit, 2)}) \u00b7 Right ${pct(d.r.off, 2)} (jitter ${pct(d.r.jit, 2)})`;
  }
  if (d.circ) {
    const parts = [];
    if (d.circ.l != null) parts.push(`Left ${d.circ.l.toFixed(1)} %`);
    if (d.circ.r != null) parts.push(`Right ${d.circ.r.toFixed(1)} %`);
    return `Circularity error: ${parts.join(' \u00b7 ')}`;
  }
  return '';
}

export async function renderHistory() {
  const root = document.getElementById('history-body');
  if (!root) return;
  const db = loadDb();
  let current = null;
  try { current = (await controllerId())?.id; } catch (e) { /* offline */ }
  const ids = Object.keys(db).sort((a, b) => (a === current ? -1 : b === current ? 1 : 0));
  if (!ids.length) {
    root.innerHTML = '<p class="text-secondary mb-0">Nothing recorded yet. Calibrations, saves and drift tests show up here for each controller.</p>';
    return;
  }
  root.innerHTML = ids.map((id) => {
    const slot = db[id];
    const rows = slot.entries.slice().reverse().map((e) => `
      <tr><td class="ds-hist-time">${esc(new Date(e.t).toLocaleString())}</td>
      <td>${esc(LABELS[e.type] || e.type)}</td><td>${esc(detail(e))}</td></tr>`).join('');
    const title = `${esc(slot.model)}${slot.serial ? ' \u00b7 ' + esc(slot.serial) : ''}${id === current ? ' (connected)' : ''}`;
    return `<div class="card mb-3"><div class="card-header">${title}</div>
      <div class="table-responsive"><table class="table table-sm ds-hist-table mb-0"><tbody>${rows}</tbody></table></div></div>`;
  }).join('') + '<button type="button" class="btn btn-outline-secondary btn-sm" id="historyClear">Clear history</button>';
  document.getElementById('historyClear').onclick = () => {
    if (confirm('Delete the history of all controllers?')) { saveDb({}); renderHistory(); }
  };
}

export function initExtras(options) {
  ctx = options;
  window.start_drift_test = startDriftTest;
  document.getElementById('history-tab')?.addEventListener('shown.bs.tab', renderHistory);
}
