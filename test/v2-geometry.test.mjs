import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flipperTip } from '../js/domain/machine.js';
import {
  boardToBottom, boardToLocal, bottomToBoard, boardToRotatedBottom, rotatedBottomToBoard,
  footprintOffsetBounds, localToBoard, localToBoardPoints, resolvePart, resolveProfile, restoreWinding, signedArea, sweepTip,
} from '../js/domain/v2/geometry.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

test('flipper tips match flipperTip() to within 0.001 inch', () => {
  const v1 = readJson('projects/tiny-table.json');
  const v2 = readJson('docs/examples/tiny-table-v2.json');
  for (const id of ['left', 'right']) {
    const p1 = v1.parts.find((p) => p.id === id);
    const p2 = v2.parts.find((p) => p.id === id);
    const resolved = resolvePart(v2, p2);
    const tip = sweepTip(resolved.movingEnvelope, p2.placement);
    const expected = flipperTip(p1);
    assert.ok(Math.abs(tip.x - expected.x) <= 0.001, `${id} x: ${tip.x} vs ${expected.x}`);
    assert.ok(Math.abs(tip.y - expected.y) <= 0.001, `${id} y: ${tip.y} vs ${expected.y}`);
  }
});

test('mirror plus non-zero rotation matches hand-worked numbers', () => {
  const placement = { x: 10, y: 5, rotation: 90, mirror: true };
  assert.deepEqual(localToBoard({ x: 2, y: 3 }, placement), { x: 7, y: 3 });
});

test('resolveProfile replaces whole blocks from overrides without mutating the profile', () => {
  const profile = {
    type: 'bumper',
    footprint: { shape: 'circle', diameter: { value: 3, source: 'placeholder' } },
    mounting: null,
    clearance: { shapes: [] },
    movingEnvelope: null,
  };
  const override = { footprint: { shape: 'rect', width: { value: 2, source: 'design' }, length: { value: 1, source: 'design' } } };
  const resolved = resolveProfile(profile, override);
  assert.deepEqual(resolved.footprint, override.footprint);
  assert.equal(resolved.mounting, null);
  assert.deepEqual(profile.footprint, { shape: 'circle', diameter: { value: 3, source: 'placeholder' } });
});

test('top to bottom and back returns the same point', () => {
  const board = { width: 20, length: 30, thickness: 0.5 };
  const point = { x: 3, y: 4, z: 0 };
  const bottom = boardToBottom(point, board);
  assert.deepEqual(bottom, { x: 17, y: 4, z: -0.5 });
  const back = bottomToBoard(bottom, board);
  assert.ok(Math.abs(back.x - point.x) < 1e-12);
  assert.ok(Math.abs(back.y - point.y) < 1e-12);
  assert.ok(Math.abs(back.z - point.z) < 1e-12);
});

test('underside z maps to bottom-view depth 0', () => {
  const board = { width: 20, length: 30, thickness: 0.5 };
  assert.deepEqual(boardToBottom({ x: 6, y: 7, z: -0.5 }, board), { x: 14, y: 7, z: 0 });
});

test('rotated bottom view round-trips', () => {
  const board = { width: 20, length: 30, thickness: 0.5 };
  const point = { x: 3, y: 4, z: -0.25 };
  const rotated = boardToRotatedBottom(point, board);
  assert.deepEqual(rotated, { x: 3, y: 26, z: -0.25 });
  assert.deepEqual(rotatedBottomToBoard(rotated, board), point);
});

test('winding is restored to counter-clockwise after mirroring', () => {
  const polygon = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }];
  assert.ok(signedArea(polygon) > 0);
  const mirrored = localToBoardPoints(polygon, { x: 10, y: 5, rotation: 37, mirror: true });
  assert.ok(signedArea(mirrored) > 0, 'mirrored polygon must be restored to CCW');
  assert.ok(Math.abs(Math.abs(signedArea(mirrored)) - Math.abs(signedArea(polygon))) < 1e-9);
  assert.ok(signedArea(restoreWinding([...polygon].reverse())) > 0);
});

test('localToBoard, boardToLocal and sweepTip return null when placement is incomplete', () => {
  const v2 = readJson('docs/examples/tiny-table-v2.json');
  const part = v2.parts.find((p) => p.id === 'left');
  const resolved = resolvePart(v2, part);
  const basePlacement = part.placement;
  const changes = [
    (pl) => { delete pl.x; },
    (pl) => { pl.x = null; },
    (pl) => { delete pl.y; },
    (pl) => { pl.y = null; },
    (pl) => { delete pl.rotation; },
    (pl) => { pl.rotation = null; },
  ];
  for (const change of changes) {
    const pl = JSON.parse(JSON.stringify(basePlacement));
    change(pl);
    assert.equal(localToBoard({ x: 1, y: 2 }, pl), null);
    assert.equal(boardToLocal({ x: 1, y: 2 }, pl), null);
    assert.equal(sweepTip(resolved.movingEnvelope, pl), null);
  }
  assert.equal(localToBoard({ x: 1, y: 2 }, undefined), null);
});

test('resolvePart ignores inherited profile names like __proto__', () => {
  const project = { catalog: { profiles: {} }, parts: [] };
  assert.equal(resolvePart(project, { profile: '__proto__' }), null);
});

test('footprintOffsetBounds follows rotation and mirror', () => {
  const project = {
    catalog: { profiles: {
      rect_part: {
        type: 'bumper', label: 'Rect', make: 'custom', origin: 'center',
        capabilities: { switch: true, coil: true, light: true },
        footprint: { shape: 'rect', width: { value: 4, source: 'design' }, length: { value: 2, source: 'design' } },
        mounting: null, clearance: null, movingEnvelope: { kind: 'none' },
      },
    } },
    parts: [],
  };
  const part = {
    id: 'r', type: 'bumper', profile: 'rect_part',
    placement: {
      x: { value: 0, source: 'design' }, y: { value: 0, source: 'design' },
      rotation: { value: 90, source: 'design' }, mirror: true,
    },
  };
  const b = footprintOffsetBounds(project, part);
  assert.ok(Math.abs(b.minX + 1) < 1e-9 && Math.abs(b.maxX - 1) < 1e-9, JSON.stringify(b));
  assert.ok(Math.abs(b.minY + 2) < 1e-9 && Math.abs(b.maxY - 2) < 1e-9, JSON.stringify(b));
});
