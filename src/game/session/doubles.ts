/**
 * Doubles inning order (SPEC §8.2): innings alternate teams and members alternate within a team,
 * so the order is a1, b1, a2, b2, a1, ... It continues across racks.
 */
import type { PlayerId, TeamId } from '../../engine/records.ts';
import type { DoublesOrder, Teams } from '../types.ts';

export function teamOf(teams: Teams, playerId: PlayerId): TeamId | null {
  if (teams.A.includes(playerId)) return 'A';
  if (teams.B.includes(playerId)) return 'B';
  return null;
}

export function otherTeam(team: TeamId): TeamId {
  return team === 'A' ? 'B' : 'A';
}

/** The member after `last` within a team (the first member when `last` is not in it). */
export function nextTeamMember(members: readonly PlayerId[], last: PlayerId | null): PlayerId {
  const first = members[0];
  if (first === undefined) throw new Error('empty team');
  const pos = last === null ? -1 : members.indexOf(last);
  if (pos < 0) return first;
  return members[(pos + 1) % members.length] ?? first;
}

/** What the order needs to know about an earlier rack. */
export interface DoublesHistoryRack {
  readonly inningOrder: readonly PlayerId[];
  /** Shooter of every counted shot, in order. */
  readonly shooterIds: readonly PlayerId[];
}

/**
 * The member of `members` who opens for that team in the next rack.
 * - 'continue': the member after the team's last shooter in any earlier rack;
 * - 'restart': the member after the one who opened for the team in its latest rack.
 * Falls back to `fallback` (or the first member) when the team has no history.
 */
export function teamOpener(
  members: readonly PlayerId[],
  history: readonly DoublesHistoryRack[],
  mode: DoublesOrder,
  fallback: PlayerId | null = null,
): PlayerId {
  for (let i = history.length - 1; i >= 0; i--) {
    const rack = history[i];
    /* v8 ignore next */
    if (rack === undefined) continue;
    const source = mode === 'continue' ? [...rack.shooterIds].reverse() : rack.inningOrder;
    const hit = source.find((p) => members.includes(p));
    if (hit !== undefined) return nextTeamMember(members, hit);
  }
  return fallback !== null && members.includes(fallback) ? fallback : nextTeamMember(members, null);
}

/** breaker, other team's opener, breaker's teammate, other team's second member. */
export function doublesInningOrder(
  teams: Teams,
  breakerId: PlayerId,
  otherOpenerId: PlayerId,
): readonly PlayerId[] {
  const breakerTeam = teamOf(teams, breakerId);
  if (breakerTeam === null) throw new Error(`breaker ${breakerId} is not in a team`);
  const mate = nextTeamMember(teams[breakerTeam], breakerId);
  const others = teams[otherTeam(breakerTeam)];
  const opener = others.includes(otherOpenerId) ? otherOpenerId : nextTeamMember(others, null);
  return [breakerId, opener, mate, nextTeamMember(others, opener)];
}
