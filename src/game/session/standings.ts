/** Session standings: per-player W-L and racks played (and per team in doubles). */
import type { PlayerId, TeamId } from '../../engine/records.ts';
import type { Session } from './session.ts';

export interface PlayerStanding {
  readonly playerId: PlayerId;
  readonly wins: number;
  readonly losses: number;
  readonly racksPlayed: number;
}

export interface TeamStanding {
  readonly team: TeamId;
  readonly wins: number;
  readonly losses: number;
}

export interface Standings {
  /** Roster order. */
  readonly players: readonly PlayerStanding[];
  /** Doubles only. */
  readonly teams: readonly TeamStanding[] | null;
}

/**
 * Counts finished racks (re-racks excluded). A rack without a winner counts as played only.
 * Solo racks count as played, never as wins or losses.
 */
export function sessionStandings(session: Session): Standings {
  const rows = new Map<PlayerId, { wins: number; losses: number; racksPlayed: number }>();
  for (const p of session.setup.players) rows.set(p.id, { wins: 0, losses: 0, racksPlayed: 0 });
  const teamRows: Record<TeamId, { wins: number; losses: number }> = {
    A: { wins: 0, losses: 0 },
    B: { wins: 0, losses: 0 },
  };
  const solo = session.setup.format === 'solo';
  for (const rack of session.racks) {
    const { state } = rack.result;
    if (!state.finished || state.endReason === 'reRack') continue;
    const decided = !solo && state.winnerIds.length > 0;
    for (const id of rack.setup.playerIds) {
      const row = rows.get(id);
      if (row === undefined) continue;
      row.racksPlayed += 1;
      if (!decided) continue;
      if (state.winnerIds.includes(id)) row.wins += 1;
      else row.losses += 1;
    }
    if (state.winnerTeam !== null) {
      teamRows[state.winnerTeam].wins += 1;
      teamRows[state.winnerTeam === 'A' ? 'B' : 'A'].losses += 1;
    }
  }
  return {
    players: session.setup.players.map((p) => ({
      playerId: p.id,
      ...(rows.get(p.id) ?? { wins: 0, losses: 0, racksPlayed: 0 }),
    })),
    teams:
      session.setup.format === 'doubles'
        ? (['A', 'B'] as const).map((team) => ({ team, ...teamRows[team] }))
        : null,
  };
}
