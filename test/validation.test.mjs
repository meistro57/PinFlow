import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate } from '../js/domain/machine.js';
import { exportMpf } from '../js/mpf/export.js';

const table = () => JSON.parse(readFileSync(new URL('../projects/tiny-table.json', import.meta.url), 'utf8'));
const byId = (m, id) => m.parts.find((p) => p.id === id);

const bad = (name, change, pattern) => {
  test(name, () => {
    const base = table();
    const result = change(base);
    const m = result === undefined ? base : result;
    const { errors } = validate(m);
    assert.ok(Array.isArray(errors) && errors.length > 0, `expected errors, got ${JSON.stringify(errors)}`);
    assert.ok(errors.some((e) => pattern.test(e)), `errors ${JSON.stringify(errors)} did not match ${pattern}`);
    assert.throws(() => exportMpf(m), 'invalid project must not export');
  });
};

test('malformed top-level values return diagnostics instead of throwing', () => {
  for (const value of [null, undefined, 1, 'machine', true, [], [1], {}]) {
    const { errors } = validate(value);
    assert.ok(Array.isArray(errors) && errors.length > 0, `expected errors for ${JSON.stringify(value)}`);
  }
});

bad('null project', () => null, /JSON object/);
bad('array project', () => [], /JSON object/);
bad('wrong format', (m) => { m.format = 'other'; }, /Not a PinFlow v1/);
bad('newer version', (m) => { m.version = 2; }, /Not a PinFlow v1/);
bad('units not inches', (m) => { m.units = 'mm'; }, /units must be "in"/);
bad('missing units', (m) => { delete m.units; }, /units must be "in"/);
bad('missing name', (m) => { delete m.name; }, /name must be a non-empty string/);
bad('non-string name', (m) => { m.name = 4; }, /name must be a non-empty string/);
bad('missing parts array', (m) => { delete m.parts; }, /needs parts, rules/);
bad('malformed parts array', (m) => { m.parts = {}; }, /needs parts, rules/);
bad('malformed rules array', (m) => { m.rules = 'none'; }, /needs parts, rules/);
bad('malformed initial state', (m) => { m.initialState = null; }, /needs parts, rules/);
bad('non-array active switches', (m) => { m.initialState.activeSwitches = 'trough_1'; }, /needs parts, rules/);

bad('negative playfield width', (m) => { m.playfield.width = -1; }, /Playfield width must be a positive finite number/);
bad('zero playfield length', (m) => { m.playfield.length = 0; }, /Playfield length must be a positive finite number/);
bad('non-numeric playfield width', (m) => { m.playfield.width = '20.25'; }, /Playfield width must be a positive finite number/);
bad('infinite playfield length', (m) => { m.playfield.length = Infinity; }, /Playfield length must be a positive finite number/);
bad('playfield width over 120 inches', (m) => { m.playfield.width = 120.1; }, /Playfield width must be at most 120 inches/);
bad('playfield length over 120 inches', (m) => { m.playfield.length = 121; }, /Playfield length must be at most 120 inches/);

bad('null part', (m) => { m.parts[2] = null; }, /must be an object/);
bad('non-object part', (m) => { m.parts[2] = 'bumper'; }, /must be an object/);
bad('null rule', (m) => { m.rules[0] = null; }, /must be an object/);
bad('non-object rule', (m) => { m.rules[0] = 42; }, /must be an object/);

bad('non-string part id', (m) => { byId(m, 'bumper_1').id = 5; }, /Bad part id/);
bad('invalid part id characters', (m) => { byId(m, 'bumper_1').id = 'Bumper 1'; }, /Bad part id/);
bad('duplicate part id', (m) => { byId(m, 'bumper_2').id = 'bumper_1'; }, /Duplicate part id/);
bad('non-string rule id', (m) => { m.rules[0].id = 7; }, /Bad rule id/);
bad('duplicate rule id', (m) => { m.rules[1].id = m.rules[0].id; }, /Duplicate rule id/);
bad('unknown part type', (m) => { byId(m, 'bumper_1').type = 'saucer'; }, /unknown type/);
bad('missing required field', (m) => { delete byId(m, 'bumper_1').diameter; }, /missing diameter/);
bad('bad flipper side', (m) => { byId(m, 'left').side = 'center'; }, /side must be left or right/);
bad('bad button tag', (m) => { byId(m, 'start').tag = 'Start'; }, /bad tag/);
bad('missing trough', (m) => { m.parts = m.parts.filter((p) => p.type !== 'trough'); }, /Need exactly one trough/);
bad('missing plunger', (m) => { m.parts = m.parts.filter((p) => p.type !== 'plunger'); }, /Need exactly one plunger/);
bad('missing start button', (m) => { byId(m, 'start').tag = 'fire'; }, /Need a start button/);

bad('negative bumper diameter', (m) => { byId(m, 'bumper_1').diameter = -3; }, /diameter must be more than zero/);
bad('zero bumper diameter', (m) => { byId(m, 'bumper_1').diameter = 0; }, /diameter must be more than zero/);
bad('non-numeric bumper diameter', (m) => { byId(m, 'bumper_1').diameter = '3'; }, /diameter must be a finite number/);
bad('NaN bumper diameter', (m) => { byId(m, 'bumper_1').diameter = NaN; }, /diameter must be a finite number/);
bad('non-numeric part x', (m) => { byId(m, 'bumper_1').x = '6'; }, /x must be a finite number/);
bad('infinite part y', (m) => { byId(m, 'bumper_1').y = Infinity; }, /y must be a finite number/);
bad('non-numeric flipper bat length', (m) => { byId(m, 'left').batLength = '3'; }, /batLength must be a finite number/);
bad('zero flipper bat length', (m) => { byId(m, 'left').batLength = 0; }, /batLength must be more than zero/);
bad('non-numeric rest angle', (m) => { byId(m, 'left').restAngle = '30'; }, /restAngle must be a finite number/);
bad('negative plunger lane width', (m) => { byId(m, 'plunger').laneWidth = -1; }, /laneWidth must be more than zero/);
bad('zero trough drain width', (m) => { byId(m, 'trough').drainWidth = 0; }, /drainWidth must be more than zero/);
bad('part off the playfield', (m) => { byId(m, 'bumper_1').x = 30; }, /off the playfield/);

bad('malformed trough switches', (m) => { byId(m, 'trough').switches = '21,22,23'; }, /switches must be a list/);
bad('non-integer trough switch', (m) => { byId(m, 'trough').switches = [21, '22', 23]; }, /bad switch number 22/);
bad('null trough switch', (m) => { byId(m, 'trough').switches = [21, null, 23]; }, /bad switch number null/);
bad('negative trough switch', (m) => { byId(m, 'trough').switches = [21, -1, 23]; }, /bad switch number -1/);
bad('duplicate trough switch', (m) => { byId(m, 'trough').switches = [21, 21, 22]; }, /switch 21 already used/);
bad('duplicate switch across parts', (m) => { byId(m, 'bumper_2').switch = 10; }, /switch 10 already used by bumper_1/);
bad('non-integer switch number', (m) => { byId(m, 'bumper_1').switch = 10.5; }, /bad switch number 10.5/);
bad('negative switch number', (m) => { byId(m, 'bumper_1').switch = -1; }, /bad switch number -1/);
bad('unsafe switch number', (m) => { byId(m, 'bumper_1').switch = Number.MAX_SAFE_INTEGER + 1; }, /bad switch number/);
bad('duplicate coil number', (m) => { byId(m, 'bumper_2').coil = 10; }, /coil 10 already used by bumper_1/);
bad('non-integer coil number', (m) => { byId(m, 'bumper_1').coil = 1.5; }, /bad coil number 1.5/);
bad('duplicate light number', (m) => { byId(m, 'bumper_2').light = 1; }, /light 1 already used by bumper_1/);
bad('negative light number', (m) => { byId(m, 'bumper_1').light = -1; }, /bad light number -1/);

bad('negative coil pulse', (m) => { byId(m, 'bumper_1').pulseMs = -5; }, /pulseMs must be a whole number between/);
bad('zero coil pulse', (m) => { byId(m, 'bumper_1').pulseMs = 0; }, /pulseMs must be a whole number between/);
bad('too-large coil pulse', (m) => { byId(m, 'bumper_1').pulseMs = 1001; }, /pulseMs must be a whole number between/);
bad('fractional coil pulse', (m) => { byId(m, 'bumper_1').pulseMs = 20.5; }, /pulseMs must be a whole number between/);
bad('non-numeric coil pulse', (m) => { byId(m, 'bumper_1').pulseMs = '20'; }, /pulseMs must be a finite number/);
bad('infinite coil pulse', (m) => { byId(m, 'bumper_1').pulseMs = Infinity; }, /pulseMs must be a finite number/);

bad('unsafe integer scoring', (m) => { m.rules[0].addScore = Number.MAX_SAFE_INTEGER + 1; }, /points must be a whole number, 0 or more/);
bad('negative scoring', (m) => { m.rules[0].addScore = -10; }, /points must be a whole number, 0 or more/);
bad('fractional scoring', (m) => { m.rules[0].addScore = 1.5; }, /points must be a whole number, 0 or more/);
bad('non-numeric scoring', (m) => { m.rules[0].addScore = '100'; }, /points must be a whole number, 0 or more/);
bad('infinite scoring', (m) => { m.rules[0].addScore = Infinity; }, /points must be a whole number, 0 or more/);
bad('rule on a non-bumper', (m) => { m.rules[0].when = 'plunger'; }, /not a bumper/);
bad('rule on a missing part', (m) => { m.rules[0].when = 'nope'; }, /not a bumper/);
bad('duplicate rule for one bumper', (m) => { m.rules.push({ id: 'extra_score', when: 'bumper_1', addScore: 50 }); }, /already has a rule/);

bad('invalid initial-state switch reference', (m) => { m.initialState.activeSwitches.push('nope'); }, /no switch "nope"/);
bad('duplicate initial-state switch', (m) => { m.initialState.activeSwitches.push('trough_1'); }, /duplicate switch "trough_1"/);
bad('non-string initial-state switch', (m) => { m.initialState.activeSwitches.push(42); }, /switch ids must be strings/);
bad('empty trough state', (m) => { m.initialState.activeSwitches = []; }, /starts with no balls/);
bad('more trough balls than installed', (m) => {
  m.game.ballsInstalled = 2;
  m.initialState.activeSwitches = ['trough_1', 'trough_2', 'trough_3'];
}, /starts with 3 balls, machine has 2 installed/);
bad('trough capacity smaller than installed balls', (m) => { m.game.ballsInstalled = 4; }, /Trough holds 3 balls, machine has 4/);

test('partial initial trough occupancy is allowed with a warning', () => {
  const m = table();
  m.initialState.activeSwitches = ['trough_1', 'trough_2'];
  const { errors, warnings } = validate(m);
  assert.deepEqual(errors, []);
  assert.ok(warnings.some((w) => /2 of 3 balls start in the trough/.test(w)), JSON.stringify(warnings));
  assert.doesNotThrow(() => exportMpf(m));
});

bad('zero balls per game', (m) => { m.game.ballsPerGame = 0; }, /game.ballsPerGame must be a positive safe integer/);
bad('fractional balls per game', (m) => { m.game.ballsPerGame = 1.5; }, /game.ballsPerGame must be a positive safe integer/);
bad('unsafe balls per game', (m) => { m.game.ballsPerGame = Number.MAX_SAFE_INTEGER + 1; }, /game.ballsPerGame must be a positive safe integer/);
bad('non-numeric balls installed', (m) => { m.game.ballsInstalled = '3'; }, /game.ballsInstalled must be a positive safe integer/);
bad('zero balls installed', (m) => { m.game.ballsInstalled = 0; }, /game.ballsInstalled must be a positive safe integer/);
bad('negative balls installed', (m) => { m.game.ballsInstalled = -1; }, /game.ballsInstalled must be a positive safe integer/);

test('playfield at the 120 inch limit and whole-number pulse bounds are accepted', () => {
  const m = table();
  m.playfield.width = 120;
  m.playfield.length = 120;
  byId(m, 'bumper_1').pulseMs = 1000;
  byId(m, 'bumper_2').pulseMs = 1;
  const { errors } = validate(m);
  assert.deepEqual(errors, []);
});
