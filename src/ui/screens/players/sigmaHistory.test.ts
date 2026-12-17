import { describe, expect, it } from 'vitest';
import type { ShotFacts } from '../../../engine/index.ts';
import { sigmaHistory } from './sigmaHistory.ts';

const shot = (shooterId: string, timestamp: number, sigmaAtShotDeg: number): ShotFacts =>
  ({ shooterId, timestamp, sigmaAtShotDeg }) as unknown as ShotFacts;

describe('sigmaHistory', () => {
  it('keeps changes only, in time order, for one player', () => {
    const shots = [
      shot('a', 3, 1.2),
      shot('a', 1, 1),
      shot('b', 2, 3),
      shot('a', 2, 1),
      shot('a', 4, 1.2),
      shot('a', 5, 0.9),
    ];
    expect(sigmaHistory(shots, 'a')).toEqual([1, 1.2, 0.9]);
    expect(sigmaHistory(shots, 'c')).toEqual([]);
  });
});
