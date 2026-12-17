import { getDb } from '../db.ts';
import type { CalibrationRecord } from '../types.ts';

/** Store a calibration. `data` is the vision layer's StoredCalibration (opaque to the data layer). */
export async function saveCalibration(
  data: unknown,
  opts: { deviceLabel: string; id?: string; now?: number },
): Promise<CalibrationRecord> {
  const rec: CalibrationRecord = {
    id: opts.id ?? crypto.randomUUID(),
    createdAt: opts.now ?? Date.now(),
    deviceLabel: opts.deviceLabel,
    data,
  };
  await getDb().calibrations.put(rec);
  return rec;
}

/** Most recent calibration, if any. */
export async function latestCalibration(): Promise<CalibrationRecord | undefined> {
  return getDb().calibrations.orderBy('createdAt').last();
}

export async function deleteCalibrations(): Promise<void> {
  await getDb().calibrations.clear();
}
