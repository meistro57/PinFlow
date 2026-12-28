import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validate } from '../js/domain/machine.js';
import { newBench, act } from '../js/domain/bench.js';
import { exportMpf } from '../js/mpf/export.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url));
const table = () => JSON.parse(read('projects/tiny-table.json'));
const play = (m, actions, s = newBench(m)) => actions.reduce((st, a, i) => act(m, st, { at: i * 10, ...a }), s);

test('FlowCore copy matches its manifest', () => {
  for (const line of read('vendor/flowcore/MANIFEST').toString().trim().split('\n')) {
    const [hash, file] = line.split(/\s+/);
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash, `${file}: change FlowCore and re-sync instead`);
  }
});

test('starter project is clean', () => assert.deepEqual(validate(table()), { errors: [], warnings: [] }));

test('bad projects are refused', () => {
  const cases = {
    'duplicate part id': [(m) => { m.parts[3].id = 'bumper_1'; }, /Duplicate part id/],
    'invalid part id': [(m) => { m.parts[2].id = 'Bumper 1'; }, /Bad part id/],
    'duplicate rule id': [(m) => { m.rules[1].id = m.rules[0].id; }, /Duplicate rule id/],
    'rule on a missing part': [(m) => { m.rules[0].when = 'nope'; }, /not a bumper/],
    'duplicate switch number': [(m) => { m.parts[3].switch = 10; }, /switch 10 already used/],
    'part off the playfield': [(m) => { m.parts[2].x = 30; }, /off the playfield/],
    'unknown starting switch': [(m) => { m.initialState.activeSwitches.push('nope'); }, /no switch "nope"/],
    'no rules list': [(m) => { delete m.rules; }, /needs parts, rules/],
    'newer format': [(m) => { m.version = 2; }, /Not a PinFlow v1/],
  };
  for (const [name, [change, expected]] of Object.entries(cases)) {
    const m = table();
    change(m);
    assert.ok(validate(m).errors.some((e) => expected.test(e)), name);
    assert.throws(() => exportMpf(m), name);
  }
});

test('a gap that can trap the ball is flagged', () => {
  const m = table();
  Object.assign(m.parts[4], { x: 8, y: 27 });
  assert.match(validate(m).warnings[0], /5\/8": ball may stick/);
});

test('bench plays the shared scenario', () => {
  const m = table();
  let s = newBench(m);
  JSON.parse(read('test/scenarios/tiny-table.json')).forEach(({ expect, ...a }, i) => {
    s = act(m, s, { ...a, at: i });
    assert.equal(s.phase !== 'attract', expect.playing, `step ${i + 1}`);
    if (expect.playing) assert.deepEqual([s.ball, s.score], [expect.ball, expect.score], `step ${i + 1}`);
  });
});

test('bench ignores hits with no ball in play, and reset clears it', () => {
  const m = table();
  const hit = { do: 'hit', part: 'bumper_1' };
  assert.equal(play(m, [hit]).score, 0);
  assert.equal(play(m, [{ do: 'start' }, hit]).score, 0);
  const s = play(m, [{ do: 'start' }, { do: 'plunge' }, hit]);
  assert.equal(s.score, 100);
  assert.deepEqual(s.events.map((e) => e.at), [0, 0, 10, 20]);
  assert.deepEqual(play(m, [{ do: 'start' }, { do: 'plunge' }, hit]), s, 'same actions, same history');
  assert.equal(newBench(m).score, 0);
});

test('save and reopen gives the same project and the same export', () => {
  const again = JSON.parse(JSON.stringify(table(), null, 2));
  assert.deepEqual(again, table());
  assert.deepEqual(exportMpf(again), exportMpf(table()));
});

test('export carries the rules and starting state, and stays on virtual hardware', () => {
  const files = exportMpf(table());
  assert.deepEqual(Object.keys(files), ['config/config.yaml', 'modes/base/config/base.yaml']);
  assert.match(files['config/config.yaml'], /hardware:\n {2}platform: smart_virtual\n/);
  assert.match(files['config/config.yaml'], /virtual_platform_start_active_switches:\n {2}- s_trough_1\n/);
  assert.match(files['modes/base/config/base.yaml'], /s_bumper_1_active:\n {4}score: 100\n/);
});
