// Pure v1 -> v2 migration. Does not mutate the input project.

import { validate } from '../machine.js';

const LEGACY_TYPES = ['bumper', 'flipper', 'plunger', 'trough', 'button'];
const GEOMETRY_FIELDS = new Set(['x', 'y', 'batLength', 'restAngle', 'diameter', 'laneWidth', 'drainWidth']);

const clone = (value) => {
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) out[key] = clone(value[key]);
    return out;
  }
  return value;
};

const placeholder = (value, note) => ({ value, source: 'placeholder', note });

function placementFor(part) {
  return {
    x: placeholder(part.x, 'migrated from v1 x; placeholder until confirmed'),
    y: placeholder(part.y, 'migrated from v1 y; placeholder until confirmed'),
    rotation: placeholder(0, 'v1 had no rotation; placeholder until confirmed'),
    face: 'top',
    mirror: part.type === 'flipper' && part.side === 'right',
  };
}

function flipperEnvelope(part) {
  return {
    kind: 'sweep',
    pivot: {
      x: placeholder(0, 'profile pivot at origin; placeholder'),
      y: placeholder(0, 'profile pivot at origin; placeholder'),
    },
    restAngle: placeholder(part.restAngle, 'migrated from v1 restAngle; placeholder until confirmed'),
    raisedAngle: null,
    radius: placeholder(part.batLength, 'migrated from v1 batLength; placeholder until confirmed'),
  };
}

const CAPABILITIES = {
  bumper: { switch: true, coil: true, light: true },
  flipper: { switch: true, coil: true, light: false },
  plunger: { switch: true, coil: false, light: false },
  trough: { switch: true, coil: true, light: false },
  button: { switch: true, coil: false, light: false },
};

const LABELS = {
  bumper: 'Legacy v1 bumper',
  flipper: 'Legacy v1 flipper',
  plunger: 'Legacy v1 plunger',
  trough: 'Legacy v1 trough',
  button: 'Legacy v1 button',
};

const ORIGINS = {
  bumper: 'center',
  flipper: 'pivot',
  plunger: 'reference',
  trough: 'reference',
  button: 'center',
};

function capabilitiesFor(type, parts) {
  const caps = { ...CAPABILITIES[type] };
  for (const part of parts) {
    if (Object.prototype.hasOwnProperty.call(part, 'switch') || Array.isArray(part.switches)) caps.switch = true;
    if (['coil', 'mainCoil', 'holdCoil'].some((k) => Object.prototype.hasOwnProperty.call(part, k))) caps.coil = true;
    if (Object.prototype.hasOwnProperty.call(part, 'light')) caps.light = true;
  }
  return caps;
}

function legacyProfile(type, sample, partsOfType) {
  const base = {
    type,
    label: LABELS[type],
    make: 'purchased',
    origin: ORIGINS[type],
    capabilities: capabilitiesFor(type, partsOfType),
  };
  if (type === 'bumper') {
    return {
      ...base,
      footprint: {
        shape: 'circle',
        diameter: placeholder(sample.diameter, 'migrated from v1 diameter; placeholder until confirmed'),
      },
      mounting: null,
      clearance: null,
      movingEnvelope: null,
    };
  }
  if (type === 'flipper') {
    return { ...base, footprint: null, mounting: null, clearance: null, movingEnvelope: flipperEnvelope(sample) };
  }
  if (type === 'plunger' || type === 'trough') {
    const field = type === 'plunger' ? 'laneWidth' : 'drainWidth';
    return {
      ...base,
      footprint: {
        shape: 'rect',
        width: placeholder(sample[field], `width migrated from v1 ${field}; length unknown; placeholder until confirmed`),
        length: null,
      },
      mounting: null,
      clearance: null,
      movingEnvelope: null,
    };
  }
  return { ...base, footprint: null, mounting: null, clearance: null, movingEnvelope: null };
}

function overridesFor(part, sample) {
  if (part.type === 'bumper') {
    if (part.diameter === sample.diameter) return undefined;
    return {
      footprint: {
        shape: 'circle',
        diameter: placeholder(part.diameter, 'migrated from v1 diameter; placeholder until confirmed'),
      },
    };
  }
  if (part.type === 'flipper') {
    if (part.restAngle === sample.restAngle && part.batLength === sample.batLength) return undefined;
    return { movingEnvelope: flipperEnvelope(part) };
  }
  if (part.type === 'plunger' || part.type === 'trough') {
    const field = part.type === 'plunger' ? 'laneWidth' : 'drainWidth';
    if (part[field] === sample[field]) return undefined;
    return {
      footprint: {
        shape: 'rect',
        width: placeholder(part[field], `width migrated from v1 ${field}; length unknown; placeholder until confirmed`),
        length: null,
      },
    };
  }
  return undefined;
}

function migratePart(part, sample) {
  const out = { id: part.id, type: part.type, profile: `legacy_${part.type}_v1` };
  if (Object.prototype.hasOwnProperty.call(part, 'side')) out.side = part.side;
  if (Object.prototype.hasOwnProperty.call(part, 'x') && Object.prototype.hasOwnProperty.call(part, 'y')) {
    out.placement = placementFor(part);
  }
  const overrides = overridesFor(part, sample);
  if (overrides) out.overrides = overrides;
  for (const key of Object.keys(part)) {
    if (key === 'id' || key === 'type' || key === 'profile' || key === 'side' || GEOMETRY_FIELDS.has(key)) continue;
    out[key] = clone(part[key]);
  }
  return out;
}

export function migrateV1(project) {
  const validation = validate(project);
  if (validation.errors.length) {
    throw new Error(`Invalid v1 project: ${validation.errors.join('; ')}`);
  }

  const board = { datum: 'top-bottom-left' };
  if (typeof project.origin === 'string') board.datumNote = project.origin;
  board.outline = {
    kind: 'rect',
    width: placeholder(project.playfield.width, 'migrated from v1 playfield.width; placeholder until confirmed'),
    length: placeholder(project.playfield.length, 'migrated from v1 playfield.length; placeholder until confirmed'),
  };
  board.thickness = null;

  const samples = {};
  const byType = {};
  for (const part of project.parts) {
    if (!samples[part.type]) samples[part.type] = part;
    if (!byType[part.type]) byType[part.type] = [];
    byType[part.type].push(part);
  }
  const profiles = {};
  for (const type of LEGACY_TYPES) {
    if (samples[type]) profiles[`legacy_${type}_v1`] = legacyProfile(type, samples[type], byType[type]);
  }

  const parts = project.parts.map((part) => migratePart(part, samples[part.type]));

  const out = {
    format: 'pinflow-machine',
    version: 2,
    name: project.name,
    units: project.units,
    board,
    game: clone(project.game),
    catalog: { profiles },
    parts,
    rules: clone(project.rules),
    initialState: clone(project.initialState),
  };
  return out;
}
