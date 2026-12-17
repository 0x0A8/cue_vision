/**
 * Dashboard filters (docs/SPEC.md §11): player, sessions, date range, opponent, format.
 * Shot stats filter on the shooter; game stats on participation.
 */
import type { GameFacts, GameFormat, PlayerId, ShotFacts } from '../records.ts';

export interface StatsFilter {
  /** Shots must be by this player; games must include this player. */
  readonly playerId: PlayerId;
  readonly sessionIds?: readonly string[];
  /** Inclusive lower bound, ms epoch. */
  readonly from?: number;
  /** Inclusive upper bound, ms epoch. */
  readonly to?: number;
  /** Shots: listed in the shot's opponentIds. Games: on the other side of the table. */
  readonly opponentId?: PlayerId;
  readonly formats?: readonly GameFormat[];
  /** Restrict to these games (head-to-head "only games against each other"). */
  readonly gameIds?: readonly string[];
}

/** Filter fields that do not name a player. */
export type ScopeFilter = Omit<StatsFilter, 'playerId' | 'opponentId'>;

interface Scoped {
  readonly sessionId: string;
  readonly gameId: string;
  readonly format: GameFormat;
  readonly t: number;
}

/** Session, date range (capped at `now`), format and game constraints. */
export function inScope(filter: ScopeFilter, rec: Scoped, now?: number): boolean {
  if (filter.sessionIds !== undefined && !filter.sessionIds.includes(rec.sessionId)) return false;
  if (filter.from !== undefined && rec.t < filter.from) return false;
  if (filter.to !== undefined && rec.t > filter.to) return false;
  if (now !== undefined && rec.t > now) return false;
  if (filter.formats !== undefined && !filter.formats.includes(rec.format)) return false;
  return filter.gameIds === undefined || filter.gameIds.includes(rec.gameId);
}

export function shotInScope(filter: ScopeFilter, shot: ShotFacts, now?: number): boolean {
  return inScope(
    filter,
    { sessionId: shot.sessionId, gameId: shot.gameId, format: shot.format, t: shot.timestamp },
    now,
  );
}

/** A game's timestamp: when it ended, or when it started if unfinished. */
export function gameTime(game: GameFacts): number {
  return game.endedAt ?? game.startedAt;
}

/** Games are placed in time by {@link gameTime}. */
export function gameInScope(filter: ScopeFilter, game: GameFacts, now?: number): boolean {
  return inScope(
    filter,
    { sessionId: game.sessionId, gameId: game.id, format: game.format, t: gameTime(game) },
    now,
  );
}

/** Whether a shot passes the full filter, shooter included. */
export function matchesShot(filter: StatsFilter, shot: ShotFacts, now?: number): boolean {
  if (shot.shooterId !== filter.playerId) return false;
  if (filter.opponentId !== undefined && !shot.opponentIds.includes(filter.opponentId)) {
    return false;
  }
  return shotInScope(filter, shot, now);
}

export function filterShots(
  shots: readonly ShotFacts[],
  filter: StatsFilter,
  now?: number,
): ShotFacts[] {
  return shots.filter((s) => matchesShot(filter, s, now));
}

/** The player's teammates in a doubles game (empty otherwise). */
export function partnersInGame(game: GameFacts, playerId: PlayerId): PlayerId[] {
  if (game.teams === null) return [];
  for (const team of [game.teams.A, game.teams.B]) {
    if (team.includes(playerId)) return team.filter((p) => p !== playerId);
  }
  return [];
}

/** Players on the other side of the table from `playerId` (empty in solo or if absent). */
export function opponentsInGame(game: GameFacts, playerId: PlayerId): PlayerId[] {
  if (game.format === 'solo' || !game.playerIds.includes(playerId)) return [];
  const partners = partnersInGame(game, playerId);
  return game.playerIds.filter((p) => p !== playerId && !partners.includes(p));
}

/** Whether the game passes the full filter: the player took part, opponent and scope match. */
export function matchesGame(filter: StatsFilter, game: GameFacts, now?: number): boolean {
  if (!game.playerIds.includes(filter.playerId)) return false;
  if (
    filter.opponentId !== undefined &&
    !opponentsInGame(game, filter.playerId).includes(filter.opponentId)
  ) {
    return false;
  }
  return gameInScope(filter, game, now);
}

export function filterGames(
  games: readonly GameFacts[],
  filter: StatsFilter,
  now?: number,
): GameFacts[] {
  return games.filter((g) => matchesGame(filter, g, now));
}
