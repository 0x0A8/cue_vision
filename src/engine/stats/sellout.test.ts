import { describe, expect, it } from 'vitest';
import type { BallId, TableState } from '../types.ts';
import { SOLIDS, STRIPES, ctx, fakeBestP, game, rack } from './fixtures/builders.ts';
import { NOTE_SOLO, computeSellout, isMiss } from './sellout.ts';
import type { StatsContext } from './types.ts';

const g = game({
  id: 'so',
  sessionId: 's',
  format: 'singles',
  playerIds: ['a', 'b'],
  breakerId: 'a',
  winnerIds: ['a'],
  startedAt: 0,
});

const shots = rack(g, [
  { by: 'a' },
  { by: 'b', p: 0.7, nextSigma: 1.5, legalOpp: SOLIDS },
  { by: 'a', p: 0.69 },
  { by: 'b', fouls: ['other'], p: 0.9 },
  { by: 'a', scratch: true, p: 0.9 },
  { by: 'b', legal: STRIPES, pocketed: [9] },
  { by: 'b', legal: STRIPES, pocketed: [3], p: 0.95 },
  { by: 'a', legal: SOLIDS, p: 0.9, nextSigma: null },
  { by: 'b', legal: STRIPES, pocketed: [8], lost: true },
]);

const solo = rack(
  game({
    id: 'solo',
    sessionId: 's',
    format: 'solo',
    playerIds: ['a'],
    breakerId: 'a',
    winnerIds: ['a'],
    endReason: 'soloCleared',
    startedAt: 50_000,
  }),
  [
    { by: 'a', continued: true },
    { by: 'a', continued: true, p: 0.9 },
  ],
);

describe('sell-out rate', () => {
  it('identifies clean misses', () => {
    expect(shots.map(isMiss)).toEqual([false, true, true, false, false, false, true, true, false]);
    expect(solo.map(isMiss)).toEqual([false, false]);
  });

  it("scores the next shooter's best P against 0.70", () => {
    const b = computeSellout(shots, { playerId: 'b' }, ctx);
    expect(b.value).toBe(1);
    expect(b.n).toBe(2);
    const a = computeSellout(shots, { playerId: 'a' }, ctx);
    expect(a.value).toBe(0);
    expect(a.n).toBe(1);
    expect(a.note).toBeUndefined();
  });

  it("uses the opponent's legal balls and sigma", () => {
    const calls: [TableState, readonly BallId[], number][] = [];
    const spy: StatsContext = {
      ...ctx,
      bestP: (s, l, sigma) => {
        calls.push([s, l, sigma]);
        return fakeBestP(s, l, sigma);
      },
    };
    computeSellout(shots.slice(0, 2), { playerId: 'b' }, spy);
    expect(calls).toEqual([[shots[1]?.after, SOLIDS, 1.5]]);
  });

  it('does not apply in solo', () => {
    const r = computeSellout([...shots, ...solo], { playerId: 'a', formats: ['solo'] }, ctx);
    expect(r.value).toBeNull();
    expect(r.note).toBe(NOTE_SOLO);
    expect(computeSellout(shots, { playerId: 'a', formats: [] }, ctx).note).toBeUndefined();
  });
});
