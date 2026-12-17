import type { CameraLens } from '../../data/types.ts';
import type { CheckLevel } from './deviceChecks.ts';
import type {
  CalibrationResult,
  HealthItemId,
  HealthStatus,
  StoredCalibration,
} from '../../vision/protocol.ts';

/** Typical horizontal field of view per phone lens, degrees (SPEC: 1× ≈ 66°, 0.5× ≈ 105°). */
export const LENS_HFOV_DEG: Readonly<Record<CameraLens, number>> = {
  wide: 66,
  ultraWide: 105,
  tele: 30,
  unknown: 66,
};

export function hfovFor(lens: CameraLens, overrideDeg: number | null): number {
  return overrideDeg ?? LENS_HFOV_DEG[lens];
}

export const HEALTH_LABELS: Readonly<Record<HealthItemId, string>> = {
  markers: 'Markers',
  rms: 'Fit',
  surfaceInFrame: 'Table in view',
  coverage: 'Table size',
  tilt: 'Angle',
  lighting: 'Lighting',
  stability: 'Steady',
};

export function healthLevel(status: HealthStatus): CheckLevel {
  switch (status) {
    case 'pass':
      return 'ok';
    case 'warn':
      return 'warn';
    case 'fail':
      return 'fail';
    case 'unknown':
      return 'pending';
  }
}

/** Frames the median window should hold before a calibration may be accepted. */
export const MIN_ACCEPT_FRAMES = 5;

/** Why the calibration can't be accepted yet, or null when it can. */
export function acceptBlocker(result: CalibrationResult | null): string | null {
  if (result === null) return 'Waiting for the first frame';
  if (result.calibration === null) return 'Point the camera at the table until all 4 markers show';
  const fail = result.health.find((h) => h.status === 'fail');
  if (fail !== undefined) return fail.detail;
  if (result.framesInWindow < MIN_ACCEPT_FRAMES) return 'Hold still a moment';
  return null;
}

/** Light shape check for a calibration loaded from storage. */
export function isStoredCalibration(data: unknown): data is StoredCalibration {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return (
    d['version'] === 1 &&
    typeof d['tableSpec'] === 'object' &&
    typeof d['intrinsics'] === 'object' &&
    typeof d['pose'] === 'object' &&
    typeof d['rms'] === 'number'
  );
}

/** Camera to use for a lens choice: the device whose label matches, if the browser exposes one. */
export function deviceForLens(
  devices: readonly { readonly deviceId: string; readonly lens: CameraLens }[],
  lens: CameraLens,
): string | null {
  return devices.find((d) => d.lens === lens)?.deviceId ?? null;
}
