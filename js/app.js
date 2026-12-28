import { inch, ftIn, parseLen, esc, clamp, deepClone } from './util.js';
import { toast, download, pickFile, confirmBox, openDialog } from './ui/dialogs.js';
import { icon } from './ui/glyphs.js';
import { validate, switchList, MAX_PLAYFIELD_IN } from './domain/machine.js';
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
let machine, selected = null, undo = [], redo = [];
let testing = false, bench = null, benchStart = 0;
let tool = 'select';
let leftTab = 'parts', sumTab = 'props';
let drag = null, panning = null, pinch = null;
const activePointers = new Map();
let baseView = null, view = null, viewKey = '';
const prefs = (() => {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY));
    return { grid: p?.grid !== false, dims: p?.dims !== false };
  } catch { return { grid: true, dims: true }; }
})();

const LENGTHS = { x: 'From left', y: 'From bottom', diameter: 'Diameter', batLength: 'Bat length', laneWidth: 'Lane width', drainWidth: 'Drain width' };
const NUMBERS = { restAngle: 'Rest angle (degrees)', switch: 'Switch no.', coil: 'Coil no.', mainCoil: 'Main coil no.', holdCoil: 'Hold coil no.', light: 'Light no.', pulseMs: 'Coil pulse (ms)' };
const LEFT_TABS = {
  parts: { label: 'Parts', kicker: 'Design', title: 'Parts', desc: 'Pick a part to edit, or add a bumper.' },
  table: { label: 'Table', kicker: 'Machine', title: 'Playfield table', desc: 'Dimensions, ball count and switches closed at power-up.' },
  bench: { label: 'Bench', kicker: 'Test', title: 'Virtual bench', desc: 'Simulated switches only. Nothing physical.' },
  events: { label: 'Events', kicker: 'Test', title: 'Event history', desc: 'Newest first, with simulated elapsed time.' },
};

const slug = () => machine.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'machine';
const part = () => machine.parts.find((p) => p.id === selected);
const label = (p) => p.id.replace(/_/g, ' ') + (p.type === 'flipper' ? ' flipper' : p.type === 'button' ? ' button' : '');
const setSave = (text) => { const el = $('saveState'); if (el) el.textContent = text; };
const store = () => {
  try { localStorage.setItem(KEY, JSON.stringify(machine)); setSave('Saved locally'); }
  catch { setSave('Session only'); }
};
const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* optional */ } };

function snapshot(before = deepClone(machine)) { undo.push(before); if (undo.length > 100) undo.shift(); redo = []; }
function step(from, to) {
  if (testing || !from.length) return;
  to.push(deepClone(machine)); machine = from.pop();
  if (!part()) selected = null;
  render();
}

// ---------------- drawing ----------------
function drawSheet() {
  sheet.innerHTML = drawSvg(machine, { selected, grid: prefs.grid, dimensions: prefs.dims });
  const svg = sheet.firstElementChild;
  if (!svg) return;
  const key = `${machine.playfield.width}x${machine.playfield.length}`;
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
function drawParts() {
  $('parts').innerHTML = machine.parts.map((p) => {
    const ic = p.type === 'flipper' ? 'mirror' : p.type === 'bumper' ? 'box' : p.type === 'plunger' ? 'up' : p.type === 'trough' ? 'down' : 'cursor';
    return `<button type="button" class="part" data-pick="${esc(p.id)}" aria-pressed="${p.id === selected}"><span class="pthumb">${icon(ic)}</span><b>${esc(label(p))}</b><span class="meta"><span>${esc(p.type)}</span><span class="tag">${esc(p.id)}</span></span></button>`;
  }).join('');
}
function drawPanel() {
  const p = part();
  if (!p) { panel.innerHTML = '<p class="empty">Pick a part in the list or on the playfield to edit its placement and wiring.</p>'; return; }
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
  const sw = switchList(m);
  const active = new Set(m.initialState?.activeSwitches ?? []);
  $('tableFields').innerHTML = '<div class="group"><h3>Playfield</h3><div class="fields">'
    + `<label class="q"><span>Width</span><input class="inp" data-table="width" value="${esc(inch(m.playfield.width))}" autocomplete="off"></label>`
    + `<label class="q"><span>Length</span><input class="inp" data-table="length" value="${esc(inch(m.playfield.length))}" autocomplete="off"></label>`
    + '</div></div><div class="group"><h3>Game</h3><div class="fields">'
    + `<label class="q"><span>Balls per game</span><input class="inp" data-table="ballsPerGame" type="number" min="1" step="1" value="${esc(m.game.ballsPerGame)}"></label>`
    + `<label class="q"><span>Balls installed</span><input class="inp" data-table="ballsInstalled" type="number" min="1" step="1" value="${esc(m.game.ballsInstalled)}"></label>`
    + '</div></div><div class="group"><h3>Closed at power-up</h3><div class="chk">'
    + sw.map((s) => `<label><input type="checkbox" data-switch="${esc(s.id)}" ${active.has(s.id) ? 'checked' : ''}><span>${esc(s.id)}</span><small>S${s.number}</small></label>`).join('')
    + '</div><p class="hint">Switch ids derive from part ids. Trough switches start closed to hold installed balls.</p></div>';
}
function drawSelInfo() {
  const el = $('selInfo'), p = part();
  if (!p) { el.hidden = true; return; }
  el.hidden = false;
  const place = p.x !== undefined ? `${inch(p.x)}, ${inch(p.y)}` : '';
  el.innerHTML = `<b>${esc(label(p))}</b> <span class="tag">${esc(p.type)}</span>${place ? ` · <span style="color:var(--ink-3)">${esc(place)}</span>` : ''}`
    + `<div class="acts">${p.type === 'bumper' ? `<button class="btn small danger" data-a="del" type="button"${testing ? ' disabled' : ''}>${icon('trash')}Remove</button>` : ''}<button class="btn small ghost" data-a="none" type="button">Done</button></div>`;
  el.querySelector('[data-a="del"]')?.addEventListener('click', removeSelected);
  el.querySelector('[data-a="none"]').onclick = () => { selected = null; render(); };
}
function drawChecks() {
  const { errors, warnings } = validate(machine);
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
  $('sumSize').textContent = `${ftIn(m.playfield.width)} × ${ftIn(m.playfield.length)}`;
  $('kParts').textContent = m.parts.length;
  $('kSwitches').textContent = switchList(m).length;
  $('kRules').textContent = m.rules.length;
  $('tbSize').textContent = `${ftIn(m.playfield.width)} × ${ftIn(m.playfield.length)}`;
  $('tbParts').textContent = `${m.parts.length} part${m.parts.length === 1 ? '' : 's'}`;
}
function syncTabs() {
  const ids = testing ? ['bench', 'events'] : ['parts', 'table'];
  if (!ids.includes(leftTab)) leftTab = ids[0];
  $('ptabs').innerHTML = ids.map((id) => `<button type="button" class="ptab" role="tab" data-lefttab="${id}" aria-selected="${id === leftTab}">${esc(LEFT_TABS[id].label)}</button>`).join('');
  const info = LEFT_TABS[leftTab];
  $('paneHead').innerHTML = `<div class="kicker">${esc(info.kicker)}</div><h2>${esc(info.title)}</h2><p>${esc(info.desc)}</p>`;
  document.querySelectorAll('[data-left-panel]').forEach((el) => { el.hidden = el.dataset.leftPanel !== leftTab; });
  document.querySelectorAll('[data-sumtab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.sumtab === sumTab)));
  document.querySelectorAll('[data-sum-panel]').forEach((el) => { el.hidden = el.dataset.sumPanel !== sumTab; });
}
function updateTools() {
  document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  document.querySelectorAll('[data-show]').forEach((b) => b.setAttribute('aria-pressed', String(!!prefs[b.dataset.show])));
  sheet.dataset.tool = tool;
  const hint = testing
    ? 'Click a bumper to hit it · drag empty space to pan · scroll or pinch to zoom'
    : tool === 'pan'
      ? 'Drag to pan · scroll or pinch to zoom · press F to fit'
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
  $('hits').innerHTML = machine.parts.filter((p) => p.type === 'bumper').map((p) => `<button type="button" data-hit="${esc(p.id)}" ${bench.phase === 'play' ? '' : 'disabled'}>${esc(label(p))}</button>`).join('');
  $('events').innerHTML = bench.events.slice(-200).reverse().map((e) => `<li><time>${(e.at / 1000).toFixed(2)}s</time> ${esc(e.text)}</li>`).join('');
}

// ---------------- actions ----------------
function render() {
  if (document.activeElement !== $('name')) $('name').value = machine.name;
  $('add').disabled = testing;
  $('undo').disabled = testing || !undo.length; $('redo').disabled = testing || !redo.length;
  drawSheet(); drawParts(); drawPanel(); drawTable(); drawSelInfo(); syncTabs(); drawSummary(); drawChecks(); updateTools(); store();
  if (testing) resetBench();
}
function setMode(on) {
  if (on && validate(machine).errors.length) { toast('Fix the errors under Checks first'); return; }
  testing = on; selected = null; document.body.classList.toggle('testing', on);
  $('mDesign').setAttribute('aria-pressed', String(!on)); $('mTest').setAttribute('aria-pressed', String(on));
  leftTab = on ? 'bench' : 'parts';
  render();
}
function setTool(t) { tool = t; updateTools(); }
function setLeftTab(id) { leftTab = id; syncTabs(); }
function setSumTab(id) { sumTab = id; syncTabs(); }
function togglePref(k) { prefs[k] = !prefs[k]; savePrefs(); updateTools(); drawSheet(); }

function addBumper() {
  if (testing) return;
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
  selected = `bumper_${i}`; render();
}
function removeSelected() {
  if (testing) return;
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
  selected = null; render();
}
function saveFile() {
  download(`${slug()}.json`, JSON.stringify(machine, null, 2), 'application/json');
  toast('Machine file downloaded');
}
async function openFile() {
  const f = await pickFile('.json');
  if (!f) return;
  try {
    const m = JSON.parse(f.text), { errors } = validate(m);
    if (errors.length) throw new Error(errors[0]);
    m.name = String(m.name ?? 'Untitled');
    snapshot(); machine = m; selected = null; baseView = null; view = null; viewKey = ''; render();
    toast('Machine opened');
  } catch (err) { toast(`Could not open that file: ${err.message}`, 5000); }
}
const starter = async () => (await fetch(new URL('../projects/tiny-table.json', import.meta.url))).json();
async function startOver() {
  if (!await confirmBox('Go back to the starter table? You can undo this.', { ok: 'Start over' })) return;
  snapshot(); machine = await starter(); selected = null; baseView = null; view = null; viewKey = ''; render();
}
function exportZip() {
  if (validate(machine).errors.length) { toast('Fix the errors under Checks first'); return; }
  const files = { ...exportMpf(machine), 'playfield.svg': drawSvg(machine) };
  const out = Object.fromEntries(Object.entries(files).map(([k, v]) => [`${slug()}/${k}`, v]));
  download(`${slug()}-mpf.zip`, new Blob([zip(out)], { type: 'application/zip' }));
  toast('MPF machine folder exported');
}

// ---------------- menus & dialogs ----------------
const MENUS = [
  { name: 'File', items: [
    ['Open…', openFile, 'open'],
    ['Save file', saveFile, 'save', 'Ctrl+S'],
    '-',
    ['Start over', startOver, 'file'],
    ['Export to MPF', exportZip, 'down'],
  ] },
  { name: 'Edit', items: [
    ['Undo', () => step(undo, redo), null, 'Ctrl+Z', null, () => testing || !undo.length],
    ['Redo', () => step(redo, undo), null, 'Ctrl+Y', null, () => testing || !redo.length],
    '-',
    ['Add bumper', addBumper, 'plus', null, null, () => testing],
    ['Remove selected bumper', removeSelected, 'trash', 'Del', null, () => testing || !part() || part().type !== 'bumper'],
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
      <p>Pick a part in the left list or on the drawing to edit its size, position and wiring numbers in the right panel. Drag a part on the playfield to move it in 1/8" steps. <b>Add bumper</b> adds a bumper and its scoring rule; bumpers are the only part you can add or remove in this slice.</p>
      <p><b>Table</b> edits the playfield size, balls per game and which switches start closed. All lengths accept feet and inches such as <code>1'-6 1/2"</code> or plain inches.</p>
      <h2>Test</h2>
      <p>Switch to <b>Test</b> to run the virtual bench. Start, plunge, hit bumpers and drain; the score and timestamped event history update from the same rules exported to MPF. Nothing physical is driven.</p>
      <h2>Checks and export</h2>
      <p>The Checks panel lists blocking errors and warnings. Export is available when there are no errors; it downloads a zip with an MPF 0.81.0 machine folder and a dimensioned playfield SVG.</p>
      <h2>Keys</h2>
      <ul>
        <li><code>V</code> select tool · <code>M</code> pan tool · <code>F</code> zoom to fit · <code>+</code> / <code>−</code> zoom</li>
        <li><code>G</code> grid · <code>D</code> dimensions · <code>Esc</code> clear selection</li>
        <li><code>Del</code> remove selected bumper · <code>Ctrl+Z</code> / <code>Ctrl+Y</code> undo / redo · <code>Ctrl+S</code> save file</li>
      </ul>
      <h2>Saving</h2>
      <p>Work saves in this browser. <b>Save file</b> and <b>Open</b> move a machine JSON file between machines; <b>Export to MPF</b> builds the runtime folder.</p>
    </div>`,
  });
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
  const k = e.target.dataset.key, p = part();
  if (!k || !p) return;
  const v = k in LENGTHS ? parseLen(e.target.value) : e.target.value.trim() === '' ? NaN : Number(e.target.value);
  if (!Number.isFinite(v)) { toast(k in LENGTHS ? 'Enter a length like 1\'-6 1/2"' : 'Enter a number'); render(); return; }
  if (['diameter', 'batLength', 'laneWidth', 'drainWidth'].includes(k) && v <= 0) { toast('Must be more than zero'); render(); return; }
  snapshot();
  if (k === 'addScore') { const r = machine.rules.find((x) => x.when === p.id); if (r) r.addScore = v; }
  else p[k] = v;
  render();
});
panel.addEventListener('click', (e) => { if (e.target.closest('#remove')) removeSelected(); });
$('tableFields').addEventListener('change', (e) => {
  if (e.target.matches('[data-switch]')) {
    const id = e.target.dataset.switch;
    snapshot();
    const set = new Set(machine.initialState.activeSwitches);
    if (e.target.checked) set.add(id); else set.delete(id);
    machine.initialState.activeSwitches = switchList(machine).map((s) => s.id).filter((x) => set.has(x));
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
  if (tf === 'width') machine.playfield.width = v;
  else if (tf === 'length') machine.playfield.length = v;
  else machine.game[tf] = v;
  render();
});
$('parts').addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) { selected = b.dataset.pick; render(); } });
$('add').onclick = addBumper;
$('undo').onclick = () => step(undo, redo);
$('redo').onclick = () => step(redo, undo);
$('name').addEventListener('change', (e) => { snapshot(); machine.name = e.target.value.trim() || 'Untitled'; render(); });
$('export').onclick = exportZip;
document.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
document.querySelectorAll('#viewPill [data-act]').forEach((b) => {
  b.onclick = () => ({ fit: fitView, zin: () => zoomView(0.8), zout: () => zoomView(1.25) })[b.dataset.act]();
});
document.querySelectorAll('[data-show]').forEach((b) => { b.onclick = () => togglePref(b.dataset.show); });

// ---------------- stage input ----------------
const point = (e) => {
  const svg = sheet.firstElementChild, q = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return { x: q.x / SCALE - PAD, y: machine.playfield.length + PAD - q.y / SCALE };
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
sheet.addEventListener('pointerdown', (e) => {
  if (e.button !== undefined && e.button !== 0 && e.button !== 1) return;
  const svg = sheet.firstElementChild;
  if (!svg || !view) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 2) { startPinch(); return; }
  if (activePointers.size > 2) return;
  const g = e.target.closest('[data-id]');
  if (testing) {
    if (g && machine.parts.some((p) => p.id === g.dataset.id && p.type === 'bumper')) {
      benchDo({ do: 'hit', part: g.dataset.id });
      activePointers.delete(e.pointerId);
      return;
    }
    panning = { lastX: e.clientX, lastY: e.clientY, moved: false, deselect: false };
    sheet.setPointerCapture(e.pointerId);
    return;
  }
  if (tool === 'pan' || e.button === 1 || !g) {
    panning = { lastX: e.clientX, lastY: e.clientY, moved: false, deselect: !g && tool === 'select' };
    sheet.setPointerCapture(e.pointerId);
    return;
  }
  selected = g.dataset.id;
  const p = part();
  if (p) {
    const at = point(e);
    drag = { dx: p.x - at.x, dy: p.y - at.y, before: deepClone(machine), moved: false };
    sheet.setPointerCapture(e.pointerId);
  }
  render();
});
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
  const p = drag && part();
  if (!p) return;
  const at = point(e), r = (p.diameter ?? 0) / 2, snap = (v) => Math.round(v * 8) / 8;
  const x = clamp(snap(at.x + drag.dx), r, machine.playfield.width - r);
  const y = clamp(snap(at.y + drag.dy), r, machine.playfield.length - r);
  if (x === p.x && y === p.y) return;
  p.x = x; p.y = y; drag.moved = true;
  drawSheet(); drawChecks(); drawSelInfo();
});
const endPointer = (e) => {
  activePointers.delete(e.pointerId);
  if (pinch) { if (activePointers.size < 2) pinch = null; return; }
  if (panning) {
    const deselect = panning.deselect && !panning.moved;
    panning = null;
    if (deselect) { selected = null; render(); }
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
  if (mod) return;
  if (k === 'delete' || k === 'backspace') { e.preventDefault(); removeSelected(); }
  else if (k === 'escape') { selected = null; setTool('select'); render(); }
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
try {
  const raw = localStorage.getItem(KEY);
  if (raw !== null) {
    let parsed;
    let parseError = false;
    try { parsed = JSON.parse(raw); } catch { parseError = true; }
    if (parseError) {
      try { localStorage.setItem(BACKUP_KEY, raw); } catch { /* storage unavailable */ }
      loadFailure = { raw, reasons: ['The saved project is not valid JSON.'] };
    } else if (isDrawable(parsed)) {
      machine = parsed;
      loadedErrors = validate(machine).errors.length;
    } else {
      try { localStorage.setItem(BACKUP_KEY, raw); } catch { /* storage unavailable */ }
      const errors = validate(parsed).errors;
      loadFailure = { raw, reasons: errors.length ? errors : ['The saved project is missing structure needed to draw the playfield.'] };
    }
  }
} catch { /* storage unavailable */ }
machine ??= await starter();
if (loadedErrors) { sumTab = 'checks'; $('app').classList.add('show-summary'); }
render();
if (loadedErrors) toast(`Loaded saved project with ${loadedErrors} error${loadedErrors === 1 ? '' : 's'}: see Checks`, 6000);
if (loadFailure) showLoadFailure(loadFailure);
