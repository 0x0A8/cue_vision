/**
 * Who breaks the next rack (SPEC §8.2): winner / loser / alternate (default).
 * - Singles and doubles: alternate means the other side from the previous breaker.
 * - Rotation: when the table pair changes, the incoming challenger breaks under 'alternate' and
 *   'loser', the champion under 'winner'.
 */
import type { PlayerId } from '../../engine/records.ts';
import type { BreakRule } from '../types.ts';

/** The previous (non-void) rack, at side level: a side is a player or a team. */
export interface PreviousBreak<S extends string = string> {
  readonly breakerSide: S;
  /** null when the rack had no winner (abandoned, forfeit without winner). */
  readonly winnerSide: S | null;
}

/** Breaking side for two fixed sides. Without a winner, 'winner' and 'loser' fall back to alternate. */
export function sideBreaker<S extends string>(
  rule: BreakRule,
  prev: PreviousBreak<S>,
  sides: readonly [S, S],
): S {
  const [a, b] = sides;
  const other = (s: S): S => (s === a ? b : a);
  if (rule === 'winner' && prev.winnerSide !== null) return prev.winnerSide;
  if (rule === 'loser' && prev.winnerSide !== null) return other(prev.winnerSide);
  return other(prev.breakerSide);
}

export interface PreviousRotationRack {
  readonly playerIds: readonly PlayerId[];
  readonly breakerId: PlayerId;
  readonly winnerId: PlayerId | null;
}

/**
 * Breaker for a rotation rack.
 * - Same pair as before: singles semantics.
 * - 'winner': the previous winner if at the table (the champion under winner stays).
 * - 'loser': the previous loser if still at the table (round-robin), else the incoming player.
 * - 'alternate': the incoming player.
 * When that is ambiguous (both players new, or no winner), the player with fewer breaks this
 * session breaks; ties go to the first player of the pair.
 */
export function rotationBreaker(
  rule: BreakRule,
  prev: PreviousRotationRack,
  next: readonly [PlayerId, PlayerId],
  breakCounts: Readonly<Record<PlayerId, number>>,
): PlayerId {
  const [a, b] = next;
  const samePair = prev.playerIds.length === 2 && next.every((p) => prev.playerIds.includes(p));
  if (samePair) {
    const winnerSide =
      prev.winnerId !== null && next.includes(prev.winnerId) ? prev.winnerId : null;
    const breakerSide = prev.breakerId === b ? b : a;
    return sideBreaker(rule, { breakerSide, winnerSide }, next);
  }
  const newcomers = next.filter((p) => !prev.playerIds.includes(p));
  const loser =
    prev.winnerId === null ? null : (prev.playerIds.find((p) => p !== prev.winnerId) ?? null);
  const incoming = newcomers.length === 1 ? (newcomers[0] ?? null) : null;
  let pick: PlayerId | null;
  if (rule === 'winner')
    pick = prev.winnerId !== null && next.includes(prev.winnerId) ? prev.winnerId : null;
  else if (rule === 'loser') pick = loser !== null && next.includes(loser) ? loser : incoming;
  else pick = incoming;
  if (pick !== null) return pick;
  return (breakCounts[b] ?? 0) < (breakCounts[a] ?? 0) ? b : a;
}
