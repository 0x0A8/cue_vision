/**
 * Motion energy and the cheap per-frame occluder check on low-res gray images (SPEC §6.7).
 * Pure TS over typed arrays.
 *
 * Energy E_t = fraction of playing-surface pixels with |I_t − I_{t−1} − m| > τ_n, where m is the
 * median signed difference (removes global exposure steps) and τ_n = 4·MAD of the difference
 * at rest. A 3 × 3 majority filter then drops isolated pixels: at 4·MAD about 0.7% of pure
 * noise pixels exceed τ_n, which would swamp a single moving ball (≈ 0.15% of the table), but
 * noise pixels are almost never clustered.
 */
import { labelComponents, majorityFilter } from '../track/components.ts';
import { isOccluderComponent, type OccluderParams } from '../track/occluder.ts';

export type { OccluderParams };

/** Signed-difference histogram statistics over the indexed pixels: median and MAD. */
export function diffStats(a: Uint8Array, b: Uint8Array, idx: Int32Array): { median: number; mad: number } {
  const hist = new Int32Array(511);
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k] as number;
    const k2 = (a[i] as number) - (b[i] as number) + 255;
    hist[k2] = (hist[k2] as number) + 1;
  }
  const half = idx.length / 2;
  let acc = 0;
  let med = 0;
  for (let d = 0; d < 511; d++) {
    acc += hist[d] as number;
    if (acc >= half) {
      med = d - 255;
      break;
    }
  }
  // MAD: median of |d − med| from the same histogram.
  acc = 0;
  let mad = 0;
  const c = med + 255;
  for (let r = 0; r < 511; r++) {
    const lo = c - r;
    const hi = c + r;
    if (lo >= 0) acc += hist[lo] as number;
    if (r > 0 && hi < 511) acc += hist[hi] as number;
    if (acc >= half) {
      mad = r;
      break;
    }
  }
  return { median: med, mad };
}

/** Binary change mask (pixels of `idx` with |a − b − offset| > tau). */
export function changeMask(
  a: Uint8Array,
  b: Uint8Array,
  idx: Int32Array,
  offset: number,
  tau: number,
  n: number,
): Uint8Array {
  const m = new Uint8Array(n);
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k] as number;
    const d = (a[i] as number) - (b[i] as number) - offset;
    if (d > tau || d < -tau) m[i] = 1;
  }
  return m;
}

export interface EnergyResult {
  readonly energy: number;
  /** MAD of this frame's difference (gray levels). */
  readonly mad: number;
  /** Median signed difference (global exposure step). */
  readonly offset: number;
}

/** Motion energy between two gray frames over the playing surface. */
export function frameEnergy(
  cur: Uint8Array,
  prev: Uint8Array,
  tableIdx: Int32Array,
  w: number,
  h: number,
  tau: number,
): EnergyResult {
  const { median, mad } = diffStats(cur, prev, tableIdx);
  const m = changeMask(cur, prev, tableIdx, median, tau, w * h);
  const { count } = majorityFilter(m, w, h);
  return { energy: count / Math.max(1, tableIdx.length), mad, offset: median };
}

export interface OccluderRegion {
  /** Bounding box in low-res pixels (inclusive). */
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly area: number;
}

export interface OccluderCheck {
  readonly occluded: boolean;
  readonly regions: readonly OccluderRegion[];
  /** Pixels changed versus the reference after filtering. */
  readonly changed: number;
}

/**
 * Change regions of `cur` versus a reference (the last rest image) over `roiIdx` + band, and
 * whether any of them is an occluder.
 */
export function occluderCheck(
  cur: Uint8Array,
  ref: Uint8Array,
  allIdx: Int32Array,
  band: Uint8Array,
  w: number,
  h: number,
  p: OccluderParams,
): OccluderCheck {
  const { median } = diffStats(cur, ref, allIdx);
  const raw = changeMask(cur, ref, allIdx, median, p.tau, w * h);
  const { mask, count } = majorityFilter(raw, w, h);
  if (count < 0.5 * p.ballAreaPx) return { occluded: false, regions: [], changed: count };
  const { components } = labelComponents(mask, w, h, { band, minArea: 4 });
  const regions: OccluderRegion[] = [];
  for (const c of components) {
    if (!isOccluderComponent(c, p)) continue;
    regions.push({ minX: c.minX, minY: c.minY, maxX: c.maxX, maxY: c.maxY, area: c.area });
  }
  return { occluded: regions.length > 0, regions, changed: count };
}
