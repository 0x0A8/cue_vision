/**
 * Per-pixel median of three RGBA frames (SPEC §6.7 snapshot input): removes sensor noise and
 * single-frame glitches before detection. median(a, b, c) = max(min(a, b), min(max(a, b), c)).
 */
import type { RgbaImage } from '../calib/types.ts';

export function median3(frames: readonly RgbaImage[]): RgbaImage {
  const [a, b, c] = frames;
  if (!a) throw new Error('median3 needs at least one frame');
  if (!b || !c) return a;
  if (b.width !== a.width || c.width !== a.width || b.height !== a.height || c.height !== a.height) {
    throw new Error('median3 frames differ in size');
  }
  const n = a.data.length;
  const out = new Uint8ClampedArray(n);
  const da = a.data;
  const db = b.data;
  const dc = c.data;
  for (let i = 0; i < n; i++) {
    const x = da[i] as number;
    const y = db[i] as number;
    const z = dc[i] as number;
    const lo = x < y ? x : y;
    const hi = x < y ? y : x;
    const m = hi < z ? hi : z;
    out[i] = lo > m ? lo : m;
  }
  return { width: a.width, height: a.height, data: out };
}
