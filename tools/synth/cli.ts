/**
 * Synthetic frame CLI. Writes PNG + truth JSON into tools/synth/output/.
 *
 *   node tools/synth/cli.ts [--kind overhead|angled] [--seed N] [--count N] [--width W]
 *        [--height H] [--cloth green|blue|red|grey] [--k1 X|random] [--balls N] [--occluders P]
 *
 * Node ≥ 22.18 runs TypeScript directly (type stripping); older Node 22 needs
 * --experimental-strip-types.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePng } from './png.ts';
import { renderScene } from './render.ts';
import { randomScene, type ClothColor, type RandomSceneOptions } from './scene.ts';

const outDir = join(dirname(fileURLToPath(import.meta.url)), 'output');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const kind = (arg('kind') ?? 'overhead') as 'overhead' | 'angled';
const seed0 = Number(arg('seed') ?? '1');
const count = Number(arg('count') ?? '1');
const k1Arg = arg('k1');
const opts: RandomSceneOptions = {
  width: Number(arg('width') ?? '1280'),
  height: Number(arg('height') ?? '720'),
  ...(arg('cloth') !== undefined ? { cloth: arg('cloth') as ClothColor } : {}),
  ...(k1Arg !== undefined ? { k1: k1Arg === 'random' ? 'random' : Number(k1Arg) } : {}),
  ...(arg('balls') !== undefined ? { ballCount: Number(arg('balls')) } : {}),
  ...(arg('occluders') !== undefined ? { occluderChance: Number(arg('occluders')) } : {}),
};

mkdirSync(outDir, { recursive: true });
for (let i = 0; i < count; i++) {
  const seed = seed0 + i;
  const scene = randomScene(seed, kind, opts);
  const frame = renderScene(scene);
  const base = join(outDir, `${kind}-${seed}`);
  writePng(`${base}.png`, frame.width, frame.height, frame.rgba);
  writeFileSync(`${base}.json`, JSON.stringify(frame.truth, null, 2));
  console.log(`${base}.png  ${frame.width}x${frame.height}  ${frame.renderMs.toFixed(0)} ms`);
}
