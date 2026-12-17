/**
 * Live tracking contract between the vision worker and the UI (SPEC §6.5-6.8).
 *
 * The UI streams camera frames with `liveFrame`; the worker runs the motion/rest state machine,
 * and when the table settles it runs snapshot detection + identification and returns a
 * `LiveSnapshot`. During motion it tracks balls (Phase 6) and attaches the result to the
 * snapshot that ends the shot.
 */
import type { AimMeasurement } from '../../engine/records.ts';
import type { BallId, TableState, Vec2 } from '../../engine/types.ts';
import type { Pixel } from '../rectify/cameraModel.ts';

export type MotionState = 'atRest' | 'moving' | 'settling';

/** One detected ball at a rest snapshot. */
export interface BallDetection {
  /** Ball centre in table mm (silhouette bias removed). */
  readonly x: number;
  readonly y: number;
  /** Fitted radius, mm. */
  readonly r: number;
  /** Identified ball, or null when the assignment left it unknown. */
  readonly id: BallId | null;
  /** Identification confidence 0..1 (SPEC §6.6 margin mapping). Below 0.6 the UI shows "?". */
  readonly confidence: number;
  /** Camera-image pixel of the ball centre, for the camera overlay (null if not projectable). */
  readonly px: Pixel | null;
}

/** Output of snapshot detection + identification on one (median) frame. */
export interface SnapshotResult {
  readonly balls: readonly BallDetection[];
  /** Identified balls only, as the game consumes them. */
  readonly table: TableState;
  /** An occluder (hand, cue, body) covered part of the table. */
  readonly occluded: boolean;
  /** Ball count rose by ≥ 3 versus the prior: full re-ID was run (new rack). */
  readonly rerack: boolean;
  readonly ms: number;
}

/** Phase 6 measurements from tracking one shot. */
export interface ShotTracking {
  /** Cue ball centre track in table mm, in time order (may be empty if not seen). */
  readonly cuePath: readonly Vec2[];
  /** First ball the cue ball touched; null = no contact; undefined = unknown. */
  readonly firstContactBallId?: BallId | null;
  /** Object-ball direction and aim error (null when not measurable). */
  readonly aim: AimMeasurement | null;
  /** Frames actually processed while moving (for diagnostics). */
  readonly frames: number;
}

/**
 * - initial: first rest state after `startLive` (no previous state to compare with).
 * - shot: a real shot (free motion ≥ 3 frames or a ball disappeared).
 * - placement: only the cue ball moved, while occluded at its spot (ball in hand / spotting).
 * - noChange: every ball within 8 mm and the same set; positions refreshed silently.
 */
export type LiveEventKind = 'initial' | 'shot' | 'placement' | 'noChange';

export interface LiveSnapshot extends SnapshotResult {
  readonly kind: LiveEventKind;
  readonly freeMotionFrames: number;
  /** Present for shots when tracking ran (Phase 6). */
  readonly tracking: ShotTracking | null;
}

export interface LiveFrameResult {
  readonly state: MotionState;
  /** An occluder is in view right now. */
  readonly occluded: boolean;
  /** Markers lost / camera moved too far: detection paused (SPEC §6.3). */
  readonly bumped: boolean;
  /** Motion energy of this frame (fraction of table pixels changed). */
  readonly energy: number;
  /** Set on the frame that completes settling (or the first rest after start). */
  readonly snapshot: LiveSnapshot | null;
  readonly timings: { readonly frameMs: number; readonly snapshotMs: number | null };
}

export interface LiveOptions {
  /** Quiet time before a rest snapshot, ms (default 1000). */
  readonly settleMs: number;
  /** The game's current rest state: the temporal prior for identification (null = none). */
  readonly prior: TableState | null;
  /** Balls the game knows are off the table (pocketed); excluded from assignment. */
  readonly offTable: readonly BallId[];
}
