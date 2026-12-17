/**
 * Rotation queues (SPEC §8.2).
 * - Winner stays: the table holds champion + challenger; the loser goes to the back of the queue
 *   and the next challenger is the queue head.
 * - Round-robin: every unordered pair, scheduled with the circle method, cycling.
 */
import type { PlayerId } from '../../engine/records.ts';

export type Pair = readonly [PlayerId, PlayerId];

export interface WinnerStaysState {
  /** pair[0] is the player who stays (champion) when there is no winner. */
  readonly pair: Pair;
  /** Waiting players, head first (excludes the pair). */
  readonly queue: readonly PlayerId[];
}

/** Roster rotated so that `first` leads (unchanged when `first` is not in it). */
export function rotateTo(roster: readonly PlayerId[], first: PlayerId): readonly PlayerId[] {
  const pos = roster.indexOf(first);
  return pos <= 0 ? roster : [...roster.slice(pos), ...roster.slice(0, pos)];
}

function pairOf(a: PlayerId | undefined, b: PlayerId | undefined): Pair {
  if (a === undefined || b === undefined) throw new Error('rotation needs at least 2 players');
  return [a, b];
}

/** First rack: the first breaker and the next player in roster order; the rest queue in order. */
export function initialWinnerStays(
  roster: readonly PlayerId[],
  firstBreakerId: PlayerId,
): WinnerStaysState {
  const order = rotateTo(roster, firstBreakerId);
  return { pair: pairOf(order[0], order[1]), queue: order.slice(2) };
}

/** After a rack: winner stays, loser to the back, challenger = queue head. */
export function advanceWinnerStays(
  current: WinnerStaysState,
  winnerId: PlayerId | null,
): WinnerStaysState {
  const [a, b] = current.pair;
  const champion = winnerId === b ? b : a;
  const loser = champion === a ? b : a;
  const [challenger, ...rest] = current.queue;
  if (challenger === undefined) return { pair: [champion, loser], queue: [] };
  return { pair: [champion, challenger], queue: [...rest, loser] };
}

/**
 * Manual override of the proposed pair: players taken from the queue leave it, displaced proposed
 * players go to the front of the queue (in proposal order), so the skipped challenger stays up next.
 */
export function overrideWinnerStays(proposed: WinnerStaysState, pair: Pair): WinnerStaysState {
  const displaced = proposed.pair.filter((p) => !pair.includes(p));
  const queue = [...displaced, ...proposed.queue.filter((p) => !pair.includes(p))];
  return { pair, queue };
}

/**
 * Circle-method round-robin over the roster, flattened into a cycle of pairs. With an odd count
 * a bye is added and its pairs are skipped. The roster's first player is in the first pair.
 */
export function roundRobinSchedule(roster: readonly PlayerId[]): readonly Pair[] {
  if (roster.length < 2) return [];
  const odd = roster.length % 2 === 1;
  const slots: (PlayerId | null)[] = odd ? [null, ...roster] : [...roster];
  const n = slots.length;
  const fixed = slots[0] ?? null;
  let ring = slots.slice(1);
  const pairs: Pair[] = [];
  for (let round = 0; round < n - 1; round++) {
    const arr = [fixed, ...ring];
    for (let i = 0; i < n / 2; i++) {
      const x = arr[i] ?? null;
      const y = arr[n - 1 - i] ?? null;
      if (x !== null && y !== null) pairs.push([x, y]);
    }
    ring = [...ring.slice(-1), ...ring.slice(0, -1)];
  }
  return pairs;
}

/** The pair at a cycling schedule position. */
export function roundRobinPair(schedule: readonly Pair[], index: number): Pair {
  const pair = schedule[((index % schedule.length) + schedule.length) % schedule.length];
  if (pair === undefined) throw new Error('empty round-robin schedule');
  return pair;
}
