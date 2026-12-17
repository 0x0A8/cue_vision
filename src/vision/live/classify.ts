/**
 * Rest-snapshot classification (SPEC §6.7): no change, placement or shot. Pure.
 */
import type { BallId } from '../../engine/types.ts';
import { solveAssignment } from '../identify/hungarian.ts';
import type { LiveEventKind } from './types.ts';

export interface RestBall {
  readonly x: number;
  readonly y: number;
  readonly id: BallId | null;
}

/** Balls within this distance of their previous position count as unchanged, mm. */
export const NO_CHANGE_MM = 8;

export interface SegmentInfo {
  /** Frames with E > eHi and no occluder during the motion segment. */
  readonly freeMotionFrames: number;
  /** Whether an occluder covered table point (x, y) at some time during the segment. */
  readonly occludedAt: (x: number, y: number) => boolean;
}

export interface Matching {
  /** For each `a` ball, the matched `b` index or -1. */
  readonly aToB: readonly number[];
  /** For each `b` ball, the matched `a` index or -1. */
  readonly bToA: readonly number[];
}

/** Optimal one-to-one position matching with a distance gate (mm). */
export function matchByPosition(a: readonly RestBall[], b: readonly RestBall[], gate: number): Matching {
  const aToB = new Array<number>(a.length).fill(-1);
  const bToA = new Array<number>(b.length).fill(-1);
  if (a.length === 0 || b.length === 0) return { aToB, bToA };
  const rowsA = a.length <= b.length;
  const rows = rowsA ? a : b;
  const cols = rowsA ? b : a;
  const BIG = 1e9;
  const nc = cols.length + rows.length; // one private "unmatched" column per row
  const cost = new Float64Array(rows.length * nc).fill(BIG);
  rows.forEach((r, i) => {
    cols.forEach((c, j) => {
      const d = Math.hypot(r.x - c.x, r.y - c.y);
      if (d <= gate) cost[i * nc + j] = d;
    });
    cost[i * nc + cols.length + i] = gate * 2;
  });
  const { rowToCol } = solveAssignment(cost, rows.length, nc);
  rowToCol.forEach((j, i) => {
    if (j < 0 || j >= cols.length) return;
    if (rowsA) {
      aToB[i] = j;
      bToA[j] = i;
    } else {
      bToA[i] = j;
      aToB[j] = i;
    }
  });
  return { aToB, bToA };
}

/** Every ball within NO_CHANGE_MM of a previous one and the same count. */
export function isNoChange(prev: readonly RestBall[], next: readonly RestBall[]): boolean {
  if (prev.length !== next.length) return false;
  const m = matchByPosition(prev, next, NO_CHANGE_MM);
  return m.aToB.every((j) => j >= 0);
}

/**
 * Classify a new rest state against the previous one.
 * - initial: no previous state.
 * - noChange: same ball count, every ball within 8 mm.
 * - shot: freeMotionFrames ≥ 3, or a ball vanished somewhere no occluder covered.
 * - placement: only the cue ball changed (moved, appeared or vanished), and its old and new
 *   positions were both under an occluder during the segment.
 * - otherwise shot.
 */
export function classifySnapshot(
  prev: readonly RestBall[] | null,
  next: readonly RestBall[],
  seg: SegmentInfo,
): LiveEventKind {
  if (prev === null) return 'initial';
  if (isNoChange(prev, next)) return 'noChange';
  const m = matchByPosition(prev, next, NO_CHANGE_MM);
  const vanished = prev.filter((_, i) => m.aToB[i] === -1);
  // A ball that moved stays on the table: only count as vanished what has no new ball with
  // the same id (identified) and is not explained by a position match.
  const nextIds = new Set(next.map((b) => b.id).filter((id): id is BallId => id !== null));
  const reallyGone = vanished.filter((b) => b.id === null ? prev.length > next.length : !nextIds.has(b.id));
  const goneFree = reallyGone.some((b) => !seg.occludedAt(b.x, b.y));
  if (seg.freeMotionFrames >= 3 || goneFree) return 'shot';
  // Placement: the non-cue balls are unchanged.
  const prevObj = prev.filter((b) => b.id !== 0);
  const nextObj = next.filter((b) => b.id !== 0);
  const objUnchanged = isNoChange(prevObj, nextObj);
  if (objUnchanged) {
    const cueOld = prev.find((b) => b.id === 0);
    const cueNew = next.find((b) => b.id === 0);
    const ok = (b: RestBall | undefined): boolean => b === undefined || seg.occludedAt(b.x, b.y);
    if ((cueOld !== undefined || cueNew !== undefined) && ok(cueOld) && ok(cueNew)) return 'placement';
  }
  return 'shot';
}
