import { describe, expect, it } from 'vitest';
import { rotate } from '../geometry/vec2.ts';
import { createTableSpec } from '../table/spec.ts';
import type { Vec2 } from '../types.ts';
import { ballEnergy, simulateBall, type BallRun, type MotionSegment } from './simulate.ts';

const table = createTableSpec('9ft');
const R = table.ballRadius;
const hx = table.length / 2;
const hy = table.width / 2;
const s = table.sideMouth / 2;
const deg = (d: number): number => (d * Math.PI) / 180;
const rolling = (p: Vec2, v: Vec2) => ({ p, v, w: v });
const sliding = (p: Vec2, v: Vec2) => ({ p, v, w: { x: 0, y: 0 } });

function segEnd(seg: MotionSegment): { v: Vec2; w: Vec2 } {
  const t = seg.duration;
  return {
    v: { x: seg.start.v.x + seg.acc.x * t, y: seg.start.v.y + seg.acc.y * t },
    w: { x: seg.start.w.x + seg.spinAcc.x * t, y: seg.start.w.y + seg.spinAcc.y * t },
  };
}

function expectEnergyNonIncreasing(run: BallRun): void {
  let prev = Infinity;
  for (const seg of run.segments) {
    const e0 = ballEnergy(seg.start.v, seg.start.w);
    const end = segEnd(seg);
    const e1 = ballEnergy(end.v, end.w);
    expect(e0).toBeLessThanOrEqual(prev * (1 + 1e-9));
    expect(e1).toBeLessThanOrEqual(e0 * (1 + 1e-9));
    prev = e1;
  }
}

describe('simulateBall basics', () => {
  it('stays put without motion', () => {
    const run = simulateBall(table, rolling({ x: 0, y: 0 }, { x: 0, y: 0 }), []);
    expect(run).toMatchObject({
      stop: 'rest',
      segments: [],
      cushions: 0,
      pocketId: null,
      hitBallId: null,
    });
    expect(run.points).toEqual([{ x: 0, y: 0 }]);
  });

  it('rolls in a straight line to rest at v²/(2μr g)', () => {
    const run = simulateBall(table, rolling({ x: -800, y: 0 }, { x: 400, y: 0 }), []);
    expect(run.stop).toBe('rest');
    expect(run.end.p.x).toBeCloseTo(-800 + 400 ** 2 / (2 * table.cloth.muRoll * 9810), 6);
    expect(run.end.p.y).toBeCloseTo(0);
    expect(run.points).toHaveLength(2);
  });

  it('samples sliding arcs densely', () => {
    const run = simulateBall(
      table,
      { p: { x: 0, y: 0 }, v: { x: 1000, y: 0 }, w: { x: 0, y: 800 } },
      [],
    );
    expect(run.segments[0]?.kind).toBe('slide');
    expect(run.points.length).toBeGreaterThan(5);
    expect(Math.abs(run.points[3]?.y ?? 0)).toBeGreaterThan(0);
  });
});

describe('cushions and pockets', () => {
  it('reflects with tan β = (τ/e) tan α and then rolls', () => {
    const alpha = deg(30);
    const run = simulateBall(
      table,
      rolling({ x: hx - 400, y: 0 }, { x: 1500 * Math.cos(alpha), y: 1500 * Math.sin(alpha) }),
      [],
      { maxCushions: 2 },
    );
    expect(run.cushions).toBeGreaterThanOrEqual(1);
    const out = run.segments[1]?.start.v;
    expect(out).toBeDefined();
    if (out === undefined) return;
    expect(out.x).toBeLessThan(0);
    const beta = Math.atan2(out.y, -out.x);
    expect(beta).toBeCloseTo(Math.atan((0.9 / 0.75) * Math.tan(alpha)), 9);
    expect(run.segments[1]?.start.p.x).toBeCloseTo(hx - R, 6);
  });

  it('captures a ball heading into a corner (scratch)', () => {
    const run = simulateBall(
      table,
      rolling({ x: hx - 400, y: hy - 400 }, { x: 1000, y: 1000 }),
      [],
    );
    expect(run).toMatchObject({ stop: 'pocket', pocketId: 'footLeft' });
  });

  it('bounces off a jaw point while rolling and while sliding', () => {
    const roll = simulateBall(table, rolling({ x: s - R / 2, y: 0 }, { x: 0, y: 1500 }), [], {
      maxCushions: 1,
    });
    expect(roll.stop).toBe('cushion-limit');
    expect(roll.cushions).toBe(1);
    expect(roll.end.v.x).toBeLessThan(0);
    expect(Math.hypot(roll.end.p.x - s, roll.end.p.y - hy)).toBeCloseTo(R, 6);
    const slide = simulateBall(
      table,
      sliding({ x: s - R / 2, y: hy - 150 }, { x: 0, y: 1500 }),
      [],
      { maxCushions: 1 },
    );
    expect(slide.segments[0]?.kind).toBe('slide');
    expect(slide.cushions).toBe(1);
    expect(Math.hypot(slide.end.p.x - s, slide.end.p.y - hy)).toBeCloseTo(R, 6);
  });

  it('reflects a ball that starts past a cushion heading out', () => {
    const run = simulateBall(table, rolling({ x: 500, y: hy - R + 5 }, { x: 0, y: 300 }), [], {
      maxCushions: 1,
    });
    expect(run.cushions).toBe(1);
    expect(run.segments[0]?.duration).toBe(0);
    expect(run.end.v.y).toBeLessThan(0);
  });

  it('stops after 8 cushions by default and never gains energy', () => {
    const run = simulateBall(
      table,
      rolling({ x: 100, y: 37 }, rotate({ x: 9000, y: 0 }, deg(37))),
      [],
    );
    expect(['cushion-limit', 'pocket', 'rest']).toContain(run.stop);
    expect(run.cushions).toBeLessThanOrEqual(8);
    expectEnergyNonIncreasing(run);
    const graze = simulateBall(
      table,
      sliding({ x: 0, y: hy - 200 }, rotate({ x: 3000, y: 0 }, deg(20))),
      [],
      { maxCushions: 3 },
    );
    expect(graze.cushions).toBeGreaterThanOrEqual(1);
    expectEnergyNonIncreasing(graze);
  });
});

describe('ball contacts', () => {
  it('stops on contact with another ball (rolling and sliding)', () => {
    const roll = simulateBall(table, rolling({ x: 0, y: 0 }, { x: 2000, y: 0 }), [
      { id: 4, x: 400, y: 10 },
    ]);
    expect(roll).toMatchObject({ stop: 'ball', hitBallId: 4 });
    expect(Math.hypot(roll.end.p.x - 400, roll.end.p.y - 10)).toBeCloseTo(2 * R, 6);
    const slide = simulateBall(table, sliding({ x: 0, y: 0 }, { x: 2000, y: 0 }), [
      { id: 5, x: 150, y: 0 },
    ]);
    expect(slide.segments[0]?.kind).toBe('slide');
    expect(slide).toMatchObject({ stop: 'ball', hitBallId: 5 });
    expect(slide.end.p.x).toBeCloseTo(150 - 2 * R, 6);
  });

  it('fires immediately when touching and approaching, ignores touching and leaving', () => {
    const touching = simulateBall(table, rolling({ x: 0, y: 0 }, { x: 500, y: 0 }), [
      { id: 2, x: 2 * R, y: 0 },
    ]);
    expect(touching).toMatchObject({ stop: 'ball', hitBallId: 2 });
    expect(touching.end.p.x).toBe(0);
    for (const gap of [1e-8, -1]) {
      const leaving = simulateBall(table, rolling({ x: 0, y: 0 }, { x: 500, y: 0 }), [
        { id: 2, x: -2 * R - gap, y: 0 },
      ]);
      expect(leaving.stop).toBe('rest');
      const leavingSlide = simulateBall(table, sliding({ x: 0, y: 0 }, { x: 500, y: 0 }), [
        { id: 2, x: -2 * R - gap, y: 0 },
      ]);
      expect(leavingSlide.stop).toBe('rest');
    }
  });

  it('misses balls off the path', () => {
    const run = simulateBall(table, rolling({ x: 0, y: 0 }, { x: 800, y: 0 }), [
      { id: 3, x: 300, y: 2 * R + 1 },
    ]);
    expect(run.stop).toBe('rest');
    const slide = simulateBall(table, sliding({ x: 0, y: 0 }, { x: 1500, y: 0 }), [
      { id: 3, x: 100, y: 2 * R + 0.5 },
    ]);
    expect(slide.stop).toBe('rest');
  });
});
