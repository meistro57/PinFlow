// Pure v2 part editing helpers for the catalog: add, remove, duplicate,
// mirror, rotate and group moves. Every operation validates before committing,
// so a failed edit leaves the project untouched.

import { validateV2 } from './validate.js';
import { boardExtents, footprintOffsetBounds, measureValue, shooterLane } from './geometry.js';
import { isScoringType } from './model.js';

export const SNAP_STEPS = [1, 0.5, 0.25, 0.125, 0.0625];
export const DEFAULT_SNAP = 0.125;
export const MIN_FOOTPRINT_GAP = 1.375;
const EPS = 1e-9;
const REQUIRED_PART_ERRORS = new Set(['Need exactly one trough', 'Need exactly one plunger', 'Need a start button']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (obj, key) => isObject(obj) && Object.prototype.hasOwnProperty.call(obj, key);
const round6 = (v) => Math.round(v * 1e6) / 1e6;

export function clone(value) {
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) out[key] = clone(value[key]);
    return out;
  }
  return value;
}

export const designMeasure = (value) => ({ value: round6(value), source: 'design' });

export function normalizeAngle(value) {
  let a = ((value % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return a === 0 ? 0 : round6(a);
}

export function snapTo(value, step) {
  return round6(Math.round(value / step) * step);
}

/** Nearest multiple of step inside [min, max], or null when no step fits. */
export function snapClamp(value, min, max, step) {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || !(step > 0)) return null;
  if (max < min - EPS) return null;
  const kMin = Math.ceil((min - EPS) / step);
  const kMax = Math.floor((max + EPS) / step);
  if (kMin > kMax) return null;
  const k = Math.min(kMax, Math.max(kMin, Math.round(value / step)));
  return round6(k * step);
}

function commit(project, draft) {
  for (const key of Object.keys(project)) {
    if (!has(draft, key)) delete project[key];
  }
  for (const key of Object.keys(draft)) project[key] = draft[key];
}

export function addedValidationErrors(beforeErrors, afterErrors) {
  const counts = new Map();
  for (const error of beforeErrors || []) counts.set(error, (counts.get(error) || 0) + 1);
  const added = [];
  for (const error of afterErrors || []) {
    const remaining = counts.get(error) || 0;
    if (remaining > 0) counts.set(error, remaining - 1);
    else added.push(error);
  }
  return added;
}

function finish(project, draft, result = {}, options = {}) {
  const beforeErrors = validateV2(project).errors;
  const validation = validateV2(draft);
  const newErrors = addedValidationErrors(beforeErrors, validation.errors);
  const blockedErrors = newErrors.filter((error) => !(options.allowNewError && options.allowNewError(error)));
  if (blockedErrors.length) {
    return { ok: false, error: blockedErrors[0], errors: blockedErrors };
  }
  commit(project, draft);
  return { ok: true, ...result };
}

function partProfile(project, part) {
  const profiles = project && isObject(project.catalog) ? project.catalog.profiles : null;
  if (!isObject(profiles) || typeof part.profile !== 'string' || !has(profiles, part.profile)) return null;
  return isObject(profiles[part.profile]) ? profiles[part.profile] : null;
}

export function catalogProfileForPart(project, part) {
  return partProfile(project, part);
}

export function ensureCatalogProfile(project, profileId, profileDefinition) {
  if (!isObject(project.catalog)) project.catalog = { profiles: {} };
  if (!isObject(project.catalog.profiles)) project.catalog.profiles = {};
  const profiles = project.catalog.profiles;
  const matches = (id) => has(profiles, id) && isObject(profiles[id]) && profiles[id].type === profileDefinition.type;
  if (matches(profileId)) return profileId;
  const fallback = `${profileId}_${profileDefinition.type}`;
  if (matches(fallback)) return fallback;
  const target = has(profiles, profileId) ? fallback : profileId;
  profiles[target] = clone(profileDefinition);
  return target;
}

export function catalogItemBlockReason(project, item) {
  if (!item) return 'Unknown catalog item';
  if (item.limitOne && Array.isArray(project.parts) && project.parts.some((p) => isObject(p) && p.type === item.type)) {
    return `Only one ${item.type} per table; one already exists`;
  }
  return null;
}

export function usedChannelSets(parts) {
  const used = { switch: new Set(), coil: new Set(), light: new Set() };
  for (const part of parts) {
    if (!isObject(part)) continue;
    if (Number.isSafeInteger(part.switch)) used.switch.add(part.switch);
    if (Number.isSafeInteger(part.coil)) used.coil.add(part.coil);
    if (Number.isSafeInteger(part.mainCoil)) used.coil.add(part.mainCoil);
    if (Number.isSafeInteger(part.holdCoil)) used.coil.add(part.holdCoil);
    if (Number.isSafeInteger(part.light)) used.light.add(part.light);
    if (Array.isArray(part.switches)) {
      for (const n of part.switches) if (Number.isSafeInteger(n)) used.switch.add(n);
    }
  }
  return used;
}

function allocateChannel(used, kind) {
  let n = 1;
  while (used[kind].has(n)) n += 1;
  used[kind].add(n);
  return n;
}

function uniquePartId(project, item) {
  const ids = new Set((project.parts || []).filter(isObject).map((p) => p.id));
  const base = item.idPrefix;
  if (item.numberIds) {
    let n = 1;
    while (ids.has(`${base}_${n}`)) n += 1;
    return `${base}_${n}`;
  }
  if (!ids.has(base)) return base;
  let n = 2;
  while (ids.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

function uniqueRuleId(project, base) {
  const ids = new Set((project.rules || []).filter(isObject).map((r) => r.id));
  if (!ids.has(base)) return base;
  let n = 2;
  while (ids.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

function uniqueCopyId(project, base) {
  const ids = new Set((project.parts || []).filter(isObject).map((p) => p.id));
  if (!ids.has(base)) return base;
  let n = 2;
  while (ids.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

export function partSwitchIds(part) {
  if (!isObject(part) || typeof part.id !== 'string') return [];
  if (part.type === 'flipper') return [`${part.id}_flipper`];
  if (part.type === 'plunger') return [`${part.id}_lane`];
  if (part.type === 'trough') {
    return Array.isArray(part.switches) ? part.switches.map((_, i) => `${part.id}_${i + 1}`) : [];
  }
  if (part.type === 'slingshot') return [`${part.id}_switch`];
  return [part.id];
}

function buildPart(draft, item, profileId, profileDefinition) {
  const used = usedChannelSets(draft.parts || []);
  const part = { id: uniquePartId(draft, item), type: item.type, profile: profileId };
  if (item.type === 'flipper') {
    part.side = item.side === 'right' ? 'right' : 'left';
    part.switch = allocateChannel(used, 'switch');
    part.mainCoil = allocateChannel(used, 'coil');
    part.holdCoil = allocateChannel(used, 'coil');
    part.pulseMs = 20;
  } else if (item.type === 'bumper') {
    part.switch = allocateChannel(used, 'switch');
    part.coil = allocateChannel(used, 'coil');
    part.light = allocateChannel(used, 'light');
    part.pulseMs = 20;
  } else if (item.type === 'slingshot') {
    part.switch = allocateChannel(used, 'switch');
    part.coil = allocateChannel(used, 'coil');
    part.pulseMs = 20;
  } else if (item.type === 'target') {
    part.switch = allocateChannel(used, 'switch');
  } else if (item.type === 'rollover') {
    part.switch = allocateChannel(used, 'switch');
    if (isObject(profileDefinition.capabilities) && profileDefinition.capabilities.light === true) {
      part.light = allocateChannel(used, 'light');
    }
  } else if (item.type === 'plunger') {
    part.switch = allocateChannel(used, 'switch');
  } else if (item.type === 'trough') {
    const installed = draft.game && Number.isSafeInteger(draft.game.ballsInstalled) && draft.game.ballsInstalled > 0
      ? draft.game.ballsInstalled : 3;
    part.switches = Array.from({ length: installed }, () => allocateChannel(used, 'switch'));
    part.coil = allocateChannel(used, 'coil');
    part.pulseMs = 20;
  } else if (item.type === 'button') {
    part.tag = item.tag && /^[a-z][a-z0-9_]*$/.test(item.tag) ? item.tag : 'start';
    part.switch = allocateChannel(used, 'switch');
  } else {
    part.switch = allocateChannel(used, 'switch');
  }
  const placement = {
    x: designMeasure(0),
    y: designMeasure(0),
    rotation: designMeasure(0),
    face: 'top',
    mirror: item.mirror === true,
  };
  part.placement = placement;
  return part;
}

function boardSize(project) {
  const extents = boardExtents(project.board);
  return extents ? { width: extents.width, length: extents.length } : null;
}

function offsetBounds(project, part) {
  const bounds = footprintOffsetBounds(project, part);
  if (bounds) return bounds;
  return { minX: -0.3, maxX: 0.3, minY: -0.3, maxY: 0.3 };
}

function boundsForPart(project, part, xOverride, yOverride) {
  const x = xOverride !== undefined ? xOverride : measureValue(part.placement && part.placement.x);
  const y = yOverride !== undefined ? yOverride : measureValue(part.placement && part.placement.y);
  if (x === null || y === null) return null;
  if (part.placement && measureValue(part.placement.rotation) === null) return null;
  const b = offsetBounds(project, part);
  return { minX: x + b.minX, maxX: x + b.maxX, minY: y + b.minY, maxY: y + b.maxY };
}

function boundsOverlap(a, b) {
  return a.minX < b.maxX - EPS && a.maxX > b.minX + EPS && a.minY < b.maxY - EPS && a.maxY > b.minY + EPS;
}

function boundsOverlapWithGap(a, b, gap) {
  return a.minX - gap < b.maxX - EPS && a.maxX + gap > b.minX + EPS
    && a.minY - gap < b.maxY - EPS && a.maxY + gap > b.minY + EPS;
}

function laneObstacle(project) {
  const lane = shooterLane(project);
  return lane ? { minX: lane.minX, maxX: lane.maxX, minY: lane.minY, maxY: lane.maxY } : null;
}

function overlapsLane(bounds, lane) {
  return !!lane && bounds.minX < lane.maxX - EPS && bounds.maxX > lane.minX + EPS
    && bounds.minY < lane.maxY - EPS && bounds.maxY > lane.minY + EPS;
}

function existingBounds(project, excludeIds = new Set()) {
  const out = [];
  for (const part of project.parts || []) {
    if (!isObject(part) || excludeIds.has(part.id)) continue;
    if (!isObject(part.placement)) continue;
    const b = boundsForPart(project, part);
    if (b) out.push(b);
  }
  return out;
}

function fitPartInsideBoard(draft, part, step) {
  if (!isObject(part) || !isObject(part.placement)) return true;
  const x = measureValue(part.placement.x);
  const y = measureValue(part.placement.y);
  if (x === null || y === null) return true;
  const dims = boardSize(draft);
  if (!dims) return false;
  const b = offsetBounds(draft, part);
  const minX = -b.minX;
  const maxX = dims.width - b.maxX;
  const minY = -b.minY;
  const maxY = dims.length - b.maxY;
  let nx = snapClamp(x, minX, maxX, step);
  let ny = snapClamp(y, minY, maxY, step);
  if (nx === null) nx = snapClamp(x, minX, maxX, 0.0625);
  if (ny === null) ny = snapClamp(y, minY, maxY, 0.0625);
  if (nx === null || ny === null) return false;
  if (Math.abs(nx - x) > EPS || Math.abs(ny - y) > EPS) {
    part.placement.x = designMeasure(nx);
    part.placement.y = designMeasure(ny);
  }
  return true;
}

function findClearPosition(draft, part, step, options = {}) {
  const dims = boardSize(draft);
  if (!dims) return null;
  if (!fitPartInsideBoard(draft, part, step)) return null;
  const b = offsetBounds(draft, part);
  const minX = -b.minX;
  const maxX = dims.width - b.maxX;
  const minY = -b.minY;
  const maxY = dims.length - b.maxY;
  if (maxX < minX - EPS || maxY < minY - EPS) return null;
  const stepToUse = SNAP_STEPS.includes(step) ? step : 0.0625;
  const grid = (min, max, s) => {
    const kMin = Math.ceil((min - EPS) / s);
    const kMax = Math.floor((max + EPS) / s);
    const values = [];
    for (let k = kMin; k <= kMax; k += 1) values.push(round6(k * s));
    return values;
  };
  let xs = grid(minX, maxX, stepToUse);
  let ys = grid(minY, maxY, stepToUse);
  if (!xs.length || !ys.length) {
    xs = grid(minX, maxX, 0.0625);
    ys = grid(minY, maxY, 0.0625);
  }
  if (!xs.length || !ys.length) return null;
  const desiredX = dims.width / 2 - (b.minX + b.maxX) / 2;
  const desiredY = dims.length / 2 - (b.minY + b.maxY) / 2;
  xs = [...xs].sort((a, c) => Math.abs(a - desiredX) - Math.abs(c - desiredX));
  ys = [...ys].sort((a, c) => Math.abs(a - desiredY) - Math.abs(c - desiredY));
  const occupied = existingBounds(draft);
  const lane = laneObstacle(draft);
  const baseline = validateV2(draft);
  const baselineErrors = baseline.errors;
  const baselineWarnings = new Set(baseline.warnings);
  const candidate = { ...part, placement: { ...part.placement } };
  const activeSwitchNames = Array.isArray(options.activeSwitchNames) ? options.activeSwitchNames : [];
  const addedSwitches = [];
  let createdState = false;
  if (activeSwitchNames.length) {
    if (!isObject(draft.initialState)) {
      draft.initialState = { activeSwitches: [] };
      createdState = true;
    } else if (!Array.isArray(draft.initialState.activeSwitches)) {
      draft.initialState.activeSwitches = [];
    }
    for (const name of activeSwitchNames) {
      if (!draft.initialState.activeSwitches.includes(name)) {
        draft.initialState.activeSwitches.push(name);
        addedSwitches.push(name);
      }
    }
  }
  draft.parts.push(candidate);
  try {
    for (const gap of [MIN_FOOTPRINT_GAP, 0]) {
      let tries = 0;
      let firstValid = null;
      search: for (const y of ys) {
        for (const x of xs) {
          const abs = {
            minX: x + b.minX, maxX: x + b.maxX,
            minY: y + b.minY, maxY: y + b.maxY,
          };
          if (overlapsLane(abs, lane)) continue;
          if (occupied.some((o) => boundsOverlapWithGap(abs, o, gap))) continue;
          candidate.placement.x = designMeasure(x);
          candidate.placement.y = designMeasure(y);
          tries += 1;
          if (tries > 4000) break search;
          const validation = validateV2(draft);
          if (addedValidationErrors(baselineErrors, validation.errors).length) continue;
          if (!firstValid) firstValid = { x, y };
          if (validation.warnings.every((w) => baselineWarnings.has(w))) return { x, y };
        }
      }
      if (firstValid) return firstValid;
    }
  } finally {
    draft.parts.pop();
    if (addedSwitches.length && isObject(draft.initialState) && Array.isArray(draft.initialState.activeSwitches)) {
      draft.initialState.activeSwitches = draft.initialState.activeSwitches.filter((name) => !addedSwitches.includes(name));
    }
    if (createdState) delete draft.initialState;
  }
  return null;
}

function addRuleForPart(draft, part) {
  if (!isScoringType(part.type)) return null;
  const rule = { id: uniqueRuleId(draft, `${part.id}_score`), when: part.id, addScore: 100 };
  draft.rules.push(rule);
  return rule;
}

export function ruleForPart(project, id) {
  if (!isObject(project) || !Array.isArray(project.rules)) return null;
  return project.rules.find((rule) => isObject(rule) && rule.when === id) || null;
}

export function addPartRule(project, id, addScore = 100) {
  const draft = clone(project);
  if (!Array.isArray(draft.rules)) draft.rules = [];
  const part = Array.isArray(draft.parts) ? draft.parts.find((p) => isObject(p) && p.id === id) : null;
  if (!part) return { ok: false, error: 'Pick a part to score' };
  if (!isScoringType(part.type)) return { ok: false, error: `${part.type} parts cannot score` };
  if (ruleForPart(draft, id)) return { ok: false, error: `${id} already has a rule` };
  if (!Number.isSafeInteger(addScore) || addScore < 0) return { ok: false, error: 'Enter a whole number of points, 0 or more' };
  const rule = { id: uniqueRuleId(draft, `${id}_score`), when: id, addScore };
  draft.rules.push(rule);
  return finish(project, draft, { ruleId: rule.id });
}

export function setPartRuleScore(project, id, addScore) {
  if (!Number.isSafeInteger(addScore) || addScore < 0) return { ok: false, error: 'Enter a whole number of points, 0 or more' };
  const draft = clone(project);
  const rule = Array.isArray(draft.rules) ? draft.rules.find((r) => isObject(r) && r.when === id) : null;
  if (!rule) return { ok: false, error: `${id} has no scoring rule` };
  rule.addScore = addScore;
  return finish(project, draft, { ruleId: rule.id });
}

export function removePartRule(project, id) {
  const draft = clone(project);
  if (!Array.isArray(draft.rules)) return { ok: false, error: `${id} has no scoring rule` };
  const before = draft.rules.length;
  draft.rules = draft.rules.filter((rule) => !(isObject(rule) && rule.when === id));
  if (draft.rules.length === before) return { ok: false, error: `${id} has no scoring rule` };
  return finish(project, draft, { removed: [id] });
}

function addActiveSwitchNames(draft, names) {
  if (!Array.isArray(names) || !names.length) return;
  if (!isObject(draft.initialState)) draft.initialState = { activeSwitches: [] };
  if (!Array.isArray(draft.initialState.activeSwitches)) draft.initialState.activeSwitches = [];
  for (const name of names) {
    if (!draft.initialState.activeSwitches.includes(name)) draft.initialState.activeSwitches.push(name);
  }
}

export function addCatalogPart(project, item, profileDefinition, options = {}) {
  if (!item || !profileDefinition) return { ok: false, error: 'Unknown catalog part' };
  const draft = clone(project);
  if (!Array.isArray(draft.parts)) draft.parts = [];
  if (!Array.isArray(draft.rules)) draft.rules = [];
  const blocked = catalogItemBlockReason(draft, item);
  if (blocked) return { ok: false, error: blocked };
  const profileId = ensureCatalogProfile(draft, item.profile, profileDefinition);
  const part = buildPart(draft, item, profileId, profileDefinition);
  const activeSwitchNames = part.type === 'trough' ? partSwitchIds(part) : [];
  const step = SNAP_STEPS.includes(options.step) ? options.step : 0.0625;
  let position = null;
  if (Number.isFinite(options.x) && Number.isFinite(options.y)) {
    part.placement.x = designMeasure(options.x);
    part.placement.y = designMeasure(options.y);
    if (isObject(options.rotation) || Number.isFinite(options.rotation)) {
      const rotation = isObject(options.rotation) ? options.rotation : designMeasure(options.rotation);
      part.placement.rotation = clone(rotation);
    }
    if (typeof options.mirror === 'boolean') part.placement.mirror = options.mirror;
    const dims = boardSize(draft);
    if (!dims) return { ok: false, error: 'This table has no board outline' };
    const b = offsetBounds(draft, part);
    const nx = snapClamp(options.x, -b.minX, dims.width - b.maxX, step)
      ?? snapClamp(options.x, -b.minX, dims.width - b.maxX, 0.0625);
    const ny = snapClamp(options.y, -b.minY, dims.length - b.maxY, step)
      ?? snapClamp(options.y, -b.minY, dims.length - b.maxY, 0.0625);
    if (nx === null || ny === null) return { ok: false, error: 'That spot is off the playfield' };
    position = { x: nx, y: ny };
  } else {
    position = findClearPosition(draft, part, step, { activeSwitchNames });
    if (!position) return { ok: false, error: 'There is no clear spot for a new part on this table' };
  }
  part.placement.x = designMeasure(position.x);
  part.placement.y = designMeasure(position.y);
  draft.parts.push(part);
  const rule = addRuleForPart(draft, part);
  addActiveSwitchNames(draft, activeSwitchNames);
  const result = finish(project, draft, { id: part.id, profileId, ruleId: rule ? rule.id : null });
  return result;
}

export function removeParts(project, ids) {
  const remove = new Set(Array.isArray(ids) ? ids : [ids]);
  if (!remove.size) return { ok: false, error: 'Nothing selected' };
  const draft = clone(project);
  const removed = draft.parts.filter((p) => isObject(p) && remove.has(p.id));
  if (!removed.length) return { ok: false, error: 'Nothing selected' };
  const removedIds = new Set(removed.map((p) => p.id));
  const removedSwitches = new Set(removed.flatMap(partSwitchIds));
  const touchedProfiles = new Set(removed.map((p) => p.profile).filter((id) => typeof id === 'string'));
  draft.parts = draft.parts.filter((p) => !(isObject(p) && removedIds.has(p.id)));
  draft.rules = draft.rules.filter((r) => !(isObject(r) && removedIds.has(r.when)));
  if (isObject(draft.initialState) && Array.isArray(draft.initialState.activeSwitches)) {
    draft.initialState.activeSwitches = draft.initialState.activeSwitches.filter((id) => !removedSwitches.has(id));
  }
  if (isObject(draft.catalog) && isObject(draft.catalog.profiles)) {
    const stillUsed = new Set(draft.parts.map((p) => p && p.profile).filter((id) => typeof id === 'string'));
    for (const pid of touchedProfiles) {
      if (!stillUsed.has(pid)) delete draft.catalog.profiles[pid];
    }
  }
  return finish(project, draft, { removed: [...removedIds] }, {
    allowNewError: (error) => REQUIRED_PART_ERRORS.has(error),
  });
}

function reassignWiring(part, used) {
  if (has(part, 'switch')) part.switch = allocateChannel(used, 'switch');
  if (has(part, 'switches')) {
    const count = Array.isArray(part.switches) ? part.switches.length : 0;
    part.switches = Array.from({ length: count }, () => allocateChannel(used, 'switch'));
  }
  for (const key of ['coil', 'mainCoil', 'holdCoil']) {
    if (has(part, key)) part[key] = allocateChannel(used, 'coil');
  }
  if (has(part, 'light')) part.light = allocateChannel(used, 'light');
}

function findGroupOffset(draft, clones, step) {
  const dims = boardSize(draft);
  if (!dims) return null;
  const base = clones.map((part) => {
    const x = isObject(part.placement) ? measureValue(part.placement.x) : null;
    const y = isObject(part.placement) ? measureValue(part.placement.y) : null;
    const b = offsetBounds(draft, part);
    return { part, x, y, b };
  });
  const placed = base.filter((entry) => entry.x !== null && entry.y !== null);
  if (!placed.length) return { dx: 0, dy: 0 };
  let minX = -Infinity;
  let maxX = Infinity;
  let minY = -Infinity;
  let maxY = Infinity;
  for (const entry of placed) {
    minX = Math.max(minX, -entry.x - entry.b.minX);
    maxX = Math.min(maxX, dims.width - entry.x - entry.b.maxX);
    minY = Math.max(minY, -entry.y - entry.b.minY);
    maxY = Math.min(maxY, dims.length - entry.y - entry.b.maxY);
  }
  if (minX > maxX + EPS || minY > maxY + EPS) return null;
  const cloneIds = new Set(clones.map((p) => p.id));
  const obstacles = existingBounds(draft, cloneIds);
  const lane = laneObstacle(draft);
  const candidateSteps = [step, 0.25, 0.125, 0.0625].filter((s, i, arr) => SNAP_STEPS.includes(s) && arr.indexOf(s) === i);
  for (const gap of [MIN_FOOTPRINT_GAP, 0]) {
    for (const s of candidateSteps) {
      const kxMin = Math.ceil((minX - EPS) / s);
      const kxMax = Math.floor((maxX + EPS) / s);
      const kyMin = Math.ceil((minY - EPS) / s);
      const kyMax = Math.floor((maxY + EPS) / s);
      if (kxMin > kxMax || kyMin > kyMax) continue;
      const xs = [];
      for (let k = kxMin; k <= kxMax; k += 1) xs.push(round6(k * s));
      const ys = [];
      for (let k = kyMin; k <= kyMax; k += 1) ys.push(round6(k * s));
      xs.sort((a, b) => Math.abs(a - s) - Math.abs(b - s));
      ys.sort((a, b) => Math.abs(a) - Math.abs(b));
      let tried = 0;
      search: for (const dy of ys) {
        for (const dx of xs) {
          tried += 1;
          if (tried > 2500) break search;
          if (Math.abs(dx) < EPS && Math.abs(dy) < EPS) continue;
          const bad = placed.some((entry) => {
            const abs = {
              minX: entry.x + dx + entry.b.minX, maxX: entry.x + dx + entry.b.maxX,
              minY: entry.y + dy + entry.b.minY, maxY: entry.y + dy + entry.b.maxY,
            };
            if (overlapsLane(abs, lane)) return true;
            return obstacles.some((o) => boundsOverlapWithGap(abs, o, gap));
          });
          if (bad) continue;
          return { dx, dy };
        }
      }
    }
  }
  return null;
}

export function duplicateParts(project, ids, options = {}) {
  const selected = new Set(Array.isArray(ids) ? ids : [ids]);
  if (!selected.size) return { ok: false, error: 'Nothing selected' };
  const draft = clone(project);
  const originals = draft.parts.filter((p) => isObject(p) && selected.has(p.id));
  if (!originals.length) return { ok: false, error: 'Nothing selected' };
  const used = usedChannelSets(draft.parts);
  const clones = [];
  for (const original of originals) {
    const copy = clone(original);
    copy.id = uniqueCopyId(draft, `${original.id}_copy`);
    reassignWiring(copy, used);
    if (isObject(copy.placement)) {
      const px = measureValue(copy.placement.x);
      const py = measureValue(copy.placement.y);
      if (px !== null && py !== null) {
        copy.placement.x = designMeasure(px);
        copy.placement.y = designMeasure(py);
      }
    }
    clones.push(copy);
  }
  const step = SNAP_STEPS.includes(options.step) ? options.step : 0.0625;
  // Push clones so footprint resolution sees their profiles; they are tracked separately.
  draft.parts.push(...clones);
  const offset = findGroupOffset(draft, clones, step);
  if (!offset) return { ok: false, error: 'There is no clear spot to duplicate the selection' };
  for (const copy of clones) {
    if (!isObject(copy.placement)) continue;
    const px = measureValue(copy.placement.x);
    const py = measureValue(copy.placement.y);
    if (px === null || py === null) continue;
    copy.placement.x = designMeasure(px + offset.dx);
    copy.placement.y = designMeasure(py + offset.dy);
  }
  for (const original of originals) {
    const sourceRules = draft.rules.filter((r) => isObject(r) && r.when === original.id);
    const copy = clones[originals.indexOf(original)];
    for (const rule of sourceRules) {
      const base = `${copy.id}_score`;
      draft.rules.push({
        ...clone(rule),
        id: uniqueRuleId(draft, base),
        when: copy.id,
      });
    }
  }
  const result = finish(project, draft, { ids: clones.map((p) => p.id) });
  return result;
}

export function mirrorParts(project, ids, options = {}) {
  const selected = new Set(Array.isArray(ids) ? ids : [ids]);
  if (!selected.size) return { ok: false, error: 'Nothing selected' };
  const draft = clone(project);
  const step = SNAP_STEPS.includes(options.step) ? options.step : 0.0625;
  const changed = [];
  for (const part of draft.parts) {
    if (!isObject(part) || !selected.has(part.id)) continue;
    if (!isObject(part.placement)) continue;
    part.placement.mirror = part.placement.mirror !== true;
    if (part.type === 'flipper' && (part.side === 'left' || part.side === 'right')) {
      part.side = part.side === 'left' ? 'right' : 'left';
    }
    if (!fitPartInsideBoard(draft, part, step)) return { ok: false, error: 'Cannot mirror this part inside the board' };
    changed.push(part.id);
  }
  if (!changed.length) return { ok: false, error: 'Nothing selected' };
  return finish(project, draft, { ids: changed });
}

function rotateOne(draft, part, angle, step) {
  if (!isObject(part) || !isObject(part.placement)) return false;
  if (measureValue(part.placement.rotation) === null) return false;
  part.placement.rotation = designMeasure(angle);
  return fitPartInsideBoard(draft, part, step);
}

export function rotateParts(project, ids, deltaDegrees, options = {}) {
  const selected = new Set(Array.isArray(ids) ? ids : [ids]);
  if (!selected.size) return { ok: false, error: 'Nothing selected' };
  if (!Number.isFinite(deltaDegrees)) return { ok: false, error: 'Enter a rotation in degrees' };
  const draft = clone(project);
  const step = SNAP_STEPS.includes(options.step) ? options.step : 0.0625;
  const changed = [];
  for (const part of draft.parts) {
    if (!isObject(part) || !selected.has(part.id)) continue;
    if (!isObject(part.placement) || measureValue(part.placement.rotation) === null) continue;
    const oldAngle = measureValue(part.placement.rotation);
    const angle = normalizeAngle(oldAngle + deltaDegrees);
    if (!rotateOne(draft, part, angle, step)) return { ok: false, error: 'Cannot rotate this part inside the board' };
    changed.push(part.id);
  }
  if (!changed.length) return { ok: false, error: 'Nothing selected' };
  return finish(project, draft, { ids: changed });
}

export function setPartRotation(project, id, angle, options = {}) {
  if (!Number.isFinite(angle)) return { ok: false, error: 'Enter a rotation in degrees' };
  const draft = clone(project);
  const part = draft.parts.find((p) => isObject(p) && p.id === id);
  if (!part || !isObject(part.placement)) return { ok: false, error: 'Pick a placed part to rotate' };
  const step = SNAP_STEPS.includes(options.step) ? options.step : 0.0625;
  part.placement.rotation = designMeasure(angle);
  if (!fitPartInsideBoard(draft, part, step)) return { ok: false, error: 'Cannot rotate this part inside the board' };
  return finish(project, draft, { ids: [id] });
}

/**
 * Clamp a shared translation for a group, keeping spacing fixed. The anchor's
 * resulting x/y is snapped onto the step grid, and the delta stops at the
 * board edge without changing the relative positions of the group.
 */
export function clampGroupDelta(project, ids, rawDx, rawDy, step = DEFAULT_SNAP, options = {}) {
  const list = Array.isArray(ids) ? ids : [ids];
  const dims = boardSize(project);
  if (!dims) return null;
  const base = isObject(options.basePositions) ? options.basePositions : null;
  const anchorId = options.anchorId && list.includes(options.anchorId) ? options.anchorId : list[0];
  const entries = [];
  for (const id of list) {
    const part = (project.parts || []).find((p) => isObject(p) && p.id === id);
    if (!part || !isObject(part.placement)) continue;
    const bx = base && isObject(base[id]) ? base[id].x : measureValue(part.placement.x);
    const by = base && isObject(base[id]) ? base[id].y : measureValue(part.placement.y);
    if (bx === null || by === null || measureValue(part.placement.rotation) === null) continue;
    const b = offsetBounds(project, part);
    entries.push({ id, bx, by, b });
  }
  if (!entries.length) return null;
  const anchor = entries.find((e) => e.id === anchorId) || entries[0];
  let minDx = -Infinity;
  let maxDx = Infinity;
  let minDy = -Infinity;
  let maxDy = Infinity;
  for (const e of entries) {
    minDx = Math.max(minDx, -e.bx - e.b.minX, -e.bx);
    maxDx = Math.min(maxDx, dims.width - e.bx - e.b.maxX, dims.width - e.bx);
    minDy = Math.max(minDy, -e.by - e.b.minY, -e.by);
    maxDy = Math.min(maxDy, dims.length - e.by - e.b.maxY, dims.length - e.by);
  }
  if (minDx > maxDx + EPS || minDy > maxDy + EPS) return null;
  if (options.exact) {
    const dx = snapClamp(rawDx, minDx, maxDx, 0.0625);
    const dy = snapClamp(rawDy, minDy, maxDy, 0.0625);
    if (dx === null || dy === null) return null;
    return { dx, dy };
  }
  const s = SNAP_STEPS.includes(step) ? step : DEFAULT_SNAP;
  const xRange = [anchor.bx + minDx, anchor.bx + maxDx];
  const yRange = [anchor.by + minDy, anchor.by + maxDy];
  let newAnchorX = snapClamp(anchor.bx + rawDx, xRange[0], xRange[1], s);
  let newAnchorY = snapClamp(anchor.by + rawDy, yRange[0], yRange[1], s);
  if (newAnchorX === null) newAnchorX = snapClamp(anchor.bx + rawDx, xRange[0], xRange[1], 0.0625);
  if (newAnchorY === null) newAnchorY = snapClamp(anchor.by + rawDy, yRange[0], yRange[1], 0.0625);
  if (newAnchorX === null || newAnchorY === null) return null;
  return { dx: round6(newAnchorX - anchor.bx), dy: round6(newAnchorY - anchor.by) };
}

export function moveParts(project, ids, dx, dy, options = {}) {
  const list = Array.isArray(ids) ? ids : [ids];
  if (!list.length) return { ok: false, error: 'Nothing selected' };
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { ok: false, error: 'Invalid move' };
  const draft = clone(project);
  const step = SNAP_STEPS.includes(options.step) ? options.step : DEFAULT_SNAP;
  const clamped = clampGroupDelta(draft, list, dx, dy, step, {
    anchorId: options.anchorId,
    exact: options.exact === true,
  });
  if (!clamped) return { ok: false, error: 'Cannot move this selection inside the board' };
  let moved = false;
  for (const id of list) {
    const part = draft.parts.find((p) => isObject(p) && p.id === id);
    if (!part || !isObject(part.placement)) continue;
    const x = measureValue(part.placement.x);
    const y = measureValue(part.placement.y);
    if (x === null || y === null) continue;
    const nx = round6(x + clamped.dx);
    const ny = round6(y + clamped.dy);
    if (Math.abs(nx - x) > EPS || Math.abs(ny - y) > EPS) moved = true;
    part.placement.x = designMeasure(nx);
    part.placement.y = designMeasure(ny);
  }
  if (!moved) return { ok: true, ids: [], moved: false };
  return finish(project, draft, { ids: list, moved: true, dx: clamped.dx, dy: clamped.dy });
}

export function setPartPosition(project, id, x, y, options = {}) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: 'Enter a placement' };
  const draft = clone(project);
  const part = draft.parts.find((p) => isObject(p) && p.id === id);
  if (!part || !isObject(part.placement)) return { ok: false, error: 'This part is not on the playfield' };
  const step = SNAP_STEPS.includes(options.step) ? options.step : 0.0625;
  part.placement.x = designMeasure(snapTo(x, step));
  part.placement.y = designMeasure(snapTo(y, step));
  return finish(project, draft, { ids: [id] });
}

export function setPartPlacementField(project, id, key, value, options = {}) {
  if (!['x', 'y', 'rotation'].includes(key)) return { ok: false, error: 'Unknown placement field' };
  if (!Number.isFinite(value)) return { ok: false, error: key === 'rotation' ? 'Enter a rotation in degrees' : 'Enter a length' };
  const draft = clone(project);
  const part = draft.parts.find((p) => isObject(p) && p.id === id);
  if (!part || !isObject(part)) return { ok: false, error: 'Pick a part to edit' };
  if (!isObject(part.placement)) part.placement = { x: null, y: null, rotation: null, face: 'top', mirror: false };
  if (key === 'rotation') part.placement.rotation = designMeasure(value);
  else {
    const step = SNAP_STEPS.includes(options.step) ? options.step : 0.0625;
    part.placement[key] = designMeasure(snapTo(value, step));
  }
  return finish(project, draft, { ids: [id] });
}

export function troughResizeNeeded(project, ballsInstalled) {
  if (!isObject(project) || !Array.isArray(project.parts)) return false;
  const trough = project.parts.find((part) => isObject(part) && part.type === 'trough');
  if (!trough || !Array.isArray(trough.switches)) return false;
  return trough.switches.length !== ballsInstalled;
}

export function setBallsInstalled(project, count, options = {}) {
  if (!Number.isSafeInteger(count) || count < 1) return { ok: false, error: 'Enter a whole number of balls, 1 or more' };
  const draft = clone(project);
  if (!isObject(draft.game)) draft.game = {};
  draft.game.ballsInstalled = count;
  const trough = Array.isArray(draft.parts)
    ? draft.parts.find((part) => isObject(part) && part.type === 'trough')
    : null;
  let resized = false;
  if (options.resizeTrough === true && trough) {
    if (!Array.isArray(trough.switches)) trough.switches = [];
    const current = trough.switches.length;
    if (count > current) {
      const used = usedChannelSets(draft.parts);
      const names = [];
      for (let i = current; i < count; i += 1) {
        trough.switches.push(allocateChannel(used, 'switch'));
        names.push(`${trough.id}_${i + 1}`);
      }
      addActiveSwitchNames(draft, names);
      resized = true;
    } else if (count < current) {
      trough.switches = trough.switches.slice(0, count);
      const removedNames = new Set(Array.from({ length: current - count }, (_, i) => `${trough.id}_${count + i + 1}`));
      if (isObject(draft.initialState) && Array.isArray(draft.initialState.activeSwitches)) {
        draft.initialState.activeSwitches = draft.initialState.activeSwitches.filter((id) => !removedNames.has(id));
      }
      resized = true;
    }
  }
  return finish(project, draft, { count, resized });
}
