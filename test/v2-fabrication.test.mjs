import test from 'node:test';
import assert from 'node:assert/strict';
import { fabricationBlockers } from '../js/domain/v2/fabrication.js';

const M = (value, source = 'measured', reference = 'record-1') => ({
  value,
  source,
  ...(source === 'datasheet' || source === 'measured' ? { reference } : {}),
});

function profile(type, label, capabilities, footprint, origin = 'center') {
  return {
    type,
    label,
    make: 'purchased',
    origin,
    capabilities,
    footprint,
    mounting: { holes: [], cutouts: [] },
    clearance: { shapes: [] },
    movingEnvelope: { kind: 'none' },
  };
}

function placement(x, y, rotation = 0, mirror = false) {
  return { x: M(x, 'design'), y: M(y, 'design'), rotation: M(rotation, 'design'), face: 'top', mirror };
}

function cleanProject() {
  return {
    format: 'pinflow-machine',
    version: 2,
    name: 'Clean',
    units: 'in',
    board: {
      datum: 'top-bottom-left',
      outline: { kind: 'rect', width: M(30, 'design'), length: M(30, 'design') },
      thickness: M(0.5, 'measured', 'caliper-1'),
    },
    game: { ballsPerGame: 1, ballsInstalled: 1 },
    catalog: {
      profiles: {
        part_profile: profile('bumper', 'Purchased bumper', { switch: true, coil: true, light: true },
          { shape: 'circle', diameter: M(3, 'measured', 'caliper-1') }),
        plunger_profile: profile('plunger', 'Plunger', { switch: true, coil: false, light: false },
          { shape: 'rect', width: M(1.5, 'measured', 'caliper-1'), length: M(1, 'measured', 'caliper-1') }, 'reference'),
        trough_profile: profile('trough', 'Trough', { switch: true, coil: true, light: false },
          { shape: 'rect', width: M(5, 'measured', 'caliper-1'), length: M(2, 'measured', 'caliper-1') }, 'reference'),
        button_profile: profile('button', 'Button', { switch: true, coil: false, light: false },
          { shape: 'circle', diameter: M(1, 'measured', 'caliper-1') }),
      },
    },
    parts: [
      {
        id: 'bumper_1',
        type: 'bumper',
        profile: 'part_profile',
        placement: placement(10, 10),
        switch: 1,
        coil: 1,
        light: 1,
        pulseMs: 20,
      },
      { id: 'plunger', type: 'plunger', profile: 'plunger_profile', placement: placement(20, 4), switch: 20 },
      { id: 'trough', type: 'trough', profile: 'trough_profile', placement: placement(10, 2), switches: [21], coil: 20, pulseMs: 25 },
      { id: 'start', type: 'button', profile: 'button_profile', tag: 'start', switch: 30 },
    ],
    rules: [{ id: 'bumper_1_score', when: 'bumper_1', addScore: 100 }],
    initialState: { activeSwitches: ['trough_1'] },
  };
}

function assertValidationBlocker(change, pattern) {
  const project = cleanProject();
  change(project);
  const blockers = fabricationBlockers(project);
  assert.ok(Array.isArray(blockers) && blockers.length > 0, 'invalid project must report blockers');
  assert.ok(blockers.some((b) => pattern.test(b.reason)), JSON.stringify(blockers));
}

test('fabricationBlockers catches placeholder dimensions', () => {
  const project = cleanProject();
  project.catalog.profiles.part_profile.footprint.diameter = { value: 3, source: 'placeholder' };
  const blockers = fabricationBlockers(project);
  assert.ok(blockers.some((b) => b.path === 'catalog.profiles.part_profile.footprint.diameter' && /placeholder/.test(b.reason)), JSON.stringify(blockers));
});

test('fabricationBlockers catches null/unknown geometry', () => {
  const project = cleanProject();
  project.catalog.profiles.part_profile.clearance = null;
  const blockers = fabricationBlockers(project);
  assert.ok(blockers.some((b) => b.path === 'catalog.profiles.part_profile.clearance' && /unknown|null/.test(b.reason)), JSON.stringify(blockers));
});

test('fabricationBlockers catches design source on a purchased part', () => {
  const project = cleanProject();
  project.catalog.profiles.part_profile.footprint.diameter = { value: 3, source: 'design' };
  const blockers = fabricationBlockers(project);
  assert.ok(blockers.some((b) => b.path === 'catalog.profiles.part_profile.footprint.diameter' && /purchased/.test(b.reason)), JSON.stringify(blockers));
});

test('fabricationBlockers catches design board thickness', () => {
  const project = cleanProject();
  project.board.thickness = { value: 0.5, source: 'design' };
  const blockers = fabricationBlockers(project);
  assert.ok(blockers.some((b) => b.path === 'board.thickness' && /datasheet or measured/.test(b.reason)), JSON.stringify(blockers));
});

test('an empty hole list does not block fabrication', () => {
  const project = cleanProject();
  assert.deepEqual(fabricationBlockers(project), []);
  assert.equal(project.catalog.profiles.part_profile.mounting.holes.length, 0);
});

test('design geometry is allowed on a custom profile', () => {
  const project = cleanProject();
  project.catalog.profiles.part_profile.make = 'custom';
  project.catalog.profiles.part_profile.footprint.diameter = { value: 3, source: 'design' };
  assert.deepEqual(fabricationBlockers(project), []);
});

test('fabricationBlockers returns validation errors as blockers', () => {
  assertValidationBlocker((p) => { p.units = 'mm'; }, /units: must be "in"/);
  assertValidationBlocker((p) => { p.parts[0].placement.x.value = 100; }, /off the playfield/);
  assertValidationBlocker((p) => {
    p.catalog.profiles.part_profile.mounting.holes = [
      { id: 'h1', x: M(0, 'design'), y: M(0, 'design'), diameter: M(0.2, 'design'), kind: 'slot', face: 'top' },
    ];
  }, /kind: must be through, blind or stud/);
  assertValidationBlocker((p) => {
    p.catalog.profiles.part_profile.mounting.holes = [
      { id: 'h1', x: M(0, 'design'), y: M(0, 'design'), diameter: M(0.2, 'design'), kind: 'through', face: 'side' },
    ];
  }, /face: must be top or bottom/);
  assertValidationBlocker((p) => {
    p.catalog.profiles.part_profile.footprint = {
      shape: 'polygon',
      points: [
        { x: M(0, 'design'), y: M(0, 'design') },
        { x: M(0, 'design'), y: M(2, 'design') },
        { x: M(2, 'design'), y: M(2, 'design') },
        { x: M(2, 'design'), y: M(0, 'design') },
      ],
    };
  }, /polygon must be counter-clockwise/);
  assertValidationBlocker((p) => { p.parts.find((x) => x.id === 'start').id = 'bumper_1'; }, /Duplicate part id/);
  assertValidationBlocker((p) => { p.parts[0].placement.mirror = 'yes'; }, /placement\.mirror must be a boolean/);
  assertValidationBlocker((p) => { p.parts[0].profile = '__proto__'; }, /unknown profile "__proto__"/);
});

test('a part with no placement does not block fabrication with its geometry', () => {
  const project = cleanProject();
  const button = project.catalog.profiles.button_profile;
  button.footprint = null;
  button.mounting = null;
  button.clearance = null;
  button.movingEnvelope = null;
  assert.deepEqual(fabricationBlockers(project), []);
  project.parts.find((x) => x.id === 'start').placement = null;
  assert.deepEqual(fabricationBlockers(project), []);
});
