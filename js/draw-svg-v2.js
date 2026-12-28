// Plan view for v2 projects: representative colors, labels outside parts, unknown geometry dashed with light fill.
import { ftIn, inch, esc } from './util.js';
import { boardExtents, localToBoard, measureValue, resolvePart, shooterLane } from './domain/v2/geometry.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (obj, key) => isObject(obj) && Object.prototype.hasOwnProperty.call(obj, key);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const STYLES = {
  bumper: { fill: '#f5b72e', stroke: '#2b2418', light: '#fff1c9' },
  flipper: { fill: '#9a6bd6', stroke: '#5a2f9c', light: '#eadff8' },
  slingshot: { fill: '#4aa39e', stroke: '#1f5f5b', light: '#d8f0ee' },
  target: { fill: '#6fa3d9', stroke: '#1f4f82', light: '#e0ecfa' },
  rollover: { fill: '#9a6bd6', stroke: '#5a2f9c', light: '#ebe1fa' },
  plunger: { fill: '#c9ced6', stroke: '#2b2418', light: '#eef0f3' },
  trough: { fill: '#2b2418', stroke: '#2b2418', light: '#eef0f3' },
  button: { fill: '#f5b72e', stroke: '#2b2418', light: '#fff1c9' },
  default: { fill: '#8b95a1', stroke: '#4f5761', light: '#eef0f3' },
};
const styleFor = (type) => STYLES[type] || STYLES.default;

function sourceOf(m) { return isObject(m) && typeof m.source === 'string' ? m.source : null; }
function isUnverifiedMeasure(m) {
  if (m === null || m === undefined) return true;
  if (measureValue(m) === null) return true;
  const source = sourceOf(m);
  return source === 'placeholder' || !['design', 'datasheet', 'measured'].includes(source);
}
function shapeUnverified(shape) {
  if (!isObject(shape)) return true;
  if (shape.shape === 'circle') {
    return isUnverifiedMeasure(shape.diameter) || (has(shape, 'x') && isUnverifiedMeasure(shape.x))
      || (has(shape, 'y') && isUnverifiedMeasure(shape.y));
  }
  if (shape.shape === 'rect') {
    return isUnverifiedMeasure(shape.width) || isUnverifiedMeasure(shape.length)
      || (has(shape, 'x') && isUnverifiedMeasure(shape.x)) || (has(shape, 'y') && isUnverifiedMeasure(shape.y));
  }
  if (shape.shape === 'polygon') {
    return !Array.isArray(shape.points) || shape.points.some((p) => !isObject(p)
      || isUnverifiedMeasure(p.x) || isUnverifiedMeasure(p.y));
  }
  return true;
}

function shapeGeometry(shape, placement) {
  if (!isObject(shape)) return null;
  if (shape.shape === 'circle') {
    const diameter = measureValue(shape.diameter);
    if (diameter === null || diameter <= 0) return null;
    const ox = has(shape, 'x') ? measureValue(shape.x) : 0;
    const oy = has(shape, 'y') ? measureValue(shape.y) : 0;
    if (ox === null || oy === null) return null;
    const center = localToBoard({ x: ox, y: oy }, placement);
    if (!center) return null;
    return { kind: 'circle', x: center.x, y: center.y, radius: diameter / 2, unverified: shapeUnverified(shape) };
  }
  if (shape.shape === 'rect') {
    const width = measureValue(shape.width);
    const length = measureValue(shape.length);
    if (width === null || length === null || width <= 0 || length <= 0) return null;
    const ox = has(shape, 'x') ? measureValue(shape.x) : 0;
    const oy = has(shape, 'y') ? measureValue(shape.y) : 0;
    if (ox === null || oy === null) return null;
    const points = [
      { x: ox - width / 2, y: oy - length / 2 }, { x: ox + width / 2, y: oy - length / 2 },
      { x: ox + width / 2, y: oy + length / 2 }, { x: ox - width / 2, y: oy + length / 2 },
    ].map((p) => localToBoard(p, placement));
    if (points.some((p) => !p)) return null;
    return { kind: 'polygon', points, unverified: shapeUnverified(shape) };
  }
  if (shape.shape === 'polygon') {
    if (!Array.isArray(shape.points) || shape.points.length < 3) return null;
    const points = shape.points.map((p) => localToBoard(p, placement));
    if (points.some((p) => !p)) return null;
    return { kind: 'polygon', points, unverified: shapeUnverified(shape) };
  }
  return null;
}

function sweepRestGeometry(envelope, placement) {
  if (!isObject(envelope) || envelope.kind !== 'sweep') return null;
  const pivot = isObject(envelope.pivot) ? envelope.pivot : {};
  const px = measureValue(pivot.x);
  const py = measureValue(pivot.y);
  const restAngle = measureValue(envelope.restAngle);
  const radius = measureValue(envelope.radius);
  if (px === null || py === null || restAngle === null || radius === null || radius <= 0) return null;
  const angle = (restAngle * Math.PI) / 180;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const perpX = -dy;
  const perpY = dx;
  const base = Math.min(0.43, Math.max(0.22, radius * 0.12));
  const tip = base * 0.55;
  const local = [
    { x: px + perpX * base, y: py + perpY * base },
    { x: px + dx * radius + perpX * tip, y: py + dy * radius + perpY * tip },
    { x: px + dx * radius - perpX * tip, y: py + dy * radius - perpY * tip },
    { x: px - perpX * base, y: py - perpY * base },
  ];
  const points = local.map((p) => localToBoard(p, placement));
  if (points.some((p) => !p)) return null;
  return { kind: 'polygon', points, unverified: true };
}

function partialRectGeometry(shape, placement) {
  if (!isObject(shape) || shape.shape !== 'rect') return null;
  const width = measureValue(shape.width);
  const length = measureValue(shape.length);
  const ox = has(shape, 'x') ? measureValue(shape.x) : 0;
  const oy = has(shape, 'y') ? measureValue(shape.y) : 0;
  if (ox === null || oy === null) return null;
  let w = width;
  let l = length;
  if (w !== null && w > 0 && l === null) l = 0.35;
  else if (l !== null && l > 0 && w === null) w = 0.35;
  else return null;
  const local = [
    { x: ox - w / 2, y: oy - l / 2 }, { x: ox + w / 2, y: oy - l / 2 },
    { x: ox + w / 2, y: oy + l / 2 }, { x: ox - w / 2, y: oy + l / 2 },
  ];
  const points = local.map((p) => localToBoard(p, placement));
  if (points.some((p) => !p)) return null;
  return { kind: 'polygon', points, unverified: true };
}

function boundsOfPoints(points) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
function boundsOfGeometry(geom) {
  if (geom.kind === 'circle') {
    return { minX: geom.x - geom.radius, maxX: geom.x + geom.radius, minY: geom.y - geom.radius, maxY: geom.y + geom.radius };
  }
  return boundsOfPoints(geom.points);
}
function rectFromBounds(b, pad = 0) {
  return { x: b.minX - pad, y: b.minY - pad, w: (b.maxX - b.minX) + pad * 2, h: (b.maxY - b.minY) + pad * 2 };
}
function rectsOverlap(a, b) {
  return a.x < b.x + b.w - 1e-9 && a.x + a.w > b.x + 1e-9
    && a.y < b.y + b.h - 1e-9 && a.y + a.h > b.y + 1e-9;
}
function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function labelLinesFor(p, px, py) {
  const pos = px !== null && py !== null ? `${inch(px)}, ${inch(py)}` : null;
  const lines = [];
  if (p.type === 'bumper') lines.push(`S${p.switch} C${p.coil}`);
  else if (p.type === 'slingshot') lines.push(`S${p.switch} C${p.coil}`);
  else if (p.type === 'target') lines.push(`S${p.switch}`);
  else if (p.type === 'rollover') lines.push(`S${p.switch}${p.light !== undefined ? ` L${p.light}` : ''}`);
  else if (p.type === 'plunger') lines.push(`S${p.switch}`);
  else if (p.type === 'trough') return { lines: ['Drain to trough', ...(pos ? [pos] : [])], wiring: false };
  else if (p.type === 'button') lines.push(`S${p.switch}`);
  if (pos) lines.push(pos);
  return { lines, wiring: lines.length > 0 && lines[0].startsWith('S') };
}

function placeLabel(text, ownBounds, obstacles, placedLabels, W, L, S, options = {}) {
  const { lines, font, lineH, w, h } = text;
  if (!lines.length) return null;
  if (w > W + 1e-9 || h > L + 1e-9) return null;
  const gap = 0.42;
  const cx = (ownBounds.minX + ownBounds.maxX) / 2;
  const cy = (ownBounds.minY + ownBounds.maxY) / 2;
  const blocked = [...obstacles, ...placedLabels];
  const inside = (r) => r.x >= -1e-9 && r.y >= -1e-9
    && r.x + r.w <= W + 1e-9 && r.y + r.h <= L + 1e-9;
  const free = (r) => inside(r) && !blocked.some((o) => rectsOverlap(r, o));
  if (options.side) {
    const y = options.side === 'top' ? ownBounds.maxY + gap : ownBounds.minY - gap - h;
    if (y < -1e-9 || y + h > L + 1e-9) return null;
    const maxX = W - w;
    if (maxX < -1e-9) return null;
    const base = Math.min(Math.max(cx - w / 2, 0), maxX);
    const offsets = [0];
    for (let d = 0.1; d <= W; d += 0.1) offsets.push(d, -d);
    for (const off of offsets) {
      const x = Math.round((base + off) * 1e6) / 1e6;
      if (x < -1e-9 || x > maxX + 1e-9) continue;
      const rect = { x, y, w, h };
      if (free(rect)) return { rect, lines, font, lineH };
    }
    return null;
  }
  const near = [
    { x: cx - w / 2, y: ownBounds.maxY + gap },
    { x: cx - w / 2, y: ownBounds.minY - gap - h },
    { x: ownBounds.maxX + gap, y: cy - h / 2 },
    { x: ownBounds.minX - gap - w, y: cy - h / 2 },
    { x: ownBounds.maxX - w, y: ownBounds.maxY + gap },
    { x: ownBounds.minX, y: ownBounds.maxY + gap },
    { x: ownBounds.maxX - w, y: ownBounds.minY - gap - h },
    { x: ownBounds.minX, y: ownBounds.minY - gap - h },
  ].map((r) => ({ ...r, w, h }));
  for (const rect of near) {
    if (free(rect)) return { rect, lines, font, lineH };
  }
  const maxX = W - w;
  const maxY = L - h;
  if (maxX < -1e-9 || maxY < -1e-9) return null;
  const step = 0.25;
  const xs = [];
  for (let x = 0; x <= maxX + 1e-9; x += step) xs.push(Math.round(x * 1e6) / 1e6);
  if (!xs.length || maxX - xs[xs.length - 1] > 1e-9) xs.push(Math.round(maxX * 1e6) / 1e6);
  const ys = [];
  for (let y = 0; y <= maxY + 1e-9; y += step) ys.push(Math.round(y * 1e6) / 1e6);
  if (!ys.length || maxY - ys[ys.length - 1] > 1e-9) ys.push(Math.round(maxY * 1e6) / 1e6);
  let best = null;
  let bestDist = Infinity;
  for (const y of ys) {
    for (const x of xs) {
      const rect = { x, y, w, h };
      if (!free(rect)) continue;
      const dist = Math.hypot(x + w / 2 - cx, y + h / 2 - cy);
      if (dist < bestDist - 1e-9) { bestDist = dist; best = rect; }
    }
  }
  return best ? { rect: best, lines, font, lineH } : null;
}

function measureLabel(lines, S) {
  const font = 11;
  const lineH = 12.5 / S;
  const textW = Math.max(...lines.map((l) => l.length * font * 0.56 / S));
  return { lines, font, lineH, w: textW + 0.12, h: lines.length * lineH + 0.1 };
}

export function drawSvgV2(m, { selected = null, grid = false, dimensions = true } = {}, S = 18, pad = 5) {
  const selectedSet = new Set(Array.isArray(selected) ? selected : selected ? [selected] : []);
  const extents = boardExtents(m.board) || { width: 20.25, length: 42 };
  const W = extents.width;
  const L = extents.length;
  const lane = shooterLane(m);
  const X = (x) => ((x + pad) * S).toFixed(1);
  const Y = (y) => ((L - y + pad) * S).toFixed(1);
  const pts = (points) => points.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ');
  const o = [];
  const line = (x1, y1, x2, y2, c = '#8b8272', w = 1, dash = '') =>
    o.push(`<line x1="${X(x1)}" y1="${Y(y1)}" x2="${X(x2)}" y2="${Y(y2)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
  const text = (x, y, s, size = 12, extra = '') =>
    o.push(`<text x="${X(x)}" y="${Y(y)}" font-size="${size}" ${extra}>${s}</text>`);

  const outline = m.board && isObject(m.board.outline) ? m.board.outline : null;
  let boardPoints = null;
  if (outline && outline.kind === 'polygon' && Array.isArray(outline.points)) {
    const p = outline.points.map((q) => ({ x: measureValue(q && q.x), y: measureValue(q && q.y) }));
    if (p.length >= 3 && p.every((q) => isNum(q.x) && isNum(q.y))) boardPoints = p;
  }
  if (boardPoints) {
    o.push(`<defs><clipPath id="board-clip"><polygon points="${pts(boardPoints)}"/></clipPath></defs>`);
    o.push(`<polygon points="${pts(boardPoints)}" fill="#fff" stroke="#2b2418" stroke-width="2"/>`);
  } else {
    o.push(`<defs><clipPath id="board-clip"><rect x="${X(0)}" y="${Y(L)}" width="${W * S}" height="${L * S}"/></clipPath></defs>`);
    o.push(`<rect x="${X(0)}" y="${Y(L)}" width="${W * S}" height="${L * S}" fill="#fff" stroke="#2b2418" stroke-width="2"/>`);
  }
  if (grid) {
    o.push('<g clip-path="url(#board-clip)">');
    for (let x = 1; x < W; x += 1) line(x, 0, x, L, x % 6 === 0 ? '#e3d8c2' : '#f0e8d8', x % 6 === 0 ? 1 : 0.5);
    for (let y = 1; y < L; y += 1) line(0, y, W, y, y % 6 === 0 ? '#e3d8c2' : '#f0e8d8', y % 6 === 0 ? 1 : 0.5);
    o.push('</g>');
  }

  const allObstacles = [];
  const partsToLabel = [];
  let unverifiedCount = 0;

  for (const p of m.parts) {
    if (!isObject(p) || !isObject(p.placement)) continue;
    const px = measureValue(p.placement.x);
    const py = measureValue(p.placement.y);
    if (px === null || py === null) continue;
    const rotation = measureValue(p.placement.rotation);
    const origin = rotation === null ? null : localToBoard({ x: 0, y: 0 }, p.placement);
    const placementUnverified = isUnverifiedMeasure(p.placement.x) || isUnverifiedMeasure(p.placement.y)
      || isUnverifiedMeasure(p.placement.rotation);
    const style = styleFor(p.type);
    const resolved = origin ? resolvePart(m, p) : null;
    const partUnverified = placementUnverified;
    o.push(`<g data-id="${esc(p.id)}" class="part${partUnverified ? ' unverified' : ''}">`);

    let obstacles = [];
    let ownBounds = null;
    let isUnverified = partUnverified;
    let marker = false;

    const drawPolygon = (points, unv) => {
      const fill = unv ? style.light : style.fill;
      const op = unv || p.type === 'bumper' || p.type === 'plunger' ? 1 : 0.72;
      o.push(`<polygon points="${pts(points)}" fill="${fill}" fill-opacity="${op}" stroke="${style.stroke}" stroke-width="${unv ? 1.6 : 1.8}" stroke-linejoin="round"${unv ? ' stroke-dasharray="7 4"' : ''} class="part-shape"/>`);
    };
    const drawCircle = (cx, cy, r, unv) => {
      const fill = unv ? style.light : style.fill;
      o.push(`<circle cx="${X(cx)}" cy="${Y(cy)}" r="${r * S}" fill="${fill}" stroke="${style.stroke}" stroke-width="${unv ? 1.6 : 1.8}"${unv ? ' stroke-dasharray="7 4"' : ''} class="part-shape"/>`);
    };
    const addObstacleBounds = (b, pad = 0.06) => {
      const rect = rectFromBounds(b, pad);
      obstacles.push(rect);
      allObstacles.push(rect);
    };

    if (p.type === 'plunger' && origin) {
      const fp = resolved && isObject(resolved.footprint) ? resolved.footprint : null;
      const width = fp && fp.shape === 'rect' ? measureValue(fp.width) : null;
      const laneX = lane ? lane.lineX : origin.x - (width !== null && width > 0 ? width / 2 : 0) - 0.125;
      const laneTop = lane ? lane.top : L * 0.75;
      isUnverified = partUnverified || isUnverifiedMeasure(fp && fp.width) || isUnverifiedMeasure(fp && fp.length);
      line(laneX, 0, laneX, laneTop, '#2b2418', 2);
      o.push(`<circle cx="${X(origin.x)}" cy="${Y(origin.y)}" r="${0.53125 * S}" fill="${isUnverified ? style.light : style.fill}" stroke="${style.stroke}" stroke-width="1.6"${isUnverified ? ' stroke-dasharray="7 4"' : ''} class="part-shape"/>`);
      const laneRect = lane
        ? { x: lane.minX, y: lane.minY, w: lane.width, h: lane.height }
        : { x: laneX - 0.08, y: 0, w: 0.16, h: laneTop };
      obstacles.push(laneRect); allObstacles.push(laneRect);
      ownBounds = { minX: origin.x - 0.54, maxX: origin.x + 0.54, minY: origin.y - 0.54, maxY: origin.y + 0.54 };
      addObstacleBounds(ownBounds, 0.02);
    } else if (p.type === 'trough' && origin) {
      const fp = resolved && isObject(resolved.footprint) ? resolved.footprint : null;
      const width = fp && fp.shape === 'rect' ? measureValue(fp.width) : null;
      isUnverified = partUnverified || isUnverifiedMeasure(fp && fp.width) || isUnverifiedMeasure(fp && fp.length);
      if (width !== null && width > 0) {
        const b = { minX: origin.x - width / 2, maxX: origin.x + width / 2, minY: origin.y - 0.22, maxY: origin.y + 0.22 };
        if (isUnverified) {
          o.push(`<rect x="${X(b.minX)}" y="${Y(b.maxY)}" width="${(b.maxX - b.minX) * S}" height="${(b.maxY - b.minY) * S}" fill="${style.light}" stroke="${style.stroke}" stroke-width="1.4" stroke-dasharray="7 4" class="part-shape"/>`);
        }
        line(origin.x - width / 2, origin.y, origin.x + width / 2, origin.y, '#2b2418', 4);
        ownBounds = b;
        addObstacleBounds(b, 0.04);
      } else {
        marker = true;
        isUnverified = true;
      }
    } else {
      let geom = null;
      if (origin && resolved) {
        geom = shapeGeometry(resolved.footprint, p.placement);
        if (!geom && p.type === 'flipper') geom = sweepRestGeometry(resolved.movingEnvelope, p.placement);
        if (!geom) geom = partialRectGeometry(resolved.footprint, p.placement);
      }
      if (!origin) {
        geom = { kind: 'marker', x: px, y: py, unverified: true };
      }
      if (!geom) {
        geom = { kind: 'marker', x: origin ? origin.x : px, y: origin ? origin.y : py, unverified: true };
      }
      if (geom.kind === 'marker') {
        marker = true;
        isUnverified = true;
        const r = 0.32;
        o.push(`<circle cx="${X(geom.x)}" cy="${Y(geom.y)}" r="${r * S}" fill="${style.light}" stroke="${style.stroke}" stroke-width="1.6" stroke-dasharray="5 3" class="part-shape"/>`);
        line(geom.x - r * 0.6, geom.y, geom.x + r * 0.6, geom.y, style.stroke, 1.4);
        line(geom.x, geom.y - r * 0.6, geom.x, geom.y + r * 0.6, style.stroke, 1.4);
        ownBounds = { minX: geom.x - r, maxX: geom.x + r, minY: geom.y - r, maxY: geom.y + r };
        addObstacleBounds(ownBounds, 0.04);
      } else {
        isUnverified = isUnverified || geom.unverified !== false;
        if (geom.kind === 'circle') drawCircle(geom.x, geom.y, geom.radius, isUnverified);
        else drawPolygon(geom.points, isUnverified);
        ownBounds = boundsOfGeometry(geom);
        addObstacleBounds(ownBounds, 0.06);
      }
    }

    if (marker) {
      const r = 0.32;
      const bx = origin ? origin.x : px;
      const by = origin ? origin.y : py;
      if (!ownBounds) {
        o.push(`<circle cx="${X(bx)}" cy="${Y(by)}" r="${r * S}" fill="${style.light}" stroke="${style.stroke}" stroke-width="1.6" stroke-dasharray="5 3" class="part-shape"/>`);
        line(bx - r * 0.6, by, bx + r * 0.6, by, style.stroke, 1.4);
        line(bx, by - r * 0.6, bx, by + r * 0.6, style.stroke, 1.4);
        ownBounds = { minX: bx - r, maxX: bx + r, minY: by - r, maxY: by + r };
        addObstacleBounds(ownBounds, 0.04);
      }
    }

    if (isUnverified) unverifiedCount += 1;
    if (selectedSet.has(p.id) && ownBounds) {
      const b = { minX: ownBounds.minX - 0.35, maxX: ownBounds.maxX + 0.35, minY: ownBounds.minY - 0.35, maxY: ownBounds.maxY + 0.35 };
      o.push(`<rect class="selection" x="${X(b.minX)}" y="${Y(b.maxY)}" width="${(b.maxX - b.minX) * S}" height="${(b.maxY - b.minY) * S}" rx="${0.2 * S}" fill="#2b6cb0" fill-opacity=".07" stroke="#2b6cb0" stroke-width="1.5" stroke-dasharray="5 4"/>`);
      if (selectedSet.size === 1) {
        const hx = (ownBounds.minX + ownBounds.maxX) / 2;
        const hy = ownBounds.maxY + 0.55;
        o.push(`<g class="rotate-handle" data-rotate-handle="${esc(p.id)}"><line x1="${X(hx)}" y1="${Y(ownBounds.maxY + 0.12)}" x2="${X(hx)}" y2="${Y(hy)}" stroke="#2b6cb0" stroke-width="1.4"/><circle cx="${X(hx)}" cy="${Y(hy)}" r="${0.32 * S}" fill="#fff" stroke="#2b6cb0" stroke-width="2"/><path d="M ${X(hx - 0.16)} ${Y(hy)} A 0.16 ${0.16} 0 1 1 ${X(hx + 0.16)} ${Y(hy)}" fill="none" stroke="#2b6cb0" stroke-width="1.4"/></g>`);
      }
    }
    o.push('</g>');
    const lines = labelLinesFor(p, px, py);
    if (marker) lines.lines.unshift(p.id);
    if (ownBounds) partsToLabel.push({ lines: lines.lines, wiring: lines.wiring, ownBounds, obstacles, isFlipper: p.type === 'flipper' });
  }

  const placedLabels = [];
  const nonFlippers = partsToLabel.filter((entry) => !entry.isFlipper);
  const flippers = partsToLabel.filter((entry) => entry.isFlipper);
  const place = (entry, label) => {
    if (!label) return;
    placedLabels.push(label.rect);
    o.push(`<g class="part-labels">`);
    label.lines.forEach((str, i) => {
      const cy = label.rect.y + label.rect.h - (i + 0.5) * label.lineH;
      o.push(`<text class="part-label" x="${X(label.rect.x + label.rect.w / 2)}" y="${Y(cy)}" font-size="${label.font}" text-anchor="middle" dominant-baseline="middle" fill="#2b2418"${i === 0 && entry.wiring ? ' font-weight="600"' : ''}>${esc(str)}</text>`);
    });
    o.push('</g>');
  };
  for (const entry of nonFlippers) {
    place(entry, placeLabel(measureLabel(entry.lines, S), entry.ownBounds, allObstacles, placedLabels, W, L, S));
  }
  if (flippers.length) {
    let side = null;
    let chosen = null;
    for (const candidateSide of ['top', 'bottom']) {
      const trialPlaced = [...placedLabels];
      const results = [];
      let ok = true;
      for (const entry of flippers) {
        const label = placeLabel(measureLabel(entry.lines, S), entry.ownBounds, allObstacles, trialPlaced, W, L, S, { side: candidateSide });
        if (!label) { ok = false; break; }
        trialPlaced.push(label.rect);
        results.push({ entry, label });
      }
      if (ok) { side = candidateSide; chosen = results; break; }
    }
    if (chosen) {
      for (const item of chosen) place(item.entry, item.label);
    } else {
      for (const entry of flippers) place(entry, placeLabel(measureLabel(entry.lines, S), entry.ownBounds, allObstacles, placedLabels, W, L, S));
    }
  }

  if (unverifiedCount > 0) {
    const legend = `${unverifiedCount} ${unverifiedCount === 1 ? 'part' : 'parts'} unverified`;
    const legendW = legend.length * 13 * 0.56 / S;
    const ly = L + 3.05;
    const swW = 0.68;
    const swH = 0.32;
    const swX = W - legendW - swW - 0.22;
    o.push(`<rect x="${X(swX)}" y="${Y(ly + swH / 2)}" width="${swW * S}" height="${swH * S}" fill="#f6f0e3" stroke="#4f5761" stroke-width="1.3" stroke-dasharray="5 3"/>`);
    o.push(`<text class="unverified-legend" data-unverified-legend x="${X(W)}" y="${Y(ly)}" font-size="13" text-anchor="end" fill="#4f5761">${esc(legend)}</text>`);
  }

  if (dimensions) {
    line(0, -1.5, W, -1.5); line(0, -0.4, 0, -2); line(W, -0.4, W, -2);
    text(W / 2, -2.6, ftIn(W), 14, 'text-anchor="middle"');
    line(-1.5, 0, -1.5, L); line(-0.4, 0, -2, 0); line(-0.4, L, -2, L);
    text(-2.2, L / 2, ftIn(L), 14, `text-anchor="middle" transform="rotate(-90 ${X(-2.2)} ${Y(L / 2)})"`);
  }
  o.push(`<text class="drawing-title" x="${X(W / 2)}" y="${Y(L + 1.5)}" font-size="20" text-anchor="middle" font-weight="700">${esc(m.name)}</text>`);
  const w = (W + 2 * pad) * S, h = (L + 2 * pad) * S;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Arial, sans-serif" fill="#2b2418"><rect width="100%" height="100%" fill="#faf6ec"/>${o.join('')}</svg>`;
}
