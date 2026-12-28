import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { migrateV1 } from '../js/domain/v2/migrate.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

test('migrating projects/tiny-table.json gives exactly docs/examples/tiny-table-v2.json', () => {
  const input = readJson('projects/tiny-table.json');
  const expected = readJson('docs/examples/tiny-table-v2.json');
  const before = JSON.stringify(input);
  const migrated = migrateV1(input);
  assert.notStrictEqual(migrated, input);
  assert.equal(JSON.stringify(input), before, 'input must not be mutated');
  assert.deepEqual(migrated, expected);
});

test('migration is deterministic', () => {
  const input = readJson('projects/tiny-table.json');
  assert.deepEqual(migrateV1(input), migrateV1(input));
});

test('migrateV1 refuses an invalid v1 project', () => {
  const input = readJson('projects/tiny-table.json');
  input.parts[2].diameter = -1;
  assert.throws(() => migrateV1(input), /Invalid v1 project/);
  assert.throws(() => migrateV1(null), /Invalid v1 project/);
});

test('migrated button light and plunger coil upgrade and validate', async () => {
  const { validateV2 } = await import('../js/domain/v2/validate.js');
  const input = readJson('projects/tiny-table.json');
  input.parts.find((p) => p.id === 'start').light = 9;
  input.parts.find((p) => p.id === 'plunger').coil = 9;
  const migrated = migrateV1(input);
  assert.equal(migrated.catalog.profiles.legacy_button_v1.capabilities.light, true);
  assert.equal(migrated.catalog.profiles.legacy_plunger_v1.capabilities.coil, true);
  assert.deepEqual(validateV2(migrated).errors, []);
});
