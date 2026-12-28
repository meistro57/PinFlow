import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateV2 } from '../js/domain/v2/validate.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const clone = (value) => JSON.parse(JSON.stringify(value));
const base = () => clone(readJson('docs/examples/slingshot-target-lane-v2.json'));
const tiny = () => clone(readJson('docs/examples/tiny-table-v2.json'));
const M = (value, source = 'design', reference = 'example reference') => ({ value, source, ...(source === 'datasheet' || source === 'measured' ? { reference } : {}) });

function bad(name, change, pattern) {
  test(name, () => {
    const project = base();
    change(project);
    const result = validateV2(project);
    assert.ok(Array.isArray(result.errors) && result.errors.length > 0, `expected errors, got ${JSON.stringify(result)}`);
    assert.ok(result.errors.some((e) => pattern.test(e)), `errors ${JSON.stringify(result.errors)} did not match ${pattern}`);
  });
}

test('both example files validate with no errors', () => {
  for (const path of ['docs/examples/tiny-table-v2.json', 'docs/examples/slingshot-target-lane-v2.json']) {
    const project = readJson(path);
    const result = validateV2(project);
    assert.deepEqual(result.errors, [], `${path}: ${JSON.stringify(result.errors)}`);
  }
});

test('validateV2 never throws on arbitrary JSON values', () => {
  const values = [null, undefined, 1, 'machine', true, [], [1], {}, { format: 'pinflow-machine', version: 2 },
    { format: 'pinflow-machine', version: 2, board: null, parts: [null, 3, {}], rules: [null], catalog: { profiles: { x: null } }, initialState: null }];
  for (const value of values) {
    const result = validateV2(value);
    assert.ok(Array.isArray(result.errors));
    assert.ok(Array.isArray(result.warnings));
  }
});

bad('board width over 120 inches', (p) => { p.board.outline.width.value = 120.1; }, /at most 120 inches/);
bad('board length over 120 inches', (p) => { p.board.outline.length.value = 120.1; }, /at most 120 inches/);
bad('board width not positive', (p) => { p.board.outline.width.value = 0; }, /more than zero/);
bad('board polygon clockwise', (p) => {
  p.board.outline = {
    kind: 'polygon',
    points: [
      { x: M(0), y: M(0) }, { x: M(0), y: M(10) }, { x: M(10), y: M(10) }, { x: M(10), y: M(0) },
    ],
  };
}, /counter-clockwise/);
bad('board polygon self-intersecting', (p) => {
  p.board.outline = {
    kind: 'polygon',
    points: [
      { x: M(0), y: M(0) }, { x: M(10), y: M(10) }, { x: M(0), y: M(10) }, { x: M(10), y: M(0) },
    ],
  };
}, /self-intersecting/);
bad('board polygon bounding box does not start at 0,0', (p) => {
  p.board.outline = {
    kind: 'polygon',
    points: [
      { x: M(1), y: M(1) }, { x: M(11), y: M(1) }, { x: M(11), y: M(11) }, { x: M(1), y: M(11) },
    ],
  };
}, /bounding box must start at \(0, 0\)/);
bad('profile polygon clockwise', (p) => { p.catalog.profiles.slingshot_standard.footprint.points.reverse(); }, /counter-clockwise/);
bad('profile polygon self-intersecting', (p) => {
  p.catalog.profiles.slingshot_standard.footprint.points = [
    { x: M(0), y: M(0) }, { x: M(2), y: M(2) }, { x: M(0), y: M(2) }, { x: M(2), y: M(0) },
  ];
}, /self-intersecting/);
bad('datasheet without reference', (p) => {
  p.parts.find((x) => x.id === 'bumper_1').placement.x = { value: 1, source: 'datasheet' };
}, /datasheet requires a reference/);
bad('measured without reference', (p) => { p.board.outline.width = { value: 20, source: 'measured' }; }, /measured requires a reference/);
bad('through hole with a depth', (p) => {
  const hole = p.catalog.profiles.slingshot_standard.mounting.holes[0];
  hole.depth = M(0.25, 'design');
}, /through holes must not have a depth/);
bad('bare number in a geometry field', (p) => { p.parts[0].placement.x = 5; }, /must be a Measure object/);
bad('unknown measure source', (p) => { p.board.thickness = { value: 0.5, source: 'guess' }; }, /must be one of/);
bad('fractional pulseMs', (p) => { p.parts.find((x) => x.id === 'left').pulseMs = 20.5; }, /pulseMs must be a whole number between 1 and 1000 ms/);
bad('zero pulseMs', (p) => { p.parts.find((x) => x.id === 'left').pulseMs = 0; }, /pulseMs must be a whole number between 1 and 1000 ms/);
bad('too-large pulseMs', (p) => { p.parts.find((x) => x.id === 'left').pulseMs = 1001; }, /pulseMs must be a whole number between 1 and 1000 ms/);
bad('duplicate part id', (p) => { p.parts.find((x) => x.id === 'slingshot_right').id = 'slingshot_left'; }, /Duplicate part id/);
bad('duplicate rule id', (p) => {
  p.rules.push({ id: 'bumper_1_score', when: 'bumper_1', addScore: 10 });
}, /Duplicate rule id/);
bad('duplicate switch channel', (p) => { p.parts.find((x) => x.id === 'slingshot_left').switch = 10; }, /switch 10 already used/);
bad('duplicate coil channel', (p) => { p.parts.find((x) => x.id === 'slingshot_left').coil = 10; }, /coil 10 already used/);
bad('duplicate light channel', (p) => { p.parts.find((x) => x.id === 'rollover_lane').light = 1; }, /light 1 already used/);
bad('negative switch channel', (p) => { p.parts.find((x) => x.id === 'bumper_1').switch = -1; }, /bad switch number -1/);
bad('missing trough', (p) => { p.parts = p.parts.filter((x) => x.type !== 'trough'); }, /Need exactly one trough/);
bad('missing plunger', (p) => { p.parts = p.parts.filter((x) => x.type !== 'plunger'); }, /Need exactly one plunger/);
bad('missing start button', (p) => { p.parts.find((x) => x.id === 'start').tag = 'fire'; }, /Need a start button/);
bad('trough smaller than installed balls', (p) => { p.game.ballsInstalled = 4; }, /Trough holds 3 balls, machine has 4/);
bad('empty trough initial state', (p) => { p.initialState.activeSwitches = []; }, /starts with no balls/);
bad('more trough balls than installed', (p) => {
  p.game.ballsInstalled = 2;
  p.initialState.activeSwitches = ['trough_1', 'trough_2', 'trough_3'];
}, /starts with 3 balls, machine has 2 installed/);
bad('unknown initial-state switch', (p) => { p.initialState.activeSwitches.push('nope'); }, /no switch "nope"/);
bad('duplicate initial-state switch', (p) => { p.initialState.activeSwitches.push('trough_1'); }, /duplicate switch "trough_1"/);
bad('missing placement for board part', (p) => { delete p.parts.find((x) => x.id === 'bumper_1').placement; }, /placement is required/);
bad('unknown profile reference', (p) => { p.parts.find((x) => x.id === 'bumper_1').profile = 'missing_profile'; }, /unknown profile/);
bad('part type mismatches profile type', (p) => { p.parts.find((x) => x.id === 'bumper_1').type = 'target'; }, /does not match profile/);
bad('profile mpf block is not allowed', (p) => {
  p.catalog.profiles.bumper_standard_3in.mpf = { export: 'supported' };
}, /mpf export flags are not allowed/);
bad('rule on a non-bumper', (p) => { p.rules[0].when = 'plunger'; }, /not a bumper/);
bad('duplicate rule for one bumper', (p) => {
  p.rules.push({ id: 'extra_score', when: 'bumper_1', addScore: 10 });
}, /already has a rule/);
bad('invalid game ball count', (p) => { p.game.ballsPerGame = 0; }, /game.ballsPerGame/);
bad('off-playfield placement', (p) => { p.parts.find((x) => x.id === 'bumper_1').placement.x.value = 30; }, /off the playfield/);
bad('missing pulseMs', (m) => { delete m.parts.find((x) => x.id === 'bumper_1').pulseMs; }, /missing pulseMs/);
