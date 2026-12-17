import { describe, expect, it } from 'vitest';
import type { CalibrationResult, HealthItem } from '../../vision/protocol.ts';
import {
  acceptBlocker,
  deviceForLens,
  healthLevel,
  hfovFor,
  isStoredCalibration,
  MIN_ACCEPT_FRAMES,
} from './calibration.ts';

const pass = (id: HealthItem['id']): HealthItem => ({ id, status: 'pass', value: 1, detail: id });

function result(over: Partial<CalibrationResult>): CalibrationResult {
  return {
    framesInWindow: MIN_ACCEPT_FRAMES,
    detections: [],
    solve: null,
    health: [pass('markers'), pass('rms')],
    overlay: null,
    calibration: { version: 1 } as unknown as CalibrationResult['calibration'],
    timings: { detectMs: 1, solveMs: 1 },
    ...over,
  };
}

describe('calibration helpers', () => {
  it('uses the lens default unless overridden', () => {
    expect(hfovFor('wide', null)).toBe(66);
    expect(hfovFor('ultraWide', null)).toBe(105);
    expect(hfovFor('ultraWide', 99)).toBe(99);
  });

  it('maps health status to check levels', () => {
    expect(healthLevel('pass')).toBe('ok');
    expect(healthLevel('warn')).toBe('warn');
    expect(healthLevel('fail')).toBe('fail');
    expect(healthLevel('unknown')).toBe('pending');
  });

  it('blocks accept until solved, healthy and steady', () => {
    expect(acceptBlocker(null)).toMatch(/first frame/);
    expect(acceptBlocker(result({ calibration: null }))).toMatch(/4 markers/);
    expect(
      acceptBlocker(
        result({ health: [{ id: 'tilt', status: 'fail', value: 80, detail: 'Too steep' }] }),
      ),
    ).toBe('Too steep');
    expect(acceptBlocker(result({ framesInWindow: 2 }))).toMatch(/Hold still/);
    expect(acceptBlocker(result({}))).toBeNull();
  });

  it('recognises stored calibrations', () => {
    expect(isStoredCalibration(null)).toBe(false);
    expect(isStoredCalibration({ version: 2 })).toBe(false);
    expect(
      isStoredCalibration({ version: 1, tableSpec: {}, intrinsics: {}, pose: {}, rms: 0.5 }),
    ).toBe(true);
  });

  it('picks the camera for a lens', () => {
    const devs = [
      { deviceId: 'a', lens: 'wide' as const },
      { deviceId: 'b', lens: 'ultraWide' as const },
    ];
    expect(deviceForLens(devs, 'ultraWide')).toBe('b');
    expect(deviceForLens(devs, 'tele')).toBeNull();
  });
});
