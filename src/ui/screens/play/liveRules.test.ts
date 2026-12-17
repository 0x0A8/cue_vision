import { describe, expect, it } from 'vitest';
import type { BallId, TableState } from '../../../engine/index.ts';
import type { LiveSnapshot } from '../../../vision/protocol.ts';
import { liveAction, looksLikeNewRack, lowConfidenceIds } from './liveRules.ts';

const t = (ids: readonly BallId[]): TableState => ({
  balls: ids.map((id) => ({ id, x: id * 60, y: 0, confidence: 1 })),
});

function snap(over: Partial<LiveSnapshot> & { ids?: readonly (BallId | null)[] }): LiveSnapshot {
  const ids = over.ids ?? [0, 1, 2];
  const balls = ids.map((id, i) => ({ x: i * 60, y: 0, r: 28, id, confidence: 0.95, px: null }));
  return {
    balls,
    table: t(ids.filter((x): x is BallId => x !== null)),
    occluded: false,
    rerack: false,
    ms: 10,
    kind: 'shot',
    freeMotionFrames: 5,
    tracking: null,
    ...over,
  };
}

describe('liveAction', () => {
  const rest = t([0, 1, 2, 3]);

  it('records a shot with what was potted', () => {
    const a = liveAction(snap({ ids: [0, 1, 2] }), { rackFinished: false, rest });
    expect(a).toMatchObject({ type: 'observe', note: 'Shot detected · Potted 3' });
  });

  it('reports a scratch and passes tracking through', () => {
    const aim = {
      firstObjectBallId: 3 as BallId,
      directionRad: 0,
      inferredPocketId: 'footLeft' as const,
      aimErrorDeg: 1,
      cutAngleRad: 0.2,
      cueDistance: 500,
      firstContactBallId: 3 as BallId,
    };
    const a = liveAction(
      snap({
        ids: [1, 2, 3],
        tracking: { cuePath: [], firstContactBallId: 3, aim, frames: 30 },
      }),
      { rackFinished: false, rest },
    );
    expect(a).toEqual({
      type: 'observe',
      table: t([1, 2, 3]),
      tracking: { firstContactBallId: 3, aim },
      note: 'Shot detected · No ball potted · scratch',
    });
  });

  it('omits first contact when tracking could not tell', () => {
    const a = liveAction(snap({ tracking: { cuePath: [], aim: null, frames: 3 } }), {
      rackFinished: false,
      rest,
    });
    expect(a).toMatchObject({ type: 'observe', tracking: { aim: null } });
    expect(a.type === 'observe' && 'firstContactBallId' in a.tracking).toBe(false);
  });

  it('asks the user when a ball was not recognised', () => {
    expect(liveAction(snap({ ids: [0, null, 2] }), { rackFinished: false, rest })).toMatchObject({
      type: 'draft',
      note: expect.stringMatching(/1 ball not recognised.*Commit shot/) as unknown,
    });
    expect(
      liveAction(snap({ ids: [null, null, 2], kind: 'initial' }), { rackFinished: false, rest }),
    ).toMatchObject({ type: 'draft', note: expect.stringMatching(/2 balls.*Adjust/) as unknown });
  });

  it('replaces the rest state for initial, placement and no-change snapshots', () => {
    expect(liveAction(snap({ kind: 'initial' }), { rackFinished: false, rest })).toEqual({
      type: 'setRest',
      table: t([0, 1, 2]),
      note: null,
    });
    expect(liveAction(snap({ kind: 'placement' }), { rackFinished: false, rest })).toMatchObject({
      type: 'setRest',
      note: 'Cue ball placed.',
    });
  });

  it('ignores snapshots after the rack ended', () => {
    expect(liveAction(snap({}), { rackFinished: true, rest })).toEqual({ type: 'ignore' });
  });
});

describe('helpers', () => {
  it('lists low-confidence balls', () => {
    const s = snap({});
    const balls = s.balls.map((b, i) => ({ ...b, confidence: i === 1 ? 0.4 : 0.9 }));
    expect(lowConfidenceIds({ ...s, balls })).toEqual([1]);
    expect(lowConfidenceIds(null)).toEqual([]);
  });

  it('recognises a new rack', () => {
    expect(looksLikeNewRack(null)).toBe(false);
    expect(looksLikeNewRack(snap({ rerack: true }))).toBe(true);
    const full = [...Array(16).keys()] as BallId[];
    expect(looksLikeNewRack(snap({ ids: full }))).toBe(true);
    expect(looksLikeNewRack(snap({}))).toBe(false);
  });
});
