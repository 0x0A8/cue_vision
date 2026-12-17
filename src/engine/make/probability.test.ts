import { describe, expect, it } from 'vitest';
import { rotate, scale, sub } from '../geometry/vec2.ts';
import { mulberry32 } from '../random.ts';
import { computePockets, type Pocket } from '../table/pockets.ts';
import { createTableSpec } from '../table/spec.ts';
import type { Vec2 } from '../types.ts';
import { ghostGeometry, type GhostGeometry } from './ghost.ts';
import {
  approachAngle,
  createLiteMakeModel,
  DEFAULT_SIGMA_FLOOR_RAD,
  effectiveObjectDistance,
  evaluateMake,
  liteMakeModel,
  makeProbability,
  objectSigma,
} from './probability.ts';

const table = createTableSpec('9ft');
const R = table.ballRadius;
const pockets = computePockets(table);
const deg = (d: number): number => (d * Math.PI) / 180;
const SIGMA = deg(1);

function pocket(i: number): Pocket {
  const p = pockets[i];
  if (p === undefined) throw new Error('pocket');
  return p;
}

/**
 * Build a shot from parameters: object ball `objDist` from the aim point arriving at
 * approach angle `psi`, cut `phi` (signed), cue `cueDist` from the ghost.
 */
function shot(
  p: Pocket,
  psi: number,
  objDist: number,
  phi: number,
  cueDist: number,
): GhostGeometry {
  const u = rotate({ x: -p.inward.x, y: -p.inward.y }, psi);
  const object: Vec2 = sub(p.aim, scale(u, objDist));
  const ghost = sub(object, scale(u, 2 * R));
  const cue = sub(ghost, scale(rotate(u, phi), cueDist));
  const g = ghostGeometry(cue, object, p.aim, R);
  if (g === null) throw new Error('degenerate');
  return g;
}

const P = (g: GhostGeometry, p: Pocket = pocket(1)): number =>
  evaluateMake({ geometry: g, pocket: p }, table, SIGMA).pMake;

describe('make probability building blocks', () => {
  it('computes approach angles relative to the pocket normal', () => {
    const side = pocket(1);
    expect(approachAngle({ x: 0, y: 1 }, side)).toBeCloseTo(0);
    expect(approachAngle({ x: 1, y: 0 }, side)).toBeCloseTo(Math.PI / 2);
  });

  it('trims the object distance by the capture depth', () => {
    expect(effectiveObjectDistance(500, R)).toBeCloseTo(500 - 0.5 * R);
    expect(effectiveObjectDistance(5, R)).toBe(0);
  });

  it('propagates aim error to the object ball and adds the floor in quadrature', () => {
    expect(objectSigma(0.01, 2 * R, 0, R, 0)).toBeCloseTo(0.01);
    expect(objectSigma(0.01, 4 * R, deg(60), R, 0)).toBeCloseTo(0.04);
    expect(objectSigma(0, 100, 0, R, 0.003)).toBeCloseTo(0.003);
  });

  it('gives P = erf(θ/(√2σ)) and P = 1 for a perfect shooter', () => {
    expect(makeProbability(0.01, 0.01)).toBeCloseTo(0.6826894921, 9);
    expect(makeProbability(0.01, 0)).toBe(1);
  });
});

describe('evaluateMake', () => {
  it('rejects thin cuts and bad approaches', () => {
    const thin = evaluateMake(
      { geometry: shot(pocket(1), 0, 500, deg(81), 300), pocket: pocket(1) },
      table,
      SIGMA,
    );
    expect(thin).toMatchObject({ pMake: 0, failure: 'cut-too-thin' });
    const bad = evaluateMake(
      { geometry: shot(pocket(1), deg(56), 500, 0, 300), pocket: pocket(1) },
      table,
      SIGMA,
    );
    expect(bad).toMatchObject({ pMake: 0, failure: 'bad-approach' });
    expect(bad.halfWindow).toBe(0);
    const custom = evaluateMake(
      { geometry: shot(pocket(1), 0, 500, deg(40), 300), pocket: pocket(1) },
      table,
      SIGMA,
      { maxCutRad: deg(30) },
    );
    expect(custom.failure).toBe('cut-too-thin');
  });

  it('reports the components of a valid shot', () => {
    const e = evaluateMake(
      { geometry: shot(pocket(1), 0, 500, deg(20), 300), pocket: pocket(1) },
      table,
      SIGMA,
    );
    expect(e.failure).toBeNull();
    expect(e.halfWindow).toBeCloseTo(35);
    expect(e.thetaTol).toBeCloseTo(Math.atan2(35, 500 - 0.5 * R));
    expect(e.sigmaObject).toBeCloseTo(
      Math.hypot((SIGMA * 300) / (2 * R * Math.cos(deg(20))), DEFAULT_SIGMA_FLOOR_RAD),
    );
    expect(e.pMake).toBeGreaterThan(0);
    expect(e.pMake).toBeLessThan(1);
  });

  it('honours a zero noise floor (the brief formula) and custom models', () => {
    const g = shot(pocket(1), 0, 400, 0, 200);
    const noFloor = evaluateMake({ geometry: g, pocket: pocket(1) }, table, 0, {
      sigmaFloorRad: 0,
    });
    expect(noFloor.pMake).toBe(1);
    const withFloor = evaluateMake({ geometry: g, pocket: pocket(1) }, table, 0);
    expect(withFloor.pMake).toBeGreaterThan(0.99);
    const m = createLiteMakeModel({ sigmaFloorRad: 0 });
    expect(m.evaluate({ geometry: g, pocket: pocket(1) }, table, 0).pMake).toBe(1);
    expect(
      liteMakeModel.evaluate({ geometry: g, pocket: pocket(1) }, table, SIGMA).pMake,
    ).toBeCloseTo(P(g));
  });
});

describe('make probability properties (SPEC §7.2)', () => {
  it('is maximal for a straight-in shot and strictly decreasing in φ', () => {
    let prev = Infinity;
    for (let d = 0; d <= 80; d += 2) {
      const p = P(shot(pocket(1), 0, 600, deg(d), 400));
      expect(p).toBeLessThan(prev);
      prev = p;
    }
  });

  it('is strictly decreasing in cue travel D_c and object travel D_o', () => {
    let prev = Infinity;
    for (let dc = 60; dc <= 2000; dc += 40) {
      const p = P(shot(pocket(1), 0, 600, deg(25), dc));
      expect(p).toBeLessThan(prev);
      prev = p;
    }
    prev = Infinity;
    for (let d = 100; d <= 2000; d += 50) {
      const p = P(shot(pocket(0), deg(10), d, deg(25), 400), pocket(0));
      expect(p).toBeLessThan(prev);
      prev = p;
    }
  });

  it('holds monotonicity on seeded random geometries', () => {
    const rng = mulberry32(2026);
    for (let i = 0; i < 500; i++) {
      const p = pocket(Math.floor(rng() * 6));
      const psi = (rng() * 2 - 1) * deg(50);
      const objDist = 100 + rng() * 1800;
      const phi = rng() * deg(78);
      const cueDist = 60 + rng() * 1800;
      const base = P(shot(p, psi, objDist, phi, cueDist), p);
      expect(base).toBeGreaterThanOrEqual(0);
      expect(base).toBeLessThan(1);
      expect(P(shot(p, psi, objDist, 0, cueDist), p)).toBeGreaterThanOrEqual(base);
      if (base > 1e-12 && base < 1 - 1e-12) {
        expect(P(shot(p, psi, objDist, phi + deg(1.5), cueDist), p)).toBeLessThan(base);
        expect(P(shot(p, psi, objDist, phi, cueDist * 1.1), p)).toBeLessThan(base);
        expect(P(shot(p, psi, objDist * 1.1, phi, cueDist), p)).toBeLessThan(base);
      }
    }
  });
});
