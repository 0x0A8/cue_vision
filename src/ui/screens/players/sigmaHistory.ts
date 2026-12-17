import type { PlayerId, ShotFacts } from '../../../engine/index.ts';

/** σ at each of the player's shots, in time order, keeping only the points where it changed. */
export function sigmaHistory(shots: readonly ShotFacts[], playerId: PlayerId): number[] {
  const out: number[] = [];
  const mine = shots
    .filter((s) => s.shooterId === playerId)
    .sort((a, b) => a.timestamp - b.timestamp);
  for (const s of mine) {
    if (out.at(-1) !== s.sigmaAtShotDeg) out.push(s.sigmaAtShotDeg);
  }
  return out;
}
