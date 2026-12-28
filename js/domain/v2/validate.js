// Pure v2 project validation. No UI or MPF imports; never throws on JSON values.

import { BALL_DIAMETER, MAX_PLAYFIELD_IN } from '../machine.js';
import { inch } from '../../util.js';
import { localToBoard, measureValue, resolvePart, shooterLane, sweepTip } from './geometry.js';
import { isScoringType } from './model.js';

const SOURCES = ['placeholder', 'design', 'datasheet', 'measured'];
const BLOCKS = ['footprint', 'mounting', 'clearance', 'movingEnvelope'];
const MAX_BOARD_THICKNESS_IN = 2;
const KNOWN_TYPES = ['flipper', 'bumper', 'plunger', 'trough', 'button', 'slingshot', 'target', 'rollover'];
const REQUIRED_FIELDS = {
  flipper: ['switch', 'mainCoil', 'holdCoil', 'pulseMs', 'side'],
  bumper: ['switch', 'coil', 'light', 'pulseMs'],
  plunger: ['switch'],
  trough: ['switches', 'coil', 'pulseMs'],
  button: ['switch', 'tag'],
  slingshot: ['switch', 'coil', 'pulseMs'],
  target: ['switch'],
  rollover: ['switch'],
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isInt = (v) => Number.isSafeInteger(v);
const idOk = (v) => typeof v === 'string' && /^[a-z][a-z0-9_]*$/.test(v);
const has = (obj, key) => obj !== null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
const shapeOffset = (shape, key) => (has(shape, key) ? measureValue(shape[key]) : 0);

function checkMeasure(m, path, errors, { allowNull = false, positive = false } = {}) {
  if (m === null) {
    if (!allowNull) errors.push(`${path}: measure is required`);
    return null;
  }
  if (!isObject(m)) {
    errors.push(`${path}: must be a Measure object`);
    return null;
  }
  let value = null;
  if (!isNum(m.value)) errors.push(`${path}.value: must be a finite number`);
  else {
    value = m.value;
    if (positive && value <= 0) errors.push(`${path}.value: must be more than zero`);
  }
  if (!SOURCES.includes(m.source)) errors.push(`${path}.source: must be one of ${SOURCES.join(', ')}`);
  else if ((m.source === 'datasheet' || m.source === 'measured')
    && (typeof m.reference !== 'string' || !m.reference.trim())) {
    errors.push(`${path}: ${m.source} requires a reference`);
  }
  if (m.tolerance !== undefined && (!isNum(m.tolerance) || m.tolerance < 0)) {
    errors.push(`${path}.tolerance: must be a nonnegative finite number`);
  }
  if (m.note !== undefined && typeof m.note !== 'string') errors.push(`${path}.note: must be a string`);
  return value;
}

const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const onSegment = (a, b, p) => Math.min(a.x, b.x) - 1e-12 <= p.x && p.x <= Math.max(a.x, b.x) + 1e-12
  && Math.min(a.y, b.y) - 1e-12 <= p.y && p.y <= Math.max(a.y, b.y) + 1e-12;

function segmentsIntersect(a, b, c, d) {
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const eps = 1e-12;
  if (Math.abs(d1) < eps && onSegment(a, b, c)) return true;
  if (Math.abs(d2) < eps && onSegment(a, b, d)) return true;
  if (Math.abs(d3) < eps && onSegment(c, d, a)) return true;
  if (Math.abs(d4) < eps && onSegment(c, d, b)) return true;
  return false;
}

function polygonArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function isSelfIntersecting(points) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsIntersect(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return true;
    }
  }
  return false;
}

function checkPolygonGeometry(points, path, errors) {
  if (points.length < 3) {
    errors.push(`${path}: polygon needs at least 3 points`);
    return;
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (Math.abs(first.x - last.x) < 1e-12 && Math.abs(first.y - last.y) < 1e-12) {
    errors.push(`${path}: polygon must not repeat the first point`);
  }
  const area = polygonArea(points);
  if (Math.abs(area) < 1e-12) errors.push(`${path}: polygon is degenerate`);
  else if (area < 0) errors.push(`${path}: polygon must be counter-clockwise`);
  if (isSelfIntersecting(points)) errors.push(`${path}: polygon is self-intersecting`);
}

function checkShape(shape, path, errors) {
  if (!isObject(shape)) {
    errors.push(`${path}: must be a shape object`);
    return;
  }
  if (shape.shape === 'circle') {
    if (!has(shape, 'diameter')) errors.push(`${path}.diameter: missing`);
    else checkMeasure(shape.diameter, `${path}.diameter`, errors, { allowNull: true, positive: true });
    for (const k of ['x', 'y']) {
      if (has(shape, k)) checkMeasure(shape[k], `${path}.${k}`, errors, { allowNull: true });
    }
    return;
  }
  if (shape.shape === 'rect') {
    for (const k of ['width', 'length']) {
      if (!has(shape, k)) errors.push(`${path}.${k}: missing`);
      else checkMeasure(shape[k], `${path}.${k}`, errors, { allowNull: true, positive: true });
    }
    for (const k of ['x', 'y']) {
      if (has(shape, k)) checkMeasure(shape[k], `${path}.${k}`, errors, { allowNull: true });
    }
    return;
  }
  if (shape.shape === 'polygon') {
    if (!Array.isArray(shape.points)) {
      errors.push(`${path}.points: must be a list`);
      return;
    }
    const points = [];
    shape.points.forEach((point, i) => {
      if (!isObject(point)) {
        errors.push(`${path}.points[${i}]: must be a point`);
        return;
      }
      const x = checkMeasure(point.x, `${path}.points[${i}].x`, errors, { allowNull: true });
      const y = checkMeasure(point.y, `${path}.points[${i}].y`, errors, { allowNull: true });
      if (x !== null && y !== null) points.push({ x, y });
    });
    if (points.length === shape.points.length) checkPolygonGeometry(points, `${path}.points`, errors);
    return;
  }
  errors.push(`${path}.shape: unknown shape "${String(shape.shape)}"`);
}

function checkHole(hole, path, errors) {
  if (!isObject(hole)) {
    errors.push(`${path}: must be an object`);
    return;
  }
  if (typeof hole.id !== 'string' || !hole.id.trim()) errors.push(`${path}.id: must be a non-empty string`);
  checkMeasure(hole.x, `${path}.x`, errors, { allowNull: true });
  checkMeasure(hole.y, `${path}.y`, errors, { allowNull: true });
  checkMeasure(hole.diameter, `${path}.diameter`, errors, { allowNull: true, positive: true });
  if (!['through', 'blind', 'stud'].includes(hole.kind)) {
    errors.push(`${path}.kind: must be through, blind or stud`);
  }
  if (has(hole, 'face') && !['top', 'bottom'].includes(hole.face)) {
    errors.push(`${path}.face: must be top or bottom`);
  }
  if (hole.kind === 'through' && has(hole, 'depth')) {
    errors.push(`${path}: through holes must not have a depth`);
  }
  if (hole.kind === 'blind') {
    if (!has(hole, 'depth')) errors.push(`${path}.depth: blind holes need a depth`);
    else checkMeasure(hole.depth, `${path}.depth`, errors, { positive: true });
  }
  if (hole.kind === 'stud' && has(hole, 'depth')) {
    errors.push(`${path}: stud holes must not have a depth`);
  }
}

function checkCutout(cutout, path, errors) {
  if (!isObject(cutout)) {
    errors.push(`${path}: must be an object`);
    return;
  }
  if (typeof cutout.id !== 'string' || !cutout.id.trim()) errors.push(`${path}.id: must be a non-empty string`);
  if (has(cutout, 'face') && !['top', 'bottom'].includes(cutout.face)) {
    errors.push(`${path}.face: must be top or bottom`);
  }
  if (!has(cutout, 'shape')) errors.push(`${path}.shape: missing`);
  else checkShape(cutout.shape, `${path}.shape`, errors);
  if (has(cutout, 'depth')) checkMeasure(cutout.depth, `${path}.depth`, errors, { allowNull: true, positive: true });
}

function checkMounting(mounting, path, errors) {
  if (mounting === null) return;
  if (!isObject(mounting)) {
    errors.push(`${path}: must be an object or null`);
    return;
  }
  if (!Array.isArray(mounting.holes)) errors.push(`${path}.holes: must be a list`);
  else mounting.holes.forEach((hole, i) => checkHole(hole, `${path}.holes[${i}]`, errors));
  if (!Array.isArray(mounting.cutouts)) errors.push(`${path}.cutouts: must be a list`);
  else mounting.cutouts.forEach((cutout, i) => checkCutout(cutout, `${path}.cutouts[${i}]`, errors));
  const seenIds = new Set();
  const checkId = (id) => {
    if (typeof id !== 'string' || !id.trim()) return;
    if (seenIds.has(id)) errors.push(`${path}: duplicate hole or cutout id "${id}"`);
    else seenIds.add(id);
  };
  if (Array.isArray(mounting.holes)) mounting.holes.forEach((hole) => { if (isObject(hole)) checkId(hole.id); });
  if (Array.isArray(mounting.cutouts)) mounting.cutouts.forEach((cutout) => { if (isObject(cutout)) checkId(cutout.id); });
}

function checkClearance(clearance, path, errors) {
  if (clearance === null) return;
  if (!isObject(clearance)) {
    errors.push(`${path}: must be an object or null`);
    return;
  }
  if (!Array.isArray(clearance.shapes)) {
    errors.push(`${path}.shapes: must be a list`);
    return;
  }
  clearance.shapes.forEach((shape, i) => {
    const p = `${path}.shapes[${i}]`;
    if (!isObject(shape)) {
      errors.push(`${p}: must be an object`);
      return;
    }
    if (typeof shape.id !== 'string' || !shape.id.trim()) errors.push(`${p}.id: must be a non-empty string`);
    if (typeof shape.reason !== 'string') errors.push(`${p}.reason: must be a string`);
    if (!has(shape, 'shape')) errors.push(`${p}.shape: missing`);
    else checkShape(shape.shape, `${p}.shape`, errors);
  });
}

function checkMovingEnvelope(envelope, path, errors) {
  if (envelope === null) return;
  if (!isObject(envelope)) {
    errors.push(`${path}: must be an object or null`);
    return;
  }
  if (envelope.kind === 'none') return;
  if (envelope.kind !== 'sweep') {
    errors.push(`${path}.kind: must be none or sweep`);
    return;
  }
  if (!has(envelope, 'pivot')) errors.push(`${path}.pivot: missing`);
  else if (!isObject(envelope.pivot)) errors.push(`${path}.pivot: must be an object`);
  else {
    for (const k of ['x', 'y']) {
      if (!has(envelope.pivot, k)) errors.push(`${path}.pivot.${k}: missing`);
      else checkMeasure(envelope.pivot[k], `${path}.pivot.${k}`, errors, { allowNull: true });
    }
  }
  for (const k of ['restAngle', 'raisedAngle', 'radius']) {
    if (!has(envelope, k)) errors.push(`${path}.${k}: missing`);
    else checkMeasure(envelope[k], `${path}.${k}`, errors, { allowNull: true, positive: k === 'radius' });
  }
}

function checkBlock(name, value, path, errors) {
  if (value === null) return;
  if (name === 'footprint') checkShape(value, path, errors);
  else if (name === 'mounting') checkMounting(value, path, errors);
  else if (name === 'clearance') checkClearance(value, path, errors);
  else if (name === 'movingEnvelope') checkMovingEnvelope(value, path, errors);
}

function checkProfile(pid, profile, errors) {
  const path = `catalog.profiles.${pid}`;
  if (!idOk(pid)) errors.push(`${path}: bad profile id`);
  if (!isObject(profile)) {
    errors.push(`${path}: must be an object`);
    return null;
  }
  if (has(profile, 'mpf')) errors.push(`${path}: mpf export flags are not allowed; export support is app-owned`);
  if (typeof profile.type !== 'string' || !profile.type.trim()) errors.push(`${path}.type: must be a non-empty string`);
  if (typeof profile.label !== 'string' || !profile.label.trim()) errors.push(`${path}.label: must be a non-empty string`);
  if (!['purchased', 'custom'].includes(profile.make)) errors.push(`${path}.make: must be purchased or custom`);
  if (!['center', 'pivot', 'mounting_center', 'reference'].includes(profile.origin)) {
    errors.push(`${path}.origin: must be center, pivot, mounting_center or reference`);
  }
  if (!isObject(profile.capabilities)) {
    errors.push(`${path}.capabilities: must be an object`);
  } else {
    for (const k of ['switch', 'coil', 'light']) {
      if (typeof profile.capabilities[k] !== 'boolean') errors.push(`${path}.capabilities.${k}: must be a boolean`);
    }
  }
  for (const block of BLOCKS) {
    if (!has(profile, block)) errors.push(`${path}.${block}: missing`);
    else checkBlock(block, profile[block], `${path}.${block}`, errors);
  }
  return profile;
}

function validateBoard(board, errors) {
  const info = { extents: null, outline: null, thickness: null };
  if (!isObject(board)) {
    errors.push('board: must be an object');
    return info;
  }
  if (board.datum !== 'top-bottom-left') errors.push('board.datum: must be "top-bottom-left"');
  if (has(board, 'datumNote') && typeof board.datumNote !== 'string') errors.push('board.datumNote: must be a string');
  const outline = board.outline;
  if (!isObject(outline)) {
    errors.push('board.outline: must be an object');
  } else if (outline.kind === 'rect') {
    let width = null;
    let length = null;
    if (!has(outline, 'width')) errors.push('board.outline.width: missing');
    else width = checkMeasure(outline.width, 'board.outline.width', errors, { positive: true });
    if (!has(outline, 'length')) errors.push('board.outline.length: missing');
    else length = checkMeasure(outline.length, 'board.outline.length', errors, { positive: true });
    if (width !== null && width > MAX_PLAYFIELD_IN) {
      errors.push(`board.outline.width: must be at most ${MAX_PLAYFIELD_IN} inches (10'-0")`);
    }
    if (length !== null && length > MAX_PLAYFIELD_IN) {
      errors.push(`board.outline.length: must be at most ${MAX_PLAYFIELD_IN} inches (10'-0")`);
    }
    if (width !== null && length !== null) {
      info.extents = { width, length };
      info.outline = { kind: 'rect', width, length };
    }
  } else if (outline.kind === 'polygon') {
    if (!Array.isArray(outline.points)) {
      errors.push('board.outline.points: must be a list');
    } else {
      const points = [];
      outline.points.forEach((point, i) => {
        if (!isObject(point)) {
          errors.push(`board.outline.points[${i}]: must be a point`);
          return;
        }
        const x = checkMeasure(point.x, `board.outline.points[${i}].x`, errors);
        const y = checkMeasure(point.y, `board.outline.points[${i}].y`, errors);
        if (x !== null && y !== null) points.push({ x, y });
      });
      if (points.length === outline.points.length) checkPolygonGeometry(points, 'board.outline.points', errors);
      if (points.length === outline.points.length && points.length >= 3) {
        const xs = points.map((p) => p.x);
        const ys = points.map((p) => p.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        const maxX = Math.max(...xs);
        const maxY = Math.max(...ys);
        if (Math.abs(minX) > 1e-9 || Math.abs(minY) > 1e-9) {
          errors.push('board.outline: bounding box must start at (0, 0)');
        }
        if (maxX > MAX_PLAYFIELD_IN) errors.push(`board.outline.width: must be at most ${MAX_PLAYFIELD_IN} inches (10'-0")`);
        if (maxY > MAX_PLAYFIELD_IN) errors.push(`board.outline.length: must be at most ${MAX_PLAYFIELD_IN} inches (10'-0")`);
        info.extents = { width: maxX, length: maxY };
        info.outline = { kind: 'polygon', points };
      }
    }
  } else {
    errors.push('board.outline.kind: must be rect or polygon');
  }
  if (!has(board, 'thickness')) errors.push('board.thickness: missing (use null when unknown)');
  else if (board.thickness !== null) {
    const thickness = checkMeasure(board.thickness, 'board.thickness', errors, { positive: true });
    info.thickness = thickness;
    if (thickness !== null && thickness > MAX_BOARD_THICKNESS_IN) {
      errors.push(`board.thickness: must be at most ${MAX_BOARD_THICKNESS_IN} inches`);
    }
  }
  return info;
}

function switchNames(parts) {
  const names = [];
  for (const part of parts) {
    if (!isObject(part) || typeof part.id !== 'string') continue;
    if (part.type === 'flipper') names.push(`${part.id}_flipper`);
    else if (part.type === 'plunger') names.push(`${part.id}_lane`);
    else if (part.type === 'trough') {
      if (Array.isArray(part.switches)) part.switches.forEach((_, i) => names.push(`${part.id}_${i + 1}`));
    } else if (part.type === 'slingshot') names.push(`${part.id}_switch`);
    else names.push(part.id);
  }
  return names;
}

function resolvedBumperCircle(project, part) {
  if (!isObject(part.placement)) return null;
  const resolved = resolvePart(project, part);
  if (!resolved || !isObject(resolved.footprint) || resolved.footprint.shape !== 'circle') return null;
  const diameter = measureValue(resolved.footprint.diameter);
  if (diameter === null || diameter <= 0) return null;
  const ox = shapeOffset(resolved.footprint, 'x');
  const oy = shapeOffset(resolved.footprint, 'y');
  if (ox === null || oy === null) return null;
  const center = localToBoard({ x: ox, y: oy }, part.placement);
  if (!center || !isNum(center.x) || !isNum(center.y)) return null;
  return { id: part.id, x: center.x, y: center.y, radius: diameter / 2 };
}

function partFootprintBounds(project, part) {
  if (!isObject(part.placement)) return null;
  const resolved = resolvePart(project, part);
  if (!resolved || !isObject(resolved.footprint)) return null;
  const shape = resolved.footprint;
  const boundsOf = (points) => ({
    minX: Math.min(...points.map((p) => p.x)),
    maxX: Math.max(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxY: Math.max(...points.map((p) => p.y)),
  });
  if (shape.shape === 'circle') {
    const diameter = measureValue(shape.diameter);
    if (diameter === null || diameter <= 0) return null;
    const cx = shapeOffset(shape, 'x');
    const cy = shapeOffset(shape, 'y');
    if (cx === null || cy === null) return null;
    const center = localToBoard({ x: cx, y: cy }, part.placement);
    if (!center) return null;
    const r = diameter / 2;
    return { minX: center.x - r, maxX: center.x + r, minY: center.y - r, maxY: center.y + r };
  }
  if (shape.shape === 'rect') {
    const width = measureValue(shape.width);
    const length = measureValue(shape.length);
    if (width === null || length === null || width <= 0 || length <= 0) return null;
    const cx = shapeOffset(shape, 'x');
    const cy = shapeOffset(shape, 'y');
    if (cx === null || cy === null) return null;
    const corners = [
      { x: cx - width / 2, y: cy - length / 2 },
      { x: cx + width / 2, y: cy - length / 2 },
      { x: cx + width / 2, y: cy + length / 2 },
      { x: cx - width / 2, y: cy + length / 2 },
    ].map((p) => localToBoard(p, part.placement));
    if (corners.some((p) => !p)) return null;
    return boundsOf(corners);
  }
  if (shape.shape === 'polygon') {
    if (!Array.isArray(shape.points) || !shape.points.length) return null;
    const points = shape.points.map((p) => localToBoard(p, part.placement));
    if (points.some((p) => !p)) return null;
    return boundsOf(points);
  }
  return null;
}

function pointOnBoardEdge(x, y, a, b) {
  const eps = 1e-9;
  const crossValue = (x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x);
  if (Math.abs(crossValue) > eps * Math.max(1, Math.abs(b.x - a.x) + Math.abs(b.y - a.y))) return false;
  return x >= Math.min(a.x, b.x) - eps && x <= Math.max(a.x, b.x) + eps
    && y >= Math.min(a.y, b.y) - eps && y <= Math.max(a.y, b.y) + eps;
}

function pointInPolygonBoard(x, y, points) {
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    if (pointOnBoardEdge(x, y, points[j], points[i])) return true;
  }
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[j];
    const b = points[i];
    if ((a.y > y) !== (b.y > y)) {
      const xAtY = ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x;
      if (x < xAtY) inside = !inside;
    }
  }
  return inside;
}

function pointInBoard(boardInfo, x, y) {
  const outline = boardInfo && boardInfo.outline;
  if (!outline) return true;
  const eps = 1e-9;
  if (outline.kind === 'rect') {
    return x >= -eps && x <= outline.width + eps && y >= -eps && y <= outline.length + eps;
  }
  if (outline.kind === 'polygon') return pointInPolygonBoard(x, y, outline.points);
  return true;
}

function distancePointToSegment(x, y, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(x - a.x, y - a.y);
  let t = ((x - a.x) * dx + (y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}

function segmentsCrossProper(a, b, c, d) {
  const eps = 1e-12;
  const o1 = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const o2 = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
  const o3 = (d.x - c.x) * (a.y - c.y) - (d.y - c.y) * (a.x - c.x);
  const o4 = (d.x - c.x) * (b.y - c.y) - (d.y - c.y) * (b.x - c.x);
  const opposite = (p, q) => (p > eps && q < -eps) || (p < -eps && q > eps);
  return opposite(o1, o2) && opposite(o3, o4);
}

function polygonInsideBoard(points, boardInfo) {
  const outline = boardInfo && boardInfo.outline;
  if (!outline) return true;
  const eps = 1e-9;
  if (outline.kind === 'rect') {
    return points.every((p) => p.x >= -eps && p.x <= outline.width + eps
      && p.y >= -eps && p.y <= outline.length + eps);
  }
  if (outline.kind !== 'polygon') return true;
  for (const point of points) {
    if (!pointInPolygonBoard(point.x, point.y, outline.points)) return false;
  }
  const n = outline.points.length;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    for (let j = 0; j < n; j++) {
      const c = outline.points[j];
      const d = outline.points[(j + 1) % n];
      if (segmentsCrossProper(a, b, c, d)) return false;
    }
  }
  return true;
}

function circleInsideBoard(cx, cy, radius, boardInfo) {
  const outline = boardInfo && boardInfo.outline;
  if (!outline) return true;
  const eps = 1e-9;
  if (outline.kind === 'rect') {
    return cx - radius >= -eps && cx + radius <= outline.width + eps
      && cy - radius >= -eps && cy + radius <= outline.length + eps;
  }
  if (outline.kind !== 'polygon') return true;
  if (!pointInPolygonBoard(cx, cy, outline.points)) return false;
  const n = outline.points.length;
  for (let i = 0; i < n; i++) {
    if (distancePointToSegment(cx, cy, outline.points[i], outline.points[(i + 1) % n]) < radius - eps) {
      return false;
    }
  }
  return true;
}

function geometryInsideBoard(geometry, boardInfo) {
  if (!geometry) return true;
  if (geometry.kind === 'circle') return circleInsideBoard(geometry.x, geometry.y, geometry.radius, boardInfo);
  if (geometry.kind === 'polygon') return polygonInsideBoard(geometry.points, boardInfo);
  return true;
}

function shapeBoardGeometry(shape, placement) {
  if (!isObject(shape) || !isObject(placement)) return null;
  if (shape.shape === 'circle') {
    const diameter = measureValue(shape.diameter);
    if (diameter === null || diameter <= 0) return null;
    const cx = shapeOffset(shape, 'x');
    const cy = shapeOffset(shape, 'y');
    if (cx === null || cy === null) return null;
    const center = localToBoard({ x: cx, y: cy }, placement);
    if (!center) return null;
    return { kind: 'circle', x: center.x, y: center.y, radius: diameter / 2 };
  }
  if (shape.shape === 'rect') {
    const width = measureValue(shape.width);
    const length = measureValue(shape.length);
    if (width === null || length === null || width <= 0 || length <= 0) return null;
    const cx = shapeOffset(shape, 'x');
    const cy = shapeOffset(shape, 'y');
    if (cx === null || cy === null) return null;
    const corners = [
      { x: cx - width / 2, y: cy - length / 2 },
      { x: cx + width / 2, y: cy - length / 2 },
      { x: cx + width / 2, y: cy + length / 2 },
      { x: cx - width / 2, y: cy + length / 2 },
    ].map((p) => localToBoard(p, placement));
    if (corners.some((p) => !p)) return null;
    return { kind: 'polygon', points: corners };
  }
  if (shape.shape === 'polygon') {
    if (!Array.isArray(shape.points) || shape.points.length < 3) return null;
    const points = shape.points.map((p) => localToBoard(p, placement));
    if (points.some((p) => !p)) return null;
    return { kind: 'polygon', points };
  }
  return null;
}

function holeBoardGeometry(hole, placement) {
  if (!isObject(hole)) return null;
  const x = measureValue(hole.x);
  const y = measureValue(hole.y);
  const diameter = measureValue(hole.diameter);
  if (x === null || y === null || diameter === null || diameter <= 0) return null;
  const center = localToBoard({ x, y }, placement);
  if (!center) return null;
  return { kind: 'circle', x: center.x, y: center.y, radius: diameter / 2 };
}

function partIdOf(part, fallback = 'part') {
  return typeof part?.id === 'string' && part.id ? part.id : fallback;
}

function validateFootprintInBoard(project, part, boardInfo, errors) {
  if (!isObject(part) || !isObject(part.placement)) return;
  if (!boardInfo || !boardInfo.outline || boardInfo.outline.kind !== 'polygon') return;
  const resolved = resolvePart(project, part);
  if (!resolved || !isObject(resolved.footprint)) return;
  const geometry = shapeBoardGeometry(resolved.footprint, part.placement);
  if (!geometry) return;
  if (!geometryInsideBoard(geometry, boardInfo)) {
    errors.push(`${partIdOf(part)}: footprint is outside the board outline (off the playfield)`);
  }
}

function validateMountingInBoard(project, part, boardInfo, errors) {
  if (!isObject(part) || !isObject(part.placement)) return;
  if (!boardInfo || !boardInfo.outline) return;
  const resolved = resolvePart(project, part);
  if (!resolved || !isObject(resolved.mounting)) return;
  const mounting = resolved.mounting;
  const partId = partIdOf(part);
  if (Array.isArray(mounting.holes)) {
    mounting.holes.forEach((hole, i) => {
      if (!isObject(hole)) return;
      const geometry = holeBoardGeometry(hole, part.placement);
      if (!geometry) return;
      if (!geometryInsideBoard(geometry, boardInfo)) {
        const holeId = typeof hole.id === 'string' && hole.id ? hole.id : `hole ${i + 1}`;
        errors.push(`${partId}: hole "${holeId}" is outside the board outline`);
      }
    });
  }
  if (Array.isArray(mounting.cutouts)) {
    mounting.cutouts.forEach((cutout, i) => {
      if (!isObject(cutout) || !isObject(cutout.shape)) return;
      const geometry = shapeBoardGeometry(cutout.shape, part.placement);
      if (!geometry) return;
      if (!geometryInsideBoard(geometry, boardInfo)) {
        const cutoutId = typeof cutout.id === 'string' && cutout.id ? cutout.id : `cutout ${i + 1}`;
        errors.push(`${partId}: cutout "${cutoutId}" is outside the board outline`);
      }
    });
  }
}

function validateBlindDepths(project, boardInfo, errors) {
  const thickness = boardInfo && boardInfo.thickness;
  if (thickness === null || !isNum(thickness) || thickness <= 0) return;
  const checkMounting = (mounting, base) => {
    if (!isObject(mounting)) return;
    if (Array.isArray(mounting.holes)) {
      mounting.holes.forEach((hole, i) => {
        if (!isObject(hole) || hole.kind !== 'blind') return;
        const depth = measureValue(hole.depth);
        if (depth !== null && depth >= thickness) {
          errors.push(`${base}.holes[${i}].depth: must be less than board thickness`);
        }
      });
    }
    if (Array.isArray(mounting.cutouts)) {
      mounting.cutouts.forEach((cutout, i) => {
        if (!isObject(cutout)) return;
        const depth = measureValue(cutout.depth);
        if (depth !== null && depth >= thickness) {
          errors.push(`${base}.cutouts[${i}].depth: must be less than board thickness`);
        }
      });
    }
  };
  const profiles = isObject(project.catalog) && isObject(project.catalog.profiles) ? project.catalog.profiles : {};
  for (const [pid, profile] of Object.entries(profiles)) {
    if (isObject(profile)) checkMounting(profile.mounting, `catalog.profiles.${pid}.mounting`);
  }
  const parts = Array.isArray(project.parts) ? project.parts : [];
  parts.forEach((part, i) => {
    if (isObject(part) && isObject(part.overrides)) {
      const id = typeof part.id === 'string' && part.id ? part.id : `part ${i + 1}`;
      checkMounting(part.overrides.mounting, `parts.${id}.overrides.mounting`);
    }
  });
}

function validateParts(project, profiles, boardInfo, errors, warnings) {
  const extents = boardInfo ? boardInfo.extents : null;
  const parts = Array.isArray(project.parts) ? project.parts : [];
  if (!Array.isArray(project.parts)) errors.push('parts: must be a list');
  const partIds = new Set();
  const used = { switch: new Map(), coil: new Map(), light: new Map() };
  const claim = (kind, number, id) => {
    if (!isInt(number) || number < 0) errors.push(`${id}: bad ${kind} number ${String(number)}`);
    else if (used[kind].has(number)) errors.push(`${id}: ${kind} ${number} already used by ${used[kind].get(number)}`);
    else used[kind].set(number, id);
  };

  parts.forEach((part, i) => {
    const fallback = `part ${i + 1}`;
    if (!isObject(part)) {
      errors.push(`${fallback}: must be an object`);
      return;
    }
    const id = typeof part.id === 'string' && part.id ? part.id : fallback;
    if (!idOk(part.id)) errors.push(`Bad part id "${String(part.id)}" (use a-z, 0-9, _)`);
    else if (partIds.has(part.id)) errors.push(`Duplicate part id "${part.id}"`);
    if (typeof part.id === 'string') partIds.add(part.id);

    if (typeof part.type !== 'string' || !part.type.trim()) errors.push(`${id}: type must be a non-empty string`);
    const profileId = typeof part.profile === 'string' ? part.profile : null;
    const profile = profileId && profiles && has(profiles, profileId) && isObject(profiles[profileId]) ? profiles[profileId] : null;
    if (!profileId) errors.push(`${id}: profile must be a string`);
    else if (!profile) errors.push(`${id}: unknown profile "${profileId}"`);
    else if (typeof part.type === 'string' && typeof profile.type === 'string' && profile.type !== part.type) {
      errors.push(`${id}: type "${part.type}" does not match profile "${profileId}" type "${profile.type}"`);
    }

    if (!has(part, 'placement') || part.placement === null) {
      if (part.type !== 'button') errors.push(`${id}: placement is required`);
    } else if (!isObject(part.placement)) {
      errors.push(`${id}: placement must be an object`);
    } else {
      for (const k of ['x', 'y', 'rotation']) {
        if (!has(part.placement, k)) errors.push(`${id}: placement.${k} is missing`);
        else checkMeasure(part.placement[k], `${id}.placement.${k}`, errors, { allowNull: true });
      }
      if (has(part.placement, 'face') && !['top', 'bottom'].includes(part.placement.face)) {
        errors.push(`${id}: placement.face must be top or bottom`);
      }
      if (has(part.placement, 'mirror') && typeof part.placement.mirror !== 'boolean') {
        errors.push(`${id}: placement.mirror must be a boolean`);
      }
      const px = measureValue(part.placement.x);
      const py = measureValue(part.placement.y);
      const rotation = measureValue(part.placement.rotation);
      if (extents && px !== null && py !== null && rotation !== null) {
        let off = false;
        if (px < 0 || px > extents.width || py < 0 || py > extents.length) off = true;
        const bounds = partFootprintBounds(project, part);
        if (bounds && (bounds.minX < -1e-9 || bounds.maxX > extents.width + 1e-9
          || bounds.minY < -1e-9 || bounds.maxY > extents.length + 1e-9)) off = true;
        const originOutsidePolygon = boardInfo.outline && boardInfo.outline.kind === 'polygon'
          && !pointInPolygonBoard(px, py, boardInfo.outline.points);
        if (off) errors.push(`${id}: off the playfield`);
        else if (originOutsidePolygon) errors.push(`${id}: origin is outside the board outline (off the playfield)`);
      }
      if (part.type === 'flipper' && ['left', 'right'].includes(part.side)) {
        const mirrored = part.placement.mirror === true;
        if (part.side === 'left' && mirrored) warnings.push(`${id}: left flipper should not be mirrored`);
        if (part.side === 'right' && !mirrored) warnings.push(`${id}: right flipper should be mirrored`);
      }
    }
    validateMountingInBoard(project, part, boardInfo, errors);
    validateFootprintInBoard(project, part, boardInfo, errors);

    if (has(part, 'overrides')) {
      if (part.overrides === null || !isObject(part.overrides)) {
        errors.push(`${id}: overrides must be an object`);
      } else {
        for (const key of Object.keys(part.overrides)) {
          if (!BLOCKS.includes(key)) {
            errors.push(`${id}: unknown override block "${key}"`);
            continue;
          }
          checkBlock(key, part.overrides[key], `parts.${id}.overrides.${key}`, errors);
        }
      }
    }

    if (KNOWN_TYPES.includes(part.type)) {
      const required = REQUIRED_FIELDS[part.type];
      for (const field of required) {
        if (!has(part, field)) errors.push(`${id}: missing ${field}`);
      }
    }
    if (part.type === 'flipper' && has(part, 'side') && !['left', 'right'].includes(part.side)) {
      errors.push(`${id}: side must be left or right`);
    }
    if (part.type === 'button' && has(part, 'tag') && !idOk(part.tag)) errors.push(`${id}: bad tag`);
    if (has(part, 'pulseMs')) {
      const pulse = part.pulseMs;
      if (!Number.isSafeInteger(pulse) || pulse < 1 || pulse > 1000) {
        errors.push(`${id}: pulseMs must be a whole number between 1 and 1000 ms`);
      }
    }

    if (has(part, 'switch')) claim('switch', part.switch, id);
    if (has(part, 'switches')) {
      if (!Array.isArray(part.switches)) errors.push(`${id}: switches must be a list`);
      else part.switches.forEach((s) => claim('switch', s, id));
    }
    for (const k of ['coil', 'mainCoil', 'holdCoil']) if (has(part, k)) claim('coil', part[k], id);
    if (has(part, 'light')) claim('light', part.light, id);

    if (profile && isObject(profile.capabilities)) {
      const caps = profile.capabilities;
      const hasSwitch = has(part, 'switch') || Array.isArray(part.switches);
      const hasCoil = ['coil', 'mainCoil', 'holdCoil'].some((k) => has(part, k));
      const hasLight = has(part, 'light');
      if (caps.switch === false && hasSwitch) errors.push(`${id}: switch channel is not allowed by profile capabilities`);
      if (caps.coil === false && hasCoil) errors.push(`${id}: coil channel is not allowed by profile capabilities`);
      if (caps.light === false && hasLight) errors.push(`${id}: light channel is not allowed by profile capabilities`);
    }
  });

  const names = switchNames(parts);
  const seenNames = new Set();
  for (const name of names) {
    if (seenNames.has(name)) errors.push(`Two switches would be named "${name}"`);
    else seenNames.add(name);
  }

  return { parts, names, seenNames };
}

function validateRules(project, parts, errors) {
  const rules = Array.isArray(project.rules) ? project.rules : [];
  if (!Array.isArray(project.rules)) errors.push('rules: must be a list');
  const scoringIds = new Set(parts
    .filter((p) => isObject(p) && isScoringType(p.type) && typeof p.id === 'string')
    .map((p) => p.id));
  const ruleIds = new Set();
  const triggers = new Set();
  rules.forEach((rule, i) => {
    const fallback = `rule ${i + 1}`;
    if (!isObject(rule)) {
      errors.push(`${fallback}: must be an object`);
      return;
    }
    const id = typeof rule.id === 'string' && rule.id ? rule.id : fallback;
    if (!idOk(rule.id)) errors.push(`Bad rule id "${String(rule.id)}" (use a-z, 0-9, _)`);
    else if (ruleIds.has(rule.id)) errors.push(`Duplicate rule id "${rule.id}"`);
    if (typeof rule.id === 'string') ruleIds.add(rule.id);
    const knownPart = typeof rule.when === 'string' && scoringIds.has(rule.when);
    if (!knownPart) errors.push(`${id}: "${String(rule.when)}" is not a bumper, slingshot, target or rollover`);
    else if (triggers.has(rule.when)) errors.push(`${id}: ${rule.when} already has a rule`);
    else triggers.add(rule.when);
    if (!isInt(rule.addScore) || rule.addScore < 0) {
      errors.push(`${id}: points must be a whole number, 0 or more`);
    }
  });
}

function validateInitialState(project, parts, names, errors, warnings) {
  const state = project.initialState;
  if (!isObject(state) || !Array.isArray(state.activeSwitches)) {
    errors.push('initialState: needs an activeSwitches list');
    return;
  }
  const seen = new Set();
  state.activeSwitches.forEach((s, i) => {
    if (typeof s !== 'string') {
      errors.push(`Initial state: switch ids must be strings (entry ${i + 1})`);
      return;
    }
    if (!names.includes(s)) errors.push(`Initial state: no switch "${s}"`);
    if (seen.has(s)) errors.push(`Initial state: duplicate switch "${s}"`);
    seen.add(s);
  });

  const troughs = parts.filter((p) => isObject(p) && p.type === 'trough');
  const plungers = parts.filter((p) => isObject(p) && p.type === 'plunger');
  const startButtons = parts.filter((p) => isObject(p) && p.type === 'button' && p.tag === 'start');
  if (troughs.length !== 1) errors.push('Need exactly one trough');
  if (plungers.length !== 1) errors.push('Need exactly one plunger');
  if (!startButtons.some((b) => b.tag === 'start')) errors.push('Need a start button');
  const trough = troughs[0];
  const installed = isObject(project.game) ? project.game.ballsInstalled : undefined;
  if (trough && Array.isArray(trough.switches) && isInt(installed) && installed > 0
    && trough.switches.length < installed) {
    errors.push(`Trough holds ${trough.switches.length} balls, machine has ${installed}`);
  }
  if (trough && typeof trough.id === 'string' && Array.isArray(trough.switches) && isInt(installed) && installed > 0) {
    const troughIds = trough.switches.map((_, i) => `${trough.id}_${i + 1}`);
    const home = troughIds.filter((id) => seen.has(id)).length;
    if (home === 0) errors.push(`Trough ${trough.id} starts with no balls; close at least one trough switch`);
    else if (home > installed) errors.push(`Trough ${trough.id} starts with ${home} balls, machine has ${installed} installed`);
    else if (home !== installed) warnings.push(`${home} of ${installed} balls start in the trough`);
  }
}

function validateShooterLane(project, parts, warnings) {
  const lane = shooterLane(project);
  if (!lane) return;
  for (const part of parts) {
    if (!isObject(part) || part.type === 'plunger' || !isObject(part.placement)) continue;
    const bounds = partFootprintBounds(project, part);
    if (!bounds) continue;
    const overlaps = bounds.minX < lane.maxX - 1e-9 && bounds.maxX > lane.minX + 1e-9
      && bounds.minY < lane.maxY - 1e-9 && bounds.maxY > lane.minY + 1e-9;
    if (overlaps) warnings.push(`${partIdOf(part)}: crosses the shooter lane`);
  }
}

function validateGeometryWarnings(project, parts, errors, warnings) {
  const bumpers = parts.filter((p) => isObject(p) && p.type === 'bumper').map((p) => resolvedBumperCircle(project, p)).filter(Boolean);
  bumpers.forEach((a, i) => {
    bumpers.slice(i + 1).forEach((b) => {
      const gap = Math.hypot(a.x - b.x, a.y - b.y) - (a.radius + b.radius);
      if (gap < 0) errors.push(`${a.id} and ${b.id} overlap`);
      else if (gap < BALL_DIAMETER * 1.25) warnings.push(`${a.id} to ${b.id} gap is ${inch(gap)}: ball may stick`);
    });
  });

  const left = parts.find((p) => isObject(p) && p.type === 'flipper' && p.side === 'left');
  const right = parts.find((p) => isObject(p) && p.type === 'flipper' && p.side === 'right');
  if (left && right && isObject(left.placement) && isObject(right.placement)) {
    const lp = resolvePart(project, left);
    const rp = resolvePart(project, right);
    const lt = lp ? sweepTip(lp.movingEnvelope, left.placement) : null;
    const rt = rp ? sweepTip(rp.movingEnvelope, right.placement) : null;
    if (lt && rt && isNum(lt.x) && isNum(rt.x)) {
      const gap = rt.x - lt.x;
      if (gap < BALL_DIAMETER) warnings.push(`Flipper tip gap ${inch(gap)} is smaller than the ball`);
    }
  }
}

export function validateV2(project) {
  const errors = [];
  const warnings = [];
  try {
    if (!isObject(project)) return { errors: ['Machine file must be a JSON object'], warnings };
    if (project.format !== 'pinflow-machine' || project.version !== 2) {
      return { errors: ['Not a PinFlow v2 machine file'], warnings };
    }
    if (project.units !== 'in') errors.push('units: must be "in"');
    if (typeof project.name !== 'string' || !project.name.trim()) errors.push('name: must be a non-empty string');

    const boardInfo = validateBoard(project.board, errors);

    if (isObject(project.game)) {
      for (const k of ['ballsPerGame', 'ballsInstalled']) {
        if (!isInt(project.game[k]) || project.game[k] <= 0) {
          errors.push(`game.${k}: must be a positive safe integer`);
        }
      }
    } else {
      errors.push('game: must be an object');
    }

    let profiles = {};
    if (!isObject(project.catalog) || !isObject(project.catalog.profiles)) {
      errors.push('catalog.profiles: must be an object');
    } else {
      profiles = project.catalog.profiles;
      for (const [pid, profile] of Object.entries(profiles)) checkProfile(pid, profile, errors);
    }

    const { parts, names } = validateParts(project, profiles, boardInfo, errors, warnings);
    validateBlindDepths(project, boardInfo, errors);
    validateRules(project, parts, errors);
    validateInitialState(project, parts, names, errors, warnings);
    validateShooterLane(project, parts, warnings);
    validateGeometryWarnings(project, parts, errors, warnings);
  } catch (err) {
    errors.push(`Validation failed: ${err && err.message ? err.message : String(err)}`);
  }
  return { errors, warnings };
}
