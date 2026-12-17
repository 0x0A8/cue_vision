import type { BallId, BallObs, TableState, Vec2 } from '../types.ts';
import { computePockets, type Pocket } from './pockets.ts';
import type { TableSpec } from './spec.ts';

/** Clamp a ball centre to the playable region (≥ R from every cushion nose line). */
export function clampToTable(table: TableSpec, p: Vec2): Vec2 {
  const hx = table.length / 2 - table.ballRadius;
  const hy = table.width / 2 - table.ballRadius;
  return { x: Math.min(hx, Math.max(-hx, p.x)), y: Math.min(hy, Math.max(-hy, p.y)) };
}

/** The pocket a dropped ball falls into, if its centre is within the mouth's capture radius. */
export function pocketAt(
  table: TableSpec,
  p: Vec2,
  pockets: readonly Pocket[] = computePockets(table),
): Pocket | null {
  for (const pocket of pockets) {
    if (Math.hypot(p.x - pocket.mouth.x, p.y - pocket.mouth.y) < pocket.width * 0.6) return pocket;
  }
  return null;
}

/**
 * Place ball `id` at `p`, clamped to the table and pushed out of any overlap with other balls
 * (iteratively, along the line of centres). Returns the new state.
 */
export function placeBall(table: TableSpec, state: TableState, id: BallId, p: Vec2): TableState {
  const d = table.ballRadius * 2 + 0.5;
  const others = state.balls.filter((b) => b.id !== id);
  let pos = clampToTable(table, p);
  for (let iter = 0; iter < 24; iter++) {
    let moved = false;
    for (const o of others) {
      const dx = pos.x - o.x;
      const dy = pos.y - o.y;
      const dist = Math.hypot(dx, dy);
      if (dist < d) {
        const ux = dist > 1e-6 ? dx / dist : 1;
        const uy = dist > 1e-6 ? dy / dist : 0;
        pos = clampToTable(table, { x: o.x + ux * d, y: o.y + uy * d });
        moved = true;
      }
    }
    if (!moved) break;
  }
  const prev = state.balls.find((b) => b.id === id);
  const ball: BallObs = { id, x: pos.x, y: pos.y, confidence: prev?.confidence ?? 1 };
  return { balls: [...others, ball].sort((a, b) => a.id - b.id) };
}

export function removeBall(state: TableState, id: BallId): TableState {
  return { balls: state.balls.filter((b) => b.id !== id) };
}
