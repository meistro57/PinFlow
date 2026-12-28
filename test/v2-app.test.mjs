import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate as validateV1 } from '../js/domain/machine.js';
import { validateProject, isV2, switchListProject } from '../js/domain/project.js';
import { validateV2 } from '../js/domain/v2/validate.js';
import { migrateV1 } from '../js/domain/v2/migrate.js';
import { newBench, act } from '../js/domain/bench.js';
import { exportMpf } from '../js/mpf/export.js';
import { drawSvg } from '../js/draw-svg.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const readJson = (f) => JSON.parse(read(f));
const clone = (v) => JSON.parse(JSON.stringify(v));
const table = () => readJson('projects/tiny-table.json');
const play = (m, actions, s = newBench(m)) => actions.reduce((st, a, i) => act(m, st, { at: i * 10, ...a }), s);

test('project validation and switch lists choose by format version', () => {
  const v1 = table();
  const v2 = migrateV1(v1);
  assert.equal(isV2(v1), false);
  assert.equal(isV2(v2), true);
  assert.deepEqual(validateProject(v1), validateV1(v1));
  assert.deepEqual(validateProject(v2), validateV2(v2));
  assert.deepEqual(validateProject({ format: 'pinflow-machine', version: 3 }), validateV1({ format: 'pinflow-machine', version: 3 }));
  assert.deepEqual(switchListProject(v1).map((s) => s.id), switchListProject(v2).map((s) => s.id));
});

test('v2 derived switch ids cover slingshots, targets and rollovers', () => {
  const v2 = readJson('docs/examples/slingshot-target-lane-v2.json');
  const list = switchListProject(v2);
  const ids = list.map((s) => s.id);
  for (const id of ['slingshot_left_switch', 'slingshot_right_switch', 'target_left', 'target_right', 'rollover_lane', 'left_flipper', 'plunger_lane', 'trough_1', 'trough_2', 'trough_3']) {
    assert.ok(ids.includes(id), `${id} missing from ${JSON.stringify(ids)}`);
  }
  for (const id of ['target_left', 'target_right', 'rollover_lane']) {
    assert.equal(list.find((s) => s.id === id).tags, 'playfield_active');
  }
});

test('starter table exports byte-for-byte identical MPF files as v1 and after upgrading', () => {
  const v1 = table();
  const v2 = migrateV1(v1);
  const a = exportMpf(v1);
  const b = exportMpf(v2);
  assert.deepEqual(Object.keys(b), Object.keys(a));
  for (const file of Object.keys(a)) assert.equal(b[file], a[file], file);
});

test('shared scenario passes in the bench on the upgraded v2 table', () => {
  const m = migrateV1(table());
  assert.deepEqual(validateV2(m).errors, []);
  const scenario = readJson('test/scenarios/tiny-table.json');
  let state = newBench(m);
  scenario.forEach(({ expect, ...action }, i) => {
    state = act(m, state, { ...action, at: i });
    assert.equal(state.phase !== 'attract', expect.playing, `step ${i + 1}`);
    if (expect.playing) assert.deepEqual([state.ball, state.score], [expect.ball, expect.score], `step ${i + 1}`);
  });
});

test('upgrade, save, reopen and undo lose nothing', () => {
  const v1 = table();
  const original = JSON.stringify(v1);
  const upgraded = migrateV1(v1);
  assert.equal(JSON.stringify(v1), original, 'migration must not mutate v1 input');
  assert.equal(upgraded.version, 2);
  assert.deepEqual(upgraded.parts.map((p) => p.id), v1.parts.map((p) => p.id));
  assert.deepEqual(upgraded.rules, v1.rules);
  assert.deepEqual(upgraded.initialState, v1.initialState);
  assert.deepEqual(upgraded.game, v1.game);
  const reopened = JSON.parse(JSON.stringify(upgraded, null, 2));
  assert.deepEqual(reopened, upgraded);
  assert.deepEqual(validateV2(reopened), { errors: [], warnings: [] });
  const undo = JSON.parse(original);
  assert.deepEqual(undo, v1);
  assert.equal(undo.version, 1);
});

test('v2 example exports slingshots, targets and rollovers through the app table', () => {
  const files = exportMpf(readJson('docs/examples/slingshot-target-lane-v2.json'));
  const config = files['config/config.yaml'];
  assert.match(config, /hardware:\n {2}platform: smart_virtual\n/);
  assert.match(config, /s_slingshot_left_switch:\n {4}number: 11/);
  assert.match(config, /c_slingshot_left:\n {4}number: 11\n {4}default_pulse_ms: 20/);
  assert.match(config, /a_slingshot_left:\n {4}coil: c_slingshot_left\n {4}switch: s_slingshot_left_switch/);
  assert.match(config, /s_target_left:\n {4}number: 13\n {4}tags: playfield_active/);
  assert.match(config, /s_rollover_lane:\n {4}number: 15\n {4}tags: playfield_active/);
  assert.match(config, /l_rollover_lane:\n {4}number: 2\n {4}subtype: matrix/);
});

test('v2 drawing draws every placed part, labels unknown geometry unverified, and lists unplaced parts without drawing them', () => {
  const m = migrateV1(table());
  let svg = drawSvg(m);
  const placed = m.parts.filter((p) => p.placement).map((p) => p.id);
  const unplaced = m.parts.filter((p) => !p.placement).map((p) => p.id);
  for (const id of placed) assert.ok(svg.includes(`data-id="${id}"`), `${id} must be drawn`);
  for (const id of unplaced) assert.ok(!svg.includes(`data-id="${id}"`), `${id} must not be drawn at 0,0`);
  assert.match(svg, /7 parts unverified/);
  assert.doesNotMatch(svg, />unverified</);
  assert.match(svg, /stroke-dasharray="7 4"/);
  assert.match(svg, /fill="#fff1c9"/);
  assert.match(svg, /S10 C10/);
  assert.doesNotMatch(svg, /data-id="start"/);

  const unknown = clone(m);
  unknown.catalog.profiles.legacy_bumper_v1.footprint = null;
  svg = drawSvg(unknown);
  assert.ok(svg.includes('data-id="bumper_1"'), 'part with unknown geometry must still draw');
  assert.match(svg, /7 parts unverified/);
});

test('unsupported v2 parts block export and are named', () => {
  const m = clone(readJson('docs/examples/slingshot-target-lane-v2.json'));
  m.catalog.profiles.standup_target_standard.type = 'lamp';
  for (const id of ['target_left', 'target_right']) m.parts.find((p) => p.id === id).type = 'lamp';
  m.rules = m.rules.filter((r) => r.when !== 'target_left' && r.when !== 'target_right');
  assert.deepEqual(validateV2(m).errors, []);
  assert.throws(() => exportMpf(m), (err) => {
    assert.match(err.message, /MPF export blocked: target_left \(lamp, profile standup_target_standard\)/);
    assert.match(err.message, /MPF export blocked: target_right \(lamp, profile standup_target_standard\)/);
    assert.match(err.message, /MPF export for type "lamp" is not enabled in this build/);
    return true;
  });

  const unknown = clone(readJson('docs/examples/slingshot-target-lane-v2.json'));
  unknown.catalog.profiles.rollover_lane_standard.type = 'saucer';
  unknown.parts.find((p) => p.id === 'rollover_lane').type = 'saucer';
  unknown.rules = unknown.rules.filter((r) => r.when !== 'rollover_lane');
  assert.throws(() => exportMpf(unknown), /MPF export blocked: rollover_lane \(saucer, profile rollover_lane_standard\): MPF export for type "saucer" is not enabled in this build/);
});

test('v2 drawing keeps colors, labels, shooter lane and drain label, without per-part unverified text', () => {
  const project = readJson('docs/examples/slingshot-target-lane-v2.json');
  const verified = clone(project);
  const diameter = verified.catalog.profiles.bumper_standard_3in.footprint.diameter;
  diameter.source = 'design';
  delete diameter.reference;
  assert.match(drawSvg(verified), /fill="#f5b72e"/, 'verified bumper color');
  const svg = drawSvg(project);
  assert.match(svg, /fill="#fff1c9"/, 'unverified bumper uses light fill');
  assert.match(svg, /S10 C10/, 'bumper switch and coil numbers');
  assert.match(svg, /Drain to trough/, 'drain label');
  assert.match(svg, /stroke-width="2" stroke-linecap="round" class="part-shape"|stroke="#2b2418" stroke-width="2"/, 'shooter lane line present');
  assert.match(svg, /8 parts unverified/);
  assert.doesNotMatch(svg, />unverified</);
});

test('left and right flipper labels sit on the same side of their parts', () => {
  const m = migrateV1(table());
  const svg = drawSvg(m);
  const left = svg.match(/<text class="part-label" x="[\d.]+" y="([\d.]+)"[^>]*>5 7\/8/, 'left flipper label');
  const right = svg.match(/<text class="part-label" x="[\d.]+" y="([\d.]+)"[^>]*>1&#39;-0 5\/8/, 'right flipper label');
  assert.ok(left && right, 'both flipper labels are drawn');
  assert.equal(left[1], right[1], 'labels share the same vertical side');
  assert.ok(Number(left[1]) < 693, 'labels sit above the flipper bodies');
});

test('the unverified legend stays clear of the drawing title for any name length', () => {
  const m = migrateV1(table());
  m.name = 'Very Long Machine Name '.repeat(8).trim();
  const svg = drawSvg(m);
  const title = svg.match(/<text class="drawing-title"[^>]*y="([\d.]+)"/);
  const legend = svg.match(/<text class="unverified-legend"[^>]*y="([\d.]+)"/);
  assert.ok(title && legend);
  assert.ok(Math.abs(Number(title[1]) - Number(legend[1])) >= 20, 'legend and title baselines are separated');
});
