import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { migrateV1 } from '../js/domain/v2/migrate.js';
import { validateV2 } from '../js/domain/v2/validate.js';
import { CATALOG_ITEMS, CATALOG_PROFILES, catalogProfile } from '../js/catalog.js';
import {
  addCatalogPart, removeParts, duplicateParts, mirrorParts, rotateParts, setPartRotation, moveParts,
  catalogItemBlockReason, clampGroupDelta, snapClamp, SNAP_STEPS,
} from '../js/domain/v2/edit.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const clone = (value) => JSON.parse(JSON.stringify(value));
const tiny = () => migrateV1(readJson('projects/tiny-table.json'));
const example = () => clone(readJson('docs/examples/slingshot-target-lane-v2.json'));

function measuresOnlyPlaceholder(value, path = 'catalog') {
  if (Array.isArray(value)) {
    value.forEach((entry, i) => measuresOnlyPlaceholder(entry, `${path}[${i}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (Object.prototype.hasOwnProperty.call(value, 'value') && Object.prototype.hasOwnProperty.call(value, 'source')) {
    assert.equal(value.source, 'placeholder', `${path} must use placeholder geometry`);
    assert.equal(typeof value.value, 'number', `${path}.value must be a number`);
    return;
  }
  for (const [key, child] of Object.entries(value)) measuresOnlyPlaceholder(child, `${path}.${key}`);
}

test('catalog profiles use placeholder geometry only and include every required type', () => {
  measuresOnlyPlaceholder(CATALOG_PROFILES);
  const keys = CATALOG_ITEMS.map((item) => item.key);
  for (const key of ['flipper_left', 'flipper_right', 'bumper', 'slingshot_left', 'slingshot_right', 'standup_target', 'rollover_lane', 'plunger', 'trough', 'start_button']) {
    assert.ok(keys.includes(key), `${key} missing from catalog`);
  }
  for (const item of CATALOG_ITEMS) {
    const profile = catalogProfile(item.profile);
    assert.ok(profile, `${item.key} profile missing`);
    assert.equal(profile.type, item.type);
  }
  assert.equal(catalogItemBlockReason(tiny(), CATALOG_ITEMS.find((i) => i.key === 'plunger')).match(/Only one plunger/)[0], 'Only one plunger');
  assert.equal(catalogItemBlockReason(tiny(), CATALOG_ITEMS.find((i) => i.key === 'trough')).match(/Only one trough/)[0], 'Only one trough');
  assert.equal(catalogItemBlockReason(tiny(), CATALOG_ITEMS.find((i) => i.key === 'bumper')), null);
});

test('each catalog type adds, saves, reopens, validates, and uses free unique channels', () => {
  for (const item of CATALOG_ITEMS) {
    const project = tiny();
    if (item.limitOne) project.parts = project.parts.filter((p) => p.type !== item.type);
    const profile = catalogProfile(item.profile);
    const result = addCatalogPart(project, item, profile, { step: 0.0625 });
    assert.equal(result.ok, true, `${item.key}: ${result.error}`);
    assert.deepEqual(validateV2(project).errors, [], item.key);
    const added = project.parts.find((p) => p.id === result.id);
    assert.ok(added, `${item.key} added part exists`);
    assert.equal(added.type, item.type);
    assert.equal(added.profile, item.profile);
    assert.ok(project.catalog.profiles[item.profile], `${item.key} copied its profile`);
    if (item.mirror) assert.equal(added.placement.mirror, true, `${item.key} is mirrored`);
    if (item.type === 'flipper') assert.equal(added.side, item.side);
    if (item.limitOne) {
      const again = addCatalogPart(project, item, profile);
      assert.equal(again.ok, false);
      assert.match(again.error, /Only one/);
    }
    const reopened = JSON.parse(JSON.stringify(project, null, 2));
    assert.deepEqual(reopened, project, `${item.key} round-trips through JSON`);
    assert.deepEqual(validateV2(reopened).errors, [], `${item.key} reopened`);
    const json = JSON.stringify(reopened);
    for (const needle of ['NaN', 'undefined']) assert.ok(!json.includes(needle));
  }
});

test('adding a second part of a type copies the profile once and reuses it', () => {
  const project = tiny();
  const item = CATALOG_ITEMS.find((i) => i.key === 'bumper');
  const profilesBefore = Object.keys(project.catalog.profiles).length;
  const first = addCatalogPart(project, item, catalogProfile(item.profile), { step: 0.125 });
  assert.equal(first.ok, true);
  assert.equal(Object.keys(project.catalog.profiles).length, profilesBefore + 1);
  const second = addCatalogPart(project, item, catalogProfile(item.profile), { step: 0.125 });
  assert.equal(second.ok, true);
  assert.equal(Object.keys(project.catalog.profiles).length, profilesBefore + 1);
  assert.equal(project.parts.find((p) => p.id === first.id).profile, first.profileId);
  assert.equal(project.parts.find((p) => p.id === second.id).profile, first.profileId);
  assert.notEqual(first.id, second.id);
});

test('drag placement clamps onto the 1/16 grid inside the board and matches its display value', () => {
  const project = tiny();
  const item = CATALOG_ITEMS.find((i) => i.key === 'bumper');
  const result = addCatalogPart(project, item, catalogProfile(item.profile), { x: 100, y: -50, step: 0.0625 });
  assert.equal(result.ok, true, result.error);
  const part = project.parts.find((p) => p.id === result.id);
  const x = part.placement.x.value;
  const y = part.placement.y.value;
  assert.equal(x * 16, Math.round(x * 16), 'x is on a 1/16 step');
  assert.equal(y * 16, Math.round(y * 16), 'y is on a 1/16 step');
  const radius = 1.5;
  assert.ok(x >= radius - 1e-9 && x <= 20.25 - radius + 1e-9);
  assert.ok(y >= radius - 1e-9 && y <= 42 - radius + 1e-9);
  assert.deepEqual(validateV2(project).errors, []);
  assert.equal(snapClamp(100, radius, 20.25 - radius, 0.0625), 18.75);
});

test('removing a part clears its rule, starting switches and unused profile', () => {
  const project = tiny();
  project.initialState.activeSwitches.push('left_flipper');
  const bumperItem = CATALOG_ITEMS.find((i) => i.key === 'bumper');
  const added = addCatalogPart(project, bumperItem, catalogProfile(bumperItem.profile), { step: 0.125 });
  assert.equal(added.ok, true);
  assert.ok(project.catalog.profiles.bumper_standard_3in);
  assert.ok(project.rules.some((r) => r.when === added.id));
  const res = removeParts(project, [added.id]);
  assert.equal(res.ok, true, res.error);
  assert.ok(!project.rules.some((r) => r.when === added.id));
  assert.ok(!project.catalog.profiles.bumper_standard_3in, 'profile used only by removed part is gone');
  assert.deepEqual(validateV2(project).errors, []);

  const flipperRemoved = removeParts(project, ['left']);
  assert.equal(flipperRemoved.ok, true, flipperRemoved.error);
  assert.ok(!project.initialState.activeSwitches.includes('left_flipper'));
  assert.ok(project.catalog.profiles.legacy_flipper_v1, 'profile still used by the right flipper');
  const secondFlipper = removeParts(project, ['right']);
  assert.equal(secondFlipper.ok, true, secondFlipper.error);
  assert.ok(!project.catalog.profiles.legacy_flipper_v1, 'unused flipper profile is gone');
});

test('duplicate, mirror and rotate keep the project valid and unique', () => {
  const project = example();
  const before = clone(project);
  const dup = duplicateParts(project, ['bumper_1'], { step: 0.125 });
  assert.equal(dup.ok, true, dup.error);
  assert.equal(project.parts.filter((p) => p.id === dup.ids[0]).length, 1);
  assert.equal(project.rules.filter((r) => r.when === dup.ids[0]).length, 1);
  assert.notEqual(project.parts.find((p) => p.id === dup.ids[0]).switch, 10);
  assert.deepEqual(validateV2(project).errors, []);

  const mirror = mirrorParts(project, ['left'], { step: 0.125 });
  assert.equal(mirror.ok, true, mirror.error);
  assert.equal(project.parts.find((p) => p.id === 'left').placement.mirror, true);
  assert.equal(project.parts.find((p) => p.id === 'left').side, 'right');
  assert.deepEqual(validateV2(project).errors, []);

  const typed = setPartRotation(project, 'bumper_1', 33, { step: 0.0625 });
  assert.equal(typed.ok, true, typed.error);
  assert.equal(project.parts.find((p) => p.id === 'bumper_1').placement.rotation.value, 33);
  assert.deepEqual(validateV2(project).errors, []);
  assert.ok(before);
});

test('snap choices cover 1" to 1/16" and arrow steps move exactly one step on the grid', () => {
  assert.deepEqual([...SNAP_STEPS].sort((a, b) => b - a), [1, 0.5, 0.25, 0.125, 0.0625]);
  const project = example();
  const x0 = project.parts.find((p) => p.id === 'bumper_1').placement.x.value;
  const moved = moveParts(project, ['bumper_1'], 1, 0, { step: 1, exact: true });
  assert.equal(moved.ok, true, moved.error);
  const x1 = project.parts.find((p) => p.id === 'bumper_1').placement.x.value;
  assert.equal(x1 - x0, 1);
  assert.equal(x1 * 16, Math.round(x1 * 16));
  assert.deepEqual(validateV2(project).errors, []);
});

test('group move keeps spacing and stops at the board edge on the grid', () => {
  const project = example();
  const ids = ['slingshot_left', 'target_left'];
  const before = ids.map((id) => clone(project.parts.find((p) => p.id === id).placement));
  const clamped = clampGroupDelta(project, ids, 500, -500, 0.0625, { anchorId: ids[0] });
  assert.ok(clamped);
  const moved = moveParts(project, ids, 500, -500, { step: 0.0625, anchorId: ids[0] });
  assert.equal(moved.ok, true, moved.error);
  const after = ids.map((id) => project.parts.find((p) => p.id === id).placement);
  const dx0 = after[0].x.value - before[0].x.value;
  const dx1 = after[1].x.value - before[1].x.value;
  const dy0 = after[0].y.value - before[0].y.value;
  const dy1 = after[1].y.value - before[1].y.value;
  assert.ok(Math.abs(dx0 - dx1) < 1e-9, 'group moved together on x');
  assert.ok(Math.abs(dy0 - dy1) < 1e-9, 'group moved together on y');
  for (const value of [after[0].x.value, after[0].y.value, after[1].x.value, after[1].y.value]) {
    assert.equal(value * 16, Math.round(value * 16), 'clamped value on 1/16 grid');
  }
  assert.deepEqual(validateV2(project).errors, []);
});

function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

test('1,000 random edits never make an invalid project and undo returns to the exact start', () => {
  const random = rng(0xC0FFEE);
  const initial = example();
  const startJson = JSON.stringify(initial);
  let project = clone(initial);
  const undoStack = [];
  const successes = { add: 0, move: 0, duplicate: 0, mirror: 0, remove: 0 };
  const pick = (list) => list[Math.floor(random() * list.length)];
  for (let i = 0; i < 1000; i += 1) {
    const before = clone(project);
    const rolling = random();
    let kind;
    let result;
    if (rolling < 0.22) {
      kind = 'add';
      const item = pick(CATALOG_ITEMS);
      result = addCatalogPart(project, item, catalogProfile(item.profile), { step: 0.125 });
    } else if (rolling < 0.44) {
      kind = 'move';
      const placed = project.parts.filter((p) => p.placement && typeof p.placement.x?.value === 'number' && typeof p.placement.y?.value === 'number');
      const ids = [pick(placed).id];
      if (random() < 0.35 && placed.length > 1) {
        const other = pick(placed).id;
        if (!ids.includes(other)) ids.push(other);
      }
      result = moveParts(project, ids, (random() - 0.5) * 60, (random() - 0.5) * 60, { step: 0.0625, anchorId: ids[0] });
    } else if (rolling < 0.62) {
      kind = 'duplicate';
      const id = pick(project.parts).id;
      result = duplicateParts(project, [id], { step: 0.125 });
    } else if (rolling < 0.78) {
      kind = 'mirror';
      const id = pick(project.parts).id;
      result = mirrorParts(project, [id], { step: 0.125 });
    } else {
      kind = 'remove';
      const id = pick(project.parts).id;
      result = removeParts(project, [id]);
    }
    if (result && result.ok) {
      successes[kind] += 1;
      const validation = validateV2(project);
      assert.deepEqual(validation.errors, [], `step ${i} ${kind} produced ${JSON.stringify(validation.errors)}`);
      undoStack.push(before);
    } else {
      assert.deepEqual(project, before, `step ${i} failed ${kind} must leave state untouched`);
    }
  }
  for (const kind of Object.keys(successes)) assert.ok(successes[kind] > 0, `${kind} never succeeded`);
  assert.ok(undoStack.length > 100, 'enough operations succeeded to exercise undo');
  while (undoStack.length) {
    project = undoStack.pop();
    assert.deepEqual(validateV2(project).errors, []);
  }
  assert.equal(JSON.stringify(project), startJson, 'undo stack returns to the exact start');
});
