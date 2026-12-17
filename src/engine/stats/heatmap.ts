/**
 * Hexagonal binning for the shape-quality heatmap (docs/SPEC.md §11.2).
 * Pointy-top hexes in axial coordinates; neighbouring bin centres are `spacing` mm apart.
 */

/** Distance between neighbouring hex-bin centres, mm. */
export const HEX_BIN_MM = 100;

export interface HexBin {
  /** Axial coordinates. */
  readonly q: number;
  readonly r: number;
  /** Bin centre, table mm. */
  readonly x: number;
  readonly y: number;
  readonly count: number;
  readonly mean: number;
}

export interface ValuedPoint {
  readonly x: number;
  readonly y: number;
  readonly value: number;
}

/** Axial coordinates of the hex containing (x, y). */
export function hexAt(
  x: number,
  y: number,
  spacing: number = HEX_BIN_MM,
): { q: number; r: number } {
  const size = spacing / Math.sqrt(3);
  const fq = ((Math.sqrt(3) / 3) * x - y / 3) / size;
  const fr = ((2 / 3) * y) / size;
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  // Adding 0 turns -0 into 0.
  return { q: q + 0, r: r + 0 };
}

/** Centre of hex (q, r). */
export function hexCentre(
  q: number,
  r: number,
  spacing: number = HEX_BIN_MM,
): { x: number; y: number } {
  const size = spacing / Math.sqrt(3);
  return { x: size * Math.sqrt(3) * (q + r / 2), y: size * 1.5 * r };
}

/** Bins the points; result is ordered by r, then q. */
export function hexBin(points: readonly ValuedPoint[], spacing: number = HEX_BIN_MM): HexBin[] {
  const bins = new Map<string, { q: number; r: number; count: number; sum: number }>();
  for (const p of points) {
    const { q, r } = hexAt(p.x, p.y, spacing);
    const key = `${q},${r}`;
    const bin = bins.get(key);
    if (bin) {
      bin.count += 1;
      bin.sum += p.value;
    } else {
      bins.set(key, { q, r, count: 1, sum: p.value });
    }
  }
  return [...bins.values()]
    .sort((a, b) => a.r - b.r || a.q - b.q)
    .map((b) => ({
      q: b.q,
      r: b.r,
      ...hexCentre(b.q, b.r, spacing),
      count: b.count,
      mean: b.sum / b.count,
    }));
}
