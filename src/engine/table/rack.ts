import type { BallObs, BallId, TableState } from '../types.ts';
import { tableLandmarks } from './landmarks.ts';
import type { TableSpec } from './spec.ts';

/**
 * Standard 8-ball rack: apex ball on the foot spot, rows towards the foot rail, 8 in the
 * middle of row 3, one solid and one stripe in the back corners. `gap` adds a small spacing so
 * rendered balls don't overlap exactly.
 */
const ORDER: readonly BallId[] = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];

export function rackPositions(table: TableSpec, gap = 0.4): BallObs[] {
  const { footSpot, headSpot } = tableLandmarks(table);
  const d = table.ballRadius * 2 + gap;
  const dx = d * Math.cos(Math.PI / 6);
  const out: BallObs[] = [];
  let k = 0;
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i <= row; i++) {
      const id = ORDER[k++];
      /* v8 ignore next */
      if (id === undefined) break;
      out.push({ id, x: footSpot.x + row * dx, y: (i - row / 2) * d, confidence: 1 });
    }
  }
  out.push({ id: 0, x: headSpot.x - 60, y: 0, confidence: 1 });
  return out;
}

export function rackedState(table: TableSpec): TableState {
  return { balls: rackPositions(table) };
}

/** Deterministic pseudo-random spread of `ids` (for drills), no overlaps, inside the cushions. */
export function spreadState(table: TableSpec, ids: readonly BallId[], seed: number): TableState {
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = table.ballRadius;
  const hx = table.length / 2 - r * 1.5;
  const hy = table.width / 2 - r * 1.5;
  const balls: BallObs[] = [];
  for (const id of ids) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const x = (rnd() * 2 - 1) * hx;
      const y = (rnd() * 2 - 1) * hy;
      if (balls.every((b) => Math.hypot(b.x - x, b.y - y) > r * 2.4)) {
        balls.push({ id, x, y, confidence: 1 });
        break;
      }
    }
  }
  return { balls };
}
