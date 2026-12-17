import { pointSegmentDistance } from '../geometry/segment.ts';
import { tableGeometry, type TableGeometry } from '../geometry/tableGeometry.ts';
import type { PocketId } from '../table/pockets.ts';
import type { TableSpec } from '../table/spec.ts';
import type { BallId, BallPos, Vec2 } from '../types.ts';
import { GRAVITY_MM_S2, MAX_CUSHIONS } from './constants.ts';
import { firstDownCrossing, TOUCH_EPS } from './roots.ts';

/**
 * 2D event loop for one moving ball among stationary ones (SPEC §7.3). Between events the
 * acceleration is constant, so every segment is a parabola p(t) = p₀ + v₀t + ½at²:
 * - sliding (v ≠ w): a = −μs·g·ŝ with the slip direction ŝ = (v − w)/|v − w| fixed, and
 *   ẇ = +(5/2)μs·g·ŝ, until rolling at t_r = 2|v − w|/(7μs·g);
 * - rolling: a = −μr·g·v̂ along a straight line until rest.
 * Cushion lines and pocket capture lines are solved exactly (quadratics). Circles (jaw points,
 * other balls) are solved exactly on rolling segments and by fine sampling + bisection on the
 * short sliding arcs (step ≤ R/4, so a grazing contact can be missed by < 0.1 mm of overlap).
 */

export interface BallMotionState {
  readonly p: Vec2;
  readonly v: Vec2;
  /** Rolling-equivalent spin velocity (w = v is natural roll). */
  readonly w: Vec2;
}

export interface MotionSegment {
  readonly kind: 'slide' | 'roll';
  readonly start: BallMotionState;
  /** Constant linear acceleration, mm/s². */
  readonly acc: Vec2;
  /** Constant rate of change of w, mm/s². */
  readonly spinAcc: Vec2;
  /** Time actually travelled on this segment (up to the event that ended it). */
  readonly duration: number;
}

export type StopReason = 'rest' | 'pocket' | 'ball' | 'cushion-limit';

export interface BallRun {
  readonly segments: readonly MotionSegment[];
  /** Polyline of the path, dense on curved (sliding) parts. */
  readonly points: readonly Vec2[];
  /** State when the simulation stopped. */
  readonly end: BallMotionState;
  readonly stop: StopReason;
  readonly pocketId: PocketId | null;
  readonly hitBallId: BallId | null;
  readonly cushions: number;
}

export interface SimulateOptions {
  readonly maxCushions?: number;
}

type EventKind =
  | { readonly kind: 'rail'; readonly normal: Vec2 }
  | { readonly kind: 'jaw'; readonly centre: Vec2 }
  | { readonly kind: 'ball'; readonly id: BallId }
  | { readonly kind: 'pocket'; readonly id: PocketId };

interface Found {
  t: number;
  ev: EventKind | null;
}

const POINT_SPACING_MM = 8;
const MIN_SPEED = 1e-3;

const at = (s: BallMotionState, acc: Vec2, t: number): Vec2 => ({
  x: s.p.x + s.v.x * t + 0.5 * acc.x * t * t,
  y: s.p.y + s.v.y * t + 0.5 * acc.y * t * t,
});

function advance(seg: MotionSegment, t: number): BallMotionState {
  const { start, acc, spinAcc } = seg;
  return {
    p: at(start, acc, t),
    v: { x: start.v.x + acc.x * t, y: start.v.y + acc.y * t },
    w: { x: start.w.x + spinAcc.x * t, y: start.w.y + spinAcc.y * t },
  };
}

function nextSegment(s: BallMotionState, table: TableSpec): MotionSegment | null {
  const ux = s.v.x - s.w.x;
  const uy = s.v.y - s.w.y;
  const slip = Math.hypot(ux, uy);
  const speed = Math.hypot(s.v.x, s.v.y);
  if (slip > 1e-6 + 1e-9 * speed) {
    const a = table.cloth.muSlide * GRAVITY_MM_S2;
    const sx = ux / slip;
    const sy = uy / slip;
    return {
      kind: 'slide',
      start: s,
      acc: { x: -a * sx, y: -a * sy },
      spinAcc: { x: 2.5 * a * sx, y: 2.5 * a * sy },
      duration: (2 * slip) / (7 * a),
    };
  }
  if (speed <= MIN_SPEED) return null;
  const r = table.cloth.muRoll * GRAVITY_MM_S2;
  const acc = { x: (-r * s.v.x) / speed, y: (-r * s.v.y) / speed };
  return { kind: 'roll', start: { ...s, w: s.v }, acc, spinAcc: acc, duration: speed / r };
}

/** Earliest entry time into the circle (centre, radius) on [0, T], or null. */
function circleEntry(seg: MotionSegment, T: number, centre: Vec2, radius: number): number | null {
  const { start, acc } = seg;
  const p0 = start.p;
  const dx0 = p0.x - centre.x;
  const dy0 = p0.y - centre.y;
  const end = at(start, acc, T);
  const accLen = Math.hypot(acc.x, acc.y);
  const sag = seg.kind === 'slide' ? (accLen * T * T) / 8 : 0;
  if (pointSegmentDistance(centre, p0, end) > radius + sag + TOUCH_EPS) return null;
  const approaching = dx0 * start.v.x + dy0 * start.v.y < 0;
  const g0 = dx0 * dx0 + dy0 * dy0 - radius * radius;
  if (g0 <= TOUCH_EPS && approaching) return 0;
  if (seg.kind === 'roll') {
    // Straight line: p = p₀ + ê·s(t), s(t) = |v₀|t − ½kt², exact.
    const v0 = Math.hypot(start.v.x, start.v.y);
    const ex = start.v.x / v0;
    const ey = start.v.y / v0;
    const b = dx0 * ex + dy0 * ey;
    // Overlapping (and not approaching) or heading away: no entry.
    if (g0 <= 0 || b >= 0) return null;
    // The prefilter guarantees the chord p₀→p(T) meets the circle, so the roots are real and
    // the entry lies within the segment; the clamps only absorb rounding.
    const s = -b - Math.sqrt(Math.max(0, b * b - g0));
    const t = (2 * s) / (v0 + Math.sqrt(Math.max(0, v0 * v0 - 2 * accLen * s)));
    return Math.min(t, T);
  }
  const g = (t: number): number => {
    const q = at(start, acc, t);
    const dx = q.x - centre.x;
    const dy = q.y - centre.y;
    return dx * dx + dy * dy - radius * radius;
  };
  const arc = Math.hypot(start.v.x, start.v.y) * T + 0.5 * accLen * T * T;
  const n = Math.min(256, Math.max(8, Math.ceil(arc / (radius / 8))));
  let prevT = 0;
  let prevPositive = g0 > 0;
  for (let i = 1; i <= n; i++) {
    const t = (T * i) / n;
    const gi = g(t);
    if (prevPositive && gi <= 0) {
      let lo = prevT;
      let hi = t;
      for (let k = 0; k < 48; k++) {
        const mid = 0.5 * (lo + hi);
        if (g(mid) > 0) lo = mid;
        else hi = mid;
      }
      return hi;
    }
    prevPositive = gi > 0;
    prevT = t;
  }
  return null;
}

function findEvent(seg: MotionSegment, geom: TableGeometry, obstacles: readonly BallPos[]): Found {
  const { start, acc } = seg;
  const T = seg.duration;
  const found: Found = { t: T, ev: null };
  const consider = (t: number | null, ev: EventKind): void => {
    if (t === null) return;
    // An event exactly at the end of the segment still beats "no event".
    if (found.ev === null ? t <= found.t : t < found.t) {
      found.t = t;
      found.ev = ev;
    }
  };
  for (const rail of geom.rails) {
    const n = rail.inward;
    const c0 = (start.p.x - rail.a.x) * n.x + (start.p.y - rail.a.y) * n.y;
    const t = firstDownCrossing(
      c0,
      start.v.x * n.x + start.v.y * n.y,
      0.5 * (acc.x * n.x + acc.y * n.y),
      T,
    );
    if (t === null) continue;
    const q = at(start, acc, t);
    const lateral = (q.x - rail.a.x) * rail.tangent.x + (q.y - rail.a.y) * rail.tangent.y;
    if (lateral >= 0 && lateral <= rail.length) consider(t, { kind: 'rail', normal: n });
  }
  for (const cap of geom.captures) {
    const { pocket } = cap;
    const n = pocket.inward;
    const c0 =
      (start.p.x - pocket.mouth.x) * n.x + (start.p.y - pocket.mouth.y) * n.y - cap.captureDepth;
    const t = firstDownCrossing(
      c0,
      start.v.x * n.x + start.v.y * n.y,
      0.5 * (acc.x * n.x + acc.y * n.y),
      T,
    );
    if (t === null) continue;
    const q = at(start, acc, t);
    const lateral = (q.x - pocket.mouth.x) * cap.tangent.x + (q.y - pocket.mouth.y) * cap.tangent.y;
    if (Math.abs(lateral) <= pocket.width / 2) consider(t, { kind: 'pocket', id: pocket.id });
  }
  for (const jaw of geom.jaws) {
    consider(circleEntry(seg, found.t, jaw, geom.ballRadius), { kind: 'jaw', centre: jaw });
  }
  for (const ball of obstacles) {
    consider(circleEntry(seg, found.t, ball, 2 * geom.ballRadius), { kind: 'ball', id: ball.id });
  }
  return found;
}

function pushPoints(points: Vec2[], seg: MotionSegment, t: number): void {
  if (seg.kind === 'slide' && t > 0) {
    const speed = Math.hypot(seg.start.v.x, seg.start.v.y);
    const arc = speed * t + 0.5 * Math.hypot(seg.acc.x, seg.acc.y) * t * t;
    const n = Math.min(48, Math.max(4, Math.ceil(arc / POINT_SPACING_MM)));
    for (let i = 1; i < n; i++) points.push(at(seg.start, seg.acc, (t * i) / n));
  }
  points.push(at(seg.start, seg.acc, t));
}

/** Kinetic energy per unit mass ×2 (translation + rotation, I = 2/5·mR²): v² + (2/5)·w². */
export function ballEnergy(v: Vec2, w: Vec2): number {
  return v.x * v.x + v.y * v.y + 0.4 * (w.x * w.x + w.y * w.y);
}

/**
 * Reflect off a cushion: v_n ← −e·v_n, v_t ← τ·v_t, then the ball rolls (w ← v). Forcing
 * w ← v can add rotational energy when a ball with little spin grazes a rail, so the outgoing
 * speed is capped to keep the total energy from increasing.
 */
function bounce(s: BallMotionState, normal: Vec2, table: TableSpec): BallMotionState {
  const vn = s.v.x * normal.x + s.v.y * normal.y;
  const e = table.cushion.restitution;
  const tau = table.cushion.tangential;
  const vtx = s.v.x - vn * normal.x;
  const vty = s.v.y - vn * normal.y;
  const v = { x: -e * vn * normal.x + tau * vtx, y: -e * vn * normal.y + tau * vty };
  const before = ballEnergy(s.v, s.w);
  const after = ballEnergy(v, v);
  const k = after > before ? Math.sqrt(before / after) : 1;
  const out = { x: v.x * k, y: v.y * k };
  return { p: s.p, v: out, w: out };
}

/**
 * Simulate one ball from `initial` until it rests, is captured by a pocket, touches one of
 * `obstacles` (it stops there: the caller decides what a contact means), or reaches the
 * cushion limit (default 8).
 */
export function simulateBall(
  table: TableSpec,
  initial: BallMotionState,
  obstacles: readonly BallPos[],
  options: SimulateOptions = {},
): BallRun {
  const geom = tableGeometry(table);
  const maxCushions = options.maxCushions ?? MAX_CUSHIONS;
  const segments: MotionSegment[] = [];
  const points: Vec2[] = [initial.p];
  let state = initial;
  let cushions = 0;
  for (;;) {
    const seg = nextSegment(state, table);
    if (seg === null) {
      return {
        segments,
        points,
        end: state,
        stop: 'rest',
        pocketId: null,
        hitBallId: null,
        cushions,
      };
    }
    const { t, ev } = findEvent(seg, geom, obstacles);
    segments.push({ ...seg, duration: t });
    pushPoints(points, seg, t);
    const reached = advance(seg, t);
    if (ev === null) {
      // End of the slide (snap to exact rolling) or end of the roll (rest).
      state =
        seg.kind === 'slide'
          ? { p: reached.p, v: reached.v, w: reached.v }
          : { p: reached.p, v: { x: 0, y: 0 }, w: { x: 0, y: 0 } };
      continue;
    }
    const base = { segments, points, end: reached, cushions };
    if (ev.kind === 'pocket') return { ...base, stop: 'pocket', pocketId: ev.id, hitBallId: null };
    if (ev.kind === 'ball') return { ...base, stop: 'ball', pocketId: null, hitBallId: ev.id };
    let normal: Vec2;
    let p: Vec2;
    if (ev.kind === 'rail') {
      normal = ev.normal;
      p = reached.p;
    } else {
      const dx = reached.p.x - ev.centre.x;
      const dy = reached.p.y - ev.centre.y;
      const d = Math.hypot(dx, dy);
      normal = { x: dx / d, y: dy / d };
      p = {
        x: ev.centre.x + normal.x * geom.ballRadius,
        y: ev.centre.y + normal.y * geom.ballRadius,
      };
    }
    state = bounce({ ...reached, p }, normal, table);
    cushions++;
    if (cushions >= maxCushions) {
      return {
        segments,
        points,
        end: state,
        stop: 'cushion-limit',
        pocketId: null,
        hitBallId: null,
        cushions,
      };
    }
  }
}
