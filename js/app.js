import { inch, ftIn, parseLen, esc, clamp, deepClone } from './util.js';
import { toast, download, pickFile, confirmBox, openDialog } from './ui/dialogs.js';
import { icon } from './ui/glyphs.js';
import { MAX_PLAYFIELD_IN } from './domain/machine.js';
import { validateProject, switchListProject, isV2 } from './domain/project.js';
import { migrateV1 } from './domain/v2/migrate.js';
import { boardExtents, footprintOffsetBounds, measureValue, resolvePart, resolveProfile } from './domain/v2/geometry.js';
import {
  SNAP_STEPS, DEFAULT_SNAP, addCatalogPart, removeParts, duplicateParts, mirrorParts,
  rotateParts, setPartRotation, clampGroupDelta, moveParts, catalogItemBlockReason, snapClamp, snapTo,
  setPartPlacementField, setBallsInstalled, troughResizeNeeded, addedValidationErrors,
  addPartRule, removePartRule, setPartRuleScore, ruleForPart,
} from './domain/v2/edit.js';
import { isScoringType } from './domain/v2/model.js';
import { CATALOG_ITEMS, CATALOG_CATEGORIES, catalogProfile } from './catalog.js';
import { newBench, act } from './domain/bench.js';
import { exportMpf } from './mpf/export.js';
import { drawSvg, SCALE, PAD } from './draw-svg.js';
import { zip } from './zip.js';
import { VERSION } from './version.js';
import { changelogHtml } from './changelog.js';

const KEY = 'pinflow.machine';
const BACKUP_KEY = 'pinflow.machine.backup';
const PREFS_KEY = 'pinflow.prefs';
const $ = (id) => document.getElementById(id);
const sheet = $('sheet'), panel = $('panel');
let machine, selectedIds = new Set(), undo = [], redo = [];
let testing = false, bench = null, benchStart = 0;
let tool = 'select';
let leftTab = 'parts', sumTab = 'props';
let drag = null, panning = null, pinch = null, marquee = null, catalogDrag = null;
let suppressCatalogClick = false;
let catalogQuery = '';
const activePointers = new Map();
let baseView = null, view = null, viewKey = '';
const prefs = (() => {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY));
    return {
      grid: p?.grid !== false,
      dims: p?.dims !== false,
      snap: SNAP_STEPS.includes(p?.snap) ? p.snap : DEFAULT_SNAP,
    };
  } catch { return { grid: true, dims: true, snap: DEFAULT_SNAP }; }
})();
const SNAP_LABELS = { 1: '1"', 0.5: '1/2"', 0.25: '1/4"', 0.125: '1/8"', 0.0625: '1/16"' };
const snapLabel = (step = prefs.snap) => SNAP_LABELS[step] || `${step}"`;

const LENGTHS = { x: 'From left', y: 'From bottom', diameter: 'Diameter', batLength: 'Bat length', laneWidth: 'Lane width', drainWidth: 'Drain width' };
const NUMBERS = { restAngle: 'Rest angle (degrees)', switch: 'Switch no.', coil: 'Coil no.', mainCoil: 'Main coil no.', holdCoil: 'Hold coil no.', light: 'Light no.', pulseMs: 'Coil pulse (ms)' };
const MEASURE_SOURCES = ['placeholder', 'design', 'datasheet', 'measured'];
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (obj, key) => obj !== null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
const isV2Machine = (m = machine) => isV2(m);
const boardDims = (m = machine) => {
  if (!isV2(m)) return { width: m?.playfield?.width ?? 0, length: m?.playfield?.length ?? 0 };
  return boardExtents(m.board) || { width: 0, length: 0 };
};
const sourceOf = (m) => (isObject(m) && typeof m.source === 'string' ? m.source : 'unknown');
const measureNumber = (m) => measureValue(m);
const designMeasure = (value) => ({ value, source: 'design' });
const sourceTag = (m) => `<span class="src-tag" data-src-tag>${esc(sourceOf(m))}</span>`;
const pendingSources = new Map();
const pendingReferences = new Map();
const pendingKey = (...parts) => parts.join('|');
const v2NoPlacement = (p) => !isObject(p.placement);
const v2PositionUnknown = (p) => isObject(p.placement)
  && (measureValue(p.placement.x) === null || measureValue(p.placement.y) === null);
const sourceOptions = (selected) => MEASURE_SOURCES.map((s) => `<option value="${s}"${s === selected ? ' selected' : ''}>${s}</option>`).join('');
const v2SourceFor = (m) => (isObject(m) && MEASURE_SOURCES.includes(m.source) ? m.source : 'placeholder');
const LEFT_TABS = {
  parts: { label: 'Parts', kicker: 'Design', title: 'Parts', desc: 'Pick a part to edit, or add a bumper.' },
  table: { label: 'Table', kicker: 'Machine', title: 'Playfield table', desc: 'Dimensions, ball count and switches closed at power-up.' },
  bench: { label: 'Bench', kicker: 'Test', title: 'Virtual bench', desc: 'Simulated switches only. Nothing physical.' },
  events: { label: 'Events', kicker: 'Test', title: 'Event history', desc: 'Newest first, with simulated elapsed time.' },
};

const slug = () => machine.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'machine';
const selectionIds = () => [...selectedIds].filter((id) => machine.parts.some((p) => p.id === id));
const part = () => {
  const ids = selectionIds();
  return ids.length === 1 ? machine.parts.find((p) => p.id === ids[0]) || null : null;
};
const label = (p) => p.id.replace(/_/g, ' ') + (p.type === 'flipper' ? ' flipper' : p.type === 'button' ? ' button' : '');
const setSave = (text) => { const el = $('saveState'); if (el) el.textContent = text; };
const store = () => {
  try { localStorage.setItem(KEY, JSON.stringify(machine)); setSave('Saved locally'); }
  catch { setSave('Session only'); }
};
const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* optional */ } };

function snapshot(before = deepClone(machine)) { undo.push(before); if (undo.length > 2000) undo.shift(); redo = []; }
function pruneSelection() {
  const ids = new Set(machine.parts.map((p) => p.id));
  selectedIds = new Set([...selectedIds].filter((id) => ids.has(id)));
}
function step(from, to) {
  if (testing || !from.length) return;
  pendingSources.clear(); pendingReferences.clear();
  to.push(deepClone(machine)); machine = from.pop();
  pruneSelection();
  render();
}

// ---------------- drawing ----------------
function drawSheet() {
  const selection = isV2Machine() ? selectionIds() : (selectedIds.size === 1 ? selectionIds()[0] ?? null : null);
  sheet.innerHTML = drawSvg(machine, { selected: selection, grid: prefs.grid, dimensions: prefs.dims });
  const svg = sheet.firstElementChild;
  if (!svg) return;
  const dims = boardDims();
  const key = `${dims.width}x${dims.length}`;
  if (!baseView || key !== viewKey) {
    const vb = svg.viewBox.baseVal;
    baseView = { x: vb.x, y: vb.y, w: vb.width, h: vb.height };
    view = { ...baseView };
    viewKey = key;
  }
  applyView();
}
function applyView() {
  const svg = sheet.firstElementChild;
  if (!svg || !view) return;
  svg.setAttribute('viewBox', `${view.x.toFixed(2)} ${view.y.toFixed(2)} ${view.w.toFixed(2)} ${view.h.toFixed(2)}`);
}
function fitView() {
  if (baseView) view = { ...baseView };
  drawSheet();
}
function zoomView(factor, cx = null, cy = null) {
  if (!view || !baseView) return;
  if (cx == null) cx = view.x + view.w / 2;
  if (cy == null) cy = view.y + view.h / 2;
  const targetW = clamp(view.w * factor, baseView.w / 4, baseView.w * 4);
  const f = targetW / view.w;
  view.x = cx - (cx - view.x) * f;
  view.y = cy - (cy - view.y) * f;
  view.w *= f; view.h *= f;
  drawSheet();
}

// ---------------- panels ----------------
function placementTag(p) {
  if (!isV2Machine()) return '';
  if (v2NoPlacement(p)) return '<span class="tag warn">not on playfield</span>';
  if (v2PositionUnknown(p)) return '<span class="tag warn">position unknown</span>';
  return '';
}
function drawParts() {
  $('parts').innerHTML = machine.parts.map((p) => {
    const ic = p.type === 'flipper' ? 'mirror' : p.type === 'bumper' ? 'box' : p.type === 'plunger' ? 'up' : p.type === 'trough' ? 'down' : 'cursor';
    const offBoard = placementTag(p);
    return `<button type="button" class="part" data-pick="${esc(p.id)}" aria-pressed="${selectedIds.has(p.id)}"><span class="pthumb">${icon(ic)}</span><b>${esc(label(p))}</b><span class="meta"><span>${esc(p.type)}</span>${offBoard}<span class="tag">${esc(p.id)}</span></span></button>`;
  }).join('');
}

const CATALOG_STYLES = {
  bumper: { fill: '#f5b72e', stroke: '#4f3d12' },
  flipper: { fill: '#9a6bd6', stroke: '#5a2f9c' },
  slingshot: { fill: '#4aa39e', stroke: '#1f5f5b' },
  target: { fill: '#6fa3d9', stroke: '#1f4f82' },
  rollover: { fill: '#9a6bd6', stroke: '#5a2f9c' },
  plunger: { fill: '#c9ced6', stroke: '#4f5761' },
  trough: { fill: '#8b95a1', stroke: '#4f5761' },
  button: { fill: '#f5b72e', stroke: '#4f3d12' },
};
function catalogShapeFor(item) {
  const profile = catalogProfile(item.profile);
  const shape = isObject(profile) ? profile.footprint : null;
  if (!isObject(shape)) return null;
  const ox = hasOwn(shape, 'x') ? measureValue(shape.x) : 0;
  const oy = hasOwn(shape, 'y') ? measureValue(shape.y) : 0;
  if (ox === null || oy === null) return null;
  const mirror = item.mirror === true;
  const cx = mirror ? -ox : ox;
  const cy = oy;
  if (shape.shape === 'circle') {
    const d = measureValue(shape.diameter);
    if (d === null || d <= 0) return null;
    return { kind: 'circle', cx, cy, r: d / 2 };
  }
  if (shape.shape === 'rect') {
    const w = measureValue(shape.width);
    const l = measureValue(shape.length);
    if (w === null || l === null || w <= 0 || l <= 0) return null;
    return {
      kind: 'polygon',
      points: [
        { x: cx - w / 2, y: cy - l / 2 }, { x: cx + w / 2, y: cy - l / 2 },
        { x: cx + w / 2, y: cy + l / 2 }, { x: cx - w / 2, y: cy + l / 2 },
      ],
    };
  }
  if (shape.shape === 'polygon' && Array.isArray(shape.points) && shape.points.length >= 3) {
    const points = [];
    for (const point of shape.points) {
      const x = measureValue(point && point.x);
      const y = measureValue(point && point.y);
      if (x === null || y === null) return null;
      points.push({ x: mirror ? -x : x, y });
    }
    return { kind: 'polygon', points };
  }
  return null;
}
function catalogShapeBounds(shape) {
  if (shape.kind === 'circle') {
    return { minX: shape.cx - shape.r, maxX: shape.cx + shape.r, minY: shape.cy - shape.r, maxY: shape.cy + shape.r };
  }
  const xs = shape.points.map((p) => p.x);
  const ys = shape.points.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
const CATALOG_VIEW = (() => {
  let maxW = 1;
  let maxH = 1;
  for (const item of CATALOG_ITEMS) {
    const shape = catalogShapeFor(item);
    if (!shape) continue;
    const b = catalogShapeBounds(shape);
    maxW = Math.max(maxW, b.maxX - b.minX);
    maxH = Math.max(maxH, b.maxY - b.minY);
  }
  return { w: maxW + 0.5, h: maxH + 0.5 };
})();
function catalogThumbSvg(item) {
  const shape = catalogShapeFor(item);
  if (!shape) return '';
  const b = catalogShapeBounds(shape);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const vb = `${(cx - CATALOG_VIEW.w / 2).toFixed(3)} ${(-cy - CATALOG_VIEW.h / 2).toFixed(3)} ${CATALOG_VIEW.w} ${CATALOG_VIEW.h}`;
  const style = CATALOG_STYLES[item.type] || { fill: '#c9ced6', stroke: '#4f5761' };
  let body = '';
  if (shape.kind === 'circle') {
    body = `<circle cx="${shape.cx.toFixed(3)}" cy="${(-shape.cy).toFixed(3)}" r="${shape.r.toFixed(3)}" fill="${style.fill}" fill-opacity=".8" stroke="${style.stroke}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
  } else {
    const points = shape.points.map((p) => `${p.x.toFixed(3)},${(-p.y).toFixed(3)}`).join(' ');
    body = `<polygon points="${points}" fill="${style.fill}" fill-opacity=".8" stroke="${style.stroke}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${body}</svg>`;
}
function catalogSizeText(item) {
  const shape = catalogShapeFor(item);
  if (!shape) return '';
  const b = catalogShapeBounds(shape);
  return `${inch(b.maxX - b.minX)} × ${inch(b.maxY - b.minY)}`;
}
function drawCatalogList() {
  const host = $('catalogList');
  if (!host) return;
  const q = catalogQuery.trim().toLowerCase();
  const matches = (item) => !q || `${item.name} ${item.type} ${item.category} ${item.key}`.toLowerCase().includes(q);
  const groups = CATALOG_CATEGORIES
    .map((category) => ({ category, items: CATALOG_ITEMS.filter((item) => item.category === category && matches(item)) }))
    .filter((group) => group.items.length);
  if (!groups.length) {
    host.innerHTML = '<p class="empty">No matching parts</p>';
    return;
  }
  host.innerHTML = groups.map((group) => {
    const cards = group.items.map((item) => {
      const reason = testing ? 'Switch to Design mode to add parts' : catalogItemBlockReason(machine, item);
      const disabled = !!reason;
      const hint = item.mirror ? 'mirrored' : 'drag or click';
      return `<button type="button" class="cat-item" data-catalog="${esc(item.key)}" data-catalog-type="${esc(item.type)}"${disabled ? ' disabled aria-disabled="true"' : ''} title="${esc(reason || item.name)}">
        <span class="cat-thumb">${catalogThumbSvg(item)}</span>
        <span class="cat-name">${esc(item.name)}</span>
        <span class="cat-meta"><span>${esc(catalogSizeText(item))}</span>${disabled ? '' : `<span>${esc(hint)}</span>`}</span>
        ${reason ? `<span class="cat-reason">${esc(reason)}</span>` : ''}
      </button>`;
    }).join('');
    return `<div class="catalog-group"><h3>${esc(group.category)}</h3><div class="catalog-list">${cards}</div></div>`;
  }).join('');
}
function drawCatalog() {
  const host = $('catalog');
  if (!isV2Machine()) { host.hidden = true; host.innerHTML = ''; return; }
  host.hidden = false;
  host.innerHTML = `<label class="cat-search"><input class="inp" type="search" data-catalog-search placeholder="Search parts" aria-label="Search parts" value="${esc(catalogQuery)}" autocomplete="off"></label><div id="catalogList"></div>`;
  drawCatalogList();
}
function actionButtonsHtml() {
  return `<h3 class="sub">Actions</h3><div class="row edit-actions">
    <button class="btn small" data-a="duplicate" type="button"${testing ? ' disabled' : ''}>${icon('dup')}Duplicate</button>
    <button class="btn small" data-a="mirror" type="button"${testing ? ' disabled' : ''}>${icon('mirror')}Mirror</button>
    <button class="btn small" data-a="rotminus" type="button"${testing ? ' disabled' : ''}>${icon('rotl')}−15°</button>
    <button class="btn small" data-a="rotplus" type="button"${testing ? ' disabled' : ''}>${icon('rotr')}+15°</button>
    <button class="btn small danger" data-a="del" type="button"${testing ? ' disabled' : ''}>${icon('trash')}Remove</button>
  </div>`;
}
function drawPanelMultiV2(ids) {
  panel.innerHTML = `<div class="group"><h2>${ids.length} parts selected</h2>
    <p class="hint">Group moves keep spacing and stop at the board edge. Duplicate and mirror work on the whole selection.</p>
    ${actionButtonsHtml()}
    <button class="btn small ghost" data-a="none" type="button">Clear selection</button></div>`;
}
function drawPanel() {
  if (isV2Machine()) {
    const ids = selectionIds();
    if (ids.length > 1) { drawPanelMultiV2(ids); return; }
  }
  const p = part();
  if (!p) { panel.innerHTML = '<p class="empty">Pick a part in the list or on the playfield to edit its placement and wiring.</p>'; return; }
  if (isV2Machine()) { drawPanelV2(p); return; }
  const row = (k, name, v) => `<label class="q"><span>${name}</span><input class="inp" data-key="${k}" value="${esc(v)}" autocomplete="off"></label>`;
  panel.innerHTML = `<div class="group"><h2>${esc(label(p))}</h2><div class="fields">`
    + Object.entries(LENGTHS).filter(([k]) => p[k] !== undefined).map(([k, n]) => row(k, n, inch(p[k]))).join('')
    + Object.entries(NUMBERS).filter(([k]) => p[k] !== undefined).map(([k, n]) => row(k, n, p[k])).join('')
    + machine.rules.filter((r) => r.when === p.id).map((r) => row('addScore', 'Points', r.addScore)).join('') + '</div>'
    + (p.type === 'bumper' ? `<button class="btn danger" id="remove" type="button"${testing ? ' disabled' : ''}>${icon('trash')}Remove bumper</button>` : '')
    + '</div>';
}
function drawTable() {
  const m = machine;
  if (isV2Machine()) { drawTableV2(m); return; }
  const sw = switchListProject(m);
  const active = new Set(m.initialState?.activeSwitches ?? []);
  $('tableFields').innerHTML = '<div class="group"><h3>Playfield</h3><div class="fields">'
    + `<label class="q"><span>Width</span><input class="inp" data-table="width" value="${esc(inch(m.playfield.width))}" autocomplete="off"></label>`
    + `<label class="q"><span>Length</span><input class="inp" data-table="length" value="${esc(inch(m.playfield.length))}" autocomplete="off"></label>`
    + '</div></div><div class="group"><h3>Game</h3><div class="fields">'
    + `<label class="q"><span>Balls per game</span><input class="inp" data-table="ballsPerGame" type="number" min="1" step="1" value="${esc(m.game.ballsPerGame)}"></label>`
    + `<label class="q"><span>Balls installed</span><input class="inp" data-table="ballsInstalled" type="number" min="1" step="1" value="${esc(m.game.ballsInstalled)}"></label>`
    + '</div></div><div class="group"><h3>Closed at power-up</h3><div class="chk">'
    + sw.map((s) => `<label><input type="checkbox" data-switch="${esc(s.id)}" ${active.has(s.id) ? 'checked' : ''}><span>${esc(s.id)}</span><small>S${s.number}</small></label>`).join('')
    + '</div><p class="hint">Switch ids derive from part ids. Trough switches start closed to hold installed balls.</p></div>'
    + '<div class="upgrade-notice" role="note"><b>Version 1 table.</b> Use <b>File &gt; Upgrade to v2…</b> to upgrade to project format v2 and the catalog tools. A v1 backup is downloaded before upgrading.</div>';
}
function drawSelInfo() {
  const el = $('selInfo'), ids = selectionIds();
  if (!ids.length) { el.hidden = true; return; }
  el.hidden = false;
  if (ids.length > 1) {
    el.innerHTML = `<b>${ids.length} parts selected</b> <span class="tag">group</span>`
      + `<div class="acts">`
      + `<button class="btn small" data-a="duplicate" type="button"${testing ? ' disabled' : ''}>${icon('dup')}Duplicate</button>`
      + `<button class="btn small" data-a="mirror" type="button"${testing ? ' disabled' : ''}>${icon('mirror')}Mirror</button>`
      + `<button class="btn small" data-a="rotminus" type="button"${testing ? ' disabled' : ''}>${icon('rotl')}−15°</button>`
      + `<button class="btn small" data-a="rotplus" type="button"${testing ? ' disabled' : ''}>${icon('rotr')}+15°</button>`
      + `<button class="btn small danger" data-a="del" type="button"${testing ? ' disabled' : ''}>${icon('trash')}Remove</button>`
      + `<button class="btn small ghost" data-a="none" type="button">Done</button></div>`;
    el.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => doAction(b.dataset.a); });
    return;
  }
  const p = part();
  if (!p) { el.hidden = true; return; }
  let place = '';
  if (isV2Machine()) {
    if (v2NoPlacement(p)) place = 'not on playfield';
    else {
      const px = measureValue(p.placement.x);
      const py = measureValue(p.placement.y);
      place = px !== null && py !== null ? `${inch(px)}, ${inch(py)}` : 'position unknown';
    }
  } else {
    place = p.x !== undefined ? `${inch(p.x)}, ${inch(p.y)}` : '';
  }
  const actions = isV2Machine()
    ? `<button class="btn small" data-a="duplicate" type="button"${testing ? ' disabled' : ''}>${icon('dup')}Duplicate</button>`
      + `<button class="btn small" data-a="mirror" type="button"${testing ? ' disabled' : ''}>${icon('mirror')}Mirror</button>`
      + `<button class="btn small" data-a="rotminus" type="button"${testing ? ' disabled' : ''}>${icon('rotl')}−15°</button>`
      + `<button class="btn small" data-a="rotplus" type="button"${testing ? ' disabled' : ''}>${icon('rotr')}+15°</button>`
      + `<button class="btn small danger" data-a="del" type="button"${testing ? ' disabled' : ''}>${icon('trash')}Remove</button>`
      + `<button class="btn small ghost" data-a="none" type="button">Done</button>`
    : `${p.type === 'bumper' ? `<button class="btn small danger" data-a="del" type="button"${testing ? ' disabled' : ''}>${icon('trash')}Remove</button>` : ''}<button class="btn small ghost" data-a="none" type="button">Done</button>`;
  el.innerHTML = `<b>${esc(label(p))}</b> <span class="tag">${esc(p.type)}</span>${place ? ` · <span style="color:var(--ink-3)">${esc(place)}</span>` : ''}`
    + `<div class="acts">${actions}</div>`;
  el.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => doAction(b.dataset.a); });
}
function drawChecks() {
  const { errors, warnings } = validateProject(machine);
  $('export').disabled = errors.length > 0;
  const list = [...errors.map((e) => ['fail', e]), ...warnings.map((w) => ['warn', w])];
  $('checks').innerHTML = list.length
    ? list.map(([cls, msg]) => `<li class="${cls}"><span class="ic">!</span><div><b>${esc(msg)}</b></div></li>`).join('')
    : '<li class="ok"><span class="ic">✓</span><div><b>No problems found</b></div></li>';
  const chip = $('checksChip');
  chip.className = 'codechip ' + (errors.length ? 'fail' : warnings.length ? 'warn' : 'ok');
  $('checksChipTxt').textContent = errors.length ? `${errors.length} error${errors.length === 1 ? '' : 's'}`
    : warnings.length ? `${warnings.length} warning${warnings.length === 1 ? '' : 's'}` : 'Valid';
  const badge = $('checkBadge'), n = errors.length + warnings.length;
  badge.hidden = n === 0; badge.textContent = String(n);
  return { errors, warnings };
}
function drawSummary() {
  const m = machine;
  const dims = boardDims(m);
  const sizeText = dims.width > 0 && dims.length > 0 ? `${ftIn(dims.width)} × ${ftIn(dims.length)}` : '—';
  $('sumSize').textContent = sizeText;
  $('kParts').textContent = m.parts.length;
  $('kSwitches').textContent = switchListProject(m).length;
  $('kRules').textContent = m.rules.length;
  $('tbSize').textContent = sizeText;
  $('tbParts').textContent = `${m.parts.length} part${m.parts.length === 1 ? '' : 's'}`;
}

function polygonAxisSource(outline, axis) {
  if (!isObject(outline) || outline.kind !== 'polygon' || !Array.isArray(outline.points) || !outline.points.length) return 'unknown';
  const sources = outline.points.map((point) => sourceOf(isObject(point) ? point[axis] : null));
  return sources.every((s) => s === sources[0]) ? sources[0] : 'mixed';
}

function v2DimBlock(part, blockName) {
  const profiles = machine && machine.catalog ? machine.catalog.profiles : null;
  if (!isObject(profiles) || typeof part.profile !== 'string' || !hasOwn(profiles, part.profile)) return null;
  const profile = profiles[part.profile];
  if (!isObject(profile)) return null;
  const resolved = resolveProfile(profile, isObject(part.overrides) ? part.overrides : {});
  return resolved && isObject(resolved[blockName]) ? resolved[blockName] : null;
}

function measureAtPath(block, path) {
  if (block === null || typeof block !== 'object') return null;
  const parts = String(path).split('.');
  let parent = block;
  for (let i = 0; i < parts.length; i += 1) {
    if (parent === null || typeof parent !== 'object') return null;
    parent = parent[parts[i]];
  }
  return isObject(parent) ? parent : null;
}

function v2DimRow(part, blockName, key, name, positive) {
  const block = v2DimBlock(part, blockName);
  const measure = measureAtPath(block, key);
  const pendingK = pendingKey('part', part.id, blockName, key);
  const unknown = measureValue(measure) === null;
  const pendingSource = pendingSources.get(pendingK);
  const source = unknown ? (pendingSource || 'placeholder') : v2SourceFor(measure);
  const value = unknown ? null : measureValue(measure);
  const reference = unknown
    ? (pendingReferences.get(pendingK) || '')
    : (isObject(measure) && typeof measure.reference === 'string' ? measure.reference : '');
  const tagSource = unknown ? (pendingSource || 'unknown') : sourceOf(measure);
  const needRef = source === 'datasheet' || source === 'measured';
  const shown = value === null ? '' : key === 'restAngle' ? String(value) : inch(value);
  return `<div class="dimrow" data-v2-dim-block="${esc(blockName)}" data-v2-dim-key="${esc(key)}" data-positive="${positive ? '1' : '0'}">
    <label class="q"><span>${esc(name)} <span class="src-tag" data-src-tag>${esc(tagSource)}</span></span>
      <div class="dimctl">
        <input class="inp" data-v2-dim-value value="${esc(shown)}" autocomplete="off" aria-label="${esc(name)} value">
        <select class="inp srcsel" data-v2-dim-source aria-label="${esc(name)} source">${sourceOptions(source)}</select>
      </div>
    </label>
    <input class="inp ref" data-v2-dim-ref placeholder="Reference (required for datasheet or measured)" value="${esc(reference)}" autocomplete="off" aria-label="${esc(name)} reference" ${needRef ? '' : 'hidden'}>
  </div>`;
}

function drawPanelV2(p) {
  const placement = isObject(p.placement) ? p.placement : {};
  let html = `<div class="group"><h2>${esc(label(p))}</h2>`;
  if (v2NoPlacement(p)) {
    html += '<p class="hint v2-unplaced" data-v2-no-placement>Not on playfield: this part has no placement. Enter a position below to place it on the board.</p>';
  } else if (v2PositionUnknown(p)) {
    html += '<p class="hint v2-unplaced" data-v2-position-unknown>Position unknown: this part is placed but is missing x or y. Enter both values below.</p>';
  }
  html += '<h3 class="sub">Placement</h3><div class="fields">';
  for (const [key, name] of [['x', 'From left'], ['y', 'From bottom'], ['rotation', 'Rotation (degrees)']]) {
    const measure = placement[key];
    const value = measureValue(measure);
    const shown = value === null ? '' : key === 'rotation' ? String(value) : inch(value);
    html += `<label class="q"><span>${name} ${sourceTag(measure)}</span><input class="inp" data-v2-placement="${key}" value="${esc(shown)}" autocomplete="off"></label>`;
  }
  html += '</div>';

  const resolved = resolvePart(machine, p);
  const footprint = resolved && isObject(resolved.footprint) ? resolved.footprint : null;
  const dims = [];
  if (footprint) {
    if (footprint.shape === 'circle') dims.push(['footprint', 'diameter', 'Diameter', true]);
    if (footprint.shape === 'rect') {
      dims.push(['footprint', 'width', 'Width', true]);
      dims.push(['footprint', 'length', 'Length', true]);
    }
    if (footprint.shape === 'polygon' && Array.isArray(footprint.points)) {
      footprint.points.forEach((point, i) => {
        dims.push(['footprint', `points.${i}.x`, `Point ${i + 1} X`, false]);
        dims.push(['footprint', `points.${i}.y`, `Point ${i + 1} Y`, false]);
      });
    }
  }
  if (resolved && isObject(resolved.movingEnvelope) && resolved.movingEnvelope.kind === 'sweep') {
    dims.push(['movingEnvelope', 'radius', 'Sweep radius', true]);
    dims.push(['movingEnvelope', 'restAngle', 'Rest angle (degrees)', false]);
  }
  html += '<h3 class="sub">Dimensions</h3>';
  if (dims.length) {
    html += dims.map(([block, key, name, positive]) => v2DimRow(p, block, key, name, positive)).join('');
    html += '<p class="hint">Editing a dimension writes an override for this part only. Datasheet and measured need a reference.</p>';
  } else {
    html += '<p class="hint">No editable part dimensions in this build.</p>';
  }

  const wiring = Object.entries(NUMBERS).filter(([key]) => p[key] !== undefined).map(([key, name]) =>
    `<label class="q"><span>${name}</span><input class="inp" data-key="${key}" value="${esc(p[key])}" autocomplete="off"></label>`).join('');
  if (wiring) html += `<h3 class="sub">Wiring</h3><div class="fields">${wiring}</div>`;
  if (isScoringType(p.type)) {
    const rule = ruleForPart(machine, p.id);
    html += '<h3 class="sub">Scoring</h3>';
    if (rule) {
      html += `<div class="fields"><label class="q"><span>Points</span><input class="inp" data-key="addScore" value="${esc(rule.addScore)}" autocomplete="off"></label></div>`
        + `<button class="btn small danger" data-a="removepoints" type="button"${testing ? ' disabled' : ''}>Remove points</button>`;
    } else {
      html += `<p class="hint" data-no-rule>No scoring rule yet.</p><button class="btn small" data-a="addpoints" type="button"${testing ? ' disabled' : ''}>Add points</button>`;
    }
  }
  html += actionButtonsHtml();
  html += '</div>';
  panel.innerHTML = html;
}

function drawTableV2(m) {
  const outline = isObject(m.board) && isObject(m.board.outline) ? m.board.outline : null;
  const dims = boardDims(m);
  const rect = outline && outline.kind === 'rect';
  const widthMeasure = rect ? outline.width : null;
  const lengthMeasure = rect ? outline.length : null;
  const widthValue = rect ? measureValue(widthMeasure) : dims.width;
  const lengthValue = rect ? measureValue(lengthMeasure) : dims.length;
  const widthSource = rect ? sourceTag(widthMeasure) : `<span class="src-tag" data-src-tag>${esc(polygonAxisSource(outline, 'x'))}</span>`;
  const lengthSource = rect ? sourceTag(lengthMeasure) : `<span class="src-tag" data-src-tag>${esc(polygonAxisSource(outline, 'y'))}</span>`;
  const thickness = isObject(m.board) && isObject(m.board.thickness) ? m.board.thickness : null;
  const tPendingK = pendingKey('board', 'thickness');
  const tUnknown = measureValue(thickness) === null;
  const tPendingSource = pendingSources.get(tPendingK);
  const tSource = tUnknown ? (tPendingSource || 'placeholder') : v2SourceFor(thickness);
  const tValue = tUnknown ? null : measureValue(thickness);
  const tReference = tUnknown
    ? (pendingReferences.get(tPendingK) || '')
    : (isObject(thickness) && typeof thickness.reference === 'string' ? thickness.reference : '');
  const tTag = tUnknown ? (tPendingSource || 'unknown') : sourceOf(thickness);
  const needTRef = tSource === 'datasheet' || tSource === 'measured';
  const sw = switchListProject(m);
  const active = new Set(m.initialState?.activeSwitches ?? []);
  $('tableFields').innerHTML = '<div class="group"><h3>Playfield</h3><div class="fields">'
    + `<label class="q"><span>Width ${widthSource}</span><input class="inp" data-table="width" value="${esc(widthValue !== null ? inch(widthValue) : '')}" autocomplete="off"></label>`
    + `<label class="q"><span>Length ${lengthSource}</span><input class="inp" data-table="length" value="${esc(lengthValue !== null ? inch(lengthValue) : '')}" autocomplete="off"></label>`
    + `<label class="q"><span>Thickness <span class="src-tag" data-src-tag>${esc(tTag)}</span></span><input class="inp" data-v2-thickness-value value="${esc(tValue !== null ? inch(tValue) : '')}" autocomplete="off" aria-label="Thickness value"></label>`
    + `<label class="q"><span>Thickness source</span><div class="dimctl"><select class="inp srcsel" data-v2-thickness-source aria-label="Thickness source">${sourceOptions(tSource)}</select></div></label>`
    + `<label class="q refrow" ${needTRef ? '' : 'hidden'}><span>Thickness reference</span><input class="inp" data-v2-thickness-ref value="${esc(tReference)}" placeholder="Required for datasheet or measured" autocomplete="off" aria-label="Thickness reference"></label>`
    + '</div><p class="hint">Board size edits use source design. Thickness and part dimensions use the source picker; datasheet and measured need a reference.</p></div>'
    + '<div class="group"><h3>Game</h3><div class="fields">'
    + `<label class="q"><span>Balls per game</span><input class="inp" data-table="ballsPerGame" type="number" min="1" step="1" value="${esc(m.game.ballsPerGame)}"></label>`
    + `<label class="q"><span>Balls installed</span><input class="inp" data-table="ballsInstalled" type="number" min="1" step="1" value="${esc(m.game.ballsInstalled)}"></label>`
    + '</div></div><div class="group"><h3>Closed at power-up</h3><div class="chk">'
    + sw.map((s) => `<label><input type="checkbox" data-switch="${esc(s.id)}" ${active.has(s.id) ? 'checked' : ''}><span>${esc(s.id)}</span><small>S${s.number}</small></label>`).join('')
    + '</div><p class="hint">Switch ids derive from part ids. Trough switches start closed to hold installed balls.</p></div>';
}

function syncTabs() {
  const ids = testing ? ['bench', 'events'] : ['parts', 'table'];
  if (!ids.includes(leftTab)) leftTab = ids[0];
  $('ptabs').innerHTML = ids.map((id) => `<button type="button" class="ptab" role="tab" data-lefttab="${id}" aria-selected="${id === leftTab}">${esc(LEFT_TABS[id].label)}</button>`).join('');
  const info = leftTab === 'parts' && isV2Machine()
    ? { ...LEFT_TABS.parts, desc: 'Pick a part to edit, or add one from the catalog.' }
    : LEFT_TABS[leftTab];
  $('paneHead').innerHTML = `<div class="kicker">${esc(info.kicker)}</div><h2>${esc(info.title)}</h2><p>${esc(info.desc)}</p>`;
  document.querySelectorAll('[data-left-panel]').forEach((el) => { el.hidden = el.dataset.leftPanel !== leftTab; });
  document.querySelectorAll('[data-sumtab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.sumtab === sumTab)));
  document.querySelectorAll('[data-sum-panel]').forEach((el) => { el.hidden = el.dataset.sumPanel !== sumTab; });
}
function updateTools() {
  document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  document.querySelectorAll('[data-show]').forEach((b) => b.setAttribute('aria-pressed', String(!!prefs[b.dataset.show])));
  sheet.dataset.tool = tool;
  const v2 = isV2Machine();
  const hint = testing
    ? 'Click a bumper, slingshot, target or rollover to hit it · drag empty space to pan · scroll or pinch to zoom'
    : tool === 'pan'
      ? 'Drag to pan · scroll or pinch to zoom · press F to fit'
      : v2
        ? `Drag parts in ${snapLabel()} steps · Shift-click or drag a box to select · arrows nudge · scroll or pinch to zoom · F fits`
        : 'Drag parts in 1/8" steps · drag empty space to pan · scroll or pinch to zoom · F fits';
  $('viewHint').textContent = hint;
}

// ---------------- bench ----------------
function resetBench() { benchStart = performance.now(); bench = newBench(machine); drawBench(); }
function benchDo(action) { bench = act(machine, bench, { ...action, at: Math.round(performance.now() - benchStart) }); drawBench(); }
function drawBench() {
  if (!bench) return;
  $('score').textContent = bench.score.toLocaleString('en-US');
  $('ball').textContent = bench.phase === 'attract' ? (bench.ball ? 'Game over' : 'Press Start') : `Ball ${bench.ball} of ${machine.game.ballsPerGame}`;
  $('bStart').disabled = bench.phase !== 'attract'; $('bPlunge').disabled = bench.phase !== 'lane'; $('bDrain').disabled = bench.phase !== 'play';
  $('hits').innerHTML = machine.parts.filter((p) => isScoringType(p.type)).map((p) => `<button type="button" data-hit="${esc(p.id)}" ${bench.phase === 'play' ? '' : 'disabled'}>${esc(label(p))}</button>`).join('');
  $('events').innerHTML = bench.events.slice(-200).reverse().map((e) => `<li><time>${(e.at / 1000).toFixed(2)}s</time> ${esc(e.text)}</li>`).join('');
}

// ---------------- actions ----------------
function render() {
  pruneSelection();
  if (document.activeElement !== $('name')) $('name').value = machine.name;
  const v2 = isV2Machine();
  $('add').disabled = testing || (v2 && !v2BumperProfileId());
  $('add').hidden = v2;
  $('partsHint').hidden = v2;
  $('catalogNote').hidden = v2;
  $('placedHead').hidden = !v2 || !machine.parts.length;
  $('snapPill').hidden = !v2;
  $('snapSelect').disabled = testing;
  $('snapSelect').value = String(prefs.snap);
  $('undo').disabled = testing || !undo.length; $('redo').disabled = testing || !redo.length;
  drawCatalog(); drawSheet(); drawParts(); drawPanel(); drawTable(); drawSelInfo(); syncTabs(); drawSummary(); drawChecks(); updateTools(); store();
  if (testing) resetBench();
}
function setMode(on) {
  if (on && validateProject(machine).errors.length) { toast('Fix the errors under Checks first'); return; }
  testing = on; selectedIds = new Set(); document.body.classList.toggle('testing', on);
  $('mDesign').setAttribute('aria-pressed', String(!on)); $('mTest').setAttribute('aria-pressed', String(on));
  leftTab = on ? 'bench' : 'parts';
  render();
}
function setTool(t) { tool = t; updateTools(); }
function setLeftTab(id) { leftTab = id; syncTabs(); }
function setSumTab(id) { sumTab = id; syncTabs(); }
function togglePref(k) { prefs[k] = !prefs[k]; savePrefs(); updateTools(); drawSheet(); }

function runEdit(fn, onOk, options = {}) {
  if (testing) { if (!options.silent) toast('Switch to Design mode first'); return { ok: false, error: 'Locked in Test mode' }; }
  const before = deepClone(machine);
  const result = fn();
  if (!result || !result.ok) {
    if (!options.silent && result && result.error) toast(result.error, 5000);
    return result || { ok: false };
  }
  if (result.moved === false) return result;
  snapshot(before);
  if (onOk) onOk(result);
  render();
  return result;
}
function addCatalogByKey(key, coords = null) {
  if (testing || !isV2Machine()) return;
  const item = CATALOG_ITEMS.find((entry) => entry.key === key);
  if (!item) return;
  const profile = catalogProfile(item.profile);
  const options = { step: prefs.snap };
  if (coords) { options.x = coords.x; options.y = coords.y; }
  const before = deepClone(machine);
  const result = addCatalogPart(machine, item, profile, options);
  if (!result.ok) { toast(result.error || 'Could not add that part', 5000); return; }
  snapshot(before);
  selectedIds = new Set([result.id]);
  render();
  toast(`${item.name} added`);
}
function duplicateSelected() {
  if (!isV2Machine()) return;
  const ids = selectionIds();
  if (!ids.length) return;
  runEdit(
    () => duplicateParts(machine, ids, { step: prefs.snap }),
    (result) => { selectedIds = new Set(result.ids); },
  );
}
function mirrorSelected() {
  if (!isV2Machine()) return;
  const ids = selectionIds();
  if (!ids.length) return;
  runEdit(() => mirrorParts(machine, ids, { step: prefs.snap }));
}
function rotateSelected(delta) {
  if (!isV2Machine()) return;
  const ids = selectionIds();
  if (!ids.length) return;
  runEdit(() => rotateParts(machine, ids, delta, { step: prefs.snap }));
}
function moveSelectedByStep(dx, dy) {
  if (testing || !isV2Machine()) return;
  const ids = selectionIds();
  if (!ids.length) return;
  runEdit(
    () => moveParts(machine, ids, dx, dy, { step: prefs.snap, anchorId: ids[0], exact: true }),
  );
}
function doAction(action) {
  if (action === 'del') removeSelected();
  else if (action === 'duplicate') duplicateSelected();
  else if (action === 'mirror') mirrorSelected();
  else if (action === 'rotminus') rotateSelected(-15);
  else if (action === 'rotplus') rotateSelected(15);
  else if (action === 'addpoints') { const p = part(); if (p) runEdit(() => addPartRule(machine, p.id)); }
  else if (action === 'removepoints') { const p = part(); if (p) runEdit(() => removePartRule(machine, p.id)); }
  else if (action === 'none') { selectedIds = new Set(); render(); }
}

const freeChannelNumber = (keys) => {
  const used = new Set(machine.parts.flatMap((p) => keys.flatMap((k) => p[k] ?? [])));
  let n = 1; while (used.has(n)) n++;
  return n;
};

function v2BumperProfileId() {
  if (!isV2Machine()) return null;
  const profiles = machine.catalog && isObject(machine.catalog.profiles) ? machine.catalog.profiles : null;
  if (!profiles) return null;
  for (const [pid, profile] of Object.entries(profiles)) {
    if (!isObject(profile) || profile.type !== 'bumper') continue;
    const caps = isObject(profile.capabilities) ? profile.capabilities : {};
    if (caps.switch && caps.coil && caps.light) return pid;
  }
  return null;
}

function addBumper() {
  if (testing) return;
  if (isV2Machine()) {
    const profileId = v2BumperProfileId();
    if (!profileId) { toast('This table has no usable bumper profile to add'); return; }
    const dims = boardDims();
    let i = 1; while (machine.parts.some((p) => p.id === `bumper_${i}`)) i++;
    const id = `bumper_${i}`;
    let r = `${id}_score`; while (machine.rules.some((x) => x.id === r)) r += '_2';
    const candidate = {
      id, type: 'bumper', profile: profileId,
      placement: { x: designMeasure(0), y: designMeasure(0), rotation: designMeasure(0), face: 'top', mirror: false },
      switch: freeChannelNumber(['switch', 'switches']), coil: freeChannelNumber(['coil', 'mainCoil', 'holdCoil']),
      light: freeChannelNumber(['light']), pulseMs: 20,
    };
    const rule = { id: r, when: id, addScore: 100 };
    const bounds = footprintOffsetBounds(machine, candidate);
    const minX = bounds ? -bounds.minX : 0;
    const maxX = bounds ? dims.width - bounds.maxX : dims.width;
    const minY = bounds ? -bounds.minY : 0;
    const maxY = bounds ? dims.length - bounds.maxY : dims.length;
    const baseline = new Set(validateProject(machine).warnings);
    const findSpot = (step) => {
      if (maxX < minX || maxY < minY) return null;
      const axis = (min, max, center) => {
        const values = [];
        for (let v = min; v <= max + 1e-9; v += step) values.push(Math.round(v * 8) / 8);
        values.push(Math.round(max * 8) / 8);
        return [...new Set(values)].sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
      };
      const xs = axis(minX, maxX, dims.width / 2);
      const ys = axis(minY, maxY, dims.length / 2);
      for (const y of ys) {
        for (const x of xs) {
          candidate.placement.x = designMeasure(x);
          candidate.placement.y = designMeasure(y);
          machine.parts.push(candidate); machine.rules.push(rule);
          let result;
          try { result = validateProject(machine); }
          finally { machine.parts.pop(); machine.rules.pop(); }
          if (result.errors.length === 0 && result.warnings.every((w) => baseline.has(w))) return { x, y };
        }
      }
      return null;
    };
    const spot = findSpot(1) || findSpot(0.5);
    if (!spot) { toast('There is no clear spot for a new bumper on this table', 4000); return; }
    candidate.placement.x = designMeasure(spot.x);
    candidate.placement.y = designMeasure(spot.y);
    snapshot();
    machine.parts.push(candidate);
    machine.rules.push(rule);
    selectedIds = new Set([id]); render();
    return;
  }
  const free = (keys) => {
    const used = new Set(machine.parts.flatMap((p) => keys.flatMap((k) => p[k] ?? [])));
    let n = 1; while (used.has(n)) n++; return n;
  };
  let i = 1; while (machine.parts.some((p) => p.id === `bumper_${i}`)) i++;
  snapshot();
  machine.parts.push({ id: `bumper_${i}`, type: 'bumper', x: 9.25, y: 18, diameter: 3, switch: free(['switch', 'switches']),
    coil: free(['coil', 'mainCoil', 'holdCoil']), light: free(['light']), pulseMs: 20 });
  let r = `bumper_${i}_score`; while (machine.rules.some((x) => x.id === r)) r += '_2';
  machine.rules.push({ id: r, when: `bumper_${i}`, addScore: 100 });
  selectedIds = new Set([`bumper_${i}`]); render();
}
function removeSelected() {
  if (testing) return;
  if (isV2Machine()) {
    const ids = selectionIds();
    if (!ids.length) return;
    runEdit(() => removeParts(machine, ids), () => { selectedIds = new Set(); });
    return;
  }
  const p = part();
  if (!p) return;
  if (p.type !== 'bumper') { toast('Only bumpers can be removed in this slice'); return; }
  snapshot();
  const id = p.id;
  machine.parts = machine.parts.filter((x) => x.id !== id);
  machine.rules = machine.rules.filter((x) => x.when !== id);
  if (machine.initialState && Array.isArray(machine.initialState.activeSwitches)) {
    machine.initialState.activeSwitches = machine.initialState.activeSwitches.filter((s) => s !== id);
  }
  selectedIds = new Set(); render();
}
function saveFile() {
  download(`${slug()}.json`, JSON.stringify(machine, null, 2), 'application/json');
  toast('Machine file downloaded');
}
function upgradeV2() {
  if (testing) { toast('Switch to Design mode first'); return; }
  if (isV2Machine()) return;
  if (validateProject(machine).errors.length) { toast('Fix the errors under Checks before upgrading'); return; }
  const api = openDialog({
    title: 'Upgrade to project format v2',
    narrow: true,
    body: `<div class="md">
      <p>This table is in project format v1. Upgrading switches it to format v2, which records the source of every dimension and supports the new v2 catalog and drawing tools.</p>
      <ul>
        <li>All part ids, wiring numbers, rules and starting switches stay exactly the same.</li>
        <li>Existing v1 geometry is kept as placeholder measurements until you confirm it; unknown geometry is shown as unverified instead of disappearing.</li>
        <li>Your original v1 table is downloaded as a backup before the upgrade.</li>
        <li>Nothing upgrades automatically. <b>Undo</b> returns to the v1 table.</li>
      </ul>
      <p>Upgrading is one-way in the saved file; keep the downloaded v1 backup.</p>
    </div>`,
    foot: `<button class="btn" type="button" data-cancel>Cancel</button><button class="btn primary" type="button" data-upgrade>${icon('down')}Download v1 backup and upgrade</button>`,
  });
  api.root.querySelector('[data-cancel]').onclick = () => api.close();
  api.root.querySelector('[data-upgrade]').onclick = () => {
    let upgraded;
    try {
      upgraded = migrateV1(machine);
    } catch (err) {
      api.close();
      toast(err && err.message ? err.message : 'Could not upgrade this table', 6000);
      return;
    }
    download(`${slug()}-v1-backup.json`, JSON.stringify(machine, null, 2), 'application/json');
    snapshot();
    machine = upgraded;
    selectedIds = new Set(); baseView = null; view = null; viewKey = '';
    pendingSources.clear(); pendingReferences.clear();
    api.close();
    render();
    toast('Upgraded to project format v2; v1 backup downloaded');
  };
}

async function openFile() {
  if (testing) { toast('Switch to Design mode first'); return; }
  const f = await pickFile('.json');
  if (!f) return;
  try {
    const m = JSON.parse(f.text), { errors } = validateProject(m);
    if (errors.length) throw new Error(errors[0]);
    m.name = String(m.name ?? 'Untitled');
    snapshot(); machine = m; selectedIds = new Set(); baseView = null; view = null; viewKey = '';
    pendingSources.clear(); pendingReferences.clear(); render();
    toast('Machine opened');
  } catch (err) { toast(`Could not open that file: ${err.message}`, 5000); }
}
const starter = async (version = 1) => {
  const source = await (await fetch(new URL('../projects/tiny-table.json', import.meta.url))).json();
  return version === 2 ? migrateV1(source) : source;
};
async function startOver() {
  if (testing) { toast('Switch to Design mode first'); return; }
  if (!await confirmBox('Go back to the starter table? You can undo this.', { ok: 'Start over' })) return;
  const version = isV2Machine() ? 2 : 1;
  snapshot();
  machine = await starter(version);
  selectedIds = new Set(); baseView = null; view = null; viewKey = '';
  pendingSources.clear(); pendingReferences.clear(); render();
}
function exportZip() {
  if (validateProject(machine).errors.length) { toast('Fix the errors under Checks first'); return; }
  try {
    const files = { ...exportMpf(machine), 'playfield.svg': drawSvg(machine) };
    const out = Object.fromEntries(Object.entries(files).map(([k, v]) => [`${slug()}/${k}`, v]));
    download(`${slug()}-mpf.zip`, new Blob([zip(out)], { type: 'application/zip' }));
    toast('MPF machine folder exported');
  } catch (err) {
    toast(err && err.message ? err.message : 'Export failed', 9000);
  }
}

// ---------------- menus & dialogs ----------------
const MENUS = [
  { name: 'File', items: [
    ['Open…', openFile, 'open', null, null, () => testing],
    ['Save file', saveFile, 'save', 'Ctrl+S'],
    ['Upgrade to v2…', upgradeV2, 'up', null, null, () => isV2Machine() || testing, () => isV2Machine()],
    '-',
    ['Start over', startOver, 'file', null, null, () => testing],
    ['Export to MPF', exportZip, 'down'],
  ] },
  { name: 'Edit', items: [
    ['Undo', () => step(undo, redo), null, 'Ctrl+Z', null, () => testing || !undo.length],
    ['Redo', () => step(redo, undo), null, 'Ctrl+Y', null, () => testing || !redo.length],
    '-',
    ['Add bumper', addBumper, 'plus', null, null, () => testing, () => isV2Machine()],
    ['Duplicate', duplicateSelected, 'dup', 'Ctrl+D', null, () => testing || !selectionIds().length, () => !isV2Machine()],
    ['Mirror', mirrorSelected, 'mirror', 'Shift+M', null, () => testing || !selectionIds().length, () => !isV2Machine()],
    ['Rotate left 15°', () => rotateSelected(-15), 'rotl', '[', null, () => testing || !selectionIds().length, () => !isV2Machine()],
    ['Rotate right 15°', () => rotateSelected(15), 'rotr', ']', null, () => testing || !selectionIds().length, () => !isV2Machine()],
    ['Remove selected bumper', removeSelected, 'trash', 'Del', null, () => testing || !part() || part().type !== 'bumper', () => isV2Machine()],
    ['Remove selected', removeSelected, 'trash', 'Del', null, () => testing || !selectionIds().length, () => !isV2Machine()],
  ] },
  { name: 'View', items: [
    ['Zoom to fit', fitView, 'fit', 'F'],
    ['Zoom in', () => zoomView(0.8), 'plus', '+'],
    ['Zoom out', () => zoomView(1.25), 'minus', '−'],
    '-',
    ['Select tool', () => setTool('select'), 'cursor', 'V'],
    ['Pan tool', () => setTool('pan'), 'move', 'M'],
    '-',
    ['Grid', () => togglePref('grid'), null, 'G', () => prefs.grid],
    ['Dimensions', () => togglePref('dims'), null, 'D', () => prefs.dims],
  ] },
  { name: 'Help', items: [
    ['Quick guide', openGuide, 'help'],
    ["What's new", openChangelog, 'file'],
    ['About PinFlow', openAbout, 'help'],
  ] },
];
function buildMenus() {
  const nav = $('menus');
  const item = (it) => {
    if (it === '-') return '<hr>';
    const [name, , ic, kb, checked] = it;
    return `<button type="button" role="menuitem"${checked ? ` aria-checked="${checked()}"` : ''}>${ic ? icon(ic) : '<span style="width:18px"></span>'}${esc(name)}${kb ? `<kbd>${esc(kb)}</kbd>` : ''}</button>`;
  };
  const listFor = (m) => m.items.filter((x) => x !== '-');
  nav.innerHTML = MENUS.map((m) => `<div class="menu"><button type="button" aria-haspopup="menu">${m.name}</button><div class="drop" role="menu">${m.items.map(item).join('')}</div></div>`).join('')
    + `<div class="menu compact"><button type="button" aria-haspopup="menu" aria-label="Menu">☰</button><div class="drop" role="menu">${MENUS.map((m) => `<div class="hd">${m.name}</div>` + listFor(m).map(item).join('')).join('')}</div></div>`;
  const els = [...nav.querySelectorAll('.menu')];
  const lists = [...MENUS.map(listFor), MENUS.flatMap(listFor)];
  const refreshChecks = () => els.forEach((el, i) => {
    el.querySelectorAll('.drop > button').forEach((b, k) => {
      const it = lists[i][k];
      if (it[4]) b.setAttribute('aria-checked', String(it[4]()));
      b.disabled = it[5] ? !!it[5]() : false;
      b.hidden = it[6] ? !!it[6]() : false;
    });
  });
  els.forEach((el, i) => {
    el.querySelector(':scope > button').onclick = (e) => {
      e.stopPropagation();
      const open = el.classList.contains('open');
      els.forEach((x) => x.classList.remove('open'));
      if (!open) { el.classList.add('open'); refreshChecks(); }
    };
    el.querySelectorAll('.drop > button').forEach((b, k) => {
      b.onclick = () => { els.forEach((x) => x.classList.remove('open')); lists[i][k][1](); };
    });
  });
  document.addEventListener('click', () => els.forEach((x) => x.classList.remove('open')));
}
async function openChangelog() {
  const api = openDialog({ title: `PinFlow v${VERSION}`, body: '<div class="md">Loading…</div>' });
  const body = api.root.querySelector('.md');
  try {
    const res = await fetch('CHANGELOG.md', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    body.innerHTML = changelogHtml(await res.text());
  } catch { body.innerHTML = '<p>Could not load the changelog. <a href="https://github.com/meistro57/PinFlow/blob/main/CHANGELOG.md" target="_blank" rel="noopener">Read it on GitHub</a>.</p>'; }
}
function openAbout() {
  openDialog({
    title: `PinFlow v${VERSION}`,
    body: `<div class="md">
      <h1>PinFlow <span style="color:var(--warn)">v${VERSION}</span></h1>
      <p>Design a pinball playfield to scale and export it to Mission Pinball Framework. Pre-alpha: simulation only, with no physical output path.</p>
      <h2>Project links</h2>
      <ul>
        <li><a href="https://github.com/meistro57/PinFlow/blob/main/README.md" target="_blank" rel="noopener">README</a></li>
        <li><a href="https://github.com/meistro57/PinFlow/blob/main/ROADMAP.md" target="_blank" rel="noopener">Roadmap</a></li>
        <li><a href="https://github.com/meistro57/PinFlow/blob/main/CHANGELOG.md" target="_blank" rel="noopener">Changelog</a></li>
        <li><a href="https://github.com/meistro57/PinFlow/issues" target="_blank" rel="noopener">Issues</a></li>
      </ul>
      <h2>Flow family</h2>
      <ul>
        <li><a href="https://meistro57.github.io/FlowCore/" target="_blank" rel="noopener">FlowCore</a> — shared helpers and dev server</li>
        <li><a href="https://github.com/meistro57/TrackFlow" target="_blank" rel="noopener">TrackFlow</a> — layout planner shell reference</li>
        <li><a href="https://github.com/meistro57/RailFlow" target="_blank" rel="noopener">RailFlow</a></li>
        <li><a href="https://github.com/meistro57/PlanFlow" target="_blank" rel="noopener">PlanFlow</a></li>
      </ul>
    </div>`,
  });
}
function openGuide() {
  openDialog({
    title: 'Quick guide',
    body: `<div class="md">
      <h2>Design</h2>
      <p>Pick a part in the left list or on the drawing to edit its size, position and wiring numbers in the right panel. In v2 tables, the Parts tab has a searchable catalog: click a part to add it in a clear spot, or drag it onto the playfield. Shift-click or drag a box selects several parts; drag them together, duplicate, mirror, rotate with the handle (15°, or 1° with Shift) or type a rotation. Arrow keys nudge by the snap step.</p>
      <p><b>Table</b> edits the playfield size, balls per game and which switches start closed. All lengths accept feet and inches such as <code>1'-6 1/2"</code> or plain inches.</p>
      <h2>Test</h2>
      <p>Switch to <b>Test</b> to run the virtual bench. Start, plunge, hit bumpers, slingshots, targets and rollovers, and drain; the score and timestamped event history update from the same rules exported to MPF. Nothing physical is driven.</p>
      <h2>Checks and export</h2>
      <p>The Checks panel lists blocking errors and warnings. Export is available when there are no errors; it downloads a zip with an MPF 0.81.0 machine folder and a dimensioned playfield SVG.</p>
      <h2>Keys</h2>
      <ul>
        <li><code>V</code> select tool · <code>M</code> pan tool · <code>F</code> zoom to fit · <code>+</code> / <code>−</code> zoom</li>
        <li><code>G</code> grid · <code>D</code> dimensions · <code>Esc</code> clear selection · arrows nudge by snap</li>
        <li><code>Del</code> remove · <code>Ctrl+D</code> duplicate · <code>Shift+M</code> mirror · <code>[</code> / <code>]</code> rotate 15° (Shift 1°)</li>
        <li><code>Ctrl+Z</code> / <code>Ctrl+Y</code> undo / redo · <code>Ctrl+S</code> save file</li>
      </ul>
      <h2>Saving</h2>
      <p>Work saves in this browser. <b>Save file</b> and <b>Open</b> move a machine JSON file between machines; <b>Export to MPF</b> builds the runtime folder.</p>
    </div>`,
  });
}

function setV2Placement(part, key, value) {
  if (!isObject(part.placement)) {
    part.placement = { x: null, y: null, rotation: null, face: 'top', mirror: false };
  }
  part.placement[key] = designMeasure(value);
  return true;
}

function updateV2PartDimension(part, blockName, path, mutate) {
  const profiles = machine && machine.catalog ? machine.catalog.profiles : null;
  if (!isObject(profiles) || typeof part.profile !== 'string' || !hasOwn(profiles, part.profile)) return false;
  const profile = profiles[part.profile];
  if (!isObject(profile)) return false;
  const resolved = resolveProfile(profile, isObject(part.overrides) ? part.overrides : {});
  if (!resolved || !isObject(resolved[blockName])) return false;
  const block = deepClone(resolved[blockName]);
  const parts = String(path).split('.');
  let parent = block;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (parent === null || typeof parent !== 'object') return false;
    parent = parent[parts[i]];
  }
  if (parent === null || typeof parent !== 'object') return false;
  const key = parts[parts.length - 1];
  const current = isObject(parent[key]) ? { ...parent[key] } : { value: null, source: 'placeholder' };
  mutate(current);
  delete current.note;
  if (current.source !== 'datasheet' && current.source !== 'measured') delete current.reference;
  else if (typeof current.reference !== 'string') current.reference = '';
  parent[key] = current;
  part.overrides = { ...(isObject(part.overrides) ? part.overrides : {}), [blockName]: block };
  return true;
}

function clearV2PartDimension(part, blockName, path) {
  const profiles = machine && machine.catalog ? machine.catalog.profiles : null;
  if (!isObject(profiles) || typeof part.profile !== 'string' || !hasOwn(profiles, part.profile)) return false;
  const profile = profiles[part.profile];
  if (!isObject(profile)) return false;
  const resolved = resolveProfile(profile, isObject(part.overrides) ? part.overrides : {});
  if (!resolved || !isObject(resolved[blockName])) return false;
  const block = deepClone(resolved[blockName]);
  const parts = String(path).split('.');
  let parent = block;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (parent === null || typeof parent !== 'object') return false;
    parent = parent[parts[i]];
  }
  if (parent === null || typeof parent !== 'object') return false;
  parent[parts[parts.length - 1]] = null;
  part.overrides = { ...(isObject(part.overrides) ? part.overrides : {}), [blockName]: block };
  return true;
}

function updateV2Thickness(mutate) {
  if (!isObject(machine.board)) return false;
  const current = isObject(machine.board.thickness) ? { ...machine.board.thickness } : { value: null, source: 'placeholder' };
  mutate(current);
  delete current.note;
  if (current.source !== 'datasheet' && current.source !== 'measured') delete current.reference;
  else if (typeof current.reference !== 'string') current.reference = '';
  machine.board.thickness = current;
  return true;
}

function setV2BoardSize(axis, value) {
  const outline = machine.board && isObject(machine.board.outline) ? machine.board.outline : null;
  if (!outline) return false;
  if (outline.kind === 'rect') {
    outline[axis] = designMeasure(value);
    return true;
  }
  if (outline.kind === 'polygon' && Array.isArray(outline.points)) {
    const dims = boardDims();
    const old = axis === 'width' ? dims.width : dims.length;
    if (!old) return false;
    const factor = value / old;
    if (!Number.isFinite(factor)) return false;
    outline.points.forEach((point) => {
      if (!isObject(point)) return;
      const oldValue = measureValue(point[axis]);
      if (oldValue !== null) point[axis] = designMeasure(oldValue * factor);
    });
    return true;
  }
  return false;
}

// ---------------- events ----------------
$('mDesign').onclick = () => setMode(false);
$('mTest').onclick = () => setMode(true);
$('ptabs').addEventListener('click', (e) => { const b = e.target.closest('[data-lefttab]'); if (b) setLeftTab(b.dataset.lefttab); });
$('sumTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-sumtab]'); if (b) setSumTab(b.dataset.sumtab); });
$('checksChip').onclick = () => { setSumTab('checks'); $('app').classList.add('show-summary'); };
$('statsChip').onclick = () => $('app').classList.toggle('show-summary');
$('appVersion').textContent = `v${VERSION}`;
$('appVersion').setAttribute('aria-label', `PinFlow version ${VERSION}, what's new`);
$('appVersion').onclick = openChangelog;
$('bStart').onclick = () => benchDo({ do: 'start' });
$('bPlunge').onclick = () => benchDo({ do: 'plunge' });
$('bDrain').onclick = () => benchDo({ do: 'drain' });
$('bReset').onclick = resetBench;
$('hits').addEventListener('click', (e) => { const b = e.target.closest('[data-hit]'); if (b) benchDo({ do: 'hit', part: b.dataset.hit }); });

panel.addEventListener('change', (e) => {
  if (isV2Machine()) {
    const p = part();
    if (!p) return;
    if (e.target.dataset.v2Placement) {
      const key = e.target.dataset.v2Placement;
      const raw = e.target.value.trim();
      const v = key === 'rotation' ? (raw === '' ? NaN : Number(raw)) : parseLen(e.target.value);
      if (!Number.isFinite(v)) { toast(key === 'rotation' ? 'Enter a number of degrees' : 'Enter a length like 1\'-6 1/2"'); render(); return; }
      const snapped = key === 'rotation' ? v : snapTo(v, 0.0625);
      const result = runEdit(() => (key === 'rotation'
        ? setPartRotation(machine, p.id, snapped, { step: prefs.snap })
        : setPartPlacementField(machine, p.id, key, snapped, { step: 0.0625 })));
      if (!result.ok) render();
      return;
    }
    const dimRow = e.target.closest('[data-v2-dim-block]');
    if (dimRow) {
      const block = dimRow.dataset.v2DimBlock;
      const key = dimRow.dataset.v2DimKey;
      const pendingK = pendingKey('part', p.id, block, key);
      const currentMeasure = measureAtPath(v2DimBlock(p, block), key);
      const hasValue = isObject(currentMeasure) && measureValue(currentMeasure) !== null;
      if (e.target.matches('[data-v2-dim-value]')) {
        const raw = e.target.value.trim();
        if (raw === '') {
          snapshot();
          pendingSources.delete(pendingK); pendingReferences.delete(pendingK);
          if (!clearV2PartDimension(p, block, key)) { toast('Could not clear that dimension'); render(); return; }
          render();
          return;
        }
        const v = key === 'restAngle' ? Number(raw) : parseLen(e.target.value);
        if (!Number.isFinite(v)) { toast(key === 'restAngle' ? 'Enter a number of degrees' : 'Enter a length like 1\'-6 1/2"'); render(); return; }
        if (dimRow.dataset.positive === '1' && v <= 0) { toast('Must be more than zero'); render(); return; }
        const pendingSource = pendingSources.get(pendingK);
        const pendingReference = pendingReferences.get(pendingK);
        snapshot();
        if (!updateV2PartDimension(p, block, key, (m) => {
          m.value = v;
          if (!MEASURE_SOURCES.includes(m.source)) m.source = pendingSource || 'placeholder';
          if (!hasValue) {
            if (pendingSource) m.source = pendingSource;
            if (pendingSource === 'datasheet' || pendingSource === 'measured') m.reference = pendingReference || '';
          } else if (m.source === 'datasheet' || m.source === 'measured') {
            delete m.reference;
          }
        })) {
          toast('Could not edit that dimension'); render(); return;
        }
        pendingSources.delete(pendingK); pendingReferences.delete(pendingK);
        render();
        return;
      }
      if (e.target.matches('[data-v2-dim-source]')) {
        const source = e.target.value;
        if (!MEASURE_SOURCES.includes(source)) return;
        if (hasValue) {
          snapshot();
          pendingSources.delete(pendingK); pendingReferences.delete(pendingK);
          if (!updateV2PartDimension(p, block, key, (m) => { m.source = source; })) { toast('Could not edit that source'); render(); return; }
          render();
          return;
        }
        pendingSources.set(pendingK, source);
        if (source === 'datasheet' || source === 'measured') {
          if (!pendingReferences.has(pendingK)) pendingReferences.set(pendingK, '');
        } else pendingReferences.delete(pendingK);
        render();
        return;
      }
      if (e.target.matches('[data-v2-dim-ref]')) {
        const ref = e.target.value.trim();
        if (hasValue) {
          snapshot();
          if (!updateV2PartDimension(p, block, key, (m) => { m.reference = ref; })) { toast('Could not edit that reference'); render(); return; }
          render();
          return;
        }
        pendingReferences.set(pendingK, ref);
        render();
        return;
      }
    }
  }
  const k = e.target.dataset.key, p = part();
  if (!k || !p) return;
  const v = k in LENGTHS ? parseLen(e.target.value) : e.target.value.trim() === '' ? NaN : Number(e.target.value);
  if (!Number.isFinite(v)) { toast(k in LENGTHS ? 'Enter a length like 1\'-6 1/2"' : 'Enter a number'); render(); return; }
  if (['diameter', 'batLength', 'laneWidth', 'drainWidth'].includes(k) && v <= 0) { toast('Must be more than zero'); render(); return; }
  if (k === 'addScore') {
    if (!Number.isSafeInteger(v) || v < 0) { toast('Enter a whole number of points, 0 or more'); render(); return; }
    if (isV2Machine()) {
      const result = runEdit(() => setPartRuleScore(machine, p.id, v));
      if (!result.ok) render();
      return;
    }
  }
  snapshot();
  if (k === 'addScore') { const r = machine.rules.find((x) => x.when === p.id); if (r) r.addScore = v; }
  else if ((k === 'x' || k === 'y') && !isV2Machine()) p[k] = snapTo(v, 0.0625);
  else p[k] = v;
  render();
});
panel.addEventListener('click', (e) => {
  if (e.target.closest('#remove')) { removeSelected(); return; }
  const b = e.target.closest('[data-a]');
  if (b) doAction(b.dataset.a);
});
$('tableFields').addEventListener('change', async (e) => {
  if (isV2Machine()) {
    const v2 = e.target.dataset.table;
    if (v2 === 'ballsInstalled') {
      const count = Number(e.target.value);
      if (!Number.isInteger(count) || count < 1) { toast('Enter a whole number of balls, 1 or more'); render(); return; }
      if (count === machine.game.ballsInstalled) { render(); return; }
      const needsResize = troughResizeNeeded(machine, count);
      if (needsResize) {
        const agreed = await confirmBox(`Resize the trough to ${count} switch${count === 1 ? '' : 'es'} to match ${count} installed ball${count === 1 ? '' : 's'}?`, { ok: 'Resize trough' });
        if (!agreed) {
          const before = deepClone(machine);
          const result = setBallsInstalled(machine, count, { resizeTrough: false });
          if (result.ok) { snapshot(before); render(); }
          else { toast(result.error || 'Trough was not resized', 5000); render(); }
          return;
        }
      }
      const before = deepClone(machine);
      const result = setBallsInstalled(machine, count, { resizeTrough: needsResize });
      if (!result.ok) { toast(result.error || 'Could not change balls installed', 5000); render(); return; }
      snapshot(before);
      render();
      return;
    }
    const tK = pendingKey('board', 'thickness');
    if (e.target.matches('[data-v2-thickness-value]')) {
      const raw = e.target.value.trim();
      if (raw === '') {
        snapshot();
        if (isObject(machine.board)) machine.board.thickness = null;
        pendingSources.delete(tK); pendingReferences.delete(tK);
        render();
        return;
      }
      const v = parseLen(e.target.value);
      if (!Number.isFinite(v) || v <= 0) { toast('Enter a positive thickness like 1/2"'); render(); return; }
      const current = isObject(machine.board) && isObject(machine.board.thickness) ? machine.board.thickness : null;
      const hasValue = measureValue(current) !== null;
      const pendingSource = pendingSources.get(tK);
      const pendingReference = pendingReferences.get(tK);
      snapshot();
      updateV2Thickness((m) => {
        m.value = v;
        if (!MEASURE_SOURCES.includes(m.source)) m.source = pendingSource || 'placeholder';
        if (!hasValue) {
          if (pendingSource) m.source = pendingSource;
          if (pendingSource === 'datasheet' || pendingSource === 'measured') m.reference = pendingReference || '';
        } else if (m.source === 'datasheet' || m.source === 'measured') {
          delete m.reference;
        }
      });
      pendingSources.delete(tK); pendingReferences.delete(tK);
      render();
      return;
    }
    if (e.target.matches('[data-v2-thickness-source]')) {
      const source = e.target.value;
      if (!MEASURE_SOURCES.includes(source)) return;
      const current = isObject(machine.board) && isObject(machine.board.thickness) ? machine.board.thickness : null;
      const hasValue = measureValue(current) !== null;
      if (hasValue) {
        snapshot();
        pendingSources.delete(tK); pendingReferences.delete(tK);
        updateV2Thickness((m) => { m.source = source; });
        render();
        return;
      }
      pendingSources.set(tK, source);
      if (source === 'datasheet' || source === 'measured') {
        if (!pendingReferences.has(tK)) pendingReferences.set(tK, '');
      } else pendingReferences.delete(tK);
      render();
      return;
    }
    if (e.target.matches('[data-v2-thickness-ref]')) {
      const ref = e.target.value.trim();
      const current = isObject(machine.board) && isObject(machine.board.thickness) ? machine.board.thickness : null;
      const hasValue = measureValue(current) !== null;
      if (hasValue) {
        snapshot();
        updateV2Thickness((m) => { m.reference = ref; });
        render();
        return;
      }
      pendingReferences.set(tK, ref);
      render();
      return;
    }
  }
  if (e.target.matches('[data-switch]')) {
    const id = e.target.dataset.switch;
    snapshot();
    const set = new Set(machine.initialState.activeSwitches);
    if (e.target.checked) set.add(id); else set.delete(id);
    machine.initialState.activeSwitches = switchListProject(machine).map((s) => s.id).filter((x) => set.has(x));
    render(); return;
  }
  const tf = e.target.dataset.table;
  if (!tf) return;
  let v;
  if (tf === 'width' || tf === 'length') {
    v = parseLen(e.target.value);
    if (!Number.isFinite(v) || v <= 0) { toast('Enter a positive length like 1\'-6 1/2"'); render(); return; }
    if (v > MAX_PLAYFIELD_IN) { toast(`Playfield ${tf} must be at most ${ftIn(MAX_PLAYFIELD_IN)} (${MAX_PLAYFIELD_IN} in)`); render(); return; }
  } else {
    v = Number(e.target.value);
    if (!Number.isInteger(v) || v < 1) { toast('Enter a whole number of balls, 1 or more'); render(); return; }
  }
  snapshot();
  if (tf === 'width' || tf === 'length') {
    if (isV2Machine()) {
      if (!setV2BoardSize(tf, v)) { toast('Could not resize this board'); render(); return; }
    } else if (tf === 'width') machine.playfield.width = v;
    else machine.playfield.length = v;
    render();
    return;
  }
  machine.game[tf] = v;
  render();
});
$('parts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pick]');
  if (!b) return;
  if (isV2Machine() && e.shiftKey) {
    const next = new Set(selectionIds());
    if (next.has(b.dataset.pick)) next.delete(b.dataset.pick);
    else next.add(b.dataset.pick);
    selectedIds = next;
  } else selectedIds = new Set([b.dataset.pick]);
  render();
});
$('add').onclick = addBumper;
$('undo').onclick = () => step(undo, redo);
$('redo').onclick = () => step(redo, undo);
$('name').addEventListener('change', (e) => { snapshot(); machine.name = e.target.value.trim() || 'Untitled'; render(); });
$('export').onclick = exportZip;
$('snapSelect').addEventListener('change', (e) => {
  const v = Number(e.target.value);
  if (!SNAP_STEPS.includes(v)) return;
  prefs.snap = v;
  savePrefs();
  updateTools();
});
document.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
document.querySelectorAll('#viewPill [data-act]').forEach((b) => {
  b.onclick = () => ({ fit: fitView, zin: () => zoomView(0.8), zout: () => zoomView(1.25) })[b.dataset.act]();
});
document.querySelectorAll('[data-show]').forEach((b) => { b.onclick = () => togglePref(b.dataset.show); });

// ---------------- catalog shelf input ----------------
const catalogGhost = document.createElement('div');
catalogGhost.className = 'cat-drag-ghost';
document.body.append(catalogGhost);
$('catalog').addEventListener('input', (e) => {
  if (e.target.matches('[data-catalog-search]')) {
    catalogQuery = e.target.value;
    drawCatalogList();
  }
});
$('catalog').addEventListener('click', (e) => {
  if (suppressCatalogClick) { suppressCatalogClick = false; return; }
  const btn = e.target.closest('[data-catalog]');
  if (!btn || btn.disabled || testing || !isV2Machine()) return;
  addCatalogByKey(btn.dataset.catalog);
});
function clearCatalogTimer(d) {
  if (d && d.longPressTimer) {
    clearTimeout(d.longPressTimer);
    d.longPressTimer = null;
  }
}
function activateCatalogDrag(d) {
  if (!d || d.active || catalogDrag !== d) return;
  d.active = true;
  document.body.classList.add('catalog-dragging');
  const item = CATALOG_ITEMS.find((entry) => entry.key === d.key);
  catalogGhost.textContent = item ? item.name : 'Part';
  catalogGhost.style.left = `${d.lastX}px`;
  catalogGhost.style.top = `${d.lastY}px`;
  catalogGhost.classList.add('show');
  if (d.pointerType === 'touch') {
    try { d.btn.setPointerCapture(d.pointerId); } catch { /* optional */ }
  }
}
$('catalog').addEventListener('contextmenu', (e) => { if (catalogDrag) e.preventDefault(); });
$('catalog').addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const btn = e.target.closest('[data-catalog]');
  if (!btn || btn.disabled || testing || !isV2Machine()) return;
  const d = {
    key: btn.dataset.catalog, pointerId: e.pointerId, pointerType: e.pointerType || 'mouse',
    startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY,
    active: false, btn, longPressTimer: null,
  };
  catalogDrag = d;
  if (d.pointerType === 'mouse') {
    try { btn.setPointerCapture(e.pointerId); } catch { /* optional */ }
  } else {
    d.longPressTimer = setTimeout(() => {
      if (catalogDrag === d && !d.active) activateCatalogDrag(d);
    }, 300);
  }
});
function catalogPointerMove(e) {
  if (!catalogDrag || e.pointerId !== catalogDrag.pointerId) return;
  const d = catalogDrag;
  d.lastX = e.clientX;
  d.lastY = e.clientY;
  const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
  if (!d.active) {
    if (d.pointerType === 'touch') {
      if (dist > 8) {
        clearCatalogTimer(d);
        catalogDrag = null;
      }
      return;
    }
    if (dist > 6) activateCatalogDrag(d);
  }
  if (d.active) {
    catalogGhost.style.left = `${e.clientX}px`;
    catalogGhost.style.top = `${e.clientY}px`;
  }
}
function catalogPointerEnd(e) {
  if (!catalogDrag || e.pointerId !== catalogDrag.pointerId) return;
  const d = catalogDrag;
  clearCatalogTimer(d);
  catalogDrag = null;
  document.body.classList.remove('catalog-dragging');
  catalogGhost.classList.remove('show');
  if (!d.active) return;
  suppressCatalogClick = true;
  setTimeout(() => { suppressCatalogClick = false; }, 0);
  if (e.type === 'pointercancel') return;
  const svg = sheet.firstElementChild;
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
  addCatalogByKey(d.key, point(e));
}
document.addEventListener('pointermove', catalogPointerMove);
document.addEventListener('pointerup', catalogPointerEnd);
document.addEventListener('pointercancel', catalogPointerEnd);
document.addEventListener('touchmove', (e) => { if (catalogDrag?.active) e.preventDefault(); }, { passive: false });

// ---------------- stage input ----------------
const point = (e) => {
  const svg = sheet.firstElementChild, q = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  const dims = boardDims();
  return { x: q.x / SCALE - PAD, y: dims.length + PAD - q.y / SCALE };
};
function startPinch() {
  const pts = [...activePointers.values()];
  if (pts.length < 2 || !view) return;
  if (drag?.moved) snapshot(drag.before);
  drag = null; panning = null;
  const [a, b] = pts;
  const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  const rect = sheet.firstElementChild.getBoundingClientRect();
  const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
  pinch = {
    dist,
    x: view.x + ((midX - rect.left) / rect.width) * view.w,
    y: view.y + ((midY - rect.top) / rect.height) * view.h,
    view: { ...view },
  };
}
function movePinch() {
  const pts = [...activePointers.values()];
  if (!pinch || pts.length < 2) return;
  const [a, b] = pts;
  const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  const rect = sheet.firstElementChild.getBoundingClientRect();
  const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
  const px = pinch.view.x + ((midX - rect.left) / rect.width) * pinch.view.w;
  const py = pinch.view.y + ((midY - rect.top) / rect.height) * pinch.view.h;
  const targetW = clamp(pinch.view.w * (pinch.dist / dist), baseView.w / 4, baseView.w * 4);
  const f = targetW / pinch.view.w;
  view = {
    x: px - (px - pinch.view.x) * f,
    y: py - (py - pinch.view.y) * f,
    w: pinch.view.w * f,
    h: pinch.view.h * f,
  };
  applyView();
}
function partBoardBounds(p) {
  if (!isObject(p.placement)) return null;
  const x = measureValue(p.placement.x);
  const y = measureValue(p.placement.y);
  if (x === null || y === null) return null;
  const offset = footprintOffsetBounds(machine, p) || { minX: -0.3, maxX: 0.3, minY: -0.3, maxY: 0.3 };
  return { minX: x + offset.minX, maxX: x + offset.maxX, minY: y + offset.minY, maxY: y + offset.maxY };
}
function clearMarqueeRect() {
  const rect = sheet.firstElementChild?.querySelector('#marquee');
  if (rect) rect.remove();
}
function updateMarqueeRect() {
  if (!marquee || !marquee.moved) return;
  const svg = sheet.firstElementChild;
  if (!svg) return;
  let rect = svg.querySelector('#marquee');
  if (!rect) {
    rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.id = 'marquee';
    rect.setAttribute('class', 'marquee');
    svg.appendChild(rect);
  }
  const dims = boardDims();
  const x1 = (Math.min(marquee.start.x, marquee.current.x) + PAD) * SCALE;
  const x2 = (Math.max(marquee.start.x, marquee.current.x) + PAD) * SCALE;
  const y1 = (dims.length - Math.max(marquee.start.y, marquee.current.y) + PAD) * SCALE;
  const y2 = (dims.length - Math.min(marquee.start.y, marquee.current.y) + PAD) * SCALE;
  rect.setAttribute('x', x1.toFixed(1));
  rect.setAttribute('y', y1.toFixed(1));
  rect.setAttribute('width', Math.max(0, x2 - x1).toFixed(1));
  rect.setAttribute('height', Math.max(0, y2 - y1).toFixed(1));
}
sheet.addEventListener('pointerdown', (e) => {
  if (e.button !== undefined && e.button !== 0 && e.button !== 1) return;
  const svg = sheet.firstElementChild;
  if (!svg || !view) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 2) { startPinch(); return; }
  if (activePointers.size > 2) return;
  const g = e.target.closest('[data-id]');
  if (testing) {
    if (g && machine.parts.some((p) => p.id === g.dataset.id && isScoringType(p.type))) {
      benchDo({ do: 'hit', part: g.dataset.id });
      activePointers.delete(e.pointerId);
      return;
    }
    panning = { lastX: e.clientX, lastY: e.clientY, moved: false, deselect: false };
    sheet.setPointerCapture(e.pointerId);
    return;
  }
  if (!isV2Machine()) {
    if (tool === 'pan' || e.button === 1 || !g) {
      panning = { lastX: e.clientX, lastY: e.clientY, moved: false, deselect: !g && tool === 'select' };
      sheet.setPointerCapture(e.pointerId);
      return;
    }
    selectedIds = new Set([g.dataset.id]);
    const p = part();
    if (p) {
      const at = point(e);
      drag = { kind: 'move-v1', dx: p.x - at.x, dy: p.y - at.y, before: deepClone(machine), moved: false };
      sheet.setPointerCapture(e.pointerId);
    }
    render();
    return;
  }
  if (tool === 'pan' || e.button === 1) {
    panning = { lastX: e.clientX, lastY: e.clientY, moved: false, deselect: false };
    sheet.setPointerCapture(e.pointerId);
    return;
  }
  const handle = e.target.closest('[data-rotate-handle]');
  if (handle && tool === 'select') {
    const id = handle.dataset.rotateHandle;
    const p = machine.parts.find((x) => x.id === id);
    const px = isObject(p?.placement) ? measureValue(p.placement.x) : null;
    const py = isObject(p?.placement) ? measureValue(p.placement.y) : null;
    if (p && px !== null && py !== null) {
      selectedIds = new Set([id]);
      const at = point(e);
      const startRotation = measureValue(p.placement.rotation) ?? 0;
      drag = {
        kind: 'rotate', id, cx: px, cy: py,
        startAngle: Math.atan2(at.y - py, at.x - px) * 180 / Math.PI,
        startRotation, currentAngle: startRotation,
        before: deepClone(machine), moved: false, lastError: null,
      };
      sheet.setPointerCapture(e.pointerId);
      render();
      return;
    }
  }
  if (g) {
    const id = g.dataset.id;
    if (e.shiftKey) {
      const next = new Set(selectionIds());
      if (next.has(id)) next.delete(id);
      else next.add(id);
      selectedIds = next;
      render();
      return;
    }
    if (!selectedIds.has(id)) selectedIds = new Set([id]);
    const ids = selectionIds();
    const ordered = [id, ...ids.filter((x) => x !== id)].filter((x) => machine.parts.some((p) => p.id === x));
    const base = {};
    for (const pid of ordered) {
      const p = machine.parts.find((x) => x.id === pid);
      if (!isObject(p?.placement)) continue;
      const px = measureValue(p.placement.x);
      const py = measureValue(p.placement.y);
      if (px === null || py === null) continue;
      base[pid] = { x: px, y: py };
    }
    const anchorId = base[id] ? id : Object.keys(base)[0];
    if (Object.keys(base).length) {
      drag = {
        kind: 'move', ids: ordered.filter((pid) => base[pid]),
        activeId: anchorId, start: point(e), base,
        applied: deepClone(base), before: deepClone(machine), moved: false,
        baselineErrors: validateProject(machine).errors, lastError: null,
      };
      sheet.setPointerCapture(e.pointerId);
    }
    render();
    return;
  }
  marquee = {
    start: point(e), current: point(e),
    startClientX: e.clientX, startClientY: e.clientY,
    moved: false, additive: !!e.shiftKey, beforeSelection: new Set(selectedIds),
  };
  sheet.setPointerCapture(e.pointerId);
});
function applyMovePositions(map) {
  for (const [id, pos] of Object.entries(map)) {
    const p = machine.parts.find((x) => x.id === id);
    if (!p || !isObject(p.placement)) continue;
    p.placement.x = designMeasure(pos.x);
    p.placement.y = designMeasure(pos.y);
  }
}
sheet.addEventListener('pointermove', (e) => {
  if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) { movePinch(); return; }
  if (panning) {
    const svg = sheet.firstElementChild;
    if (!svg || !view) return;
    const rect = svg.getBoundingClientRect();
    const dx = e.clientX - panning.lastX, dy = e.clientY - panning.lastY;
    if (dx || dy) panning.moved = true;
    panning.lastX = e.clientX; panning.lastY = e.clientY;
    view.x -= dx * (view.w / rect.width);
    view.y -= dy * (view.h / rect.height);
    applyView();
    return;
  }
  if (marquee) {
    marquee.current = point(e);
    if (Math.hypot(e.clientX - marquee.startClientX, e.clientY - marquee.startClientY) > 4) marquee.moved = true;
    updateMarqueeRect();
    return;
  }
  if (!drag) return;
  if (drag.kind === 'rotate') {
    const at = point(e);
    const angleNow = Math.atan2(at.y - drag.cy, at.x - drag.cx) * 180 / Math.PI;
    let delta = angleNow - drag.startAngle;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    const stepDeg = e.shiftKey ? 1 : 15;
    let snapped = Math.round((drag.startRotation + delta) / stepDeg) * stepDeg;
    snapped = ((snapped % 360) + 360) % 360;
    if (snapped > 180) snapped -= 360;
    if (snapped === drag.currentAngle) return;
    const p = machine.parts.find((x) => x.id === drag.id);
    if (!p || !isObject(p.placement)) return;
    const result = setPartRotation(machine, drag.id, snapped, { step: prefs.snap });
    if (!result.ok) {
      if (result.error && drag.lastError !== result.error) {
        drag.lastError = result.error;
        toast(result.error, 5000);
      }
      return;
    }
    drag.currentAngle = snapped;
    drag.moved = true;
    drawSheet(); drawChecks(); drawSelInfo();
    return;
  }
  if (drag.kind === 'move') {
    const at = point(e);
    const rawDx = at.x - drag.start.x;
    const rawDy = at.y - drag.start.y;
    const clamped = clampGroupDelta(machine, drag.ids, rawDx, rawDy, prefs.snap, {
      basePositions: drag.base, anchorId: drag.activeId,
    });
    if (!clamped) return;
    const next = {};
    let changed = false;
    for (const id of drag.ids) {
      const pos = {
        x: Math.round((drag.base[id].x + clamped.dx) * 1e6) / 1e6,
        y: Math.round((drag.base[id].y + clamped.dy) * 1e6) / 1e6,
      };
      next[id] = pos;
      if (Math.abs(pos.x - drag.applied[id].x) > 1e-9 || Math.abs(pos.y - drag.applied[id].y) > 1e-9) changed = true;
    }
    if (!changed) return;
    const previous = {};
    for (const id of drag.ids) {
      const p = machine.parts.find((x) => x.id === id);
      if (p && isObject(p.placement)) previous[id] = { x: p.placement.x, y: p.placement.y };
    }
    applyMovePositions(next);
    const added = addedValidationErrors(drag.baselineErrors, validateProject(machine).errors);
    if (added.length) {
      for (const [id, pos] of Object.entries(previous)) {
        const p = machine.parts.find((x) => x.id === id);
        if (p && isObject(p.placement)) { p.placement.x = pos.x; p.placement.y = pos.y; }
      }
      if (drag.lastError !== added[0]) { drag.lastError = added[0]; toast(added[0], 5000); }
      return;
    }
    drag.applied = next;
    drag.moved = drag.ids.some((id) => Math.abs(next[id].x - drag.base[id].x) > 1e-9
      || Math.abs(next[id].y - drag.base[id].y) > 1e-9);
    drawSheet(); drawChecks(); drawSelInfo();
    return;
  }
  if (drag.kind === 'move-v1') {
    const p = part();
    if (!p) return;
    const at = point(e);
    const r = (p.diameter ?? 0) / 2;
    const step = 0.125;
    let x = snapClamp(at.x + drag.dx, r, machine.playfield.width - r, step);
    let y = snapClamp(at.y + drag.dy, r, machine.playfield.length - r, step);
    if (x === null) x = snapClamp(at.x + drag.dx, r, machine.playfield.width - r, 0.0625);
    if (y === null) y = snapClamp(at.y + drag.dy, r, machine.playfield.length - r, 0.0625);
    if (x === null || y === null) return;
    if (x === p.x && y === p.y) return;
    p.x = x; p.y = y; drag.moved = true;
    drawSheet(); drawChecks(); drawSelInfo();
  }
});
const endPointer = (e) => {
  activePointers.delete(e.pointerId);
  if (pinch) { if (activePointers.size < 2) pinch = null; return; }
  if (panning) {
    const deselect = panning.deselect && !panning.moved;
    panning = null;
    if (deselect) { selectedIds = new Set(); render(); }
    return;
  }
  if (marquee) {
    const m = marquee;
    marquee = null;
    clearMarqueeRect();
    if (m.moved) {
      const minX = Math.min(m.start.x, m.current.x);
      const maxX = Math.max(m.start.x, m.current.x);
      const minY = Math.min(m.start.y, m.current.y);
      const maxY = Math.max(m.start.y, m.current.y);
      const hits = machine.parts.filter((p) => {
        const b = partBoardBounds(p);
        return b && b.minX <= maxX && b.maxX >= minX && b.minY <= maxY && b.maxY >= minY;
      }).map((p) => p.id);
      if (m.additive) {
        const next = new Set(m.beforeSelection);
        for (const id of hits) { if (next.has(id)) next.delete(id); else next.add(id); }
        selectedIds = next;
      } else selectedIds = new Set(hits);
    } else if (m.additive) selectedIds = new Set(m.beforeSelection);
    else selectedIds = new Set();
    render();
    return;
  }
  if (drag) {
    const d = drag; drag = null;
    if (d.moved) snapshot(d.before);
    render();
  }
};
sheet.addEventListener('pointerup', endPointer);
sheet.addEventListener('pointercancel', endPointer);
sheet.addEventListener('wheel', (e) => {
  if (!view) return;
  e.preventDefault();
  const svg = sheet.firstElementChild;
  const rect = svg.getBoundingClientRect();
  const cx = view.x + ((e.clientX - rect.left) / rect.width) * view.w;
  const cy = view.y + ((e.clientY - rect.top) / rect.height) * view.h;
  zoomView(e.deltaY < 0 ? 0.85 : 1.18, cx, cy);
}, { passive: false });

// ---------------- keys ----------------
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, textarea, select, dialog')) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 's') { e.preventDefault(); saveFile(); return; }
  if (mod && (k === 'z' || k === 'y')) { e.preventDefault(); k === 'y' || e.shiftKey ? step(redo, undo) : step(undo, redo); return; }
  if (mod && k === 'd') { e.preventDefault(); if (!testing) duplicateSelected(); return; }
  if (mod) return;
  if (isV2Machine() && !testing) {
    if (k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown') {
      e.preventDefault();
      const step = prefs.snap;
      const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0;
      const dy = k === 'arrowdown' ? -step : k === 'arrowup' ? step : 0;
      moveSelectedByStep(dx, dy);
      return;
    }
    if (e.shiftKey && k === 'm') { e.preventDefault(); mirrorSelected(); return; }
    if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
      e.preventDefault();
      const amount = (e.code === 'BracketRight' ? 1 : -1) * (e.shiftKey ? 1 : 15);
      rotateSelected(amount);
      return;
    }
  }
  if (k === 'delete' || k === 'backspace') { e.preventDefault(); removeSelected(); }
  else if (k === 'escape') { selectedIds = new Set(); setTool('select'); render(); }
  else if (k === 'v') setTool('select');
  else if (k === 'm' || k === 'h') setTool('pan');
  else if (k === 'f') fitView();
  else if (k === '+' || k === '=') zoomView(0.8);
  else if (k === '-') zoomView(1.25);
  else if (k === 'g') togglePref('grid');
  else if (k === 'd') togglePref('dims');
});

// ---------------- boot ----------------
const finiteNum = (v) => typeof v === 'number' && Number.isFinite(v);
function isDrawable(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
  if (!m.playfield || !finiteNum(m.playfield.width) || !finiteNum(m.playfield.length)
    || m.playfield.width <= 0 || m.playfield.length <= 0) return false;
  if (!Array.isArray(m.parts) || !Array.isArray(m.rules) || !m.game || typeof m.game !== 'object') return false;
  if (m.rules.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) return false;
  if (m.initialState != null && m.initialState.activeSwitches !== undefined && !Array.isArray(m.initialState.activeSwitches)) return false;
  for (const p of m.parts) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || typeof p.type !== 'string') return false;
    if (p.x !== undefined && (!finiteNum(p.x) || !finiteNum(p.y))) return false;
    if (p.type === 'bumper' && !finiteNum(p.diameter)) return false;
    if (p.type === 'flipper' && (!finiteNum(p.batLength) || !finiteNum(p.restAngle))) return false;
    if (p.type === 'plunger' && !finiteNum(p.laneWidth)) return false;
    if (p.type === 'trough' && (!Array.isArray(p.switches) || !finiteNum(p.drainWidth))) return false;
  }
  return true;
}
function isDrawableV2(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
  if (!isObject(m.board) || !Array.isArray(m.parts) || !Array.isArray(m.rules) || !isObject(m.game)) return false;
  if (m.rules.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) return false;
  if (!isObject(m.catalog) || !isObject(m.catalog.profiles)) return false;
  if (!isObject(m.initialState) || !Array.isArray(m.initialState.activeSwitches)) return false;
  const dims = boardExtents(m.board);
  if (!dims || !finiteNum(dims.width) || !finiteNum(dims.length) || dims.width <= 0 || dims.length <= 0) return false;
  if (dims.width > MAX_PLAYFIELD_IN || dims.length > MAX_PLAYFIELD_IN) return false;
  for (const p of m.parts) {
    if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.id !== 'string' || typeof p.type !== 'string') return false;
    if (p.placement !== undefined && p.placement !== null && !isObject(p.placement)) return false;
  }
  return true;
}
function isDrawableProject(m) {
  return isV2(m) ? isDrawableV2(m) : isDrawable(m);
}

function showLoadFailure({ raw, reasons }) {
  const api = openDialog({
    title: 'Saved project could not be opened',
    narrow: true,
    body: `<div class="md"><p>The saved project could not be drawn safely, so it was not used. The original text is kept under <code>${BACKUP_KEY}</code> in this browser.</p><ul>${reasons.slice(0, 5).map((r) => `<li>${esc(r)}</li>`).join('')}</ul><p>A starter table is open instead. Download the backup to inspect or repair the file.</p></div>`,
    foot: `<button class="btn" type="button" data-dismiss>Continue</button><button class="btn primary" type="button" data-download-backup>${icon('down')}Download backup</button>`,
  });
  api.root.querySelector('[data-download-backup]').onclick = () => { download('pinflow-saved-backup.json', raw, 'application/json'); toast('Backup downloaded'); };
  api.root.querySelector('[data-dismiss]').onclick = () => api.close();
}

buildMenus();
let loadFailure = null;
let loadedErrors = 0;
let failedVersion = 1;
try {
  const raw = localStorage.getItem(KEY);
  if (raw !== null) {
    let parsed;
    let parseError = false;
    try { parsed = JSON.parse(raw); } catch { parseError = true; }
    if (parseError) {
      try { localStorage.setItem(BACKUP_KEY, raw); } catch { /* storage unavailable */ }
      loadFailure = { raw, reasons: ['The saved project is not valid JSON.'] };
    } else {
      failedVersion = isV2(parsed) ? 2 : 1;
      const validation = validateProject(parsed);
      if (isDrawableProject(parsed)) {
        machine = parsed;
        loadedErrors = validation.errors.length;
      } else {
        try { localStorage.setItem(BACKUP_KEY, raw); } catch { /* storage unavailable */ }
        loadFailure = { raw, reasons: validation.errors.length ? validation.errors : ['The saved project is missing structure needed to draw the playfield.'] };
      }
    }
  }
} catch { /* storage unavailable */ }
machine ??= await starter(failedVersion);
if (loadedErrors) { sumTab = 'checks'; $('app').classList.add('show-summary'); }
render();
if (loadedErrors) toast(`Loaded saved project with ${loadedErrors} error${loadedErrors === 1 ? '' : 's'}: see Checks`, 6000);
if (loadFailure) showLoadFailure(loadFailure);
