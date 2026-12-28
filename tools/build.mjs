import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { validateProject } from '../js/domain/project.js';
import { exportMpf } from '../js/mpf/export.js';
import { drawSvg } from '../js/draw-svg.js';

const [input, outDir] = process.argv.slice(2);
if (!input || !outDir) { console.error('Usage: node tools/build.mjs <machine.json> <output-folder>'); process.exit(1); }
const machine = JSON.parse(readFileSync(input, 'utf8'));
const { errors, warnings } = validateProject(machine);
warnings.forEach((w) => console.warn(`Warning: ${w}`));
if (errors.length) { errors.forEach((e) => console.error(`Error: ${e}`)); process.exit(1); }
for (const [name, body] of Object.entries({ ...exportMpf(machine), 'playfield.svg': drawSvg(machine) })) {
  const path = join(outDir, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  console.log(`Wrote ${path}`);
}
