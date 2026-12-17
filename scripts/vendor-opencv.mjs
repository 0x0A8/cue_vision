// Copies the pinned OpenCV.js single-file build into public/vendor/opencv/ under a versioned
// filename (immutable caching + service-worker precache). Runs on postinstall, including on Vercel.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'node_modules', '@techstark', 'opencv-js');
if (!existsSync(pkgDir)) {
  console.warn('[vendor-opencv] @techstark/opencv-js not installed; skipping');
  process.exit(0);
}
const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
export const fileName = opencvFileName(version);

export function opencvFileName(v) {
  // "5.0.0-release.1" -> "opencv-5.0.0-r1.js"
  const m = /^(\d+\.\d+\.\d+)(?:-release\.(\d+))?$/.exec(v);
  if (!m) throw new Error(`unexpected opencv-js version ${v}`);
  return `opencv-${m[1]}${m[2] ? `-r${m[2]}` : ''}.js`;
}

const src = join(pkgDir, 'dist', 'opencv.js');
const outDir = join(root, 'public', 'vendor', 'opencv');
const dest = join(outDir, fileName);
mkdirSync(outDir, { recursive: true });
if (!existsSync(dest) || statSync(dest).size !== statSync(src).size) {
  copyFileSync(src, dest);
  console.log(`[vendor-opencv] copied ${fileName} (${(statSync(dest).size / 1e6).toFixed(1)} MB)`);
}
