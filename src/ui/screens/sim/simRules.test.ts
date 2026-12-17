import { describe, expect, it } from 'vitest';
import type { BallId, TableState } from '../../../engine/index.ts';
import { legalTargets, modeAfterPots, nextLegalFn } from './simRules.ts';

const st = (ids: BallId[]): TableState => ({
  balls: ids.map((id, i) => ({ id, x: i * 100, y: 0, confidence: 1 })),
});

describe('simRules', () => {
  const full = st([0, 1, 2, 3, 8, 9, 10]);
  it('open table: everything but the 8', () => {
    expect(legalTargets('open', full)).toEqual([1, 2, 3, 9, 10]);
    expect(nextLegalFn('open', full)(9)).toEqual({ legal: [10], winsGame: false });
    expect(nextLegalFn('open', full)(8)).toEqual({ legal: [], winsGame: false });
  });
  it('groups fall through to the 8', () => {
    expect(legalTargets('solids', full)).toEqual([1, 2, 3]);
    expect(legalTargets('stripes', st([0, 8, 1]))).toEqual([8]);
    expect(nextLegalFn('stripes', st([0, 8, 10]))(10)).toEqual({ legal: [8], winsGame: false });
    expect(nextLegalFn('stripes', st([0, 8, 1]))(8)).toEqual({ legal: [], winsGame: true });
    expect(nextLegalFn('solids', full)(8).winsGame).toBe(false);
  });
  it('nine-ball: lowest ball, 9 wins', () => {
    expect(legalTargets('nine', st([0, 3, 5, 9]))).toEqual([3]);
    expect(legalTargets('nine', st([0]))).toEqual([]);
    expect(nextLegalFn('nine', st([0, 3, 5, 9]))(3)).toEqual({ legal: [5], winsGame: false });
    expect(nextLegalFn('nine', st([0, 3, 9]))(9)).toEqual({ legal: [], winsGame: true });
  });
  it('any: clear the table', () => {
    expect(nextLegalFn('any', st([0, 4]))(4)).toEqual({ legal: [], winsGame: true });
    expect(legalTargets('any', st([0, 4, 8]))).toEqual([4, 8]);
  });
  it('open table takes the first potted group', () => {
    expect(modeAfterPots('open', [8, 12, 3])).toBe('stripes');
    expect(modeAfterPots('open', [0])).toBe('open');
    expect(modeAfterPots('nine', [1])).toBe('nine');
    expect(modeAfterPots('open', [2])).toBe('solids');
  });
});
