/**
 * Dashboard and Live side-panel aggregates over the per-stat modules.
 */
import type { GameFacts, PlayerId, ShotFacts } from '../records.ts';
import { computeAimError } from './aimError.ts';
import { computeBreakSpread } from './breakSpread.ts';
import { filterGames, type StatsFilter } from './filters.ts';
import { computePotPct } from './potPct.ts';
import { computeRunout } from './runout.ts';
import { computeSellout } from './sellout.ts';
import { computeShape, type ShapeResult } from './shape.ts';
import { sessionStandings, type SessionStandings, type StandingRow } from './standings.ts';
import type { StatResult, StatsContext } from './types.ts';
import { computeWinRate, type WinRateResult } from './winRate.ts';

export interface SevenStats {
  readonly potPct: StatResult;
  readonly shape: ShapeResult;
  readonly aimError: StatResult;
  readonly runout: StatResult;
  readonly sellout: StatResult;
  readonly breakSpread: StatResult;
  readonly winRate: WinRateResult;
}

export interface Dashboard extends SevenStats {
  /** Sessions (in scope) the player took part in, oldest first. */
  readonly standings: readonly SessionStandings[];
}

export interface LiveSnapshot {
  readonly sessionId: string;
  readonly shooterId: PlayerId;
  /** The current shooter's pot % in this session. */
  readonly potPct: StatResult;
  readonly shapeLast: number | null;
  readonly shapeSessionMean: number | null;
  readonly standings: readonly StandingRow[];
}

export function computeSevenStats(
  shots: readonly ShotFacts[],
  games: readonly GameFacts[],
  filter: StatsFilter,
  ctx: StatsContext,
): SevenStats {
  return {
    potPct: computePotPct(shots, filter, ctx.now),
    shape: computeShape(shots, filter, ctx),
    aimError: computeAimError(shots, filter, ctx.now),
    runout: computeRunout(shots, filter, ctx),
    sellout: computeSellout(shots, filter, ctx),
    breakSpread: computeBreakSpread(shots, filter, ctx.now),
    winRate: computeWinRate(games, filter, ctx.now),
  };
}

export function computeDashboard(
  shots: readonly ShotFacts[],
  games: readonly GameFacts[],
  filter: StatsFilter,
  ctx: StatsContext,
): Dashboard {
  const sessions = new Map<string, number>();
  for (const g of filterGames(games, filter, ctx.now)) {
    sessions.set(g.sessionId, Math.min(sessions.get(g.sessionId) ?? Infinity, g.startedAt));
  }
  const standings = [...sessions.entries()]
    .sort(([, a], [, b]) => a - b)
    .map(([id]) => sessionStandings(shots, games, id, ctx.now));
  return { ...computeSevenStats(shots, games, filter, ctx), standings };
}

export function computeLiveSnapshot(
  shots: readonly ShotFacts[],
  games: readonly GameFacts[],
  sessionId: string,
  shooterId: PlayerId,
  ctx: StatsContext,
): LiveSnapshot {
  const filter: StatsFilter = { playerId: shooterId, sessionIds: [sessionId] };
  const shape = computeShape(shots, filter, ctx);
  return {
    sessionId,
    shooterId,
    potPct: computePotPct(shots, filter, ctx.now),
    shapeLast: shape.secondary['last'] ?? null,
    shapeSessionMean: shape.value,
    standings: sessionStandings(shots, games, sessionId, ctx.now).rows,
  };
}
