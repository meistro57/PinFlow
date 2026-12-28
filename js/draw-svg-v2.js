// Plan view for v2 projects: known shapes solid, unknown/placeholder shapes dashed and labeled unverified.
import { ftIn, inch, esc } from './util.js';
import { boardExtents, localToBoard, measureValue, resolvePart } from './domain/v2/geometry.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (obj, key) => isObject(obj) && Object.prototype.hasOwnProperty.call(obj, key);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const COLORS = {
  bumper: '#c98600', flipper: '#7a4bc2', slingshot: '#1f7a74', target: '#2b6cb0',
  rollover: '#6b4bb5', plunger: '#4f5761', trough: '#4f5761', button: '#8a5608',
};

function sourceOf(m) { return isObject(m) && typeof m.source === 'string' ? m.source : null; }
function isUnverifiedMeasure(m) {
  if (m === null || m === undefined) return true;
  const value = measureValue(m);
  if (value === null) return true;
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
      { x: ox - width / 2, y: oy - length / 2 },
      { x: ox + width / 2, y: oy - length / 2 },
      { x: ox + width / 2, y: oy + length / 2 },
      { x: ox - width / 2, y: oy + length / 2 },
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

function partialRect(shape, placement) {
  if (!isObject(shape) || shape.shape !== 'rect') return null;
  const width = measureValue(shape.width);
  const length = measureValue(shape.length);
  const ox = has(shape, 'x') ? measureValue(shape.x) : 0;
  const oy = has(shape, 'y') ? measureValue(shape.y) : 0;
  if (ox === null || oy === null) return null;
  if (width !== null && width > 0 && length === null) {
    const a = localToBoard({ x: ox - width / 2, y: oy }, placement);
    const b = localToBoard({ x: ox + width / 2, y: oy }, placement);
    return a && b ? { kind: 'line', a, b, unverified: true } : null;
  }
  if (length !== null && length > 0 && width === null) {
    const a = localToBoard({ x: ox, y: oy - length / 2 }, placement);
    const b = localToBoard({ x: ox, y: oy + length / 2 }, placement);
    return a && b ? { kind: 'line', a, b, unverified: true } : null;
  }
  return null;
}

function sweepRest(envelope, placement) {
  if (!isObject(envelope) || envelope.kind !== 'sweep') return null;
  const pivot = isObject(envelope.pivot) ? envelope.pivot : {};
  const px = measureValue(pivot.x);
  const py = measureValue(pivot.y);
  const restAngle = measureValue(envelope.restAngle);
  const radius = measureValue(envelope.radius);
  if (px === null || py === null || restAngle === null || radius === null || radius <= 0) return null;
  const angle = (restAngle * Math.PI) / 180;
  const a = localToBoard({ x: px, y: py }, placement);
  const b = localToBoard({ x: px + radius * Math.cos(angle), y: py + radius * Math.sin(angle) }, placement);
  if (!a || !b) return null;
  return { kind: 'line', a, b, unverified: true, width: Math.max(7, Math.min(18, radius * 20 * 0.2)) };
}

function pointsText(points) {
  return points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
}

export function drawSvgV2(m, { selected = null, grid = false, dimensions = true } = {}, S = 18, pad = 5) {
  const extents = boardExtents(m.board) || { width: 20.25, length: 42 };
  const W = extents.width;
  const L = extents.length;
  const X = (x) => ((x + pad) * S).toFixed(1);
  const Y = (y) => ((L - y + pad) * S).toFixed(1);
  const o = [];
  const line = (x1, y1, x2, y2, c = '#8b8272', w = 1, extra = '') => {
    const dash = extra ? `${extra} ` : '';
    o.push(`<line x1="${X(x1)}" y1="${Y(y1)}" x2="${X(x2)}" y2="${Y(y2)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" ${dash}/>`);
  };
  const text = (x, y, s, size = 12, extra = '') =>
    o.push(`<text x="${X(x)}" y="${Y(y)}" font-size="${size}" text-anchor="middle" ${extra}>${s}</text>`);
  const pts = (points) => points.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ');

  const outline = m.board && isObject(m.board.outline) ? m.board.outline : null;
  let boardShape = '';
  let boardPoints = null;
  if (outline && outline.kind === 'polygon' && Array.isArray(outline.points)) {
    const pts = outline.points.map((p) => ({ x: measureValue(p && p.x), y: measureValue(p && p.y) }));
    if (pts.length >= 3 && pts.every((p) => isNum(p.x) && isNum(p.y))) boardPoints = pts;
  }
  if (boardPoints) {
    boardShape = `<polygon points="${pts(boardPoints)}" fill="#fff" stroke="#2b2418" stroke-width="2"/>`;
    o.push(`<defs><clipPath id="board-clip"><polygon points="${pts(boardPoints)}"/></clipPath></defs>`);
  } else {
    boardShape = `<rect x="${X(0)}" y="${Y(L)}" width="${W * S}" height="${L * S}" fill="#fff" stroke="#2b2418" stroke-width="2"/>`;
    o.push(`<defs><clipPath id="board-clip"><rect x="${X(0)}" y="${Y(L)}" width="${W * S}" height="${L * S}"/></clipPath></defs>`);
  }
  o.push(boardShape);
  if (grid) {
    o.push('<g clip-path="url(#board-clip)">');
    for (let x = 1; x < W; x += 1) line(x, 0, x, L, x % 6 === 0 ? '#e3d8c2' : '#f0e8d8', x % 6 === 0 ? 1 : 0.5);
    for (let y = 1; y < L; y += 1) line(0, y, W, y, y % 6 === 0 ? '#e3d8c2' : '#f0e8d8', y % 6 === 0 ? 1 : 0.5);
    o.push('</g>');
  }

  for (const p of m.parts) {
    if (!isObject(p)) continue;
    const placement = p.placement;
    if (!isObject(placement)) continue;
    const px = measureValue(placement.x);
    const py = measureValue(placement.y);
    if (px === null || py === null) continue;
    const rotation = measureValue(placement.rotation);
    const origin = rotation === null ? null : localToBoard({ x: 0, y: 0 }, placement);
    const placementUnverified = isUnverifiedMeasure(placement.x) || isUnverifiedMeasure(placement.y)
      || isUnverifiedMeasure(placement.rotation);
    const color = COLORS[p.type] || '#4f5761';
    o.push(`<g data-id="${esc(p.id)}" class="part${placementUnverified ? ' unverified' : ''}">`);

    let geom = null;
    let resolved = null;
    if (origin) {
      resolved = resolvePart(m, p);
      if (resolved) {
        geom = shapeGeometry(resolved.footprint, placement);
        if (!geom) geom = sweepRest(resolved.movingEnvelope, placement);
        if (!geom) geom = partialRect(resolved.footprint, placement);
      }
    } else {
      geom = { kind: 'marker', x: px, y: py, unverified: true };
    }
    if (!geom) geom = { kind: 'marker', x: origin ? origin.x : px, y: origin ? origin.y : py, unverified: true };
    const unverified = placementUnverified || geom.unverified !== false;
    let anchor = geom.kind === 'circle' ? { x: geom.x, y: geom.y }
      : geom.kind === 'line' ? { x: (geom.a.x + geom.b.x) / 2, y: (geom.a.y + geom.b.y) / 2 }
        : geom.kind === 'polygon'
          ? { x: geom.points.reduce((n, q) => n + q.x, 0) / geom.points.length, y: geom.points.reduce((n, q) => n + q.y, 0) / geom.points.length }
          : { x: geom.x, y: geom.y };

    if (p.id === selected) {
      const around = geom.kind === 'circle' ? geom.radius + 0.45
        : geom.kind === 'line' ? Math.max(1.2, Math.hypot(geom.a.x - geom.b.x, geom.a.y - geom.b.y) / 2 + 0.4)
          : geom.kind === 'polygon' ? Math.max(1.2, Math.max(...geom.points.map((q) => Math.hypot(q.x - anchor.x, q.y - anchor.y))) + 0.4)
            : 1.2;
      o.push(`<circle cx="${X(anchor.x)}" cy="${Y(anchor.y)}" r="${around * S}" fill="#2b6cb0" fill-opacity=".08" stroke="#2b6cb0" stroke-width="1.5" stroke-dasharray="5 4"/>`);
    }

    const dash = unverified ? 'stroke-dasharray="7 4"' : '';
    if (geom.kind === 'circle') {
      o.push(`<circle cx="${X(geom.x)}" cy="${Y(geom.y)}" r="${geom.radius * S}" fill="${unverified ? 'none' : color}" fill-opacity="${unverified ? 0 : 0.32}" stroke="${color}" stroke-width="${unverified ? 1.6 : 2}" ${dash}/>`);
    } else if (geom.kind === 'polygon') {
      o.push(`<polygon points="${pts(geom.points)}" fill="${unverified ? 'none' : color}" fill-opacity="${unverified ? 0 : 0.32}" stroke="${color}" stroke-width="${unverified ? 1.6 : 2}" stroke-linejoin="round" ${dash}/>`);
    } else if (geom.kind === 'line') {
      const w = geom.width || 10;
      o.push(`<line x1="${X(geom.a.x)}" y1="${Y(geom.a.y)}" x2="${X(geom.b.x)}" y2="${Y(geom.b.y)}" stroke="${color}" stroke-width="${unverified ? Math.max(2, w * 0.45) : w}" stroke-linecap="round" ${dash}/>`);
    } else {
      o.push(`<circle cx="${X(geom.x)}" cy="${Y(geom.y)}" r="7" fill="none" stroke="${color}" stroke-width="1.6" stroke-dasharray="4 3"/>`);
      o.push(`<path d="M ${X(geom.x - 0.35)} ${Y(geom.y)} H ${X(geom.x + 0.35)} M ${X(geom.x)} ${Y(geom.y - 0.35)} V ${Y(geom.y + 0.35)}" stroke="${color}" stroke-width="1.4"/>`);
    }
    text(anchor.x, anchor.y + 0.25, esc(p.id), 11, 'fill="#2b2418" font-weight="600"');
    if (unverified) text(anchor.x, anchor.y - 0.45, 'unverified', 10, 'fill="#b42323" font-style="italic"');
    o.push('</g>');
  }

  if (dimensions) {
    line(0, -1.5, W, -1.5); line(0, -0.4, 0, -2); line(W, -0.4, W, -2);
    text(W / 2, -2.6, ftIn(W), 14);
    line(-1.5, 0, -1.5, L); line(-0.4, 0, -2, 0); line(-0.4, L, -2, L);
    text(-2.2, L / 2, ftIn(L), 14, `transform="rotate(-90 ${X(-2.2)} ${Y(L / 2)})"`);
  }
  text(W / 2, L + 1.5, esc(m.name), 20, 'font-weight="700"');
  const w = (W + 2 * pad) * S, h = (L + 2 * pad) * S;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Arial, sans-serif" fill="#2b2418"><rect width="100%" height="100%" fill="#faf6ec"/>${o.join('')}</svg>`;
}

