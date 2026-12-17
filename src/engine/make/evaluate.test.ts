import { describe, expect, it } from 'vitest';
import { rotate } from '../geometry/vec2.ts';
import { computePockets, type Pocket } from '../table/pockets.ts';
import { createTableSpec } from '../table/spec.ts';
import type { BallId, BallObs, TableState } from '../types.ts';
import { bestShotProbability, evaluateShot, type MakeParams } from './evaluate.ts';
import type { MakeModel } from './probability.ts';

const table = createTableSpec('9ft');
const R = table.ballRadius;
const hy = table.width / 2;
const pockets = computePockets(table);
const deg = (d: number): number => (d * Math.PI) / 180;
const params: MakeParams = { sigmaAimRad: deg(1) };

function pk(id: Pocket['id']): Pocket {
  const p = pockets.find((q) => q.id === id);
  if (p === undefined) throw new Error(id);
  return p;
}
const ball = (id: BallId, x: number, y: number): BallObs => ({ id, x, y, confidence: 1 });
const sideLeft = pk('sideLeft');

/** Object ball on x = 0 heading straight into the left side pocket; cue cut φ, D_c from the ghost. */
function sideShot(phi: number, cueDist: number, objY = 200, extra: BallObs[] = []): TableState {
  const ghost = { x: 0, y: objY - 2 * R };
  const d = rotate({ x: 0, y: 1 }, phi);
  return {
    balls: [ball(0, ghost.x - d.x * cueDist, ghost.y - d.y * cueDist), ball(1, 0, objY), ...extra],
  };
}

describe('evaluateShot', () => {
  it('scores an open shot with full geometry', () => {
    const ev = evaluateShot(table, sideShot(deg(20), 400), 1, sideLeft, params);
    expect(ev.failure).toBeNull();
    expect(ev.objectId).toBe(1);
    expect(ev.pocketId).toBe('sideLeft');
    expect(ev.geometry?.cutAngle).toBeCloseTo(deg(20));
    expect(ev.approachAngle).toBeCloseTo(0);
    expect(ev.pMake).toBeGreaterThan(0);
    expect(ev.pMake).toBeLessThan(1);
    expect(ev.make?.pMake).toBe(ev.pMake);
    expect(ev.blockedBy).toBeUndefined();
  });

  it('straight-in is the maximum and P falls strictly with φ, D_c and D_o', () => {
    let prev = Infinity;
    for (let d = 0; d <= 78; d += 3) {
      const p = evaluateShot(table, sideShot(deg(d), 400), 1, sideLeft, params).pMake;
      expect(p).toBeLessThan(prev);
      prev = p;
    }
    prev = Infinity;
    for (let dc = 80; dc <= 700; dc += 20) {
      const p = evaluateShot(table, sideShot(deg(15), dc), 1, sideLeft, params).pMake;
      expect(p).toBeLessThan(prev);
      prev = p;
    }
    prev = Infinity;
    for (let y = 450; y >= -250; y -= 25) {
      const p = evaluateShot(table, sideShot(deg(20), 300, y), 1, sideLeft, params).pMake;
      expect(p).toBeLessThan(prev);
      prev = p;
    }
  });

  it('gives 0 with the blocking ball for blocked cue and object paths', () => {
    const cueBlocked = evaluateShot(
      table,
      sideShot(0, 500, 200, [ball(5, 10, -100), ball(6, 0, -200)]),
      1,
      sideLeft,
      params,
    );
    expect(cueBlocked).toMatchObject({ pMake: 0, failure: 'blocked-cue', blockedBy: 6 });
    const objBlocked = evaluateShot(
      table,
      sideShot(0, 500, 200, [ball(7, -20, 400)]),
      1,
      sideLeft,
      params,
    );
    expect(objBlocked).toMatchObject({ pMake: 0, failure: 'blocked-object', blockedBy: 7 });
    // A ball just off both lines does not block.
    const clear = evaluateShot(
      table,
      sideShot(0, 500, 200, [ball(7, 2 * R + 1, 400)]),
      1,
      sideLeft,
      params,
    );
    expect(clear.failure).toBeNull();
  });

  it('rejects thin cuts and bad approach angles', () => {
    expect(evaluateShot(table, sideShot(deg(82), 300), 1, sideLeft, params)).toMatchObject({
      pMake: 0,
      failure: 'cut-too-thin',
    });
    const state: TableState = { balls: [ball(0, -900, hy - 150), ball(2, -600, hy - 100)] };
    const ev = evaluateShot(table, state, 2, sideLeft, params);
    expect(ev).toMatchObject({ pMake: 0, failure: 'bad-approach' });
    expect(ev.approachAngle).toBeGreaterThan(deg(55));
  });

  it('rejects a ghost position off the table', () => {
    // Object frozen to the left rail, sent along it to the foot left corner: the ghost sits
    // a fraction of a millimetre past the cushion line.
    const state: TableState = { balls: [ball(0, -500, hy - R - 100), ball(3, 0, hy - R)] };
    expect(evaluateShot(table, state, 3, pk('footLeft'), params).failure).toBe('ghost-off-table');
  });

  it('handles missing cue ball, degenerate layouts and bad object ids', () => {
    const noCue: TableState = { balls: [ball(1, 0, 0)] };
    expect(evaluateShot(table, noCue, 1, sideLeft, params)).toMatchObject({
      failure: 'no-cue-ball',
      geometry: null,
      pMake: 0,
    });
    const onGhost: TableState = { balls: [ball(0, 0, 200 - 2 * R), ball(1, 0, 200)] };
    expect(evaluateShot(table, onGhost, 1, sideLeft, params).failure).toBe('degenerate');
    expect(() => evaluateShot(table, noCue, 4, sideLeft, params)).toThrow(/not on the table/);
    expect(() => evaluateShot(table, sideShot(0, 300), 0, sideLeft, params)).toThrow();
  });

  it('delegates P to a supplied make model', () => {
    const model: MakeModel = {
      evaluate: () => ({
        pMake: 0.42,
        approachAngle: 0,
        halfWindow: 1,
        thetaTol: 1,
        sigmaObject: 1,
        failure: null,
      }),
    };
    expect(evaluateShot(table, sideShot(0, 300), 1, sideLeft, { ...params, model }).pMake).toBe(
      0.42,
    );
  });
});

describe('bestShotProbability', () => {
  it('takes the max over legal balls and pockets, skipping absent balls and the cue', () => {
    const state = sideShot(0, 300);
    const res = bestShotProbability(table, state, [0, 1, 9], 1);
    expect(res.best?.objectId).toBe(1);
    expect(res.best?.pocketId).toBe('sideLeft');
    expect(res.p).toBe(res.best?.pMake);
    const direct = evaluateShot(table, state, 1, sideLeft, params).pMake;
    expect(res.p).toBeCloseTo(direct, 12);
  });

  it('returns 0 and null when nothing is makeable or nothing is legal', () => {
    expect(bestShotProbability(table, sideShot(0, 300), [], 1)).toEqual({ p: 0, best: null });
    const noCue: TableState = { balls: [ball(1, 0, 0)] };
    expect(bestShotProbability(table, noCue, [1], 1)).toEqual({ p: 0, best: null });
  });

  it('passes make options through', () => {
    const state = sideShot(0, 300);
    const a = bestShotProbability(table, state, [1], 0, { sigmaFloorRad: 0 });
    expect(a.p).toBe(1);
  });
});
