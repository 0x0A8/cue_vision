import { describe, expect, it } from 'vitest';
import { tableGeometry } from '../geometry/tableGeometry.ts';
import { DEFAULT_POCKET_WINDOWS } from '../make/windows.ts';
import { planStrike } from '../physics/motion1d.ts';
import type { ShotOption } from '../physics/constants.ts';
import { mulberry32 } from '../random.ts';
import { recommend } from '../recommend/recommend.ts';
import type { Recommendation, RecommendContext } from '../recommend/types.ts';
import { createTableSpec } from '../table/spec.ts';
import type { BallId, BallObs, TableState } from '../types.ts';
import { executeShot, pocketForLine, separateBalls } from './execute.ts';

const table = createTableSpec('9ft');
const R = table.ballRadius;
const hx = table.length / 2;
const hy = table.width / 2;
const ball = (id: BallId, x: number, y: number): BallObs => ({ id, x, y, confidence: 1 });
const ctx = (
  legal: readonly BallId[],
  sigmaAimDeg = 1,
  extra: Partial<RecommendContext> = {},
): RecommendContext => ({
  table,
  legal,
  nextLegal: () => ({ legal: [], winsGame: false }),
  sigmaAimDeg,
  maxResults: 6,
  ...extra,
});

function firstRec(
  state: TableState,
  c: RecommendContext,
  pick?: (r: Recommendation) => boolean,
): Recommendation {
  const recs = recommend(state, c);
  const r = pick === undefined ? recs[0] : recs.find(pick);
  if (r === undefined) throw new Error('no recommendation');
  return r;
}

/** The same (ball, pocket) recommendation re-planned with another option and contact speed. */
function withStrike(rec: Recommendation, option: ShotOption, contactMps: number): Recommendation {
  const d = Math.hypot(rec.ghost.x - rec.aimLine.from.x, rec.ghost.y - rec.aimLine.from.y);
  return { ...rec, option, strike: planStrike(option, contactMps * 1000, d, table) };
}

/** The 1 heading into the left side pocket from 300 mm, cue 600 mm back at a small cut. */
const simple: TableState = { balls: [ball(0, -150, -400), ball(1, 0, 300)] };

describe('executeShot', () => {
  it('makes the shot about P(make) of the time', () => {
    const rec = firstRec(simple, ctx([1], 1.2), (r) => r.pocket === 'sideLeft');
    expect(rec.pMake).toBeGreaterThan(0.3);
    expect(rec.pMake).toBeLessThan(0.8);
    const n = 3000;
    let made = 0;
    for (let s = 0; s < n; s++) {
      if (executeShot(table, simple, rec, 1.2, mulberry32(s)).pocketed.includes(1)) made++;
    }
    expect(Math.abs(made / n - rec.pMake)).toBeLessThan(0.04);
  });

  it('is deterministic per seed and moves the cue ball', () => {
    const rec = firstRec(simple, ctx([1]));
    const a = executeShot(table, simple, rec, 1, mulberry32(5));
    const b = executeShot(table, simple, rec, 1, mulberry32(5));
    expect(a).toEqual(b);
    expect(a.firstContact).toBe(1);
    expect(a.after.balls.some((x) => x.id === 0)).toBe(!a.scratched);
  });

  it('pockets a near-certain shot with a perfect shooter and keeps the rest of the table', () => {
    const state: TableState = { balls: [ball(0, 0, 100), ball(1, 0, 300), ball(5, -900, -400)] };
    const rec = withStrike(
      firstRec(state, ctx([1], 0), (r) => r.pocket === 'sideLeft'),
      'stun',
      2.2,
    );
    const res = executeShot(table, state, rec, 0, mulberry32(1), {
      speedJitter: 0,
      make: { sigmaFloorRad: 0 },
    });
    expect(res.pocketed).toEqual([1]);
    expect(res.scratched).toBe(false);
    expect(res.after.balls.find((b) => b.id === 5)).toEqual(ball(5, -900, -400));
    expect(res.after.balls.find((b) => b.id === 1)).toBeUndefined();
  });

  it('scratches when the cue ball follows the object ball into the pocket', () => {
    const state: TableState = { balls: [ball(0, hx - 500, hy - 500), ball(1, hx - 300, hy - 300)] };
    const rec = withStrike(
      firstRec(state, ctx([1], 0), (r) => r.pocket === 'footLeft'),
      'follow',
      2.2,
    );
    const res = executeShot(table, state, rec, 0, mulberry32(2), {
      speedJitter: 0,
      make: { sigmaFloorRad: 0 },
    });
    expect(res.pocketed).toEqual([1]);
    expect(res.scratched).toBe(true);
    expect(res.after.balls.some((b) => b.id === 0)).toBe(false);
  });

  it('hits whichever ball the cue ball meets first', () => {
    const rec = firstRec(simple, ctx([1]));
    const blocked: TableState = { balls: [...simple.balls, ball(7, -75, -50)] };
    const res = executeShot(table, blocked, rec, 0, mulberry32(3), { speedJitter: 0 });
    expect(res.firstContact).toBe(7);
    expect(res.pocketed).not.toContain(1);
  });

  it('can miss everything with a wild aim error', () => {
    const rec = firstRec(simple, ctx([1]));
    let misses = 0;
    for (let s = 0; s < 200; s++) {
      const res = executeShot(table, simple, rec, 60, mulberry32(s));
      if (res.firstContact === null) {
        misses++;
        expect(res.pocketed).toEqual([]);
        expect(res.after.balls.find((b) => b.id === 1)).toEqual(ball(1, 0, 300));
      }
    }
    expect(misses).toBeGreaterThan(0);
  });

  it('leaves a missed object ball in the jaws instead of a lucky pot', () => {
    const rec = withStrike(
      firstRec(simple, ctx([1], 0), (r) => r.pocket === 'sideLeft'),
      'stun',
      3.6,
    );
    const noWindow = {
      corner: DEFAULT_POCKET_WINDOWS.corner,
      side: { knots: [[0, 0]] as const, referenceMouth: 127 },
    };
    const res = executeShot(table, simple, rec, 0, mulberry32(4), {
      speedJitter: 0,
      make: { sigmaFloorRad: 0, windows: noWindow },
    });
    expect(res.pocketed).toEqual([]);
    const obj = res.after.balls.find((b) => b.id === 1);
    expect(obj?.x).toBeCloseTo(0, 0);
    expect(obj?.y).toBeCloseTo(hy - R, 0);
  });

  it('requires a cue ball', () => {
    const rec = firstRec(simple, ctx([1]));
    expect(() => executeShot(table, { balls: [ball(1, 0, 300)] }, rec, 1, mulberry32(1))).toThrow(
      /cue ball/,
    );
  });
});

describe('pocketForLine', () => {
  it('finds the pocket whose window contains the line, if it is reachable and clear', () => {
    const balls = [ball(1, 0, 300)];
    expect(pocketForLine(table, balls, 1, { x: 0, y: 300 }, { x: 0, y: 1 }, 2000)).toBe('sideLeft');
    expect(pocketForLine(table, balls, 1, { x: 0, y: 300 }, { x: 0.3, y: 0.954 }, 2000)).toBeNull();
    expect(pocketForLine(table, balls, 1, { x: 0, y: 300 }, { x: 0, y: 1 }, 10)).toBeNull();
    const withBlocker = [...balls, ball(4, 0, 450)];
    expect(pocketForLine(table, withBlocker, 1, { x: 0, y: 300 }, { x: 0, y: 1 }, 2000)).toBeNull();
  });
});

describe('separateBalls', () => {
  const g = tableGeometry(table);
  it('pushes moved balls out of overlaps and leaves others alone', () => {
    const out = separateBalls(
      table,
      [ball(0, 10, 0), ball(1, 0, 0), ball(2, 500, 0), ball(3, 520, 0)],
      new Set<BallId>([0]),
    );
    const cue = out.find((b) => b.id === 0);
    expect(Math.hypot((cue?.x ?? 0) - 0, cue?.y ?? 0)).toBeGreaterThanOrEqual(2 * R);
    expect(out.find((b) => b.id === 3)).toEqual(ball(3, 520, 0));
  });

  it('separates coincident balls and keeps the result on the table', () => {
    const left = separateBalls(table, [ball(0, -100, 0), ball(1, -100, 0)], new Set<BallId>([0]));
    expect(left.find((b) => b.id === 0)?.x).toBeCloseTo(-100 + 2 * R + 0.5);
    const right = separateBalls(table, [ball(0, 100, 0), ball(1, 100, 0)], new Set<BallId>([0]));
    expect(right.find((b) => b.id === 0)?.x).toBeCloseTo(100 - 2 * R - 0.5);
    const edge = separateBalls(
      table,
      [ball(0, g.halfX, 0), ball(1, g.halfX - 10, 0)],
      new Set<BallId>([0]),
    );
    expect(edge.find((b) => b.id === 0)?.x).toBeLessThanOrEqual(g.halfX);
  });
});
