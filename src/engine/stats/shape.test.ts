import { describe, expect, it } from 'vitest';
import type { BallId, TableState } from '../types.ts';
import {
  GRID_ORIGIN,
  OPEN,
  SOLIDS,
  ball,
  ctx,
  fakeBestP,
  game,
  rack,
  table,
} from './fixtures/builders.ts';
import { computeShape, shapeQualifies } from './shape.ts';
import type { StatsContext } from './types.ts';

const g = game({
  id: 'sh',
  sessionId: 's',
  format: 'singles',
  playerIds: ['a', 'b'],
  breakerId: 'a',
  winnerIds: ['a'],
  startedAt: 0,
});

const shots = rack(g, [
  { by: 'a', pocketed: [1], p: 0.6, sigma: 1.3 },
  { by: 'a', legal: OPEN, pocketed: [2], legalNext: SOLIDS, p: 0.8 },
  { by: 'a', legal: SOLIDS, p: 0.9 },
  { by: 'b', pocketed: [9], p: 0.7 },
  { by: 'b', legal: OPEN, pocketed: [3], legalNext: [], continued: true, p: 0.7 },
  { by: 'b', legal: OPEN, pocketed: [10], lost: true, continued: true, p: 0.7 },
  { by: 'a', legal: SOLIDS, pocketed: [4], after: table(ball(5, 0, 0)), p: 0.4 },
  { by: 'a', legal: SOLIDS, pocketed: [5], won: true, continued: true, p: 1 },
]);

describe('shape quality', () => {
  it('scores continued shots with a next shot, break included', () => {
    expect(shots.map(shapeQualifies)).toEqual([true, true, false, true, false, false, true, false]);
    const r = computeShape(shots, { playerId: 'a' }, ctx);
    expect(r.n).toBe(3);
    expect(r.value).toBeCloseTo(0.6);
    expect(r.secondary).toEqual({ last: 0.4 });
    expect(r.trend.map((p) => p.value)).toEqual([0.6, 0.7, 0.6]);
    // the third shot left no cue ball on the table, so only two points are binned
    expect(r.heatmap).toHaveLength(1);
    expect(r.heatmap[0]).toMatchObject({ count: 2, mean: 0.7 });
    expect(r.heatmap[0]?.x).toBeCloseTo(GRID_ORIGIN.x, -2);
  });

  it("passes the after-state, the shooter's next legal balls and sigma at shot", () => {
    const calls: [TableState, readonly BallId[], number][] = [];
    const spy: StatsContext = {
      ...ctx,
      bestP: (s, l, sigma) => {
        calls.push([s, l, sigma]);
        return fakeBestP(s, l, sigma);
      },
    };
    computeShape(shots.slice(0, 2), { playerId: 'a' }, spy);
    expect(calls).toEqual([
      [shots[0]?.after, OPEN, 1.3],
      [shots[1]?.after, SOLIDS, 1],
    ]);
  });

  it('is empty without qualifying shots', () => {
    const r = computeShape(shots, { playerId: 'z' }, ctx);
    expect(r.value).toBeNull();
    expect(r.secondary).toEqual({});
    expect(r.heatmap).toEqual([]);
  });
});
