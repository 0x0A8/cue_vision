/**
 * Win rate (docs/SPEC.md §11.7): per player overall, per opponent, breaking vs not, by format
 * (singles / doubles team / rotation), and per doubles partner (team win rate). Solo racks and
 * racks without a winner (abandoned, unfinished) are excluded. "Breaking" means the player's
 * side broke (in doubles, the player or their partner).
 */
import type { GameFacts, PlayerId } from '../records.ts';
import {
  filterGames,
  gameTime,
  opponentsInGame,
  partnersInGame,
  type StatsFilter,
} from './filters.ts';
import { proportionResult, type StatEvent } from './result.ts';
import { RACK_THRESHOLD, type StatResult } from './types.ts';

export interface WinRateResult extends StatResult {
  readonly byOpponent: Readonly<Record<PlayerId, StatResult>>;
  readonly breaking: StatResult;
  readonly notBreaking: StatResult;
  readonly byFormat: {
    readonly singles: StatResult;
    readonly doubles: StatResult;
    readonly rotation: StatResult;
  };
  /** Doubles team win rate, keyed by partner. */
  readonly byPartner: Readonly<Record<PlayerId, StatResult>>;
}

/** A finished, non-solo rack with a winner. */
export function isDecided(game: GameFacts): boolean {
  return game.format !== 'solo' && game.winnerIds.length > 0;
}

function result(events: readonly StatEvent[]): StatResult {
  let wins = 0;
  for (const e of events) wins += e.x;
  return proportionResult(events, RACK_THRESHOLD, {
    secondary: { wins, losses: events.length - wins },
  });
}

function push(map: Map<PlayerId, StatEvent[]>, key: PlayerId, e: StatEvent): void {
  const list = map.get(key);
  if (list) list.push(e);
  else map.set(key, [e]);
}

function record(map: Map<PlayerId, StatEvent[]>): Record<PlayerId, StatResult> {
  const out: Record<PlayerId, StatResult> = {};
  for (const [k, events] of [...map.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    out[k] = result(events);
  }
  return out;
}

export function computeWinRate(
  games: readonly GameFacts[],
  filter: StatsFilter,
  now?: number,
): WinRateResult {
  const player = filter.playerId;
  const all: StatEvent[] = [];
  const breaking: StatEvent[] = [];
  const notBreaking: StatEvent[] = [];
  const byFormat = {
    singles: [] as StatEvent[],
    doubles: [] as StatEvent[],
    rotation: [] as StatEvent[],
  };
  const byOpponent = new Map<PlayerId, StatEvent[]>();
  const byPartner = new Map<PlayerId, StatEvent[]>();
  for (const g of filterGames(games, filter, now)) {
    if (g.format === 'solo' || !isDecided(g)) continue;
    const e: StatEvent = {
      t: gameTime(g),
      sessionId: g.sessionId,
      x: g.winnerIds.includes(player) ? 1 : 0,
    };
    all.push(e);
    const partners = partnersInGame(g, player);
    const sideBroke = g.breakerId === player || partners.includes(g.breakerId);
    (sideBroke ? breaking : notBreaking).push(e);
    byFormat[g.format].push(e);
    for (const o of opponentsInGame(g, player)) push(byOpponent, o, e);
    for (const p of partners) push(byPartner, p, e);
  }
  return {
    ...result(all),
    byOpponent: record(byOpponent),
    breaking: result(breaking),
    notBreaking: result(notBreaking),
    byFormat: {
      singles: result(byFormat.singles),
      doubles: result(byFormat.doubles),
      rotation: result(byFormat.rotation),
    },
    byPartner: record(byPartner),
  };
}
