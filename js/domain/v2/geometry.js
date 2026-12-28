// Pure v2 transform and profile-resolution helpers. No UI or MPF imports.

export function measureValue(measure) {
  if (measure === null || measure === undefined) return null;
  if (typeof measure === 'number') return Number.isFinite(measure) ? measure : null;
  if (typeof measure === 'object' && typeof measure.value === 'number' && Number.isFinite(measure.value)) return measure.value;
  return null;
}

export function resolveProfile(profile, overrides = {}) {
  if (!profile || typeof profile !== 'object') return null;
  const resolved = { ...profile };
  if (overrides && typeof overrides === 'object') {
    for (const block of ['footprint', 'mounting', 'clearance', 'movingEnvelope']) {
      if (Object.prototype.hasOwnProperty.call(overrides, block)) resolved[block] = overrides[block];
    }
  }
  return resolved;
}

export function resolvePart(project, part) {
  if (!project || typeof project !== 'object' || !part || typeof part !== 'object') return null;
  const profiles = project.catalog && project.catalog.profiles;
  if (!profiles || typeof profiles !== 'object') return null;
  if (typeof part.profile !== 'string' || !Object.prototype.hasOwnProperty.call(profiles, part.profile)) return null;
  const profile = profiles[part.profile];
  if (!profile) return null;
  return resolveProfile(profile, part.overrides);
}

function placementTransform(placement) {
  if (!placement || typeof placement !== 'object') return null;
  const x = measureValue(placement.x);
  const y = measureValue(placement.y);
  const rotation = measureValue(placement.rotation);
  if (x === null || y === null || rotation === null) return null;
  return { x, y, rotation: rotation * Math.PI / 180, mirror: placement.mirror === true };
}

export function localToBoard(point, placement = {}) {
  if (!point || typeof point !== 'object') return null;
  const x = measureValue(point.x);
  const y = measureValue(point.y);
  if (x === null || y === null) return null;
  const transform = placementTransform(placement);
  if (!transform) return null;
  const lx = transform.mirror ? -x : x;
  const ly = y;
  const cos = Math.cos(transform.rotation);
  const sin = Math.sin(transform.rotation);
  return { x: transform.x + lx * cos - ly * sin, y: transform.y + lx * sin + ly * cos };
}

export function boardToLocal(point, placement = {}) {
  if (!point || typeof point !== 'object') return null;
  const bx = measureValue(point.x);
  const by = measureValue(point.y);
  if (bx === null || by === null) return null;
  const transform = placementTransform(placement);
  if (!transform) return null;
  const cos = Math.cos(transform.rotation);
  const sin = Math.sin(transform.rotation);
  const dx = bx - transform.x;
  const dy = by - transform.y;
  const rx = dx * cos + dy * sin;
  const ry = -dx * sin + dy * cos;
  return { x: transform.mirror ? -rx : rx, y: ry };
}

export function signedArea(points) {
  if (!Array.isArray(points)) return NaN;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const ax = measureValue(a && a.x);
    const ay = measureValue(a && a.y);
    const bx = measureValue(b && b.x);
    const by = measureValue(b && b.y);
    if (ax === null || ay === null || bx === null || by === null) return NaN;
    sum += ax * by - bx * ay;
  }
  return sum / 2;
}

export function restoreWinding(points) {
  if (!Array.isArray(points)) return [];
  const copy = points.map((point) => ({ x: measureValue(point && point.x), y: measureValue(point && point.y) }));
  const area = signedArea(copy);
  if (Number.isFinite(area) && area < 0) copy.reverse();
  return copy;
}

export function localToBoardPoints(points, placement = {}) {
  if (!Array.isArray(points)) return [];
  const transformed = points.map((point) => localToBoard(point, placement));
  if (transformed.some((point) => point === null)) return [];
  return restoreWinding(transformed);
}

export function boardExtents(board) {
  if (!board || typeof board !== 'object') return null;
  const outline = board.outline && typeof board.outline === 'object' ? board.outline : board;
  if (outline.kind === 'rect') {
    const width = measureValue(outline.width);
    const length = measureValue(outline.length);
    return width !== null && length !== null ? { width, length } : null;
  }
  if (outline.kind === 'polygon' && Array.isArray(outline.points) && outline.points.length) {
    const xs = [];
    const ys = [];
    for (const point of outline.points) {
      const x = measureValue(point && point.x);
      const y = measureValue(point && point.y);
      if (x === null || y === null) return null;
      xs.push(x);
      ys.push(y);
    }
    return { width: Math.max(...xs) - Math.min(...xs), length: Math.max(...ys) - Math.min(...ys) };
  }
  const directWidth = measureValue(outline.width);
  const directLength = measureValue(outline.length);
  if (directWidth !== null && directLength !== null) return { width: directWidth, length: directLength };
  return null;
}

function viewArgs(boardOrExtent, thicknessArg) {
  if (typeof boardOrExtent === 'number') {
    return { width: boardOrExtent, length: boardOrExtent, thickness: measureValue(thicknessArg) };
  }
  if (boardOrExtent && typeof boardOrExtent === 'object') {
    const extents = boardExtents(boardOrExtent);
    const width = extents ? extents.width : measureValue(boardOrExtent.width);
    const length = extents ? extents.length : measureValue(boardOrExtent.length);
    const thickness = measureValue(boardOrExtent.thickness !== undefined ? boardOrExtent.thickness : thicknessArg);
    return { width, length, thickness };
  }
  return { width: null, length: null, thickness: measureValue(thicknessArg) };
}

function mapDepth(point, thickness) {
  const z = measureValue(point && point.z);
  if (z === null || thickness === null) return null;
  return -z - thickness;
}

export function boardToBottom(point, boardOrWidth, thicknessArg) {
  if (!point || typeof point !== 'object') return null;
  const x = measureValue(point.x);
  const y = measureValue(point.y);
  const args = viewArgs(boardOrWidth, thicknessArg);
  if (x === null || y === null || args.width === null) return null;
  return { x: args.width - x, y, z: mapDepth(point, args.thickness) };
}

export function bottomToBoard(point, boardOrWidth, thicknessArg) {
  return boardToBottom(point, boardOrWidth, thicknessArg);
}

export function boardToRotatedBottom(point, boardOrLength, thicknessArg) {
  if (!point || typeof point !== 'object') return null;
  const x = measureValue(point.x);
  const y = measureValue(point.y);
  const args = viewArgs(boardOrLength, thicknessArg);
  if (x === null || y === null || args.length === null) return null;
  return { x, y: args.length - y, z: mapDepth(point, args.thickness) };
}

export function rotatedBottomToBoard(point, boardOrLength, thicknessArg) {
  return boardToRotatedBottom(point, boardOrLength, thicknessArg);
}

export function sweepTip(envelope, placement = {}) {
  if (!envelope || envelope.kind !== 'sweep' || !envelope.pivot) return null;
  const px = measureValue(envelope.pivot.x);
  const py = measureValue(envelope.pivot.y);
  const radius = measureValue(envelope.radius);
  const angle = measureValue(envelope.restAngle);
  if (px === null || py === null || radius === null || angle === null) return null;
  const radians = angle * Math.PI / 180;
  return localToBoard({ x: px + radius * Math.cos(radians), y: py + radius * Math.sin(radians) }, placement);
}

const hasOwn = (obj, key) => obj !== null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
function shapeOffset(shape, key) {
  return hasOwn(shape, key) ? measureValue(shape[key]) : 0;
}
function boundsOfPoints(points) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** Bounding box of a part's resolved footprint relative to its placement origin, including rotation and mirror. */
export function footprintOffsetBounds(project, part) {
  if (!part || typeof part !== 'object' || !part.placement || typeof part.placement !== 'object') return null;
  const resolved = resolvePart(project, part);
  const shape = resolved && resolved.footprint;
  if (!shape || typeof shape !== 'object') return null;
  if (measureValue(part.placement.rotation) === null) return null;
  const zeroPlacement = { x: 0, y: 0, rotation: part.placement.rotation, mirror: part.placement.mirror === true };
  if (shape.shape === 'circle') {
    const diameter = measureValue(shape.diameter);
    if (diameter === null || diameter <= 0) return null;
    const ox = shapeOffset(shape, 'x');
    const oy = shapeOffset(shape, 'y');
    if (ox === null || oy === null) return null;
    const center = localToBoard({ x: ox, y: oy }, zeroPlacement);
    if (!center) return null;
    const r = diameter / 2;
    return { minX: center.x - r, maxX: center.x + r, minY: center.y - r, maxY: center.y + r };
  }
  if (shape.shape === 'rect') {
    const width = measureValue(shape.width);
    const length = measureValue(shape.length);
    if (width === null || length === null || width <= 0 || length <= 0) return null;
    const ox = shapeOffset(shape, 'x');
    const oy = shapeOffset(shape, 'y');
    if (ox === null || oy === null) return null;
    const points = [
      { x: ox - width / 2, y: oy - length / 2 },
      { x: ox + width / 2, y: oy - length / 2 },
      { x: ox + width / 2, y: oy + length / 2 },
      { x: ox - width / 2, y: oy + length / 2 },
    ].map((p) => localToBoard(p, zeroPlacement));
    if (points.some((p) => !p)) return null;
    return boundsOfPoints(points);
  }
  if (shape.shape === 'polygon') {
    if (!Array.isArray(shape.points) || shape.points.length < 3) return null;
    const points = shape.points.map((p) => localToBoard(p, zeroPlacement));
    if (points.some((p) => !p)) return null;
    return boundsOfPoints(points);
  }
  return null;
}

/**
 * The shooter lane beside the plunger: a vertical strip along the right side
 * of the playfield, from the bottom edge up to 75% of the board length.
 * It follows the plunger, so moving the plunger moves the lane.
 */
export function shooterLane(project) {
  if (!project || !Array.isArray(project.parts)) return null;
  const extents = boardExtents(project.board);
  if (!extents || !(extents.width > 0) || !(extents.length > 0)) return null;
  const plunger = project.parts.find((part) => part && part.type === 'plunger'
    && part.placement && typeof part.placement === 'object');
  if (!plunger) return null;
  const x = measureValue(plunger.placement.x);
  const y = measureValue(plunger.placement.y);
  if (x === null || y === null) return null;
  const resolved = resolvePart(project, plunger);
  const footprint = resolved && resolved.footprint && resolved.footprint.shape === 'rect' ? resolved.footprint : null;
  const width = footprint ? measureValue(footprint.width) : null;
  const laneWidth = width !== null && width > 0 ? width : 0;
  const lineX = x - laneWidth / 2 - 0.125;
  const top = extents.length * 0.75;
  const minX = lineX;
  const maxX = Math.max(minX + 0.08, Math.min(extents.width, x + laneWidth / 2));
  return {
    lineX,
    top,
    minX,
    maxX,
    minY: 0,
    maxY: top,
    width: maxX - minX,
    height: top,
    plungerId: typeof plunger.id === 'string' ? plunger.id : null,
  };
}
