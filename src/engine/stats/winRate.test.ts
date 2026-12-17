import { describe, expect, it } from 'vitest';
import { game } from './fixtures/builders.ts';
import { games, g1, g4, g8 } from './fixtures/league.ts';
import { gameTime } from './filters.ts';
import { computeWinRate, isDecided } from './winRate.ts';

describe('win rate', () => {
  it('alice: overall, breaking, by format, by opponent, by partner', () => {
    const r = computeWinRate(games, { playerId: 'alice' });
    expect([r.value, r.n, r.qualified]).toEqual([0.6, 5, false]);
    expect(r.secondary).toEqual({ wins: 3, losses: 2 });
    expect(r.ci?.lo).toBeCloseTo(0.2307243, 6);
    expect([r.breaking.value, r.breaking.n]).toEqual([2 / 3, 3]);
    expect([r.notBreaking.value, r.notBreaking.n]).toEqual([0.5, 2]);
    expect([r.byFormat.singles.value, r.byFormat.singles.n]).toEqual([0.5, 2]);
    expect([r.byFormat.doubles.value, r.byFormat.doubles.n]).toEqual([1, 1]);
    expect([r.byFormat.rotation.value, r.byFormat.rotation.n]).toEqual([0.5, 2]);
    expect(Object.keys(r.byOpponent)).toEqual(['bob', 'carol', 'dan']);
    expect(r.byOpponent['bob']?.secondary).toEqual({ wins: 2, losses: 2 });
    expect(r.byOpponent['carol']?.value).toBe(1);
    expect(r.byOpponent['dan']?.value).toBe(1);
    expect(Object.keys(r.byPartner)).toEqual(['carol']);
    expect(r.byPartner['carol']?.value).toBe(1);
    expect(r.trend.map((p) => p.value)).toEqual([0.5, 1, 0.5]);
  });

  it('dan: doubles only, side did not break', () => {
    const r = computeWinRate(games, { playerId: 'dan' });
    expect([r.value, r.n]).toEqual([0, 1]);
    expect(r.notBreaking.n).toBe(1);
    expect(r.byPartner['bob']?.value).toBe(0);
    expect(r.byFormat.singles.value).toBeNull();
  });

  it('honours the opponent filter (game side) and the 10-game threshold', () => {
    expect(computeWinRate(games, { playerId: 'alice', opponentId: 'dan' }).n).toBe(1);
    expect(computeWinRate(games, { playerId: 'alice', opponentId: 'carol' }).n).toBe(1);
    const tenWins = Array.from({ length: 10 }, (_, i) => ({ ...g1, id: `w${i}` }));
    expect(computeWinRate(tenWins, { playerId: 'alice' }).qualified).toBe(true);
    expect(computeWinRate(tenWins.slice(1), { playerId: 'alice' }).qualified).toBe(false);
  });

  it('excludes solo and undecided racks', () => {
    expect(isDecided(g4)).toBe(false);
    expect(isDecided(g8)).toBe(false);
    expect(isDecided(g1)).toBe(true);
    const unfinished = game({
      id: 'u',
      sessionId: 's',
      format: 'singles',
      playerIds: ['alice', 'bob'],
      breakerId: 'bob',
      winnerIds: [],
      startedAt: 5,
      endedAt: null,
    });
    expect(gameTime(unfinished)).toBe(unfinished.startedAt);
    expect(gameTime(g1)).toBe(g1.startedAt + 90_000);
    expect(unfinished.endReason).toBe('abandoned');
    expect(unfinished.winnerTeam).toBeNull();
  });
});
