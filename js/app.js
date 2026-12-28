import { inch, parseLen, esc, clamp, deepClone } from './util.js';
import { toast, download, pickFile, confirmBox } from './ui/dialogs.js';
import { validate } from './domain/machine.js';
import { newBench, act } from './domain/bench.js';
import { exportMpf } from './mpf/export.js';
import { drawSvg, SCALE, PAD } from './draw-svg.js';
import { zip } from './zip.js';

const KEY = 'pinflow.machine';
const $ = (id) => document.getElementById(id);
const sheet = $('sheet'), panel = $('panel');
let machine, selected = null, undo = [], redo = [];
let testing = false, bench = null, benchStart = 0;

const LENGTHS = { x: 'From left', y: 'From bottom', diameter: 'Diameter', batLength: 'Bat length', laneWidth: 'Lane width', drainWidth: 'Drain width' };
const NUMBERS = { restAngle: 'Rest angle (degrees)', switch: 'Switch no.', coil: 'Coil no.', mainCoil: 'Main coil no.', holdCoil: 'Hold coil no.', light: 'Light no.', pulseMs: 'Coil pulse (ms)' };

const slug = () => machine.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'machine';
const part = () => machine.parts.find((p) => p.id === selected);
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(machine)); } catch { /* private mode: work stays in this tab */ } };
const label = (p) => p.id.replace(/_/g, ' ') + (p.type === 'flipper' ? ' flipper' : p.type === 'button' ? ' button' : '');

function snapshot(before = deepClone(machine)) { undo.push(before); if (undo.length > 100) undo.shift(); redo = []; }
function step(from, to) {
  if (testing || !from.length) return;
  to.push(deepClone(machine)); machine = from.pop();
  if (!part()) selected = null;
  render();
}

function drawSheet() { sheet.innerHTML = drawSvg(machine, { selected }); }
function drawChecks() {
  const { errors, warnings } = validate(machine);
  $('export').disabled = errors.length > 0;
  $('checks').innerHTML = [...errors.map((e) => `<li class="fail">${esc(e)}</li>`), ...warnings.map((w) => `<li class="warn">${esc(w)}</li>`)].join('')
    || '<li class="ok">No problems found</li>';
}
function drawPanel() {
  $('parts').innerHTML = machine.parts.map((p) => `<button data-pick="${esc(p.id)}" aria-pressed="${p.id === selected}">${esc(label(p))}</button>`).join('');
  const p = part();
  if (!p) { panel.innerHTML = '<p class="hint">Pick a part to edit it, or drag it on the playfield.</p>'; return; }
  const row = (k, name, v) => `<label>${name}<input data-key="${k}" value="${esc(v)}" autocomplete="off"></label>`;
  panel.innerHTML = `<h2>${esc(label(p))}</h2><div class="fields">`
    + Object.entries(LENGTHS).filter(([k]) => p[k] !== undefined).map(([k, n]) => row(k, n, inch(p[k]))).join('')
    + Object.entries(NUMBERS).filter(([k]) => p[k] !== undefined).map(([k, n]) => row(k, n, p[k])).join('')
    + machine.rules.filter((r) => r.when === p.id).map((r) => row('addScore', 'Points', r.addScore)).join('') + '</div>'
    + (p.type === 'bumper' ? '<button class="btn" id="remove">Remove bumper</button>' : '');
}
function render() {
  $('name').value = machine.name;
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
  drawSheet(); drawPanel(); drawChecks(); store();
  if (testing) resetBench();
}

// Virtual bench: simulated switches only, nothing physical
function resetBench() { benchStart = performance.now(); bench = newBench(machine); drawBench(); }
function benchDo(action) { bench = act(machine, bench, { ...action, at: Math.round(performance.now() - benchStart) }); drawBench(); }
function drawBench() {
  $('score').textContent = bench.score.toLocaleString('en-US');
  $('ball').textContent = bench.phase === 'attract' ? (bench.ball ? 'Game over' : 'Press Start') : `Ball ${bench.ball} of ${machine.game.ballsPerGame}`;
  $('bStart').disabled = bench.phase !== 'attract'; $('bPlunge').disabled = bench.phase !== 'lane'; $('bDrain').disabled = bench.phase !== 'play';
  $('hits').innerHTML = machine.parts.filter((p) => p.type === 'bumper').map((p) => `<button data-hit="${esc(p.id)}" ${bench.phase === 'play' ? '' : 'disabled'}>${esc(label(p))}</button>`).join('');
  $('events').innerHTML = bench.events.slice(-200).reverse().map((e) => `<li><time>${(e.at / 1000).toFixed(2)}s</time> ${esc(e.text)}</li>`).join('');
}
function setMode(on) {
  if (on && validate(machine).errors.length) { toast('Fix the errors under Checks first'); return; }
  testing = on; selected = null; document.body.classList.toggle('testing', on);
  $('mDesign').setAttribute('aria-pressed', !on); $('mTest').setAttribute('aria-pressed', on);
  render();
}
$('mDesign').onclick = () => setMode(false);
$('mTest').onclick = () => setMode(true);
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
  if (k === 'addScore') machine.rules.find((r) => r.when === p.id).addScore = v; else p[k] = v;
  render();
});
panel.addEventListener('click', (e) => {
  if (e.target.id !== 'remove') return;
  snapshot(); machine.parts = machine.parts.filter((p) => p.id !== selected); machine.rules = machine.rules.filter((r) => r.when !== selected); selected = null; render();
});
$('parts').addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) { selected = b.dataset.pick; render(); } });

// Drag to 1/8" steps
let drag = null;
const point = (e) => {
  const svg = sheet.firstElementChild, q = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return { x: q.x / SCALE - PAD, y: machine.playfield.length + PAD - q.y / SCALE };
};
sheet.addEventListener('pointerdown', (e) => {
  const g = e.target.closest('[data-id]');
  if (testing) { if (machine.parts.some((p) => p.id === g?.dataset.id && p.type === 'bumper')) benchDo({ do: 'hit', part: g.dataset.id }); return; }
  selected = g ? g.dataset.id : null;
  const p = part();
  if (p) { const at = point(e); drag = { dx: p.x - at.x, dy: p.y - at.y, before: deepClone(machine), moved: false }; sheet.setPointerCapture(e.pointerId); }
  render();
});
sheet.addEventListener('pointermove', (e) => {
  const p = drag && part();
  if (!p) return;
  const at = point(e), r = (p.diameter ?? 0) / 2, snap = (v) => Math.round(v * 8) / 8;
  const x = clamp(snap(at.x + drag.dx), r, machine.playfield.width - r), y = clamp(snap(at.y + drag.dy), r, machine.playfield.length - r);
  if (x === p.x && y === p.y) return;
  p.x = x; p.y = y; drag.moved = true;
  drawSheet(); drawChecks();
});
const drop = () => { if (!drag) return; const d = drag; drag = null; if (d.moved) snapshot(d.before); render(); };
sheet.addEventListener('pointerup', drop);
sheet.addEventListener('pointercancel', drop);

$('add').onclick = () => {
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
};
$('name').addEventListener('change', (e) => { snapshot(); machine.name = e.target.value.trim() || 'Untitled'; render(); });
$('undo').onclick = () => step(undo, redo);
$('redo').onclick = () => step(redo, undo);
$('save').onclick = () => download(`${slug()}.json`, JSON.stringify(machine, null, 2), 'application/json');
$('open').onclick = async () => {
  const f = await pickFile('.json');
  if (!f) return;
  try {
    const m = JSON.parse(f.text), { errors } = validate(m);
    if (errors.length) throw new Error(errors[0]);
    m.name = String(m.name ?? 'Untitled');
    snapshot(); machine = m; selected = null; render();
  } catch (err) { toast(`Could not open that file: ${err.message}`, 5000); }
};
$('reset').onclick = async () => {
  if (!await confirmBox('Go back to the starter table? You can undo this.', { ok: 'Start over' })) return;
  snapshot(); machine = await starter(); selected = null; render();
};
$('export').onclick = () => {
  const files = { ...exportMpf(machine), 'playfield.svg': drawSvg(machine) };
  const out = Object.fromEntries(Object.entries(files).map(([k, v]) => [`${slug()}/${k}`, v]));
  download(`${slug()}-mpf.zip`, new Blob([zip(out)], { type: 'application/zip' }));
};
addEventListener('keydown', (e) => {
  if (e.target.matches('input') || !(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (k === 'z' || k === 'y') { e.preventDefault(); k === 'y' || e.shiftKey ? step(redo, undo) : step(undo, redo); }
});

const starter = async () => (await fetch(new URL('../projects/tiny-table.json', import.meta.url))).json();
try { const m = JSON.parse(localStorage.getItem(KEY)); if (m && !validate(m).errors.length) machine = m; } catch { /* start fresh */ }
machine ??= await starter();
render();
