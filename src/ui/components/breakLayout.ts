import {
  tableLandmarks,
  type Rng,
  type BallObs,
  type TableSpec,
  type TableState,
} from '../../engine/index.ts';

/** True when every object ball sits in a tight rack around the foot spot (a break is next). */
export function looksRacked(table: TableSpec, state: TableState): boolean {
  const { footSpot } = tableLandmarks(table);
  const objects = state.balls.filter((b) => b.id !== 0);
  if (objects.length < 9) return false;
  const reach = table.ballRadius * 10;
  return objects.every(
    (b) => b.x > footSpot.x - table.ballRadius * 1.5 && Math.hypot(b.x - footSpot.x, b.y) < reach,
  );
}

/**
 * Sim Mode's break outcome: the engine has no multi-ball collision model, so a break scatters the
 * rack to a seeded random spread (no balls pocketed) and leaves the cue ball near the head string.
 * Labelled as such in the UI.
 */
export function randomBreakSpread(table: TableSpec, state: TableState, rng: Rng): TableState {
  const r = table.ballRadius;
  const hx = table.length / 2 - r * 1.5;
  const hy = table.width / 2 - r * 1.5;
  const placed: BallObs[] = [];
  const free = (x: number, y: number): boolean =>
    placed.every((b) => Math.hypot(b.x - x, b.y - y) > r * 2.4);
  for (const b of state.balls) {
    for (let attempt = 0; attempt < 400; attempt++) {
      const x =
        b.id === 0 ? -table.length / 4 + (rng() - 0.5) * table.length * 0.3 : (rng() * 2 - 1) * hx;
      const y = (rng() * 2 - 1) * (b.id === 0 ? hy * 0.6 : hy);
      if (free(x, y)) {
        placed.push({ id: b.id, x, y, confidence: 1 });
        break;
      }
    }
  }
  return { balls: placed.sort((a, b) => a.id - b.id) };
}
