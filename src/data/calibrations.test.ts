import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { CueVisionDb, setDbForTests } from './db.ts';
import { deleteCalibrations, latestCalibration, saveCalibration } from './repos/calibrations.ts';

let n = 0;
beforeEach(() => {
  n += 1;
  setDbForTests(new CueVisionDb(`calibrations-${n}`));
});

describe('calibrations repo', () => {
  it('returns nothing before the first save', async () => {
    expect(await latestCalibration()).toBeUndefined();
  });

  it('returns the most recent calibration', async () => {
    await saveCalibration({ version: 1, rms: 0.9 }, { deviceLabel: 'cam A', id: 'a', now: 100 });
    await saveCalibration({ version: 1, rms: 0.4 }, { deviceLabel: 'cam B', id: 'b', now: 200 });
    const last = await latestCalibration();
    expect(last?.id).toBe('b');
    expect(last?.deviceLabel).toBe('cam B');
    expect(last?.data).toEqual({ version: 1, rms: 0.4 });
  });

  it('generates an id and timestamp when not given', async () => {
    const rec = await saveCalibration({ version: 1 }, { deviceLabel: 'cam' });
    expect(rec.id).toMatch(/[0-9a-f-]{36}/);
    expect(rec.createdAt).toBeGreaterThan(0);
  });

  it('clears all calibrations', async () => {
    await saveCalibration({ version: 1 }, { deviceLabel: 'cam', id: 'a', now: 1 });
    await deleteCalibrations();
    expect(await latestCalibration()).toBeUndefined();
  });
});
