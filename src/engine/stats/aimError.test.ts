import { describe, expect, it } from 'vitest';
import { NOTE_ALL_EXCLUDED, NOTE_NEEDS_TRACKING, computeAimError } from './aimError.ts';
import { game, rack } from './fixtures/builders.ts';

const g = game({
  id: 'ae',
  sessionId: 's',
  format: 'singles',
  playerIds: ['a', 'b'],
  breakerId: 'a',
  winnerIds: ['a'],
  startedAt: 0,
});

describe('aim error', () => {
  const shots = rack(g, [
    { by: 'a', aimErrorDeg: 1 },
    { by: 'a', aimErrorDeg: 1 },
    { by: 'a', aimErrorDeg: -1 },
    { by: 'a', aimErrorDeg: 2 },
    { by: 'a', aimErrorDeg: 7 },
    { by: 'a', aimErrorDeg: -6 },
    { by: 'a' },
  ]);

  it('mean = bias, SD = precision, excluding |error| > 6° and breaks', () => {
    const r = computeAimError(shots, { playerId: 'a' });
    expect(r.value).toBe(-1);
    expect(r.n).toBe(4);
    expect(r.secondary['measured']).toBe(5);
    expect(r.secondary['excluded']).toBe(1);
    expect(r.secondary['sd']).toBeCloseTo(Math.sqrt(38 / 3), 10);
    expect(r.note).toBeUndefined();
    expect(r.ci).toBeUndefined();
  });

  it('omits SD with a single measurement', () => {
    const r = computeAimError(shots.slice(0, 2), { playerId: 'a' });
    expect(r.value).toBe(1);
    expect(r.secondary).toEqual({ measured: 1, excluded: 0 });
  });

  it('needs motion tracking without measurements', () => {
    const r = computeAimError(shots.slice(6), { playerId: 'a' });
    expect(r.value).toBeNull();
    expect(r.note).toBe(NOTE_NEEDS_TRACKING);
    expect(r.secondary).toEqual({ measured: 0, excluded: 0 });
  });

  it('explains when every measurement is excluded', () => {
    const r = computeAimError(shots.slice(4, 5), { playerId: 'a' });
    expect(r.value).toBeNull();
    expect(r.note).toBe(NOTE_ALL_EXCLUDED);
    expect(r.secondary).toEqual({ measured: 1, excluded: 1 });
  });
});
