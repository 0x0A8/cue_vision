import { describe, expect, it } from 'vitest';
import { MotionFsm } from './fsm.ts';
import { classifySnapshot, type RestBall } from './classify.ts';

const HI = 1e-3;
const LO = 0;

/** Feed (energy, occluded) samples at 100 ms spacing; returns the frame indices with snapshots due. */
function run(fsm: MotionFsm, seq: readonly (readonly [number, boolean])[], t0 = 0): { states: string[]; due: number[] } {
  const states: string[] = [];
  const due: number[] = [];
  seq.forEach(([e, occ], i) => {
    const s = fsm.step(t0 + i * 100, e, occ);
    states.push(s.state);
    if (s.snapshotDue) {
      due.push(i);
      fsm.snapshotDone(true, t0 + i * 100);
    }
  });
  return { states, due };
}

const still = (n: number): [number, boolean][] => Array.from({ length: n }, () => [LO, false]);
const moving = (n: number, occ = false): [number, boolean][] => Array.from({ length: n }, () => [HI, occ]);

describe('MotionFsm', () => {
  it('a still table settles once into the initial snapshot', () => {
    const fsm = new MotionFsm();
    const { due, states } = run(fsm, still(30));
    expect(due).toEqual([10]);
    expect(states.at(-1)).toBe('atRest');
    expect(fsm.initial).toBe(false);
  });

  it('a shot goes MOVING → SETTLING → one snapshot and counts free motion', () => {
    const fsm = new MotionFsm();
    run(fsm, still(12));
    const { states, due } = run(fsm, [...moving(6), ...still(15)], 2000);
    expect(states.slice(0, 2)).toEqual(['atRest', 'moving']);
    expect(states[6]).toBe('settling');
    expect(due).toEqual([16]);
  });

  it('records free-motion frames for the segment before the snapshot', () => {
    const fsm = new MotionFsm();
    run(fsm, still(12));
    let free = -1;
    [...moving(5), ...still(12)].forEach(([e, o], i) => {
      const s = fsm.step(2000 + i * 100, e, o);
      if (s.snapshotDue) {
        free = fsm.freeMotionFrames;
        fsm.snapshotDone(true, 2000 + i * 100);
      }
    });
    expect(free).toBe(5);
  });

  it('a single high-energy blip at rest is not motion', () => {
    const fsm = new MotionFsm();
    run(fsm, still(12));
    const { states } = run(fsm, [[HI, false], ...still(5)], 2000);
    expect(states.every((s) => s === 'atRest')).toBe(true);
  });

  it('an occluder moves immediately and blocks settling; occluded motion is not free', () => {
    const fsm = new MotionFsm();
    run(fsm, still(12));
    const { states } = run(fsm, [[LO, true], [HI, true], [LO, true], [LO, true]], 2000);
    expect(states).toEqual(['moving', 'moving', 'moving', 'moving']);
    expect(fsm.freeMotionFrames).toBe(0);
    expect(fsm.sawOccluder).toBe(true);
  });

  it('motion during settling returns to MOVING and restarts the quiet timer', () => {
    const fsm = new MotionFsm();
    run(fsm, still(12));
    const { states, due } = run(fsm, [...moving(3), ...still(5), ...moving(1), ...still(12)], 2000);
    expect(states[8]).toBe('moving');
    expect(due).toEqual([19]);
  });

  it('a rejected snapshot keeps settling and retries after retryMs', () => {
    const fsm = new MotionFsm();
    const dues: number[] = [];
    for (let i = 0; i < 25; i++) {
      const s = fsm.step(i * 100, LO, false);
      if (s.snapshotDue) {
        dues.push(i);
        fsm.snapshotDone(dues.length >= 2, i * 100);
      }
    }
    expect(dues).toEqual([10, 15]);
    expect(fsm.state).toBe('atRest');
  });
});

describe('classifySnapshot', () => {
  const prev: RestBall[] = [
    { id: 0, x: 0, y: 0 },
    { id: 3, x: 300, y: 100 },
    { id: 9, x: -400, y: 200 },
  ];
  const never = { freeMotionFrames: 0, occludedAt: () => false };
  it('initial without a previous state', () => {
    expect(classifySnapshot(null, prev, never)).toBe('initial');
  });
  it('noChange when every ball is within 8 mm', () => {
    const next = prev.map((b) => ({ ...b, x: b.x + 5, y: b.y - 3 }));
    expect(classifySnapshot(prev, next, { ...never, freeMotionFrames: 10 })).toBe('noChange');
  });
  it('shot with free motion', () => {
    const next = [{ id: 0 as const, x: 200, y: 0 }, prev[1] as RestBall, prev[2] as RestBall];
    expect(classifySnapshot(prev, next, { ...never, freeMotionFrames: 3 })).toBe('shot');
  });
  it('shot when a ball vanished in the open', () => {
    expect(classifySnapshot(prev, prev.slice(0, 2), never)).toBe('shot');
  });
  it('placement when only the cue ball moved under an occluder', () => {
    const next = [{ id: 0 as const, x: -600, y: -300 }, prev[1] as RestBall, prev[2] as RestBall];
    const occ = (x: number, y: number) => Math.hypot(x, y) < 50 || Math.hypot(x + 600, y + 300) < 50;
    expect(classifySnapshot(prev, next, { freeMotionFrames: 1, occludedAt: occ })).toBe('placement');
    expect(classifySnapshot(prev, next, { freeMotionFrames: 1, occludedAt: () => false })).toBe('shot');
  });
});
