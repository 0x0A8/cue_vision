import { describe, expect, it } from 'vitest';
import { BALL_RADIUS_MM } from '../table/presets.ts';
import { game, rack } from './fixtures/builders.ts';
import {
  aimSamplesFromShots,
  cueAimErrorDeg,
  estimateSigma,
  type AimErrorSample,
} from './sigma.ts';

const R = BALL_RADIUS_MM;
/** At φ = 0 and D_c = 2R the cue aim error equals the object-ball error. */
const unit = (deg: number): AimErrorSample => ({
  objectErrorDeg: deg,
  cutAngleRad: 0,
  cueDistance: 2 * R,
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

describe('cue aim error from object-ball error', () => {
  it('inverts §7.2: Δ = δθ · 2R · cos φ / D_c', () => {
    expect(cueAimErrorDeg(unit(2))).toBeCloseTo(2, 12);
    expect(
      cueAimErrorDeg({ objectErrorDeg: 2, cutAngleRad: Math.PI / 3, cueDistance: 4 * R }),
    ).toBeCloseTo(0.5, 12);
    expect(cueAimErrorDeg({ objectErrorDeg: 2, cutAngleRad: 0, cueDistance: 100 }, 25)).toBe(1);
  });

  it('rejects geometry that cannot be inverted', () => {
    expect(cueAimErrorDeg({ objectErrorDeg: 1, cutAngleRad: 2, cueDistance: 500 })).toBeNull();
    expect(cueAimErrorDeg({ objectErrorDeg: 1, cutAngleRad: 0, cueDistance: 0 })).toBeNull();
  });
});

describe('estimateSigma', () => {
  it('keeps the prior without usable samples', () => {
    expect(estimateSigma([], 1.2)).toEqual({ sigmaDeg: 1.2, n: 0, biasDeg: 0 });
    expect(estimateSigma([{ objectErrorDeg: 1, cutAngleRad: 2, cueDistance: 1 }], 1.2).n).toBe(0);
    expect(() => estimateSigma([], 0)).toThrow();
  });

  it('a single sample only sets the bias', () => {
    expect(estimateSigma([unit(0.7)], 1.5)).toEqual({ sigmaDeg: 1.5, n: 1, biasDeg: 0.7 });
  });

  it('posterior: (15σ₀² + Σr²) / (15 + n − 1)', () => {
    const r = estimateSigma([unit(1), unit(-1), unit(1), unit(-1)], 1);
    expect(r.sigmaDeg).toBeCloseTo(Math.sqrt(19 / 18), 12);
    expect(r.biasDeg).toBe(0);
    expect(r.n).toBe(4);
  });

  it('removes the bias before estimating the spread', () => {
    const r = estimateSigma([unit(3), unit(1), unit(3), unit(1)], 1);
    expect(r.biasDeg).toBe(2);
    expect(r.sigmaDeg).toBeCloseTo(Math.sqrt(19 / 18), 12);
  });

  it('excludes |Δ − bias| > 4σ', () => {
    const samples = [...Array.from({ length: 9 }, () => unit(0)), unit(10)];
    const r = estimateSigma(samples, 1);
    expect(r.n).toBe(9);
    expect(r.sigmaDeg).toBeCloseTo(Math.sqrt(15 / 23), 12);
    expect(estimateSigma([unit(10), unit(-10)], 1)).toEqual({ sigmaDeg: 1, n: 0, biasDeg: 0 });
    expect(estimateSigma(samples, 1, { outlierSigmas: 20 }).n).toBe(10);
  });

  it('uses a rolling window of the most recent samples', () => {
    const samples = [unit(5), unit(-5), unit(1), unit(-1)];
    expect(estimateSigma(samples, 1, { window: 2, priorWeight: 1 })).toEqual({
      sigmaDeg: Math.sqrt(3 / 2),
      n: 2,
      biasDeg: 0,
    });
    expect(estimateSigma(samples, 1, { priorWeight: 0 }).n).toBe(2);
    expect(estimateSigma([unit(1)], 1, { priorWeight: 0 })).toEqual({
      sigmaDeg: 1,
      n: 1,
      biasDeg: 1,
    });
  });

  it.each([
    [0.5, 11],
    [1.0, 22],
    [2.0, 33],
    [3.0, 44],
  ])('converges on a synthetic player with σ = %f° (seed %i)', (sigmaTrue, seed) => {
    const rand = mulberry32(seed);
    const bias = 0.4;
    const samples: AimErrorSample[] = [];
    let sigma = 1;
    for (let i = 1; i <= 600; i++) {
      const phi = rand() * (Math.PI / 3);
      const dc = 300 + rand() * 1200;
      const delta = bias + sigmaTrue * gaussian(rand);
      samples.push({
        objectErrorDeg: (delta * dc) / (2 * R * Math.cos(phi)),
        cutAngleRad: phi,
        cueDistance: dc,
      });
      if (i % 10 === 0) sigma = estimateSigma(samples, sigma).sigmaDeg;
    }
    const final = estimateSigma(samples, sigma);
    expect(final.n).toBeGreaterThan(95);
    expect(Math.abs(final.sigmaDeg - sigmaTrue) / sigmaTrue).toBeLessThan(0.15);
    expect(final.biasDeg).toBeCloseTo(bias, 0);
  });
});

describe('aimSamplesFromShots', () => {
  it("takes the player's measured shots in time order", () => {
    const g = game({
      id: 'sg',
      sessionId: 's',
      format: 'singles',
      playerIds: ['a', 'b'],
      breakerId: 'a',
      winnerIds: ['a'],
      startedAt: 0,
    });
    const shots = rack(g, [
      { by: 'a', aimErrorDeg: 1 },
      { by: 'a' },
      { by: 'b', aimErrorDeg: 9 },
      { by: 'a', aimErrorDeg: 2 },
    ]);
    const reversed = [...shots].reverse();
    expect(aimSamplesFromShots(reversed, 'a')).toEqual([
      { objectErrorDeg: 1, cutAngleRad: 0.3, cueDistance: 500 },
      { objectErrorDeg: 2, cutAngleRad: 0.3, cueDistance: 500 },
    ]);
  });
});
