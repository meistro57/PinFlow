// App-owned part catalog. Profiles use placeholder geometry only: every measure
// is unverified until the designer confirms a source. Adding a part copies its
// profile into the project once and later additions reuse it.

const NOTE = 'catalog placeholder; confirm from a datasheet or measurement before fabrication';

const m = (value, note = NOTE) => ({ value, source: 'placeholder', note });
const p = (x, y) => ({ x: m(x), y: m(y) });

function circleShape(diameter) {
  return { shape: 'circle', diameter: m(diameter) };
}

function rectShape(width, length) {
  return { shape: 'rect', width: m(width), length: m(length) };
}

function hole(id, x, y, diameter, face = 'top') {
  return { id, x: m(x), y: m(y), diameter: m(diameter), kind: 'through', face };
}

function clearance(id, shape, reason) {
  return { id, shape, reason };
}

export const CATALOG_PROFILES = {
  bumper_standard_3in: {
    type: 'bumper',
    label: 'Standard 3 in bumper',
    make: 'purchased',
    origin: 'center',
    capabilities: { switch: true, coil: true, light: true },
    footprint: circleShape(3),
    mounting: {
      holes: [hole('mount_l', -1, 0, 0.15), hole('mount_r', 1, 0, 0.15)],
      cutouts: [],
    },
    clearance: {
      shapes: [clearance('ball_clearance', circleShape(4), 'placeholder ball/mechanism clearance')],
    },
    movingEnvelope: { kind: 'none' },
  },
  flipper_standard_3in: {
    type: 'flipper',
    label: 'Standard 3 in flipper',
    make: 'purchased',
    origin: 'pivot',
    capabilities: { switch: true, coil: true, light: false },
    footprint: {
      shape: 'polygon',
      points: [p(2.473076, -1.716506), p(2.723076, -1.283494), p(0.125, 0.216506), p(-0.125, -0.216506)],
    },
    mounting: {
      holes: [hole('pivot', 0, 0, 0.25)],
      cutouts: [],
    },
    clearance: null,
    movingEnvelope: {
      kind: 'sweep',
      pivot: p(0, 0),
      restAngle: m(-30),
      raisedAngle: m(30),
      radius: m(3),
    },
  },
  slingshot_standard: {
    type: 'slingshot',
    label: 'Standard slingshot',
    make: 'purchased',
    origin: 'mounting_center',
    capabilities: { switch: true, coil: true, light: false },
    footprint: {
      shape: 'polygon',
      points: [p(-1.5, -1), p(1.25, -0.75), p(0.35, 1.5)],
    },
    mounting: {
      holes: [hole('mount_left', -1.1, -0.6, 0.15, 'bottom'), hole('mount_right', 1.1, -0.6, 0.15, 'bottom')],
      cutouts: [{ id: 'arm_slot', shape: circleShape(0.4), face: 'top' }],
    },
    clearance: {
      shapes: [clearance('rubber_clearance', circleShape(4), 'placeholder rubber/mechanism clearance')],
    },
    movingEnvelope: null,
  },
  standup_target_standard: {
    type: 'target',
    label: 'Standard standup target',
    make: 'purchased',
    origin: 'reference',
    capabilities: { switch: true, coil: false, light: false },
    footprint: rectShape(1, 0.5),
    mounting: {
      holes: [hole('mount', 0, 0, 0.15)],
      cutouts: [],
    },
    clearance: {
      shapes: [clearance('front_clearance', rectShape(1, 1.5), 'placeholder target clearance')],
    },
    movingEnvelope: { kind: 'none' },
  },
  rollover_lane_standard: {
    type: 'rollover',
    label: 'Standard rollover lane',
    make: 'purchased',
    origin: 'reference',
    capabilities: { switch: true, coil: false, light: true },
    footprint: rectShape(1.5, 4),
    mounting: null,
    clearance: {
      shapes: [clearance('lane_clearance', rectShape(1.5, 4), 'placeholder ball passage clearance')],
    },
    movingEnvelope: { kind: 'none' },
  },
  plunger_standard: {
    type: 'plunger',
    label: 'Standard plunger',
    make: 'purchased',
    origin: 'reference',
    capabilities: { switch: true, coil: false, light: false },
    footprint: rectShape(1.5, 1),
    mounting: null,
    clearance: {
      shapes: [clearance('lane_clearance', rectShape(1.5, 4), 'placeholder lane clearance')],
    },
    movingEnvelope: null,
  },
  trough_standard_3ball: {
    type: 'trough',
    label: '3-ball trough',
    make: 'purchased',
    origin: 'reference',
    capabilities: { switch: true, coil: true, light: false },
    footprint: rectShape(5, 2),
    mounting: null,
    clearance: null,
    movingEnvelope: null,
  },
  start_button_standard: {
    type: 'button',
    label: 'Start button',
    make: 'purchased',
    origin: 'center',
    capabilities: { switch: true, coil: false, light: false },
    footprint: circleShape(1),
    mounting: { holes: [], cutouts: [] },
    clearance: null,
    movingEnvelope: { kind: 'none' },
  },
};

export const CATALOG_CATEGORIES = ['Flippers', 'Bumpers & slingshots', 'Targets & lanes', 'Plunger & trough', 'Controls'];

export const CATALOG_ITEMS = [
  { key: 'flipper_left', name: 'Left flipper', category: 'Flippers', type: 'flipper', profile: 'flipper_standard_3in', idPrefix: 'flipper_left', side: 'left', mirror: false, numberIds: true },
  { key: 'flipper_right', name: 'Right flipper', category: 'Flippers', type: 'flipper', profile: 'flipper_standard_3in', idPrefix: 'flipper_right', side: 'right', mirror: true, numberIds: true },
  { key: 'bumper', name: 'Bumper', category: 'Bumpers & slingshots', type: 'bumper', profile: 'bumper_standard_3in', idPrefix: 'bumper', numberIds: true },
  { key: 'slingshot_left', name: 'Left slingshot', category: 'Bumpers & slingshots', type: 'slingshot', profile: 'slingshot_standard', idPrefix: 'slingshot_left', mirror: false, numberIds: true },
  { key: 'slingshot_right', name: 'Right slingshot', category: 'Bumpers & slingshots', type: 'slingshot', profile: 'slingshot_standard', idPrefix: 'slingshot_right', mirror: true, numberIds: true },
  { key: 'standup_target', name: 'Standup target', category: 'Targets & lanes', type: 'target', profile: 'standup_target_standard', idPrefix: 'target', numberIds: true },
  { key: 'rollover_lane', name: 'Rollover lane', category: 'Targets & lanes', type: 'rollover', profile: 'rollover_lane_standard', idPrefix: 'rollover_lane', numberIds: true },
  { key: 'plunger', name: 'Plunger', category: 'Plunger & trough', type: 'plunger', profile: 'plunger_standard', idPrefix: 'plunger', numberIds: false, limitOne: true },
  { key: 'trough', name: 'Trough', category: 'Plunger & trough', type: 'trough', profile: 'trough_standard_3ball', idPrefix: 'trough', numberIds: false, limitOne: true },
  { key: 'start_button', name: 'Start button', category: 'Controls', type: 'button', profile: 'start_button_standard', idPrefix: 'start', tag: 'start', numberIds: false },
];

export function catalogItem(key) {
  return CATALOG_ITEMS.find((item) => item.key === key) || null;
}

export function catalogProfile(profileId) {
  return Object.prototype.hasOwnProperty.call(CATALOG_PROFILES, profileId) ? CATALOG_PROFILES[profileId] : null;
}
