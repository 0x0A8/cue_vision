import { describe, expect, it } from 'vitest';
import { clusterPairs, hasCluster, isOpenTable } from './clusters.ts';
import { OPEN, SOLIDS, STRIPES, ball, table } from './fixtures/builders.ts';

const D = 57.15;

describe('clusters', () => {
  it('recognises an open table', () => {
    expect(isOpenTable(OPEN)).toBe(true);
    expect(isOpenTable([1, 9])).toBe(true);
    expect(isOpenTable(SOLIDS)).toBe(false);
    expect(isOpenTable(STRIPES)).toBe(false);
    expect(isOpenTable([8])).toBe(false);
  });

  const state = table(
    ball(0, 0, 0),
    ball(1, 60, 0), // cue-ball neighbour: never a cluster
    ball(2, 500, 0),
    ball(3, 560, 0), // 2-3: two solids 60 mm apart
    ball(8, -500, 0),
    ball(12, -500, 85), // 8-12: 85 mm < 1.5D = 85.725
    ball(13, 0, 400),
    ball(14, 86, 400), // 13-14: 86 mm, not a cluster
  );

  it('needs a legal ball or the 8 in the pair', () => {
    expect(clusterPairs(state, SOLIDS, D)).toEqual([
      [2, 3],
      [8, 12],
    ]);
    expect(clusterPairs(state, STRIPES, D)).toEqual([[8, 12]]);
    expect(clusterPairs(state, [8], D)).toEqual([[8, 12]]);
  });

  it('counts any object-ball pair on an open table', () => {
    expect(clusterPairs(state, OPEN, D)).toEqual([
      [2, 3],
      [8, 12],
    ]);
    expect(hasCluster(table(ball(5, 0, 0), ball(9, 0, 70)), OPEN, D)).toBe(true);
    expect(hasCluster(table(ball(5, 0, 0), ball(9, 0, 70)), [6], D)).toBe(false);
  });
});
