import type { BallId, TableState } from '../../../engine/index.ts';
import type { LiveSnapshot } from '../../../vision/protocol.ts';
import type { ShotTrackingInput } from '../../app/stores/session.ts';

/** What the Play screen does with a camera rest snapshot. */
export type LiveAction =
  /** Record a shot: before = current rest, after = table. */
  | {
      readonly type: 'observe';
      readonly table: TableState;
      readonly tracking: ShotTrackingInput;
      readonly note: string;
    }
  /** Replace the rest state without a shot (initial view, placement, silent refresh). */
  | { readonly type: 'setRest'; readonly table: TableState; readonly note: string | null }
  /** Detection needs the user: show the snapshot as an editable draft. */
  | { readonly type: 'draft'; readonly table: TableState; readonly note: string }
  | { readonly type: 'ignore' };

export interface LiveContext {
  /** The rack is over (waiting for the next-rack card): don't record anything. */
  readonly rackFinished: boolean;
  readonly rest: TableState;
}

function describeShot(before: TableState, after: TableState): string {
  const gone = before.balls
    .map((b) => b.id)
    .filter((id) => !after.balls.some((a) => a.id === id));
  const potted = gone.filter((id) => id !== 0);
  const parts = [potted.length > 0 ? `Potted ${potted.join(', ')}` : 'No ball potted'];
  if (gone.includes(0)) parts.push('scratch');
  return `Shot detected · ${parts.join(' · ')}`;
}

/** Map a snapshot to an action (pure; see SPEC §6.7 and §9.2). */
export function liveAction(snap: LiveSnapshot, ctx: LiveContext): LiveAction {
  if (ctx.rackFinished) return { type: 'ignore' };
  const unknown = snap.balls.filter((b) => b.id === null).length;
  if (snap.kind === 'shot') {
    if (unknown > 0)
      return {
        type: 'draft',
        table: snap.table,
        note: `${String(unknown)} ball${unknown > 1 ? 's' : ''} not recognised: place ${unknown > 1 ? 'them' : 'it'} from the tray, then Commit shot.`,
      };
    const tracking: ShotTrackingInput =
      snap.tracking === null
        ? {}
        : {
            ...(snap.tracking.firstContactBallId !== undefined
              ? { firstContactBallId: snap.tracking.firstContactBallId }
              : {}),
            aim: snap.tracking.aim,
          };
    return {
      type: 'observe',
      table: snap.table,
      tracking,
      note: describeShot(ctx.rest, snap.table),
    };
  }
  if (unknown > 0)
    return {
      type: 'draft',
      table: snap.table,
      note: `${String(unknown)} ball${unknown > 1 ? 's' : ''} not recognised: fix with drag and drop, then Adjust.`,
    };
  return {
    type: 'setRest',
    table: snap.table,
    note: snap.kind === 'placement' ? 'Cue ball placed.' : null,
  };
}

/** Balls below this identification confidence get a "?" halo. */
export const LOW_CONFIDENCE = 0.6;

export function lowConfidenceIds(snap: LiveSnapshot | null): readonly BallId[] {
  if (snap === null) return [];
  return snap.balls
    .filter((b): b is typeof b & { id: BallId } => b.id !== null && b.confidence < LOW_CONFIDENCE)
    .map((b) => b.id);
}

/** A snapshot that looks like a full rack (for confirming the next rack from the camera). */
export function looksLikeNewRack(snap: LiveSnapshot | null): boolean {
  return snap !== null && (snap.rerack || snap.table.balls.length >= 15);
}
