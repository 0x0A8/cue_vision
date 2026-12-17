import { describe, expect, it } from 'vitest';
import { computeBreakSpread, meanNearestNeighbour } from './breakSpread.ts';
import { ALL, ball, game, grid, rack, table } from './fixtures/builders.ts';

const mk = (id: string, startedAt: number) =>
  game({
    id,
    sessionId: id === 'b3' ? 'other' : 's',
    format: 'singles',
    playerIds: ['a', 'b'],
    breakerId: 'a',
    winnerIds: ['a'],
    startedAt,
  });

const triangle = table(ball(1, 0, 0), ball(2, 300, 0), ball(3, 0, 400));

const shots = [
  ...rack(mk('b1', 0), [{ by: 'a', after: grid(ALL, 100) }, { by: 'b' }]),
  ...rack(mk('b2', 100_000), [{ by: 'a', pocketed: [0, 3], scratch: true, after: triangle }]),
  ...rack(mk('b3', 200_000), [{ by: 'a', pocketed: [4], after: table(ball(5, 0, 0)) }]),
];

describe('break spread', () => {
  it('mean nearest-neighbour distance', () => {
    expect(meanNearestNeighbour(grid(ALL, 100))).toBeCloseTo(100, 10);
    expect(meanNearestNeighbour(triangle)).toBeCloseTo(1000 / 3, 10);
    expect(meanNearestNeighbour(table(ball(0, 0, 0)))).toBeNull();
  });

  it('averages over the player’s breaks; secondary balls made', () => {
    const r = computeBreakSpread(shots, { playerId: 'a' });
    expect(r.n).toBe(2);
    expect(r.value).toBeCloseTo((100 + 1000 / 3) / 2, 10);
    expect(r.secondary).toEqual({ ballsMadeTotal: 1, ballsMadePerBreak: 0.5 });
    expect(r.qualified).toBe(false);
  });

  it('is empty without breaks', () => {
    expect(computeBreakSpread(shots, { playerId: 'b' }).secondary).toEqual({ ballsMadeTotal: 0 });
  });

  it('qualifies at 10 breaks', () => {
    const breaks = Array.from({ length: 10 }, (_, i) =>
      rack(mk(`k${i}`, i * 100_000), [{ by: 'a', after: grid(ALL, 90) }]),
    ).flat();
    expect(computeBreakSpread(breaks, { playerId: 'a' }).qualified).toBe(true);
    expect(computeBreakSpread(breaks.slice(1), { playerId: 'a' }).qualified).toBe(false);
  });
});
