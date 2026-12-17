import { describe, expect, it } from 'vitest';
import { ctx } from './fixtures/builders.ts';
import { g1, games, shots } from './fixtures/league.ts';
import { computeHeadToHead, mutualGames } from './headToHead.ts';

describe('head-to-head', () => {
  it('mutual games put the two players on opposite sides', () => {
    expect(mutualGames(games, 'alice', 'bob').map((g) => g.id)).toEqual([
      'g1',
      'g2',
      'g3',
      'g5',
      'g8',
    ]);
    // partners in g3, opponents only in g7
    expect(mutualGames(games, 'alice', 'carol').map((g) => g.id)).toEqual(['g7']);
    expect(mutualGames(games, 'alice', 'bob', { sessionIds: ['s1'] }).map((g) => g.id)).toEqual([
      'g1',
      'g2',
    ]);
  });

  it('alice v bob, only games against each other', () => {
    const h = computeHeadToHead(shots, games, 'alice', 'bob', 'mutual', ctx);
    expect(h.scope).toBe('mutual');
    expect(h.record).toEqual({ aWins: 2, bWins: 2 });
    expect(h.streak).toEqual({ playerId: 'bob', length: 1 });
    expect(h.last10.map((r) => [r.gameId, r.winnerId])).toEqual([
      ['g5', 'bob'],
      ['g3', 'alice'],
      ['g2', 'bob'],
      ['g1', 'alice'],
    ]);
    expect([h.a.potPct.value, h.a.potPct.n]).toEqual([4 / 7, 7]);
    expect([h.b.potPct.value, h.b.potPct.n]).toEqual([3 / 5, 5]);
    expect(h.a.winRate.value).toBe(0.5);
    expect(h.b.winRate.value).toBe(0.5);
    // bob sold out alice in g3 (0.75) but left her nothing in g1 (0.3)
    expect([h.b.sellout.value, h.b.sellout.n]).toEqual([0.5, 2]);
    expect(h.a.runout.n).toBe(2);
  });

  it('alice v bob over all their games', () => {
    const h = computeHeadToHead(shots, games, 'alice', 'bob', 'all', ctx);
    expect(h.a.potPct.value).toBe(7 / 11);
    expect([h.b.winRate.value, h.b.winRate.n]).toEqual([0.4, 5]);
    expect(h.record).toEqual({ aWins: 2, bWins: 2 });
  });

  it('streaks, scoped records and players who never met', () => {
    const c = computeHeadToHead(shots, games, 'carol', 'alice', 'mutual', ctx);
    expect(c.streak).toEqual({ playerId: 'alice', length: 1 });
    expect(c.record).toEqual({ aWins: 0, bWins: 1 });
    const s1 = computeHeadToHead(shots, games, 'alice', 'bob', 'all', ctx, { sessionIds: ['s1'] });
    expect(s1.record).toEqual({ aWins: 1, bWins: 1 });
    expect(s1.a.potPct.n).toBe(5);
    const doubled = [
      ...games,
      ...games.map((g) => ({
        ...g,
        id: `${g.id}x`,
        startedAt: g.startedAt + 5e6,
        endedAt: (g.endedAt ?? 0) + 5e6,
      })),
    ];
    const many = computeHeadToHead([], doubled, 'carol', 'alice', 'mutual', ctx);
    expect(many.streak).toEqual({ playerId: 'alice', length: 2 });
    const none = computeHeadToHead(shots, games, 'dan', 'zoe', 'mutual', ctx);
    expect(none.streak).toBeNull();
    expect(none.last10).toEqual([]);
    expect(none.a.winRate.n).toBe(0);
    expect(none.record).toEqual({ aWins: 0, bWins: 0 });
  });

  it('keeps the ten most recent results', () => {
    const rematches = Array.from({ length: 12 }, (_, i) => ({
      ...g1,
      id: `m${i}`,
      startedAt: i * 1000,
      endedAt: i * 1000 + 500,
      winnerIds: [i < 10 ? 'alice' : 'bob'],
    }));
    const h = computeHeadToHead([], rematches, 'alice', 'bob', 'all', ctx);
    expect(h.last10).toHaveLength(10);
    expect(h.last10[0]?.gameId).toBe('m11');
    expect(h.streak).toEqual({ playerId: 'bob', length: 2 });
    expect(h.record).toEqual({ aWins: 10, bWins: 2 });
  });
});
