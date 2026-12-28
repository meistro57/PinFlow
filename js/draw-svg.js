// Dimensioned plan view, drawn from the same machine file the MPF export uses.
import { ftIn, inch, esc } from './util.js';
import { flipperTip } from './domain/machine.js';
import { drawSvgV2 } from './draw-svg-v2.js';

export const SCALE = 18, PAD = 5;

export function drawSvg(m, { selected = null, grid = false, dimensions = true } = {}) {
  if (m && typeof m === 'object' && !Array.isArray(m) && m.version === 2) {
    return drawSvgV2(m, { selected, grid, dimensions }, SCALE, PAD);
  }
  const S = SCALE, pad = PAD;
  const W = m.playfield.width, L = m.playfield.length;
  const X = (x) => ((x + pad) * S).toFixed(1), Y = (y) => ((L - y + pad) * S).toFixed(1);
  const o = [];
  const line = (x1, y1, x2, y2, c = '#8b8272', w = 1) =>
    o.push(`<line x1="${X(x1)}" y1="${Y(y1)}" x2="${X(x2)}" y2="${Y(y2)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`);
  const text = (x, y, s, size = 12, extra = '') =>
    o.push(`<text x="${X(x)}" y="${Y(y)}" font-size="${size}" text-anchor="middle" ${extra}>${s}</text>`);

  o.push(`<rect x="${X(0)}" y="${Y(L)}" width="${W * S}" height="${L * S}" fill="#fff" stroke="#2b2418" stroke-width="2"/>`);
  if (grid) {
    for (let x = 1; x < W; x += 1) line(x, 0, x, L, x % 6 === 0 ? '#e3d8c2' : '#f0e8d8', x % 6 === 0 ? 1 : 0.5);
    for (let y = 1; y < L; y += 1) line(0, y, W, y, y % 6 === 0 ? '#e3d8c2' : '#f0e8d8', y % 6 === 0 ? 1 : 0.5);
  }
  for (const p of m.parts) {
    if (p.x === undefined) continue;
    o.push(`<g data-id="${esc(p.id)}">`);
    if (p.id === selected) {
      const c = p.type === 'flipper' ? { x: (p.x + flipperTip(p).x) / 2, y: (p.y + flipperTip(p).y) / 2 } : p;
      const r = p.type === 'bumper' ? p.diameter / 2 + 0.4 : p.type === 'trough' ? p.drainWidth / 2 + 0.4 : p.type === 'flipper' ? 2.1 : 1;
      o.push(`<circle cx="${X(c.x)}" cy="${Y(c.y)}" r="${r * S}" fill="#2b6cb0" fill-opacity=".08" stroke="#2b6cb0" stroke-width="1.5" stroke-dasharray="5 4"/>`);
    }
    if (p.type === 'bumper') {
      o.push(`<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${(p.diameter / 2) * S}" fill="#f5b72e" stroke="#2b2418" stroke-width="1.5"/>`);
      text(p.x, p.y - 0.2, `S${p.switch} C${p.coil}`, 11);
      text(p.x, p.y - p.diameter / 2 - 0.8, `${inch(p.x)}, ${inch(p.y)}`, 11);
    } else if (p.type === 'flipper') {
      const t = flipperTip(p);
      line(p.x, p.y, t.x, t.y, '#7a4bc2', 12);
      text(p.x, p.y + 0.9, `${inch(p.x)}, ${inch(p.y)}`, 11);
    } else if (p.type === 'plunger') {
      const x = p.x - p.laneWidth / 2 - 0.125;
      line(x, 0, x, L * 0.75, '#2b2418', 2);
      o.push(`<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${0.53125 * S}" fill="#c9ced6" stroke="#2b2418"/>`);
    } else if (p.type === 'trough') {
      line(p.x - p.drainWidth / 2, p.y, p.x + p.drainWidth / 2, p.y, '#2b2418', 4);
      text(p.x, p.y - 1.1, 'Drain to trough', 11);
    }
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
