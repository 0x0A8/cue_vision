import { aimSamplesFromShots, estimateSigma } from '../../engine/index.ts';
import { getDb } from '../db.ts';
import { DEFAULT_SIGMA_DEG } from './players.ts';

/** Tracked shots needed before an automatic σ replaces the default. */
export const MIN_AUTO_SAMPLES = 5;
const SIGMA_MIN = 0.1;
const SIGMA_MAX = 5;

/**
 * Re-estimate σ for players whose σ is on automatic (SPEC Phase 6: inverse-gamma prior centred
 * on the default σ, rolling window of tracked shots). Players set to manual keep their value.
 * Returns the number of players updated.
 */
export async function refreshAutoSigmas(): Promise<number> {
  const db = getDb();
  const players = (await db.players.toArray()).filter(
    (p) => p.sigmaSource === 'auto' && p.mergedInto === null,
  );
  if (players.length === 0) return 0;
  const shots = await db.shots.orderBy('timestamp').toArray();
  let updated = 0;
  for (const p of players) {
    const samples = aimSamplesFromShots(shots, p.id);
    if (samples.length < MIN_AUTO_SAMPLES) continue;
    const est = estimateSigma(samples, DEFAULT_SIGMA_DEG);
    if (est.n < MIN_AUTO_SAMPLES) continue;
    const sigma = Math.min(SIGMA_MAX, Math.max(SIGMA_MIN, est.sigmaDeg));
    if (Math.abs(sigma - p.sigmaAimDeg) < 0.005) continue;
    await db.players.put({ ...p, sigmaAimDeg: Math.round(sigma * 1000) / 1000 });
    updated += 1;
  }
  return updated;
}
