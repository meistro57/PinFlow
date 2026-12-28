// PinFlow machine project: structure, checks and logical switch ids.
// Pure functions, no UI and no MPF. Lengths are inches. Format: docs/PROJECT-FORMAT.md

import { inch } from '../util.js';

export const BALL_DIAMETER = 1.0625; // 1-1/16"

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

/** Returns { errors, warnings }. Errors block export. */
export function validate(m) {
  const errors = [];
  const warnings = [];
  if (m.format !== 'pinflow-machine' || m.version !== 1) {
    return { errors: ['Not a PinFlow v1 machine file'], warnings };
  }
  if (!Array.isArray(m.parts) || !(m.playfield?.width > 0) || !(m.playfield?.length > 0)
    || !(Number.isInteger(m.game?.ballsPerGame) && m.game.ballsPerGame > 0)
    || !(Number.isInteger(m.game?.ballsInstalled) && m.game.ballsInstalled > 0)
    || !Array.isArray(m.rules) || !Array.isArray(m.initialState?.activeSwitches)) {
    return { errors: ['Machine file needs parts, rules, a playfield size, game settings and an initial state'], warnings };
  }
  const ids = new Set();
  const used = { switch: new Map(), coil: new Map(), light: new Map() };
  const claim = (kind, number, id) => {
    if (!Number.isInteger(number) || number < 0) errors.push(`${id}: bad ${kind} number ${number}`);
    else if (used[kind].has(number)) errors.push(`${id}: ${kind} ${number} already used by ${used[kind].get(number)}`);
    else used[kind].set(number, id);
  };

  for (const p of m.parts) {
    if (!/^[a-z][a-z0-9_]*$/.test(p.id ?? '')) errors.push(`Bad part id "${p.id}" (use a-z, 0-9, _)`);
    if (ids.has(p.id)) errors.push(`Duplicate part id "${p.id}"`);
    ids.add(p.id);
    if (!TYPES.includes(p.type)) { errors.push(`${p.id}: unknown type "${p.type}"`); continue; }
    const missing = REQUIRED[p.type].filter((k) => p[k] === undefined);
    if (p.type === 'trough' && !Array.isArray(p.switches)) { errors.push(`${p.id}: switches must be a list`); continue; }
    if (missing.length) { errors.push(`${p.id}: missing ${missing.join(', ')}`); continue; }
    if (p.type === 'flipper' && !['left', 'right'].includes(p.side)) errors.push(`${p.id}: side must be left or right`);
    if (p.type === 'button' && !/^[a-z][a-z0-9_]*$/.test(p.tag)) errors.push(`${p.id}: bad tag`);
    for (const k of ['x', 'y', 'batLength', 'restAngle', 'diameter', 'laneWidth', 'drainWidth', 'pulseMs']) {
      if (p[k] !== undefined && !Number.isFinite(p[k])) errors.push(`${p.id}: ${k} must be a number`);
    }
    if (p.x !== undefined) {
      const r = (p.diameter ?? 0) / 2;
      if (p.x - r < 0 || p.x + r > m.playfield.width || p.y - r < 0 || p.y + r > m.playfield.length) {
        errors.push(`${p.id}: off the playfield`);
      }
    }
    if (p.switch !== undefined) claim('switch', p.switch, p.id);
    (p.switches ?? []).forEach((s) => claim('switch', s, p.id));
    for (const k of ['coil', 'mainCoil', 'holdCoil']) if (p[k] !== undefined) claim('coil', p[k], p.id);
    if (p.light !== undefined) claim('light', p.light, p.id);
  }

  const of = (t) => m.parts.filter((p) => p.type === t);
  if (of('trough').length !== 1) errors.push('Need exactly one trough');
  if (of('plunger').length !== 1) errors.push('Need exactly one plunger');
  if (!of('button').some((b) => b.tag === 'start')) errors.push('Need a start button');
  const trough = of('trough')[0];
  if (trough?.switches && trough.switches.length < m.game.ballsInstalled) {
    errors.push(`Trough holds ${trough.switches.length} balls, machine has ${m.game.ballsInstalled}`);
  }
  const ruleIds = new Set(), triggers = new Set();
  for (const r of m.rules) {
    if (!/^[a-z][a-z0-9_]*$/.test(r.id ?? '')) errors.push(`Bad rule id "${r.id}" (use a-z, 0-9, _)`);
    if (ruleIds.has(r.id)) errors.push(`Duplicate rule id "${r.id}"`);
    ruleIds.add(r.id);
    if (!of('bumper').some((p) => p.id === r.when)) errors.push(`${r.id}: "${r.when}" is not a bumper`);
    else if (triggers.has(r.when)) errors.push(`${r.id}: ${r.when} already has a rule`);
    triggers.add(r.when);
    if (!Number.isInteger(r.addScore) || r.addScore < 0) errors.push(`${r.id}: points must be a whole number, 0 or more`);
  }
  if (errors.length) return { errors, warnings };

  const names = switchList(m).map((s) => s.id);
  names.filter((n, i) => names.indexOf(n) !== i).forEach((n) => errors.push(`Two switches would be named "${n}"`));
  m.initialState.activeSwitches.forEach((s) => { if (!names.includes(s)) errors.push(`Initial state: no switch "${s}"`); });
  const home = new Set(m.initialState.activeSwitches.filter((s) => s.startsWith(`${trough.id}_`))).size;
  if (home !== m.game.ballsInstalled) warnings.push(`${home} of ${m.game.ballsInstalled} balls start in the trough`);

  const bumpers = of('bumper');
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
