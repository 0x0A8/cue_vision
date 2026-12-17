import { describe, expect, it } from 'vitest';
import { table } from '../__fixtures__/tables.ts';
import { normalizeFouls, resolveCorrections, upsertCorrection } from './corrections.ts';
import { inferShot } from './infer.ts';

const none = resolveCorrections([]);

describe('resolveCorrections / upsertCorrection', () => {
  it('defaults to no corrections', () => {
    expect(none).toEqual({
      notAShot: false,
      shooterId: null,
      fouls: null,
      markedPocketed: new Map(),
      eightOffTable: false,
    });
  });

  it('keeps the latest correction per key', () => {
    let list = upsertCorrection([], { type: 'setShooter', playerId: 'A' });
    list = upsertCorrection(list, { type: 'markPocketed', ballId: 3, pocketed: true });
    list = upsertCorrection(list, { type: 'markPocketed', ballId: 4, pocketed: false });
    list = upsertCorrection(list, { type: 'markPocketed', ballId: 3, pocketed: false });
    list = upsertCorrection(list, { type: 'setShooter', playerId: 'B' });
    list = upsertCorrection(list, { type: 'foul', fouls: ['other', 'noRail', 'other'] });
    list = upsertCorrection(list, { type: 'notAShot', value: true });
    list = upsertCorrection(list, { type: 'eightOffTable', value: true });
    expect(list).toHaveLength(6);
    const r = resolveCorrections(list);
    expect(r.shooterId).toBe('B');
    expect(r.fouls).toEqual(['noRail', 'other']);
    expect(r.notAShot).toBe(true);
    expect(r.eightOffTable).toBe(true);
    expect([...r.markedPocketed]).toEqual([
      [4, false],
      [3, false],
    ]);
  });

  it('normalizes foul order', () => {
    expect(normalizeFouls(['other', 'wrongBallFirst'])).toEqual(['wrongBallFirst', 'other']);
  });
});

describe('inferShot', () => {
  it('pocketed = before minus after, scratch = cue missing after', () => {
    const r = inferShot(table([0, 1, 2, 9]), table([2, 9]), none);
    expect(r.pocketed).toEqual([1]);
    expect(r.scratch).toBe(true);
    expect(r.onTableBefore).toEqual([0, 1, 2, 9]);
    expect(r.onTableAfter).toEqual([2, 9]);
  });

  it('applies markPocketed both ways and ignores balls already removed', () => {
    const c = resolveCorrections([
      { type: 'markPocketed', ballId: 2, pocketed: true },
      { type: 'markPocketed', ballId: 1, pocketed: false },
      { type: 'markPocketed', ballId: 5, pocketed: true },
    ]);
    const r = inferShot(table([0, 1, 2, 5, 9]), table([0, 2, 5, 9]), c, new Set([5]));
    expect(r.pocketed).toEqual([2]);
    expect(r.onTableAfter).toEqual([0, 1, 9]);
    expect(r.onTableBefore).toEqual([0, 1, 2, 9]);
  });

  it('a phantom of a removed ball is never pocketed twice', () => {
    const r = inferShot(table([0, 3, 9]), table([0, 9]), none, new Set([3]));
    expect(r.pocketed).toEqual([]);
  });

  it('cue corrections override scratch both ways', () => {
    const notScratch = resolveCorrections([{ type: 'markPocketed', ballId: 0, pocketed: false }]);
    expect(inferShot(table([0, 1]), table([1]), notScratch)).toMatchObject({
      scratch: false,
      onTableAfter: [0, 1],
    });
    const scratch = resolveCorrections([{ type: 'markPocketed', ballId: 0, pocketed: true }]);
    expect(inferShot(table([0, 1]), table([0, 1]), scratch).scratch).toBe(true);
  });

  it('eightOffTable forces the 8 into pocketed', () => {
    const c = resolveCorrections([{ type: 'eightOffTable', value: true }]);
    expect(inferShot(table([0, 8]), table([0, 8]), c).pocketed).toEqual([8]);
    expect(inferShot(table([0]), table([0]), c, new Set([8])).pocketed).toEqual([]);
  });
});
