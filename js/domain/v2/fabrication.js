// Pure v2 fabrication gate. Returns every blocking path and why; produces no output.

import { validateV2 } from './validate.js';

const BLOCKS = ['footprint', 'mounting', 'clearance', 'movingEnvelope'];
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const has = (obj, key) => obj !== null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
const measureValue = (measure) => {
  if (measure === null || measure === undefined) return null;
  if (typeof measure === 'number') return isNum(measure) ? measure : null;
  if (isObject(measure) && isNum(measure.value)) return measure.value;
  return null;
};

function collector() {
  const blockers = [];
  const seen = new Set();
  return {
    add(path, reason) {
      const key = `${path}\u0000${reason}`;
      if (seen.has(key)) return;
      seen.add(key);
      blockers.push({ path, reason });
    },
    addValidation(path, reason) {
      blockers.push({ path, reason });
    },
    result: blockers,
  };
}

function checkMeasure(m, path, { allowDesign = false, designReason = 'design source is not allowed here' } = {}, blockers, { positive = false } = {}) {
  if (m === null || m === undefined) {
    blockers.add(path, 'unknown (null) geometry blocks fabrication');
    return;
  }
  if (!isObject(m)) {
    blockers.add(path, 'invalid measure');
    return;
  }
  const value = measureValue(m);
  if (value === null) blockers.add(path, 'invalid measure value');
  else if (positive && value <= 0) blockers.add(path, 'dimension must be more than zero');
  if (!['placeholder', 'design', 'datasheet', 'measured'].includes(m.source)) {
    blockers.add(path, `unknown source "${String(m.source)}"`);
    return;
  }
  if (m.source === 'placeholder') {
    blockers.add(path, 'placeholder dimension blocks fabrication');
    return;
  }
  if (m.source === 'design' && !allowDesign) {
    blockers.add(path, designReason);
    return;
  }
  if ((m.source === 'datasheet' || m.source === 'measured')
    && (typeof m.reference !== 'string' || !m.reference.trim())) {
    blockers.add(path, `${m.source} requires a reference`);
  }
}

function checkShape(shape, path, ctx, blockers, block = null) {
  if (shape === null || shape === undefined) {
    blockers.add(path, 'unknown (null) geometry blocks fabrication');
    return;
  }
  if (!isObject(shape)) {
    blockers.add(path, 'invalid shape');
    return;
  }
  const blockPath = block || path;
  if (shape.shape === 'circle') {
    if (!has(shape, 'diameter')) blockers.add(`${path}.diameter`, 'missing diameter');
    else checkMeasure(shape.diameter, `${path}.diameter`, ctx, blockers, { positive: true });
    for (const k of ['x', 'y']) if (has(shape, k)) checkMeasure(shape[k], `${path}.${k}`, ctx, blockers);
    return;
  }
  if (shape.shape === 'rect') {
    for (const k of ['width', 'length']) {
      if (!has(shape, k)) blockers.add(`${path}.${k}`, 'missing dimension');
      else checkMeasure(shape[k], `${path}.${k}`, ctx, blockers, { positive: true });
    }
    for (const k of ['x', 'y']) if (has(shape, k)) checkMeasure(shape[k], `${path}.${k}`, ctx, blockers);
    return;
  }
  if (shape.shape === 'polygon') {
    if (!Array.isArray(shape.points) || shape.points.length === 0) {
      blockers.add(`${path}.points`, 'unknown geometry blocks fabrication');
      return;
    }
    shape.points.forEach((point, i) => {
      if (!isObject(point)) {
        blockers.add(`${path}.points[${i}]`, 'invalid point');
        return;
      }
      for (const k of ['x', 'y']) {
        if (!has(point, k)) blockers.add(`${path}.points[${i}].${k}`, 'missing coordinate');
        else checkMeasure(point[k], `${path}.points[${i}].${k}`, ctx, blockers);
      }
    });
    return;
  }
  blockers.add(`${blockPath}.shape`, `unknown shape "${String(shape.shape)}"`);
}

function checkFootprint(footprint, path, ctx, blockers) {
  if (footprint === null) {
    blockers.add(path, 'unknown (null) geometry blocks fabrication');
    return;
  }
  checkShape(footprint, path, ctx, blockers);
}

function checkMounting(mounting, path, ctx, blockers) {
  if (mounting === null) {
    blockers.add(path, 'unknown (null) geometry blocks fabrication');
    return;
  }
  if (!isObject(mounting)) {
    blockers.add(path, 'invalid mounting block');
    return;
  }
  if (!Array.isArray(mounting.holes)) {
    blockers.add(`${path}.holes`, 'unknown holes list');
  } else {
    mounting.holes.forEach((hole, i) => {
      const hp = `${path}.holes[${i}]`;
      if (!isObject(hole)) {
        blockers.add(hp, 'invalid hole');
        return;
      }
      for (const k of ['x', 'y', 'diameter']) {
        if (!has(hole, k)) blockers.add(`${hp}.${k}`, 'missing hole dimension');
        else checkMeasure(hole[k], `${hp}.${k}`, ctx, blockers, { positive: k === 'diameter' });
      }
      if (hole.kind === 'through' && has(hole, 'depth')) blockers.add(`${hp}.depth`, 'through holes must not have a depth');
      if (hole.kind === 'blind') {
        if (!has(hole, 'depth')) blockers.add(`${hp}.depth`, 'blind hole depth is missing');
        else checkMeasure(hole.depth, `${hp}.depth`, ctx, blockers, { positive: true });
      }
      if (has(hole, 'depth') && hole.kind !== 'blind' && hole.kind !== 'through') {
        checkMeasure(hole.depth, `${hp}.depth`, ctx, blockers, { positive: true });
      }
    });
  }
  if (!Array.isArray(mounting.cutouts)) {
    blockers.add(`${path}.cutouts`, 'unknown cutouts list');
  } else {
    mounting.cutouts.forEach((cutout, i) => {
      const cp = `${path}.cutouts[${i}]`;
      if (!isObject(cutout)) {
        blockers.add(cp, 'invalid cutout');
        return;
      }
      if (!has(cutout, 'shape')) blockers.add(`${cp}.shape`, 'missing cutout shape');
      else checkShape(cutout.shape, `${cp}.shape`, ctx, blockers);
      if (has(cutout, 'depth')) checkMeasure(cutout.depth, `${cp}.depth`, ctx, blockers, { positive: true });
    });
  }
}

function checkClearance(clearance, path, ctx, blockers) {
  if (clearance === null) {
    blockers.add(path, 'unknown (null) geometry blocks fabrication');
    return;
  }
  if (!isObject(clearance)) {
    blockers.add(path, 'invalid clearance block');
    return;
  }
  if (!Array.isArray(clearance.shapes)) {
    blockers.add(`${path}.shapes`, 'unknown clearance shapes list');
    return;
  }
  clearance.shapes.forEach((shape, i) => {
    const sp = `${path}.shapes[${i}]`;
    if (!isObject(shape)) {
      blockers.add(sp, 'invalid clearance shape');
      return;
    }
    if (!has(shape, 'shape')) blockers.add(`${sp}.shape`, 'missing clearance shape');
    else checkShape(shape.shape, `${sp}.shape`, ctx, blockers);
  });
}

function checkMovingEnvelope(envelope, path, ctx, blockers) {
  if (envelope === null) {
    blockers.add(path, 'unknown (null) geometry blocks fabrication');
    return;
  }
  if (!isObject(envelope)) {
    blockers.add(path, 'invalid moving envelope');
    return;
  }
  if (envelope.kind === 'none') return;
  if (envelope.kind !== 'sweep') {
    blockers.add(`${path}.kind`, `unknown moving envelope kind "${String(envelope.kind)}"`);
    return;
  }
  if (!isObject(envelope.pivot)) {
    blockers.add(`${path}.pivot`, 'unknown sweep pivot');
  } else {
    for (const k of ['x', 'y']) {
      if (!has(envelope.pivot, k)) blockers.add(`${path}.pivot.${k}`, 'missing pivot coordinate');
      else checkMeasure(envelope.pivot[k], `${path}.pivot.${k}`, ctx, blockers);
    }
  }
  for (const k of ['restAngle', 'raisedAngle', 'radius']) {
    if (!has(envelope, k)) blockers.add(`${path}.${k}`, 'missing sweep dimension');
    else checkMeasure(envelope[k], `${path}.${k}`, ctx, blockers, { positive: k === 'radius' });
  }
}

function checkBlock(block, value, path, ctx, blockers) {
  if (value === null || value === undefined) {
    blockers.add(path, 'unknown (null) geometry blocks fabrication');
    return;
  }
  if (block === 'footprint') checkFootprint(value, path, ctx, blockers);
  else if (block === 'mounting') checkMounting(value, path, ctx, blockers);
  else if (block === 'clearance') checkClearance(value, path, ctx, blockers);
  else if (block === 'movingEnvelope') checkMovingEnvelope(value, path, ctx, blockers);
}

function checkBoard(board, blockers) {
  if (!isObject(board)) {
    blockers.add('board', 'unknown board geometry');
    return;
  }
  if (!has(board, 'thickness') || board.thickness === null) {
    blockers.add('board.thickness', 'unknown (null) board thickness blocks fabrication');
  } else {
    checkMeasure(board.thickness, 'board.thickness', {
      allowDesign: false,
      designReason: 'board thickness must be datasheet or measured',
    }, blockers, { positive: true });
  }
  const outline = board.outline;
  if (!isObject(outline)) {
    blockers.add('board.outline', 'unknown board outline');
    return;
  }
  const ctx = { allowDesign: true };
  if (outline.kind === 'rect') {
    for (const k of ['width', 'length']) {
      if (!has(outline, k)) blockers.add(`board.outline.${k}`, 'missing board dimension');
      else checkMeasure(outline[k], `board.outline.${k}`, ctx, blockers, { positive: true });
    }
    return;
  }
  if (outline.kind === 'polygon') {
    if (!Array.isArray(outline.points) || outline.points.length === 0) {
      blockers.add('board.outline.points', 'unknown board outline');
      return;
    }
    outline.points.forEach((point, i) => {
      if (!isObject(point)) {
        blockers.add(`board.outline.points[${i}]`, 'invalid board outline point');
        return;
      }
      for (const k of ['x', 'y']) {
        if (!has(point, k)) blockers.add(`board.outline.points[${i}].${k}`, 'missing board coordinate');
        else checkMeasure(point[k], `board.outline.points[${i}].${k}`, ctx, blockers);
      }
    });
    return;
  }
  blockers.add('board.outline.kind', `unknown outline kind "${String(outline.kind)}"`);
}

function checkPart(project, part, i, blockers) {
  const fallback = `part ${i + 1}`;
  if (!isObject(part)) {
    blockers.add(`parts.${fallback}`, 'invalid part');
    return;
  }
  const id = typeof part.id === 'string' && part.id ? part.id : fallback;
  const partPath = `parts.${id}`;
  if (!isObject(part.placement)) return;
  const profiles = isObject(project.catalog) && isObject(project.catalog.profiles) ? project.catalog.profiles : {};
  const profile = typeof part.profile === 'string' && has(profiles, part.profile) ? profiles[part.profile] : undefined;
  if (!isObject(profile)) {
    blockers.add(`${partPath}.profile`, 'profile is missing or unknown');
  }
  const make = isObject(profile) ? profile.make : null;
  const ctx = {
    allowDesign: make === 'custom',
    designReason: 'design source is not allowed for purchased part geometry',
  };
  for (const block of BLOCKS) {
    const overridden = has(part, 'overrides') && isObject(part.overrides) && has(part.overrides, block);
    const path = overridden ? `${partPath}.overrides.${block}` : `catalog.profiles.${String(part.profile)}.${block}`;
    if (overridden) {
      checkBlock(block, part.overrides[block], path, ctx, blockers);
    } else if (isObject(profile)) {
      checkBlock(block, profile[block], path, ctx, blockers);
    } else {
      blockers.add(path, 'unknown geometry block');
    }
  }
  const placeCtx = { allowDesign: true };
  for (const k of ['x', 'y', 'rotation']) {
    if (!has(part.placement, k)) blockers.add(`${partPath}.placement.${k}`, 'missing placement dimension');
    else checkMeasure(part.placement[k], `${partPath}.placement.${k}`, placeCtx, blockers);
  }
}

export function fabricationBlockers(project) {
  const blockers = collector();
  try {
    const validation = validateV2(project);
    for (const error of validation.errors) {
      const idx = error.indexOf(': ');
      blockers.addValidation(idx > 0 ? error.slice(0, idx) : 'validate', error);
    }
    if (!isObject(project)) return blockers.result;
    checkBoard(project.board, blockers);
    if (!Array.isArray(project.parts)) {
      blockers.add('parts', 'parts list is missing or invalid');
    } else {
      project.parts.forEach((part, i) => checkPart(project, part, i, blockers));
    }
  } catch (err) {
    blockers.add('project', `fabrication check failed: ${err && err.message ? err.message : String(err)}`);
  }
  return blockers.result;
}
