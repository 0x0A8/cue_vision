/**
 * Session standings: per-player win/loss record and pot % within one session.
 * Win/loss counts decided, non-solo racks; shot numbers include every format.
 */
import type { GameFacts, PlayerId, ShotFacts } from '../records.ts';
import { gameTime } from './filters.ts';
import { legalBallsPocketed } from './potPct.ts';
import { isDecided } from './winRate.ts';

export interface StandingRow {
  readonly playerId: PlayerId;
  /** Decided, non-solo racks. */
  readonly played: number;
  readonly wins: number;
  readonly losses: number;
  readonly winPct: number | null;
  /** Non-break shots. */
  readonly shots: number;
  readonly made: number;
  readonly potPct: number | null;
  /** Legal balls pocketed on made non-break shots. */
  readonly ballsPocketed: number;
}

export interface SessionStandings {
  readonly sessionId: string;
  /** Earliest game start or shot time in the session; null without records. */
  readonly startedAt: number | null;
  readonly rows: readonly StandingRow[];
}

interface Tally {
  wins: number;
  losses: number;
  shots: number;
  made: number;
  balls: number;
}

/** Rows ordered by wins (desc), losses (asc), then player id. */
export function sessionStandings(
  shots: readonly ShotFacts[],
  games: readonly GameFacts[],
  sessionId: string,
  now?: number,
): SessionStandings {
  const tallies = new Map<PlayerId, Tally>();
  const tally = (p: PlayerId): Tally => {
    let t = tallies.get(p);
    if (t === undefined) {
      t = { wins: 0, losses: 0, shots: 0, made: 0, balls: 0 };
      tallies.set(p, t);
    }
    return t;
  };
  let startedAt = Infinity;
  for (const g of games) {
    if (g.sessionId !== sessionId || (now !== undefined && gameTime(g) > now)) continue;
    startedAt = Math.min(startedAt, g.startedAt);
    for (const p of g.playerIds) {
      const t = tally(p);
      if (!isDecided(g)) continue;
      if (g.winnerIds.includes(p)) t.wins += 1;
      else t.losses += 1;
    }
  }
  for (const s of shots) {
    if (s.sessionId !== sessionId || (now !== undefined && s.timestamp > now)) continue;
    startedAt = Math.min(startedAt, s.timestamp);
    const t = tally(s.shooterId);
    if (s.type === 'break') continue;
    t.shots += 1;
    if (s.made) t.made += 1;
    t.balls += legalBallsPocketed(s);
  }
  const rows: StandingRow[] = [...tallies.entries()].map(([playerId, t]) => {
    const played = t.wins + t.losses;
    return {
      playerId,
      played,
      wins: t.wins,
      losses: t.losses,
      winPct: played > 0 ? t.wins / played : null,
      shots: t.shots,
      made: t.made,
      potPct: t.shots > 0 ? t.made / t.shots : null,
      ballsPocketed: t.balls,
    };
  });
  rows.sort(
    (a, b) => b.wins - a.wins || a.losses - b.losses || a.playerId.localeCompare(b.playerId),
  );
  return { sessionId, startedAt: Number.isFinite(startedAt) ? startedAt : null, rows };
}
