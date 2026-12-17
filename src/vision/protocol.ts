/**
 * Messages between the UI thread and the vision worker. Plain structured-clone-safe data only.
 *
 * Every command except `init` carries a `requestId` (any number unique among in-flight
 * requests); the worker answers each with exactly one event carrying the same `requestId`,
 * or with `{ type: 'error', requestId }`. `VisionClient` (client.ts) wraps this in promises.
 *
 * Calibration flow (Calibrate screen):
 * 1. `configure` with the table, marker layout and lens HFOV.
 * 2. Send camera frames with `calibrateFrame` (≈ 2-5 per second is plenty; transfer the
 *    ImageBitmap). Each reply is a `CalibrationResult`: this frame's marker boxes, the solve
 *    from the median of the last 10 frames, the health checklist, a reprojected table outline
 *    for the overlay, and a ready-to-persist `StoredCalibration` once solved.
 * 3. When the user accepts, persist `result.calibration` and send it back with
 *    `setCalibration` (also on app start with the persisted one).
 * 4. `rectifiedPreview` returns a top-down image on the ball-centre plane for a visual check.
 * 5. While at rest, `verify` every ~5 s: 'ok', 'moved' (the worker already re-solved and now
 *    uses the new pose; persist `result.resolved` if you like) or 'bumped' (pause detection).
 */
import type { CalibrationOverlay } from './calib/overlay.ts';
import type {
  CalibIssue,
  CalibrationSolve,
  HealthItem,
  HealthItemId,
  HealthStatus,
  MarkerDetection,
  MarkerFit,
  StoredCalibration,
} from './calib/types.ts';
import type { VerificationResult, VerifyStatus } from './calib/verify.ts';
import type { CvCapabilities } from './cv/selfTest.ts';
import type { Intrinsics, Pixel, Pose, Vec3 } from './rectify/cameraModel.ts';
import type { CalibrationConfig, CalibrationResult } from './session.ts';
import type { BallId, TableState } from '../engine/types.ts';
import type {
  BallDetection,
  LiveEventKind,
  LiveFrameResult,
  LiveOptions,
  LiveSnapshot,
  MotionState,
  ShotTracking,
  SnapshotResult,
} from './live/types.ts';

/** A camera frame: an ImageBitmap (transfer it) or ImageData. */
export type FrameImage = ImageBitmap | ImageData;

export type VisionCommand =
  | { readonly type: 'init'; readonly opencvUrl: string }
  /** Set table, marker layout and lens for calibration. Clears the frame window. Reply: `configured`. */
  | { readonly type: 'configure'; readonly requestId: number; readonly config: CalibrationConfig }
  /** Add a frame to the calibration window. Reply: `calibration`. */
  | {
      readonly type: 'calibrateFrame';
      readonly requestId: number;
      readonly image: FrameImage;
      /** Capture time (ms since epoch); stored as `createdAt`. */
      readonly timestamp: number;
    }
  /** Forget the calibration frame window. Reply: `configured`. */
  | { readonly type: 'resetCalibration'; readonly requestId: number }
  /** Activate (or clear with null) a calibration. Reply: `calibrationSet`. */
  | {
      readonly type: 'setCalibration';
      readonly requestId: number;
      readonly calibration: StoredCalibration | null;
    }
  /** Rectified top-down view of a frame (needs an active calibration). Reply: `rectifiedPreview`. */
  | {
      readonly type: 'rectifiedPreview';
      readonly requestId: number;
      readonly image: FrameImage;
      /** Output scale, px per mm (default 0.5). */
      readonly pxPerMm?: number;
    }
  /** Re-verify the active calibration (SPEC §6.3). Reply: `verification`. */
  | { readonly type: 'verify'; readonly requestId: number; readonly image: FrameImage }
  /** Start (or restart) live tracking: resets the motion FSM. Reply: `configured`. */
  | { readonly type: 'startLive'; readonly requestId: number; readonly options: LiveOptions }
  /** Replace the identification prior after a user correction, without resetting motion. Reply: `configured`. */
  | {
      readonly type: 'setLivePrior';
      readonly requestId: number;
      readonly prior: TableState | null;
      readonly offTable: readonly BallId[];
    }
  /** One live camera frame. Reply: `live`. */
  | {
      readonly type: 'liveFrame';
      readonly requestId: number;
      readonly image: FrameImage;
      /** Capture time, ms (performance.now() or epoch; only differences are used). */
      readonly timestamp: number;
    }
  /** Stop live tracking and free its buffers. Reply: `configured`. */
  | { readonly type: 'stopLive'; readonly requestId: number };

export type VisionEvent =
  | { readonly type: 'ready'; readonly caps: CvCapabilities; readonly initMs: number }
  | { readonly type: 'error'; readonly message: string; readonly requestId?: number }
  | { readonly type: 'configured'; readonly requestId: number }
  | { readonly type: 'calibration'; readonly requestId: number; readonly result: CalibrationResult }
  | { readonly type: 'calibrationSet'; readonly requestId: number; readonly active: boolean }
  | {
      readonly type: 'rectifiedPreview';
      readonly requestId: number;
      /** RGBA, `width` × `height`; u → +x (foot), v → −y (left rail at the top). */
      readonly image: ImageData;
      readonly pxPerMm: number;
      /** Table mm of pixel (0, 0). */
      readonly x0: number;
      readonly y0: number;
    }
  | { readonly type: 'verification'; readonly requestId: number; readonly result: VerificationResult }
  | { readonly type: 'live'; readonly requestId: number; readonly result: LiveFrameResult };

export type {
  BallDetection,
  LiveEventKind,
  LiveFrameResult,
  LiveOptions,
  LiveSnapshot,
  MotionState,
  ShotTracking,
  SnapshotResult,
  CalibIssue,
  CalibrationConfig,
  CalibrationOverlay,
  CalibrationResult,
  CalibrationSolve,
  CvCapabilities,
  HealthItem,
  HealthItemId,
  HealthStatus,
  Intrinsics,
  MarkerDetection,
  MarkerFit,
  Pixel,
  Pose,
  StoredCalibration,
  Vec3,
  VerificationResult,
  VerifyStatus,
};
