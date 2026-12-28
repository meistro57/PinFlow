import test from 'node:test';
import assert from 'node:assert/strict';
import { fabricationBlockers } from '../js/domain/v2/fabrication.js';

const M = (value, source = 'measured', reference = 'record-1') => ({
  value,
  source,
  ...(source === 'datasheet' || source === 'measured' ? { reference } : {}),
});

function cleanProject() {
  return {
    format: 'pinflow-machine',
    version: 2,
    name: 'Clean',
    units: 'in',
    board: {
      datum: 'top-bottom-left',
      outline: { kind: 'rect', width: M(20, 'design'), length: M(30, 'design') },
      thickness: M(0.5, 'measured', 'caliper-1'),
    },
    game: { ballsPerGame: 3, ballsInstalled: 3 },
    catalog: {
      profiles: {
        part_profile: {
          type: 'bumper',
          label: 'Purchased bumper',
          make: 'purchased',
          origin: 'center',
          capabilities: { switch: true, coil: true, light: true },
          footprint: { shape: 'circle', diameter: M(3, 'measured', 'caliper-1') },
          mounting: { holes: [], cutouts: [] },
          clearance: { shapes: [] },
          movingEnvelope: { kind: 'none' },
        },
      },
    },
    parts: [{
      id: 'bumper_1',
      type: 'bumper',
      profile: 'part_profile',
      placement: { x: M(5, 'design'), y: M(5, 'design'), rotation: M(0, 'design'), face: 'top', mirror: false },
      switch: 1,
      coil: 1,
      light: 1,
      pulseMs: 20,
    }],
    rules: [{ id: 'bumper_1_score', when: 'bumper_1', addScore: 100 }],
    initialState: { activeSwitches: [] },
  };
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
