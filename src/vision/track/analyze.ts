/**
 * Shot analysis from ball tracks (SPEC §6.8, §11.3): cue path, first object ball, first
 * contact, contact point, the object ball's anchored direction fit, inferred pocket, cut angle
 * and signed aim error. Pure TS: the input is track data, not images.
 */
import type { AimMeasurement } from '../../engine/records.ts';
import { computePockets } from '../../engine/table/pockets.ts';
import type { TableSpec } from '../../engine/table/spec.ts';
import type { BallId, Vec2 } from '../../engine/types.ts';
import type { ShotTracking } from '../live/types.ts';
import { cutAngle, inferPocket, signedAimErrorDeg } from './aim.ts';
import { anchoredDirection, straightSegmentLength, type DirSample } from './lineFit.ts';

export interface TrackSample {
  /** Capture time, s. */
  readonly t: number;
  /** Centroid, table mm (bias-corrected). */
  readonly x: number;
  readonly y: number;
  /** Motion-blur streak axis (table radians, π-periodic) and length, mm. */
  readonly streak: { readonly angle: number; readonly length: number } | null;
  /** The blob was shared with another ball and split. */
  readonly shared?: boolean;
}

export interface TrackData {
  readonly id: BallId | null;
  readonly rest: Vec2;
  /** Measured samples in time order. */
  readonly samples: readonly TrackSample[];
}

/** Distance a ball must leave its rest position to count as moving: 0.5R. */
export const DEPART_FRACTION = 0.5;
/** Object-ball travel needed for a direction, mm. */
export const MIN_DIRECTION_SPAN = 150;

export interface ShotAnalysis extends ShotTracking {
  /** Time the first object ball started moving, s (null when none did). */
  readonly contactTime: number | null;
  /** Cue ball centre at contact, mm. */
  readonly contactPoint: Vec2 | null;
  /** Fitted object-ball span used for the direction, mm. */
  readonly directionSpan: number | null;
}

function departure(tr: TrackData, R: number): number {
  return tr.samples.findIndex(
    (s) => Math.hypot(s.x - tr.rest.x, s.y - tr.rest.y) > DEPART_FRACTION * R,
  );
}

/** The cue ball's position at time t, interpolated between its samples (rest before any). */
function cueAt(cue: TrackData, t: number): Vec2 {
  let prev: Vec2 = cue.rest;
  let prevT = -Infinity;
  for (const s of cue.samples) {
    if (s.t >= t) {
      if (!Number.isFinite(prevT)) return { x: s.x, y: s.y };
      const f = (t - prevT) / (s.t - prevT);
      return { x: prev.x + f * (s.x - prev.x), y: prev.y + f * (s.y - prev.y) };
    }
    prev = s;
    prevT = s.t;
  }
  return prev;
}

/** First point at distance 2R from `o` along the ray a + s·u (s ≥ 0), else the closest point. */
function contactOnLine(a: Vec2, u: Vec2, o: Vec2, R: number): Vec2 {
  const ox = o.x - a.x;
  const oy = o.y - a.y;
  const b = ox * u.x + oy * u.y;
  const c = ox * ox + oy * oy - 4 * R * R;
  const disc = b * b - c;
  const s = disc >= 0 ? b - Math.sqrt(disc) : b;
  return { x: a.x + Math.max(0, s) * u.x, y: a.y + Math.max(0, s) * u.y };
}

/** Is a ball centre close to a cushion or inside a pocket zone (its straight run is over)? */
function nearBoundary(p: Vec2, table: TableSpec): boolean {
  const R = table.ballRadius;
  const hx = table.length / 2;
  const hy = table.width / 2;
  return Math.abs(p.x) > hx - R - 8 || Math.abs(p.y) > hy - R - 8;
}

export function analyzeShot(tracks: readonly TrackData[], table: TableSpec, frames: number): ShotAnalysis {
  const R = table.ballRadius;
  const cue = tracks.find((t) => t.id === 0) ?? null;
  const none: ShotAnalysis = {
    cuePath: cue ? [cue.rest, ...cue.samples.map((s) => ({ x: s.x, y: s.y }))] : [],
    aim: null,
    frames,
    contactTime: null,
    contactPoint: null,
    directionSpan: null,
  };
  if (!cue) return none;
  const cueDep = departure(cue, R);
  if (cueDep < 0) return none; // the cue ball never moved: nothing to say (unknown contact)
  const cueDepT = (cue.samples[cueDep] as TrackSample).t;

  // First object ball: earliest departure after the cue ball started; ties → nearest the cue.
  let first: { tr: TrackData; t: number; d: number } | null = null;
  for (const tr of tracks) {
    if (tr === cue) continue;
    const k = departure(tr, R);
    if (k < 0) continue;
    const t = (tr.samples[k] as TrackSample).t;
    if (t < cueDepT) continue;
    const c = cueAt(cue, t);
    const d = Math.hypot(c.x - tr.rest.x, c.y - tr.rest.y);
    if (!first || t < first.t - 1e-6 || (Math.abs(t - first.t) <= 1e-6 && d < first.d)) first = { tr, t, d };
  }
  if (!first) return { ...none, firstContactBallId: null };
  const ob = first.tr;
  const o = ob.rest;

  // Cue approach: samples before contact, clear of the object ball (blobs merge at contact).
  const pre = cue.samples.filter((s) => s.t < first.t);
  const preFar: DirSample[] = pre
    .filter((s) => Math.hypot(s.x - o.x, s.y - o.y) > 3 * R)
    .map((s) => ({ x: s.x, y: s.y }));
  let approach: { a: Vec2; u: Vec2 } | null = null;
  let straightFromRest = false;
  if (preFar.length >= 1) {
    const nStraight = straightSegmentLength(cue.rest, preFar);
    // Straight from rest unless a real deviation (cushion, ball) happened well before contact.
    const tail = preFar.slice(nStraight);
    const tailNear = tail.every((s) => Math.hypot(s.x - o.x, s.y - o.y) < 6 * R);
    if (nStraight === preFar.length || (nStraight >= 2 && tailNear)) {
      const fit = anchoredDirection(cue.rest, preFar.slice(0, nStraight));
      if (fit) {
        approach = { a: cue.rest, u: { x: Math.cos(fit.angle), y: Math.sin(fit.angle) } };
        straightFromRest = true;
      }
    } else if (tail.length >= 2) {
      // The cue ball curved or bounced first: fit its last straight run, anchored at its start.
      const a = tail[0] as DirSample;
      const fit = anchoredDirection(a, tail.slice(1));
      if (fit) approach = { a, u: { x: Math.cos(fit.angle), y: Math.sin(fit.angle) } };
    }
  }
  // Contact: the cue ball must have been next to the object ball when it started moving.
  const cueThen = cueAt(cue, first.t);
  const gap = Math.hypot(cueThen.x - o.x, cueThen.y - o.y);
  const lastPre = pre.at(-1);
  const step = lastPre ? Math.hypot(cueThen.x - lastPre.x, cueThen.y - lastPre.y) : 0;
  const touched = gap <= 2 * R + Math.max(3 * R, 2 * step);
  const firstContactBallId: BallId | null | undefined = touched ? ob.id : undefined;
  const contactPoint = approach ? contactOnLine(approach.a, approach.u, o, R) : null;
  const base: ShotAnalysis = {
    ...none,
    ...(firstContactBallId !== undefined ? { firstContactBallId } : {}),
    contactTime: first.t,
    contactPoint,
  };
  if (!touched || ob.id === null || !approach || !contactPoint) return base;

  // Object-ball direction: the straight run from rest, stopping before cushions / pockets.
  const run: DirSample[] = [];
  for (const s of ob.samples) {
    if (s.t < first.t) continue;
    if (nearBoundary(s, table)) break;
    run.push({ x: s.x, y: s.y, streak: s.streak, w: s.shared === true ? 0.3 : 1 });
  }
  const n = straightSegmentLength(o, run);
  const fit = anchoredDirection(o, run.slice(0, n));
  if (!fit || fit.span < MIN_DIRECTION_SPAN) return { ...base, directionSpan: fit?.span ?? null };
  const pockets = computePockets(table);
  const inf = inferPocket(pockets, o, fit.angle, R);
  if (!inf) return { ...base, directionSpan: fit.span };
  const ideal = Math.atan2(inf.pocket.aim.y - o.y, inf.pocket.aim.x - o.x);
  let cueDistance = Math.hypot(contactPoint.x - cue.rest.x, contactPoint.y - cue.rest.y);
  if (!straightFromRest) {
    // Path length along the samples up to the contact point.
    let len = 0;
    let prev: Vec2 = cue.rest;
    for (const s of pre) {
      len += Math.hypot(s.x - prev.x, s.y - prev.y);
      prev = s;
    }
    cueDistance = len + Math.hypot(contactPoint.x - prev.x, contactPoint.y - prev.y);
  }
  const aim: AimMeasurement = {
    firstObjectBallId: ob.id,
    directionRad: fit.angle,
    inferredPocketId: inf.pocket.id,
    aimErrorDeg: signedAimErrorDeg(fit.angle, ideal, approach.u),
    cutAngleRad: cutAngle(approach.u, ideal),
    cueDistance,
    firstContactBallId: ob.id,
  };
  return { ...base, aim, directionSpan: fit.span };
}
