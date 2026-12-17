/**
 * Calibration data types. Plain structured-clone-safe objects: they cross the worker boundary
 * and are persisted by the app (SPEC §6.2.7).
 */
import type { MarkerId, MarkerLayout } from '../../engine/table/markers.ts';
import type { TableSpec } from '../../engine/table/spec.ts';
import type { Intrinsics, Pixel, Pose, Vec3 } from '../rectify/cameraModel.ts';

export type { Intrinsics, Pixel, Pose, Vec3 };

/** RGBA 8-bit image; ImageData satisfies it. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** One detected ArUco marker: corners in OpenCV order (TL, TR, BR, BL of the printed marker). */
export interface MarkerDetection {
  readonly id: number;
  readonly corners: readonly [Pixel, Pixel, Pixel, Pixel];
}

/** Per-marker fit after calibration. */
export interface MarkerFit {
  readonly id: number;
  /** Layout slot the marker was matched to (normally slot === id). */
  readonly slot: MarkerId;
  /** Quarter turns from the printed orientation (0-3). */
  readonly k: number;
  /** Corner reprojection RMS for this marker, px. */
  readonly rms: number;
}

export type CalibIssue =
  | {
      readonly kind: 'swapped';
      /** Detected marker id → slot it actually sits on, for the markers that are not in place. */
      readonly moves: readonly { readonly id: number; readonly slot: MarkerId }[];
      readonly message: string;
    }
  | {
      readonly kind: 'misplaced';
      readonly id: number;
      /** Offset along the rail in diamonds (L/8); positive = towards the corner pocket. */
      readonly diamondsAlongRail: number;
      /** Offset in mm from where the layout expects the marker (table frame). */
      readonly offsetMm: { readonly x: number; readonly y: number };
      readonly message: string;
    }
  | { readonly kind: 'missing'; readonly ids: readonly number[]; readonly message: string }
  | { readonly kind: 'cameraBelowTable'; readonly message: string }
  | { readonly kind: 'highResidual'; readonly rms: number; readonly message: string };

/** Result of solving the camera from marker detections. */
export type CalibrationSolve =
  | {
      readonly ok: true;
      readonly intrinsics: Intrinsics;
      readonly pose: Pose;
      /** Overall corner reprojection RMS, px. */
      readonly rms: number;
      readonly markers: readonly MarkerFit[];
      readonly cameraCentre: Vec3;
      /** Optical axis angle from straight down, degrees. */
      readonly tiltDeg: number;
      /** Non-fatal problems (swapped markers that were corrected, one misplaced marker ignored). */
      readonly issues: readonly CalibIssue[];
    }
  | { readonly ok: false; readonly issues: readonly CalibIssue[] };

/** Persisted calibration (SPEC §6.2.7). */
export interface StoredCalibration {
  readonly version: 1;
  readonly tableSpec: TableSpec;
  readonly markerLayout: MarkerLayout;
  readonly intrinsics: Intrinsics;
  readonly pose: Pose;
  readonly rms: number;
  /** Marker detections the pose was solved from (median over frames), for re-verification. */
  readonly referenceMarkers: readonly MarkerDetection[];
  readonly markers: readonly MarkerFit[];
  readonly createdAt: number;
  readonly deviceLabel: string;
}

export type HealthStatus = 'pass' | 'warn' | 'fail' | 'unknown';

export type HealthItemId =
  | 'markers'
  | 'rms'
  | 'surfaceInFrame'
  | 'coverage'
  | 'tilt'
  | 'lighting'
  | 'stability';

/** One line of the Calibrate screen's health checklist (SPEC §6.2.6). */
export interface HealthItem {
  readonly id: HealthItemId;
  readonly status: HealthStatus;
  /** Measured value (units depend on the item; see `detail`). */
  readonly value: number | null;
  /** Short human-readable explanation, ready for the UI. */
  readonly detail: string;
}
