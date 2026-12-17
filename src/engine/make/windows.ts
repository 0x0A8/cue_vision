import type { Pocket } from '../table/pockets.ts';
import { DEFAULT_CORNER_MOUTH_MM, DEFAULT_SIDE_MOUTH_MM } from '../table/presets.ts';

/**
 * Effective half-window w_eff(ψ) (SPEC §7.2): how far, in mm at the aim point, the object
 * ball line may miss the pocket centre and still drop, as a function of the approach angle ψ.
 * Piecewise linear between the knots; zero (reject) at and beyond the last knot.
 */
export interface WindowTable {
  /** Knots [ψ in radians, half-window in mm], ψ strictly increasing, the last half-window 0. */
  readonly knots: readonly (readonly [number, number])[];
  /** Mouth width the knots were measured for; other mouths scale by (m − 2R)/(m₀ − 2R). */
  readonly referenceMouth: number;
}

export interface PocketWindows {
  readonly corner: WindowTable;
  readonly side: WindowTable;
}

const deg = (d: number): number => (d * Math.PI) / 180;

export const DEFAULT_POCKET_WINDOWS: PocketWindows = {
  corner: {
    knots: [
      [deg(0), 28],
      [deg(20), 25],
      [deg(35), 20],
      [deg(45), 15],
      [deg(55), 0],
    ],
    referenceMouth: DEFAULT_CORNER_MOUTH_MM,
  },
  side: {
    knots: [
      [deg(0), 35],
      [deg(20), 26],
      [deg(35), 14],
      [deg(45), 7],
      [deg(55), 0],
    ],
    referenceMouth: DEFAULT_SIDE_MOUTH_MM,
  },
};

/** Linear interpolation in a knot table; 0 past the last knot. */
export function interpolateWindow(table: WindowTable, psi: number): number {
  const { knots } = table;
  let prev: readonly [number, number] | undefined;
  for (const knot of knots) {
    if (psi <= knot[0]) {
      if (prev === undefined) return knot[1];
      const f = (psi - prev[0]) / (knot[0] - prev[0]);
      return prev[1] + f * (knot[1] - prev[1]);
    }
    prev = knot;
  }
  return 0;
}

/** w_eff(ψ) in mm for a pocket, scaled linearly by its mouth width. */
export function effectiveHalfWindow(
  pocket: Pocket,
  psi: number,
  ballRadius: number,
  windows: PocketWindows = DEFAULT_POCKET_WINDOWS,
): number {
  const table = pocket.kind === 'corner' ? windows.corner : windows.side;
  const scale = (pocket.width - 2 * ballRadius) / (table.referenceMouth - 2 * ballRadius);
  return Math.max(0, interpolateWindow(table, psi) * scale);
}
