import { describe, expect, it } from 'vitest';
import {
  filterGames,
  filterShots,
  gameInScope,
  inScope,
  opponentsInGame,
  partnersInGame,
  shotInScope,
} from './filters.ts';
import { T2, T3, g1, g3, g4, g7, games, shots } from './fixtures/league.ts';

const rec = { sessionId: 's1', gameId: 'g1', format: 'singles', t: 100 } as const;

describe('filters', () => {
  it('scope: sessions, date range, now, formats, games', () => {
    expect(inScope({}, rec)).toBe(true);
    expect(inScope({ sessionIds: ['s2'] }, rec)).toBe(false);
    expect(inScope({ sessionIds: ['s1'] }, rec)).toBe(true);
    expect(inScope({ from: 101 }, rec)).toBe(false);
    expect(inScope({ from: 100, to: 100 }, rec)).toBe(true);
    expect(inScope({ to: 99 }, rec)).toBe(false);
    expect(inScope({}, rec, 99)).toBe(false);
    expect(inScope({}, rec, 100)).toBe(true);
    expect(inScope({ formats: ['doubles'] }, rec)).toBe(false);
    expect(inScope({ formats: ['singles'] }, rec)).toBe(true);
    expect(inScope({ gameIds: ['g2'] }, rec)).toBe(false);
    expect(inScope({ gameIds: ['g1'] }, rec)).toBe(true);
  });

  it('shots and games use their own times', () => {
    const first = shots[0];
    expect(first && shotInScope({ from: g1.startedAt + 1000 }, first)).toBe(true);
    expect(first && shotInScope({ from: g1.startedAt + 1001 }, first)).toBe(false);
    expect(gameInScope({ to: g1.startedAt + 90_000 }, g1)).toBe(true);
    expect(gameInScope({ to: g1.startedAt + 89_999 }, g1)).toBe(false);
  });

  it('sides of the table', () => {
    expect(partnersInGame(g3, 'alice')).toEqual(['carol']);
    expect(partnersInGame(g3, 'dan')).toEqual(['bob']);
    expect(partnersInGame(g3, 'zoe')).toEqual([]);
    expect(partnersInGame(g1, 'alice')).toEqual([]);
    expect(opponentsInGame(g3, 'alice')).toEqual(['bob', 'dan']);
    expect(opponentsInGame(g7, 'alice')).toEqual(['carol']);
    expect(opponentsInGame(g4, 'alice')).toEqual([]);
    expect(opponentsInGame(g1, 'zoe')).toEqual([]);
  });

  it('shots: shooter, opponent, scope', () => {
    const ids = (f: Parameters<typeof filterShots>[1], now?: number) =>
      filterShots(shots, f, now).map((s) => s.id);
    expect(ids({ playerId: 'alice', opponentId: 'carol' })).toEqual(['g7-1', 'g7-2']);
    expect(ids({ playerId: 'alice', opponentId: 'dan' })).toEqual(['g3-2', 'g3-3']);
    expect(ids({ playerId: 'alice', sessionIds: ['s3'] })).toEqual(['g4-0', 'g4-1', 'g4-2']);
    expect(ids({ playerId: 'alice', from: T2, to: T3 })).toEqual(['g3-2', 'g3-3']);
    expect(ids({ playerId: 'dan' }, T2 + 4999)).toEqual([]);
    expect(ids({ playerId: 'dan' }, T2 + 5000)).toEqual(['g3-4']);
  });

  it('games: participation, opponent side, scope', () => {
    const ids = (f: Parameters<typeof filterGames>[1], now?: number) =>
      filterGames(games, f, now).map((g) => g.id);
    expect(ids({ playerId: 'alice' })).toEqual(['g1', 'g2', 'g3', 'g4', 'g5', 'g7', 'g8']);
    expect(ids({ playerId: 'alice', opponentId: 'bob' })).toEqual(['g1', 'g2', 'g3', 'g5', 'g8']);
    expect(ids({ playerId: 'alice', opponentId: 'carol' })).toEqual(['g7']);
    expect(ids({ playerId: 'carol', formats: ['doubles'] })).toEqual(['g3']);
    expect(ids({ playerId: 'alice' }, T2 + 90_000)).toEqual(['g1', 'g2', 'g3']);
    expect(ids({ playerId: 'alice' }, T2)).toEqual(['g1', 'g2']);
  });
});
