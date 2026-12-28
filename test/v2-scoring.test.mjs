import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateV2 } from '../js/domain/v2/validate.js';
import { migrateV1 } from '../js/domain/v2/migrate.js';
import { newBench, act } from '../js/domain/bench.js';
import { exportMpf } from '../js/mpf/export.js';
import { drawSvg } from '../js/draw-svg.js';
import {
  addCatalogPart, duplicateParts, moveParts, setPartPlacementField, setPartRuleScore,
  addPartRule, removePartRule, ruleForPart,
} from '../js/domain/v2/edit.js';
import { CATALOG_ITEMS, catalogProfile } from '../js/catalog.js';
import { footprintOffsetBounds, measureValue, shooterLane } from '../js/domain/v2/geometry.js';
import { scoringSwitchId } from '../js/domain/v2/model.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const readJson = (f) => JSON.parse(read(f));
const clone = (v) => JSON.parse(JSON.stringify(v));
const example = () => clone(readJson('docs/examples/slingshot-target-lane-v2.json'));
const tiny = () => migrateV1(readJson('projects/tiny-table.json'));
const play = (m, actions, s = newBench(m)) => actions.reduce((st, a, i) => act(m, st, { at: i * 10, ...a }), s);

function boundsOf(project, part) {
  const x = measureValue(part.placement.x);
  const y = measureValue(part.placement.y);
  const b = footprintOffsetBounds(project, part);
  if (x === null || y === null || !b) return null;
  return { minX: x + b.minX, maxX: x + b.maxX, minY: y + b.minY, maxY: y + b.maxY };
}
function overlaps(a, b) {
  return a.minX < b.maxX - 1e-9 && a.maxX > b.minX + 1e-9
    && a.minY < b.maxY - 1e-9 && a.maxY > b.minY + 1e-9;
}
function parseScoring(base) {
  const out = {};
  const section = base.split('variable_player:\n')[1]?.split('\n\n')[0] || '';
  let key = null;
  for (const line of section.split('\n')) {
    const k = line.match(/^ {2}s_(.+)_active:$/);
    if (k) key = k[1];
    const s = line.match(/^ {4}score: (\d+)$/);
    if (s && key) out[key] = Number(s[1]);
  }
  return out;
}
function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

test('rules validate for bumpers, slingshots, targets and rollovers, one per part', () => {
  for (const part of example().parts.filter((p) => ['bumper', 'slingshot', 'target', 'rollover'].includes(p.type))) {
    const m = example();
    const existing = m.rules.find((r) => r.when === part.id);
    assert.ok(existing, `${part.id} has a rule in the example`);
    assert.deepEqual(validateV2(m).errors, []);
  }
  const m = example();
  m.rules = m.rules.filter((r) => r.when !== 'target_left');
  assert.deepEqual(validateV2(m).errors, [], 'a scoring part may have no rule');
  m.rules.push({ id: 'extra', when: 'target_left', addScore: 50 });
  assert.deepEqual(validateV2(m).errors, []);
  m.rules.push({ id: 'extra_2', when: 'target_left', addScore: 50 });
  assert.ok(validateV2(m).errors.some((e) => /target_left already has a rule/.test(e)));
  const bad = example();
  bad.rules.push({ id: 'plunger_score', when: 'plunger', addScore: 10 });
  assert.ok(validateV2(bad).errors.some((e) => /not a bumper/.test(e)));
});

test('new slingshots, targets and rollovers get a default rule; points can be added, edited and removed', () => {
  for (const key of ['slingshot_left', 'standup_target', 'rollover_lane']) {
    const project = example();
    project.rules = project.rules.filter((r) => r.when !== {
      slingshot_left: 'slingshot_left', standup_target: 'target_left', rollover_lane: 'rollover_lane',
    }[key]);
    const item = CATALOG_ITEMS.find((i) => i.key === key);
    const res = addCatalogPart(project, item, catalogProfile(item.profile), { step: 0.125 });
    assert.equal(res.ok, true, res.error);
    const rule = ruleForPart(project, res.id);
    assert.ok(rule, `${key} has default rule`);
    assert.equal(rule.addScore, 100);
    assert.deepEqual(validateV2(project).errors, []);

    const removed = removePartRule(project, res.id);
    assert.equal(removed.ok, true, removed.error);
    assert.equal(ruleForPart(project, res.id), null);
    assert.deepEqual(validateV2(project).errors, []);

    const added = addPartRule(project, res.id);
    assert.equal(added.ok, true, added.error);
    assert.equal(ruleForPart(project, res.id).addScore, 100);
    const edited = setPartRuleScore(project, res.id, 250);
    assert.equal(edited.ok, true, edited.error);
    assert.equal(ruleForPart(project, res.id).addScore, 250);
    assert.equal(setPartRuleScore(project, res.id, 1.5).ok, false);

    const dup = duplicateParts(project, [res.id], { step: 0.125 });
    assert.equal(dup.ok, true, dup.error);
    const copyRule = ruleForPart(project, dup.ids[0]);
    assert.ok(copyRule);
    assert.equal(copyRule.addScore, 250);
  }
  const plateau = example();
  const noRule = removePartRule(plateau, 'target_left');
  assert.equal(noRule.ok, true, noRule.error);
  assert.equal(addPartRule(plateau, 'left').ok, false, 'non-scoring parts refuse rules');
});

test('shared scenario hits every scoring type step by step in the bench', () => {
  const m = example();
  const scenario = readJson('test/scenarios/all-parts.json');
  let state = newBench(m);
  scenario.forEach(({ expect, ...action }, i) => {
    state = act(m, state, { ...action, at: i });
    assert.equal(state.phase !== 'attract', expect.playing, `step ${i + 1}`);
    if (expect.playing) assert.deepEqual([state.ball, state.score], [expect.ball, expect.score], `step ${i + 1}`);
  });
  const texts = state.events.map((e) => e.text);
  assert.ok(texts.some((t) => /slingshot_left hit/.test(t)));
  assert.ok(texts.some((t) => /target_right hit/.test(t)));
  assert.ok(texts.some((t) => /rollover_lane hit/.test(t)));
});

test('hits before the plunge, after a drain and after game over never score', () => {
  const m = example();
  const beforeStart = play(m, [{ do: 'hit', part: 'bumper_1' }]);
  assert.equal(beforeStart.score, 0);
  const beforePlunge = play(m, [{ do: 'start' }, { do: 'hit', part: 'slingshot_left' }]);
  assert.equal(beforePlunge.score, 0);
  assert.match(beforePlunge.events.at(-1).text, /ignored: no ball in play/);
  const afterDrain = play(m, [
    { do: 'start' }, { do: 'plunge' }, { do: 'hit', part: 'bumper_1' },
    { do: 'drain' }, { do: 'hit', part: 'target_left' },
  ]);
  assert.equal(afterDrain.score, 100);
  assert.match(afterDrain.events.at(-1).text, /ignored: no ball in play/);
  const afterGameOver = play(m, [
    { do: 'start' }, { do: 'plunge' }, { do: 'drain' },
    { do: 'plunge' }, { do: 'drain' },
    { do: 'plunge' }, { do: 'drain' },
    { do: 'hit', part: 'rollover_lane' },
  ]);
  assert.equal(afterGameOver.score, 0);
  assert.equal(afterGameOver.phase, 'attract');
  assert.match(afterGameOver.events.at(-1).text, /ignored: no ball in play/);
});

test('MPF export scores every part on its real switch and flashes lights on hit', () => {
  const m = example();
  const rollover = m.parts.find((p) => p.id === 'rollover_lane');
  assert.equal(rollover.light, 2);
  const sling = m.parts.find((p) => p.id === 'slingshot_left');
  sling.light = 9;
  m.catalog.profiles.slingshot_standard.capabilities.light = true;
  assert.deepEqual(validateV2(m).errors, []);
  const files = exportMpf(m);
  const base = files['modes/base/config/base.yaml'];
  assert.match(base, /s_slingshot_left_switch_active:\n {4}score: 110/);
  assert.match(base, /s_slingshot_right_switch_active:\n {4}score: 120/);
  assert.match(base, /s_target_left_active:\n {4}score: 130/);
  assert.match(base, /s_target_right_active:\n {4}score: 140/);
  assert.match(base, /s_rollover_lane_active:\n {4}score: 150/);
  assert.match(base, /s_bumper_1_active:\n {4}score: 100/);
  assert.match(base, /show_player:/);
  assert.match(base, /s_slingshot_left_switch_active:\n {4}flash:/);
  assert.match(base, /s_rollover_lane_active:\n {4}flash:/);
  assert.match(base, /lights: l_slingshot_left/);
  assert.match(base, /lights: l_rollover_lane/);
});

test('random tables: bench and MPF scoring agree for every scoring part', () => {
  const random = rng(0x5C0AE);
  for (let seed = 0; seed < 25; seed += 1) {
    const m = example();
    const suffix = `_r${seed}`;
    for (const part of m.parts) {
      if (!['bumper', 'slingshot', 'target', 'rollover'].includes(part.type)) continue;
      const oldId = part.id;
      part.id = `${oldId}${suffix}`;
      for (const rule of m.rules) if (rule.when === oldId) rule.when = part.id;
    }
    m.rules = m.rules.filter(() => random() > 0.15);
    for (const rule of m.rules) rule.addScore = 1 + Math.floor(random() * 900);
    const scoringParts = m.parts.filter((p) => ['bumper', 'slingshot', 'target', 'rollover'].includes(p.type));
    const files = exportMpf(m);
    const mpfScores = parseScoring(files['modes/base/config/base.yaml']);
    let state = play(m, [{ do: 'start' }, { do: 'plunge' }]);
    let expected = 0;
    for (const part of scoringParts) {
      const rule = m.rules.find((r) => r.when === part.id);
      const sid = scoringSwitchId(part);
      assert.equal(mpfScores[sid] ?? 0, rule ? rule.addScore : 0, `${part.id} MPF score`);
      const before = state.score;
      state = act(m, state, { do: 'hit', part: part.id, at: seed });
      assert.equal(state.score - before, rule ? rule.addScore : 0, `${part.id} bench score`);
      expected += rule ? rule.addScore : 0;
    }
    assert.equal(state.score, expected);
  }
});

test('shooter lane is occupied for new parts and duplicates, warns across it, and follows the plunger', () => {
  const project = example();
  const lane = shooterLane(project);
  assert.ok(lane);
  assert.ok(Math.abs(lane.lineX - 18.375) < 1e-9);

  const crossing = example();
  const movedX = setPartPlacementField(crossing, 'target_right', 'x', 18.9);
  assert.equal(movedX.ok, true, movedX.error);
  const movedY = setPartPlacementField(crossing, 'target_right', 'y', 15);
  assert.equal(movedY.ok, true, movedY.error);
  const checked = validateV2(crossing);
  assert.deepEqual(checked.errors, []);
  assert.ok(checked.warnings.some((w) => /target_right: crosses the shooter lane/.test(w)));
  assert.doesNotThrow(() => exportMpf(crossing), 'a lane warning does not block export');

  const bumper = CATALOG_ITEMS.find((i) => i.key === 'bumper');
  const added = addCatalogPart(project, bumper, catalogProfile(bumper.profile), { step: 0.125 });
  assert.equal(added.ok, true, added.error);
  const addedPart = project.parts.find((p) => p.id === added.id);
  assert.equal(overlaps(boundsOf(project, addedPart), lane), false, 'new part avoids the lane');
  const duplicate = duplicateParts(project, ['bumper_1'], { step: 0.125 });
  assert.equal(duplicate.ok, true, duplicate.error);
  const copy = project.parts.find((p) => p.id === duplicate.ids[0]);
  assert.equal(overlaps(boundsOf(project, copy), lane), false, 'duplicate avoids the lane');

  const shifted = example();
  const before = shooterLane(shifted);
  const shift = moveParts(shifted, ['plunger'], -2, 0, { step: 0.0625, exact: true });
  assert.equal(shift.ok, true, shift.error);
  const after = shooterLane(shifted);
  assert.ok(Math.abs((after.lineX - before.lineX) + 2) < 1e-9, 'lane line follows the plunger');
  assert.ok(Math.abs((after.maxX - before.maxX) + 2) < 1e-9, 'lane channel follows the plunger');
});

function labelBoxes(svg, W, L, S = 18, pad = 5) {
  const groups = [...svg.matchAll(/<g class="part-labels">([\s\S]*?)<\/g>/g)].map((m) => m[1]);
  return groups.map((group) => {
    const texts = [...group.matchAll(/<text class="part-label" x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const t of texts) {
      const x = Number(t[1]) / S - pad;
      const y = L - (Number(t[2]) / S - pad);
      const font = Number(t[3]);
      const text = t[4].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
      const halfW = (text.length * font * 0.56 / S + 0.12) / 2;
      const halfH = (font / S) / 2;
      minX = Math.min(minX, x - halfW);
      maxX = Math.max(maxX, x + halfW);
      minY = Math.min(minY, y - halfH);
      maxY = Math.max(maxY, y + halfH);
    }
    return { minX, maxX, minY, maxY };
  }).filter((b) => Number.isFinite(b.minX));
}

test('labels stay inside the board, clear of the shooter lane line, and do not overlap', () => {
  const project = example();
  const svg = drawSvg(project, { dimensions: false });
  const W = 20.25;
  const L = 42;
  const lane = shooterLane(project);
  const boxes = labelBoxes(svg, W, L);
  assert.ok(boxes.length >= 9, `expected labels for placed parts, got ${boxes.length}`);
  for (const b of boxes) {
    assert.ok(b.minX >= -0.08 && b.maxX <= W + 0.08, `label x inside board: ${JSON.stringify(b)}`);
    assert.ok(b.minY >= -0.08 && b.maxY <= L + 0.08, `label y inside board: ${JSON.stringify(b)}`);
    const crossesLine = b.minX < lane.lineX - 1e-6 && b.maxX > lane.lineX + 1e-6
      && b.minY < lane.top && b.maxY > 0;
    assert.equal(crossesLine, false, `label crosses shooter lane line: ${JSON.stringify(b)}`);
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      assert.equal(overlaps(boxes[i], boxes[j]), false, `labels ${i} and ${j} overlap`);
    }
  }
});

test('v1 starter and upgraded starter exports stay byte for byte identical', () => {
  const v1 = readJson('projects/tiny-table.json');
  const a = exportMpf(v1);
  const b = exportMpf(tiny());
  assert.deepEqual(Object.keys(a), Object.keys(b));
  for (const file of Object.keys(a)) assert.equal(a[file], b[file], file);
});
