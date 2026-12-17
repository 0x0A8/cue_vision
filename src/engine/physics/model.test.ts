import { describe, expect, it } from 'vitest';
import { rotate } from '../geometry/vec2.ts';
import { createTableSpec } from '../table/spec.ts';
import type { Vec2 } from '../types.ts';
import { litePhysicsModel, strikeCueBall } from './model.ts';
import { planStrike } from './motion1d.ts';
import type { ShotOption } from './constants.ts';

const table = createTableSpec('9ft');
const R = table.ballRadius;
const hx = table.length / 2;
const hy = table.width / 2;
const deg = (d: number): number => (d * Math.PI) / 180;
const toDeg = (r: number): number => (r * 180) / Math.PI;

/** Cue travelling +x into a ghost at `ghost`; the object ball is cut φ to the left. */
function strike(
  phi: number,
  option: ShotOption,
  vc: number,
  cueDist = 400,
  ghost: Vec2 = { x: -300, y: 0 },
) {
  const plan = planStrike(option, vc, cueDist, table);
  return strikeCueBall(
    {
      cue: { x: ghost.x - cueDist, y: ghost.y },
      ghost,
      objectDir: rotate({ x: 1, y: 0 }, phi),
      strikeSpeed: plan.strikeSpeed,
      tipOffset: plan.tipOffset,
    },
    table,
    [],
  );
}

/** Direction of the final rolling leg relative to the aim line (+x), in degrees. */
function finalDeflection(phi: number): number {
  const t = strike(phi, 'follow', 300);
  expect(t.cushions).toBe(0);
  const n = t.points.length;
  const a = t.points[n - 2];
  const b = t.points[n - 1];
  if (a === undefined || b === undefined) throw new Error('short path');
  return toDeg(Math.atan2(Math.abs(b.y - a.y), b.x - a.x));
}

describe('analytic limits (SPEC §7.3)', () => {
  it('stun: the cue ball leaves along the tangent line', () => {
    for (const phi of [deg(15), deg(30), deg(50)]) {
      const t = strike(phi, 'stun', 1200);
      expect(Math.abs(t.contact?.spin ?? NaN)).toBeLessThan(1e-6);
      const tangent = { x: Math.sin(phi), y: -Math.cos(phi) };
      const ghost = t.points[0];
      if (ghost === undefined) throw new Error('no path');
      const firstCushion = t.cushions > 0 ? 8 : t.points.length;
      for (const p of t.points.slice(1, firstCushion)) {
        const dx = p.x - ghost.x;
        const dy = p.y - ghost.y;
        expect(Math.abs(dx * tangent.y - dy * tangent.x)).toBeLessThan(1e-6);
        expect(dx * tangent.x + dy * tangent.y).toBeGreaterThan(0);
      }
    }
  });

  it('natural roll: tan θ = 5 sinφ cosφ / (5 sin²φ + 2) within 1°, 30° ± 4° over 15-45°', () => {
    for (let d = 5; d <= 60; d += 5) {
      const phi = deg(d);
      const expected = toDeg(
        Math.atan((5 * Math.sin(phi) * Math.cos(phi)) / (5 * Math.sin(phi) ** 2 + 2)),
      );
      const got = finalDeflection(phi);
      expect(Math.abs(got - expected)).toBeLessThan(1);
      if (d >= 15 && d <= 45) expect(Math.abs(got - 30)).toBeLessThanOrEqual(4);
    }
  });

  it('natural roll deflection peaks at ≈ 33.7° near φ ≈ 28°', () => {
    let best = 0;
    let bestPhi = 0;
    for (let d = 10; d <= 50; d += 0.5) {
      const th = finalDeflection(deg(d));
      if (th > best) {
        best = th;
        bestPhi = d;
      }
    }
    expect(best).toBeCloseTo(33.7, 0);
    expect(bestPhi).toBeGreaterThanOrEqual(26);
    expect(bestPhi).toBeLessThanOrEqual(30);
  });

  it('draw on a straight shot comes back along the line of aim, less so on long soft shots', () => {
    const short = strike(0, 'draw', 1200, 300, { x: 200, y: 0 });
    expect(short.rest?.x).toBeLessThan(200 - 300);
    expect(short.rest?.y).toBeCloseTo(0, 9);
    const back = (cueDist: number): number => {
      const t = strike(0, 'draw', 1200, cueDist, { x: 600, y: 0 });
      return 600 - (t.rest?.x ?? NaN);
    };
    expect(back(1500)).toBeLessThan(back(300));
    expect(back(1500)).toBeGreaterThan(0);
  });

  it('stun on a straight shot stops dead; follow runs through', () => {
    expect(strike(0, 'stun', 1200).rest).toEqual({ x: -300, y: 0 });
    expect(strike(0, 'follow', 600).rest?.x).toBeGreaterThan(-300);
  });
});

describe('strikeCueBall events', () => {
  it('detects a scratch', () => {
    // A 90° 'cut' transfers nothing: the cue ball runs on along its line into the corner.
    const straight = strikeCueBall(
      {
        cue: { x: hx - 600, y: hy - 600 },
        ghost: { x: hx - 400, y: hy - 400 },
        objectDir: { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
        strikeSpeed: 2500,
        tipOffset: 0.4,
      },
      table,
      [],
    );
    expect(straight.scratched).toBe(true);
    expect(straight.rest).toBeNull();
    expect(straight.pocketId).toBe('footLeft');
  });

  it('records a kiss on another ball', () => {
    const t = strikeCueBall(
      {
        cue: { x: -700, y: 0 },
        ghost: { x: -300, y: 0 },
        objectDir: { x: 0, y: 1 },
        strikeSpeed: 2000,
        tipOffset: 0.4,
      },
      table,
      [{ id: 9, x: 0, y: 0 }],
    );
    expect(t.kissedBallId).toBe(9);
    expect(t.rest?.x).toBeCloseTo(-2 * R, 6);
  });

  it('stops short of the ghost when struck too softly', () => {
    const t = strikeCueBall(
      {
        cue: { x: -700, y: 0 },
        ghost: { x: 300, y: 0 },
        objectDir: { x: 1, y: 0 },
        strikeSpeed: 300,
        tipOffset: 0,
      },
      table,
      [],
    );
    expect(t.contact).toBeNull();
    expect(t.points).toHaveLength(2);
    expect(t.rest?.x).toBeLessThan(300);
    expect(t.rest?.x).toBeGreaterThan(-700);
  });

  it('exposes the lite model behind the PhysicsModel interface', () => {
    const plan = litePhysicsModel.planStrike('follow', 1200, 500, table);
    expect(plan.tipOffset).toBe(0.4);
    expect(litePhysicsModel.objectBallReach(1000, 100, table)).toBe(true);
    const t = litePhysicsModel.strikeCueBall(
      {
        cue: { x: -500, y: 0 },
        ghost: { x: 0, y: 0 },
        objectDir: { x: 1, y: 0 },
        strikeSpeed: plan.strikeSpeed,
        tipOffset: plan.tipOffset,
      },
      table,
      [],
    );
    expect(t.contact?.speed).toBeCloseTo(1200, 0);
  });
});
