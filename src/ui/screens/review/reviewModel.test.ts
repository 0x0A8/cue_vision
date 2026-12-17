import { describe, expect, it } from 'vitest';
import { createTableSpec } from '../../../engine/index.ts';
import {
  confirmRack,
  createSession,
  defineSessionSetup,
  recordObservation,
} from '../../../game/index.ts';
import { play } from '../../../game/__fixtures__/tables.ts';
import { reviewSteps, shooterOf, stepMetrics } from './reviewModel.ts';

describe('review model', () => {
  it('lists steps with derived shots and computes metrics', () => {
    let s = createSession(
      defineSessionSetup({
        id: 'x',
        players: [
          { id: 'a', sigmaAimDeg: 1 },
          { id: 'b', sigmaAimDeg: 1 },
        ],
        firstBreakerId: 'a',
        createdAt: 1,
      }),
    );
    s = confirmRack(s, { rackId: 'r0', startedAt: 1 });
    for (const o of play([{ pot: [1] }, { pot: [2] }, { pot: [] }])) s = recordObservation(s, o);
    const steps = reviewSteps(s);
    expect(steps).toHaveLength(3);
    const [s0, s1, s2] = steps;
    if (s0 === undefined || s1 === undefined || s2 === undefined) throw new Error('steps');
    expect(shooterOf(s0)).toBe('a');
    const table = createTableSpec('9ft');
    expect(stepMetrics(table, s0).recommended).toBeNull(); // break
    const m = stepMetrics(table, s1);
    expect(m.bestBefore).not.toBeNull();
    expect(m.followedRec === null || typeof m.followedRec === 'boolean').toBe(true);
    const miss = stepMetrics(table, s2);
    expect(miss.shape).toBeNull();
    expect(shooterOf({ ...s0, shot: undefined })).toBeNull();
    expect(stepMetrics(table, { ...s0, shot: undefined }).bestBefore).toBeNull();
  });
});
