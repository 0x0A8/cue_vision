import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '../engine/index.ts';
import { CueVisionDb, getDb, setDbForTests } from './db.ts';
import { createPlayer, getPlayer, updatePlayer } from './repos/players.ts';
import { MIN_AUTO_SAMPLES, refreshAutoSigmas } from './repos/sigma.ts';
import type { ShotRecord } from './types.ts';

let n = 0;
beforeEach(() => {
  n += 1;
  setDbForTests(new CueVisionDb(`sigma-${n}`));
});

/** Gaussian object-ball errors that correspond to a cue aim σ of `sigmaDeg` (straight shots). */
function shots(playerId: string, count: number, sigmaDeg: number, seed = 7): ShotRecord[] {
  const rnd = mulberry32(seed);
  const cueDistance = 1000;
  const R = 28.575;
  const scale = cueDistance / (2 * R);
  return Array.from({ length: count }, (_, i) => {
    const u = Math.max(1e-9, rnd());
    const g = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
    return {
      id: `${playerId}-${String(i)}`,
      gameId: 'g',
      sessionId: 's',
      index: i,
      shooterId: playerId,
      opponentIds: [],
      timestamp: 1000 + i,
      aim: {
        firstObjectBallId: 1,
        directionRad: 0,
        inferredPocketId: 'footLeft',
        aimErrorDeg: g * sigmaDeg * scale,
        cutAngleRad: 0,
        cueDistance,
        firstContactBallId: 1,
      },
    } as unknown as ShotRecord;
  });
}

describe('refreshAutoSigmas', () => {
  it('does nothing when no player is on automatic', async () => {
    await createPlayer('Manual', { id: 'm' });
    await getDb().shots.bulkPut(shots('m', 40, 2));
    expect(await refreshAutoSigmas()).toBe(0);
    expect((await getPlayer('m'))?.sigmaAimDeg).toBe(1);
  });

  it('moves an automatic player towards their measured precision', async () => {
    await createPlayer('Auto', { id: 'a' });
    await updatePlayer('a', { sigmaSource: 'auto' });
    await getDb().shots.bulkPut(shots('a', 80, 2));
    expect(await refreshAutoSigmas()).toBe(1);
    const sigma = (await getPlayer('a'))?.sigmaAimDeg ?? 0;
    expect(sigma).toBeGreaterThan(1.5);
    expect(sigma).toBeLessThan(2.4);
    // Idempotent: a second pass on the same shots changes nothing.
    expect(await refreshAutoSigmas()).toBe(0);
  });

  it('waits for enough tracked shots', async () => {
    await createPlayer('New', { id: 'b' });
    await updatePlayer('b', { sigmaSource: 'auto' });
    await getDb().shots.bulkPut(shots('b', MIN_AUTO_SAMPLES - 1, 2));
    expect(await refreshAutoSigmas()).toBe(0);
  });
});
