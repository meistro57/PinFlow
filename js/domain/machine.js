// PinFlow machine project: structure, checks and logical switch ids.
// Pure functions, no UI and no MPF. Lengths are inches. Format: docs/PROJECT-FORMAT.md

import { inch } from '../util.js';

export const BALL_DIAMETER = 1.0625; // 1-1/16"
export const MIN_PULSE_MS = 1;
export const MAX_PULSE_MS = 1000; // Syntax bound only, not a hardware rating.
export const MAX_PLAYFIELD_IN = 120; // 10'-0"

/** Every switch in the machine: { id, number, tags }. Ids are stable; numbers are wiring. */
export function switchList(m) {
  return m.parts.flatMap((p) => {
    if (p.type === 'flipper') return [{ id: `${p.id}_flipper`, number: p.switch, tags: `${p.side}_flipper` }];
    if (p.type === 'plunger') return [{ id: `${p.id}_lane`, number: p.switch }];
    if (p.type === 'trough') return p.switches.map((number, i) => ({ id: `${p.id}_${i + 1}`, number }));
    return [{ id: p.id, number: p.switch, tags: p.tag }];
  });
}

export function flipperTip(f) {
  const a = (f.restAngle * Math.PI) / 180;
  const dir = f.side === 'left' ? 1 : -1;
  return { x: f.x + dir * f.batLength * Math.cos(a), y: f.y + f.batLength * Math.sin(a) };
}

const TYPES = ['flipper', 'bumper', 'plunger', 'trough', 'button'];
const REQUIRED = {
  flipper: ['x', 'y', 'batLength', 'restAngle', 'switch', 'mainCoil', 'holdCoil', 'pulseMs'],
  bumper: ['x', 'y', 'diameter', 'switch', 'coil', 'light', 'pulseMs'],
  plunger: ['x', 'y', 'laneWidth', 'switch'],
  trough: ['x', 'y', 'drainWidth', 'switches', 'coil', 'pulseMs'],
  button: ['switch', 'tag'],
};
const POSITIVE = ['diameter', 'batLength', 'laneWidth', 'drainWidth'];
const NUMERIC = ['x', 'y', 'batLength', 'restAngle', 'diameter', 'laneWidth', 'drainWidth', 'pulseMs'];
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isInt = (v) => Number.isSafeInteger(v);
const idOk = (v) => typeof v === 'string' && /^[a-z][a-z0-9_]*$/.test(v);

/** Returns { errors, warnings }. Errors block export. Never throws on malformed JSON values. */
export function validate(m) {
  const errors = [];
  const warnings = [];
  if (!isObject(m)) return { errors: ['Machine file must be a JSON object'], warnings };
  if (m.format !== 'pinflow-machine' || m.version !== 1) {
    return { errors: ['Not a PinFlow v1 machine file'], warnings };
  }
  if (m.units !== 'in') errors.push('units must be "in"');
  if (typeof m.name !== 'string' || !m.name.trim()) errors.push('name must be a non-empty string');
  if (!Array.isArray(m.parts) || !isObject(m.playfield) || !Array.isArray(m.rules)
    || !isObject(m.game) || !isObject(m.initialState) || !Array.isArray(m.initialState.activeSwitches)) {
    errors.push('Machine file needs parts, rules, a playfield size, game settings and an initial state');
    return { errors, warnings };
  }
  if (!isNum(m.playfield.width) || m.playfield.width <= 0) errors.push('Playfield width must be a positive finite number');
  else if (m.playfield.width > MAX_PLAYFIELD_IN) errors.push(`Playfield width must be at most ${MAX_PLAYFIELD_IN} inches (10'-0")`);
  if (!isNum(m.playfield.length) || m.playfield.length <= 0) errors.push('Playfield length must be a positive finite number');
  else if (m.playfield.length > MAX_PLAYFIELD_IN) errors.push(`Playfield length must be at most ${MAX_PLAYFIELD_IN} inches (10'-0")`);
  for (const k of ['ballsPerGame', 'ballsInstalled']) {
    if (!isInt(m.game[k]) || m.game[k] <= 0) errors.push(`game.${k} must be a positive safe integer`);
  }
  const pfW = isNum(m.playfield.width) && m.playfield.width > 0 ? m.playfield.width : null;
  const pfL = isNum(m.playfield.length) && m.playfield.length > 0 ? m.playfield.length : null;

  const ids = new Set();
  const used = { switch: new Map(), coil: new Map(), light: new Map() };
  const claim = (kind, number, id) => {
    if (!isInt(number) || number < 0) errors.push(`${id}: bad ${kind} number ${String(number)}`);
    else if (used[kind].has(number)) errors.push(`${id}: ${kind} ${number} already used by ${used[kind].get(number)}`);
    else used[kind].set(number, id);
  };

  m.parts.forEach((p, i) => {
    const fallback = `part ${i + 1}`;
    if (!isObject(p)) { errors.push(`${fallback} must be an object`); return; }
    const id = typeof p.id === 'string' ? p.id : fallback;
    if (!idOk(p.id)) errors.push(`Bad part id "${String(p.id)}" (use a-z, 0-9, _)`);
    else if (ids.has(p.id)) errors.push(`Duplicate part id "${p.id}"`);
    if (typeof p.id === 'string') ids.add(p.id);
    if (!TYPES.includes(p.type)) { errors.push(`${id}: unknown type "${String(p.type)}"`); return; }
    if (p.type === 'trough' && !Array.isArray(p.switches)) { errors.push(`${id}: switches must be a list`); return; }
    const missing = REQUIRED[p.type].filter((k) => p[k] === undefined);
    if (missing.length) { errors.push(`${id}: missing ${missing.join(', ')}`); return; }
    if (p.type === 'flipper' && !['left', 'right'].includes(p.side)) errors.push(`${id}: side must be left or right`);
    if (p.type === 'button' && !idOk(p.tag)) errors.push(`${id}: bad tag`);
    for (const k of NUMERIC) {
      if (p[k] === undefined) continue;
      if (!isNum(p[k])) { errors.push(`${id}: ${k} must be a finite number`); continue; }
      if (POSITIVE.includes(k) && p[k] <= 0) errors.push(`${id}: ${k} must be more than zero`);
      if (k === 'pulseMs' && (!Number.isSafeInteger(p[k]) || p[k] < MIN_PULSE_MS || p[k] > MAX_PULSE_MS)) {
        errors.push(`${id}: pulseMs must be a whole number between ${MIN_PULSE_MS} and ${MAX_PULSE_MS} ms`);
      }
    }
    if (p.x !== undefined && isNum(p.x) && isNum(p.y) && pfW !== null && pfL !== null) {
      const r = isNum(p.diameter) && p.diameter > 0 ? p.diameter / 2 : 0;
      if (p.x - r < 0 || p.x + r > pfW || p.y - r < 0 || p.y + r > pfL) errors.push(`${id}: off the playfield`);
    }
    if (p.switch !== undefined) claim('switch', p.switch, id);
    if (Array.isArray(p.switches)) p.switches.forEach((s) => claim('switch', s, id));
    for (const k of ['coil', 'mainCoil', 'holdCoil']) if (p[k] !== undefined) claim('coil', p[k], id);
    if (p.light !== undefined) claim('light', p.light, id);
  });

  const of = (t) => m.parts.filter((p) => isObject(p) && p.type === t);
  const troughs = of('trough');
  if (troughs.length !== 1) errors.push('Need exactly one trough');
  if (of('plunger').length !== 1) errors.push('Need exactly one plunger');
  if (!of('button').some((b) => b.tag === 'start')) errors.push('Need a start button');
  const trough = troughs[0];
  if (trough && Array.isArray(trough.switches) && isInt(m.game.ballsInstalled) && m.game.ballsInstalled > 0
    && trough.switches.length < m.game.ballsInstalled) {
    errors.push(`Trough holds ${trough.switches.length} balls, machine has ${m.game.ballsInstalled}`);
  }

  const bumpers = of('bumper');
  const ruleIds = new Set(), triggers = new Set();
  m.rules.forEach((r, i) => {
    if (!isObject(r)) { errors.push(`rule ${i + 1} must be an object`); return; }
    const id = typeof r.id === 'string' ? r.id : `rule ${i + 1}`;
    if (!idOk(r.id)) errors.push(`Bad rule id "${String(r.id)}" (use a-z, 0-9, _)`);
    else if (ruleIds.has(r.id)) errors.push(`Duplicate rule id "${r.id}"`);
    if (typeof r.id === 'string') ruleIds.add(r.id);
    const knownBumper = typeof r.when === 'string' && bumpers.some((p) => p.id === r.when);
    if (!knownBumper) errors.push(`${id}: "${String(r.when)}" is not a bumper`);
    else if (triggers.has(r.when)) errors.push(`${id}: ${r.when} already has a rule`);
    else triggers.add(r.when);
    if (!isInt(r.addScore) || r.addScore < 0) errors.push(`${id}: points must be a whole number, 0 or more`);
  });
  if (errors.length) return { errors, warnings };

  const names = switchList(m).map((s) => s.id);
  names.filter((n, i) => names.indexOf(n) !== i).forEach((n) => errors.push(`Two switches would be named "${n}"`));

  const active = m.initialState.activeSwitches;
  const seen = new Set();
  active.forEach((s, i) => {
    if (typeof s !== 'string') { errors.push(`Initial state: switch ids must be strings (entry ${i + 1})`); return; }
    if (!names.includes(s)) errors.push(`Initial state: no switch "${s}"`);
    if (seen.has(s)) errors.push(`Initial state: duplicate switch "${s}"`);
    seen.add(s);
  });
  if (trough) {
    const troughIds = trough.switches.map((_, i) => `${trough.id}_${i + 1}`);
    const home = troughIds.filter((id) => seen.has(id)).length;
    const installed = m.game.ballsInstalled;
    if (home === 0) errors.push(`Trough ${trough.id} starts with no balls; close at least one trough switch`);
    else if (home > installed) errors.push(`Trough ${trough.id} starts with ${home} balls, machine has ${installed} installed`);
    else if (home !== installed) warnings.push(`${home} of ${installed} balls start in the trough`);
  }

  bumpers.forEach((a, i) => bumpers.slice(i + 1).forEach((b) => {
    const gap = Math.hypot(a.x - b.x, a.y - b.y) - (a.diameter + b.diameter) / 2;
    if (gap < 0) errors.push(`${a.id} and ${b.id} overlap`);
    else if (gap < BALL_DIAMETER * 1.25) warnings.push(`${a.id} to ${b.id} gap is ${inch(gap)}: ball may stick`);
  }));
  const l = of('flipper').find((f) => f.side === 'left');
  const r = of('flipper').find((f) => f.side === 'right');
  if (l && r) {
    const gap = flipperTip(r).x - flipperTip(l).x;
    if (gap < BALL_DIAMETER) warnings.push(`Flipper tip gap ${inch(gap)} is smaller than the ball`);
  }
  return { errors, warnings };
}
