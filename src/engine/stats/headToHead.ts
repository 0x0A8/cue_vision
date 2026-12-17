/**
 * Head-to-head (docs/SPEC.md §11): two players' seven stats side by side, over all their games
 * or only games against each other, plus their W-L record, current streak and last 10 results.
 * Record, streak and last 10 always use games in which they faced each other.
 */
import type { GameFacts, PlayerId, ShotFacts } from '../records.ts';
import { gameInScope, gameTime, opponentsInGame, type ScopeFilter } from './filters.ts';
import { computeSevenStats, type SevenStats } from './dashboard.ts';
import { isDecided } from './winRate.ts';
import type { StatsContext } from './types.ts';

export type HeadToHeadScope = 'all' | 'mutual';

export interface HeadToHeadGame {
  readonly gameId: string;
  readonly winnerId: PlayerId;
  readonly t: number;
}

export interface HeadToHead {
  readonly scope: HeadToHeadScope;
  readonly a: SevenStats;
  readonly b: SevenStats;
  readonly record: { readonly aWins: number; readonly bWins: number };
  /** Consecutive most recent wins by one player, or null without results. */
  readonly streak: { readonly playerId: PlayerId; readonly length: number } | null;
  /** Most recent first, at most 10. */
  readonly last10: readonly HeadToHeadGame[];
}

/** Games (in scope) in which a and b were on opposite sides. */
export function mutualGames(
  games: readonly GameFacts[],
  a: PlayerId,
  b: PlayerId,
  scope: ScopeFilter = {},
  now?: number,
): GameFacts[] {
  return games.filter((g) => opponentsInGame(g, a).includes(b) && gameInScope(scope, g, now));
}

export function computeHeadToHead(
  shots: readonly ShotFacts[],
  games: readonly GameFacts[],
  a: PlayerId,
  b: PlayerId,
  scope: HeadToHeadScope,
  ctx: StatsContext,
  base: ScopeFilter = {},
): HeadToHead {
  const mutual = mutualGames(games, a, b, base, ctx.now);
  const restrict: ScopeFilter =
    scope === 'mutual' ? { ...base, gameIds: mutual.map((g) => g.id) } : base;
  const results: HeadToHeadGame[] = mutual
    .filter(isDecided)
    .map((g) => ({ gameId: g.id, winnerId: g.winnerIds.includes(a) ? a : b, t: gameTime(g) }))
    .sort((x, y) => y.t - x.t);
  let streak: HeadToHead['streak'] = null;
  const latest = results[0];
  if (latest !== undefined) {
    const idx = results.findIndex((r) => r.winnerId !== latest.winnerId);
    streak = { playerId: latest.winnerId, length: idx === -1 ? results.length : idx };
  }
  const aWins = results.filter((r) => r.winnerId === a).length;
  return {
    scope,
    a: computeSevenStats(shots, games, { ...restrict, playerId: a }, ctx),
    b: computeSevenStats(shots, games, { ...restrict, playerId: b }, ctx),
    record: { aWins, bWins: results.length - aWins },
    streak,
    last10: results.slice(0, 10),
  };
}
