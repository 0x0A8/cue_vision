import { angleBetween } from '../geometry/vec2.ts';
import type { Pocket } from '../table/pockets.ts';
import type { TableSpec } from '../table/spec.ts';
import type { Vec2 } from '../types.ts';
import { erf } from './erf.ts';
import type { GhostGeometry } from './ghost.ts';
import { DEFAULT_POCKET_WINDOWS, effectiveHalfWindow, type PocketWindows } from './windows.ts';

/** Make-model knobs (SPEC §7.2). All angles in radians. */
export interface MakeOptions {
  /** Noise floor added in quadrature to the object-ball direction error. Default 0.25°. */
  readonly sigmaFloorRad?: number;
  readonly windows?: PocketWindows;
  /** Cuts thinner than this are rejected. Default 80°. */
  readonly maxCutRad?: number;
}

export const DEFAULT_SIGMA_FLOOR_RAD = (0.25 * Math.PI) / 180;
export const DEFAULT_MAX_CUT_RAD = (80 * Math.PI) / 180;
/** The object ball counts as pocketed this far before the aim point (capture depth − aim depth). */
const OBJECT_DISTANCE_TRIM_FRACTION = 0.5;

/** The purely geometric part of a shot: what the make model scores. */
export interface ShotGeometry {
  readonly geometry: GhostGeometry;
  readonly pocket: Pocket;
}

export type MakeFailure = 'cut-too-thin' | 'bad-approach';

export interface MakeEval {
  /** P(make) in [0, 1]; 0 when `failure` is set. */
  readonly pMake: number;
  /** Approach angle ψ into the pocket, radians (0 = straight into the mouth). */
  readonly approachAngle: number;
  /** w_eff(ψ), mm. */
  readonly halfWindow: number;
  /** Pocket angular tolerance θ_tol, radians. */
  readonly thetaTol: number;
  /** σ_ob,total: object-ball direction standard deviation, radians. */
  readonly sigmaObject: number;
  readonly failure: MakeFailure | null;
}

/** Replaceable make model (SPEC §3). Path checks are done by the caller. */
export interface MakeModel {
  evaluate(shot: ShotGeometry, table: TableSpec, sigmaAimRad: number): MakeEval;
}

/** ψ = angle(û, −n̂): 0 when the object ball heads straight into the mouth. */
export function approachAngle(objectDir: Vec2, pocket: Pocket): number {
  return angleBetween(objectDir, { x: -pocket.inward.x, y: -pocket.inward.y });
}

/** Object-ball travel that must be accurate: distance to the aim point minus the capture trim. */
export function effectiveObjectDistance(objectDistance: number, ballRadius: number): number {
  return Math.max(0, objectDistance - OBJECT_DISTANCE_TRIM_FRACTION * ballRadius);
}

/** σ_ob = σ_aim · D_c / (2R cos φ), combined in quadrature with the floor. */
export function objectSigma(
  sigmaAimRad: number,
  cueDistance: number,
  cutAngle: number,
  ballRadius: number,
  sigmaFloorRad: number,
): number {
  const sigmaOb = (sigmaAimRad * cueDistance) / (2 * ballRadius * Math.cos(cutAngle));
  return Math.hypot(sigmaOb, sigmaFloorRad);
}

/** P(make) = erf(θ_tol / (√2 σ)); σ = 0 means a perfect shooter (P = 1). */
export function makeProbability(thetaTol: number, sigmaObjectRad: number): number {
  if (sigmaObjectRad === 0) return 1;
  return erf(thetaTol / (Math.SQRT2 * sigmaObjectRad));
}

/** The lite make model of SPEC §7.2. */
export function evaluateMake(
  shot: ShotGeometry,
  table: TableSpec,
  sigmaAimRad: number,
  options: MakeOptions = {},
): MakeEval {
  const { geometry, pocket } = shot;
  const r = table.ballRadius;
  const psi = approachAngle(geometry.objectDir, pocket);
  const halfWindow = effectiveHalfWindow(pocket, psi, r, options.windows ?? DEFAULT_POCKET_WINDOWS);
  const thetaTol = Math.atan2(halfWindow, effectiveObjectDistance(geometry.objectDistance, r));
  const sigmaObject = objectSigma(
    sigmaAimRad,
    geometry.cueDistance,
    geometry.cutAngle,
    r,
    options.sigmaFloorRad ?? DEFAULT_SIGMA_FLOOR_RAD,
  );
  const base = { approachAngle: psi, halfWindow, thetaTol, sigmaObject };
  if (geometry.cutAngle > (options.maxCutRad ?? DEFAULT_MAX_CUT_RAD)) {
    return { ...base, pMake: 0, failure: 'cut-too-thin' };
  }
  if (halfWindow <= 0) return { ...base, pMake: 0, failure: 'bad-approach' };
  return { ...base, pMake: makeProbability(thetaTol, sigmaObject), failure: null };
}

export function createLiteMakeModel(options: MakeOptions = {}): MakeModel {
  return {
    evaluate: (shot, table, sigmaAimRad) => evaluateMake(shot, table, sigmaAimRad, options),
  };
}

export const liteMakeModel: MakeModel = createLiteMakeModel();
