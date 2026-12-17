import { describe, expect, it } from 'vitest';
import { OPEN, SOLIDS, STRIPES, game, rack } from './fixtures/builders.ts';
import { computePotPct, legalBallsPocketed } from './potPct.ts';

const g = game({
  id: 'p1',
  sessionId: 's',
  format: 'singles',
  playerIds: ['a', 'b'],
  breakerId: 'a',
  winnerIds: ['b'],
  startedAt: 0,
});

const shots = rack(g, [
  { by: 'a', pocketed: [1, 9] },
  { by: 'a', legal: OPEN, pocketed: [2, 3] },
  { by: 'a', legal: SOLIDS, pocketed: [4, 10] },
  { by: 'a', legal: SOLIDS },
  { by: 'b', legal: STRIPES, pocketed: [10] },
  { by: 'b', legal: STRIPES },
  { by: 'a', legal: SOLIDS, pocketed: [5], fouls: ['noRail'] },
  { by: 'b', legal: [8], pocketed: [8], won: true },
]);

describe('pot %', () => {
  it('counts non-break shots by the player; made per §9.2', () => {
    const r = computePotPct(shots, { playerId: 'a' });
    expect(r.value).toBe(0.5);
    expect(r.n).toBe(4);
    expect(r.qualified).toBe(false);
    expect(r.secondary).toEqual({ totalPocketed: 3, ballsPerShot: 0.75 });
    expect(r.ci?.lo).toBeCloseTo(0.150039, 5);
    expect(r.ci?.hi).toBeCloseTo(0.849961, 5);
    expect(r.trend.map((p) => p.value)).toEqual([1, 1, 2 / 3, 0.5]);
  });

  it('legal balls pocketed only count on made shots', () => {
    expect(shots.map(legalBallsPocketed)).toEqual([2, 2, 1, 0, 1, 0, 0, 1]);
  });

  it('is empty for an unknown player and honours now', () => {
    expect(computePotPct(shots, { playerId: 'z' })).toEqual({
      value: null,
      n: 0,
      qualified: false,
      secondary: { totalPocketed: 0 },
      trend: [],
    });
    expect(computePotPct(shots, { playerId: 'b' }, 5000).n).toBe(1);
  });

  it('qualifies at 20 shots', () => {
    const many = (n: number) =>
      rack(g, [
        { by: 'a' },
        ...Array.from({ length: n }, () => ({ by: 'a', pocketed: [1] as const })),
      ]);
    expect(computePotPct(many(19), { playerId: 'a' }).qualified).toBe(false);
    const r = computePotPct(many(20), { playerId: 'a' });
    expect(r.qualified).toBe(true);
    expect(r.value).toBe(1);
  });
});
