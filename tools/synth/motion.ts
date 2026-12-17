/**
 * Synthetic motion sequences for Phase 6 (docs/SPEC.md §6.8, §14): a cut shot simulated with
 * the engine physics-lite (cue ball → object ball → pocket, collisions with resting balls
 * resolved as equal-mass impacts without throw), rendered at 60 fps with motion blur from
 * sub-frame samples.
 *
 * Rendering is incremental: one full ray-traced frame of the rest state, then per frame only
 * the pixels around balls that moved during the exposure (their silhouette, contact shadows
 * and ambient occlusion) are re-traced, `subSamples` times at sub-frame times with 2 × 2
 * spatial jitter, and averaged. Fresh sensor noise per frame. Rolling shutter is not modelled
 * (see docs/TODO.md: for straight constant-velocity motion it moves samples along the line,
 * not off it, so the direction fit is unaffected).
 */
import { simulateBall, type BallMotionState, type BallRun } from '../../src/engine/physics/simulate.ts';
import { computePockets, type PocketId } from '../../src/engine/table/pockets.ts';
import type { BallId, BallPos, Vec2 } from '../../src/engine/types.ts';
import { mat3Mul, project, rodrigues, v3, type Mat3 } from '../../src/vision/rectify/cameraModel.ts';
import { applyPost } from './post.ts';
import { createTracer, renderScene } from './render.ts';
import { mulberry32, type Rng } from './rng.ts';
import { randomScene, type RandomSceneOptions, type SynthBall, type SynthScene } from './scene.ts';

/** One ball's motion: a sequence of runs (engine segments) starting at given times. */
interface Run {
  readonly t0: number;
  readonly run: BallRun;
  readonly duration: number;
}

export interface BallTimeline {
  readonly id: BallId;
  readonly start: Vec2;
  readonly orientation: Mat3;
  readonly runs: readonly Run[];
  /** Time the ball dropped into a pocket (removed from the scene), or null. */
  readonly pocketedAt: number | null;
}

export interface BallAt {
  readonly x: number;
  readonly y: number;
  readonly onTable: boolean;
  /** Distance travelled since the start, mm. */
  readonly travelled: number;
  /** Unit direction of the current motion (or the last one). */
  readonly dir: Vec2;
}

function runDuration(r: BallRun): number {
  return r.segments.reduce((a, s) => a + s.duration, 0);
}

/** Position of a ball at time t (s). */
export function ballAt(tl: BallTimeline, t: number): BallAt {
  let p = tl.start;
  let travelled = 0;
  let dir: Vec2 = { x: 1, y: 0 };
  for (const r of tl.runs) {
    if (t < r.t0) break;
    let tt = t - r.t0;
    for (const seg of r.run.segments) {
      const d = Math.min(tt, seg.duration);
      const s = seg.start;
      const np = {
        x: s.p.x + s.v.x * d + 0.5 * seg.acc.x * d * d,
        y: s.p.y + s.v.y * d + 0.5 * seg.acc.y * d * d,
      };
      const step = Math.hypot(np.x - s.p.x, np.y - s.p.y);
      if (step > 1e-9) dir = { x: (np.x - s.p.x) / step, y: (np.y - s.p.y) / step };
      travelled += step;
      p = np;
      tt -= d;
      if (tt <= 0) break;
    }
  }
  const onTable = tl.pocketedAt === null || t < tl.pocketedAt;
  return { x: p.x, y: p.y, onTable, travelled, dir };
}

export interface ShotTruth {
  readonly cueId: 0;
  readonly objectId: BallId;
  /** First ball the cue ball touched (the planned object ball unless something interfered). */
  readonly firstContactId: BallId | null;
  /** Actual object-ball departure direction (line of centres at contact), radians. */
  readonly objectDirRad: number;
  readonly targetPocket: PocketId;
  /** Signed aim error built into the shot, degrees (+ overcut). */
  readonly aimErrorDeg: number;
  /** Planned cut angle (cue direction vs direction to the pocket aim point), radians. */
  readonly cutAngleRad: number;
  readonly contactTime: number | null;
  readonly cueSpeed: number;
  readonly pocketed: readonly BallId[];
  /** Time after which nothing moves, s. */
  readonly endTime: number;
}

export interface MotionShot {
  /** Scene with every ball at its rest position before the shot. */
  readonly scene: SynthScene;
  readonly timelines: readonly BallTimeline[];
  readonly truth: ShotTruth;
}

export interface CutShotOptions extends RandomSceneOptions {
  readonly kind?: 'overhead' | 'angled';
  /** Max |cut angle|, degrees (default 45). */
  readonly maxCutDeg?: number;
  /** Aim error SD, degrees (default 1.5). */
  readonly aimSdDeg?: number;
  /** Cue speed range, mm/s (default [1200, 3200]). */
  readonly speed?: readonly [number, number];
  /** Extra resting balls (default 2-4). */
  readonly distractors?: number;
}

const rot2 = (v: Vec2, a: number): Vec2 => ({
  x: v.x * Math.cos(a) - v.y * Math.sin(a),
  y: v.x * Math.sin(a) + v.y * Math.cos(a),
});

function segDist(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  const f = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2)) : 0;
  return Math.hypot(p.x - a.x - f * abx, p.y - a.y - f * aby);
}

/**
 * Simulate all balls from a cue strike: event loop over runs of moving balls against the
 * balls at rest at that moment (moving balls ignore each other).
 */
function simulateShot(
  scene: SynthScene,
  cueStrike: BallMotionState,
): { timelines: BallTimeline[]; firstContact: { id: BallId; t: number; n: Vec2 } | null } {
  const table = scene.table;
  const runs = new Map<BallId, Run[]>();
  const pos = new Map<BallId, Vec2>(scene.balls.map((b) => [b.id, { x: b.x, y: b.y }]));
  const pocketedAt = new Map<BallId, number>();
  const busyUntil = new Map<BallId, number>();
  let firstContact: { id: BallId; t: number; n: Vec2 } | null = null;
  const queue: { id: BallId; t0: number; state: BallMotionState }[] = [{ id: 0, t0: 0, state: cueStrike }];
  let guard = 0;
  while (queue.length > 0 && guard++ < 12) {
    queue.sort((a, b) => a.t0 - b.t0);
    const job = queue.shift();
    if (!job) break;
    const obstacles: BallPos[] = [];
    for (const [id, p] of pos) {
      if (id === job.id || pocketedAt.has(id)) continue;
      if ((busyUntil.get(id) ?? -1) > job.t0) continue; // moving: ignored
      obstacles.push({ id, x: p.x, y: p.y });
    }
    const run = simulateBall(table, job.state, obstacles);
    const duration = runDuration(run);
    const list = runs.get(job.id) ?? [];
    list.push({ t0: job.t0, run, duration });
    runs.set(job.id, list);
    const tEnd = job.t0 + duration;
    busyUntil.set(job.id, tEnd);
    pos.set(job.id, run.end.p);
    if (run.stop === 'pocket') pocketedAt.set(job.id, tEnd);
    if (run.stop === 'ball' && run.hitBallId !== null) {
      const h = run.hitBallId;
      const hp = pos.get(h) as Vec2;
      const p = run.end.p;
      const d = Math.hypot(hp.x - p.x, hp.y - p.y);
      const n = { x: (hp.x - p.x) / d, y: (hp.y - p.y) / d };
      const vn = run.end.v.x * n.x + run.end.v.y * n.y;
      const vh = { x: vn * n.x, y: vn * n.y };
      if (job.id === 0 && firstContact === null) firstContact = { id: h, t: tEnd, n };
      queue.push({ id: h, t0: tEnd, state: { p: hp, v: vh, w: { x: 0, y: 0 } } });
      queue.push({
        id: job.id,
        t0: tEnd,
        state: { p, v: { x: run.end.v.x - vh.x, y: run.end.v.y - vh.y }, w: run.end.w },
      });
    }
  }
  const timelines = scene.balls.map((b) => ({
    id: b.id,
    start: { x: b.x, y: b.y },
    orientation: b.orientation,
    runs: runs.get(b.id) ?? [],
    pocketedAt: pocketedAt.get(b.id) ?? null,
  }));
  return { timelines, firstContact };
}

/** A seeded random cut shot with a known aim error. */
export function planCutShot(seed: number, opts: CutShotOptions = {}): MotionShot {
  const rng: Rng = mulberry32(seed ^ 0x9e3779b9);
  const base = randomScene(seed, opts.kind ?? 'overhead', {
    width: 960,
    height: 540,
    ...opts,
    ballCount: 16,
    post: { jpegQuality: null, blurSigma: 0, ...opts.post },
  });
  const table = base.table;
  const R = table.ballRadius;
  const hx = table.length / 2;
  const hy = table.width / 2;
  const pockets = computePockets(table);
  const maxCut = ((opts.maxCutDeg ?? 45) * Math.PI) / 180;
  const aimSd = opts.aimSdDeg ?? 1.5;
  const [v0, v1] = opts.speed ?? [1200, 3200];
  const pool = base.balls.filter((b) => b.id !== 0);
  const cueOrient = base.balls.find((b) => b.id === 0)?.orientation ?? [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const inside = (p: Vec2, m: number): boolean => Math.abs(p.x) <= hx - m && Math.abs(p.y) <= hy - m;
  for (let attempt = 0; attempt < 500; attempt++) {
    const o = { x: rng.uniform(-hx + 150, hx - 150), y: rng.uniform(-hy + 150, hy - 150) };
    const pocket = rng.pick(pockets);
    const toAim = { x: pocket.aim.x - o.x, y: pocket.aim.y - o.y };
    const dist = Math.hypot(toAim.x, toAim.y);
    if (dist < 300) continue;
    // Approach angle into the pocket must be makeable.
    const psi = Math.acos(Math.max(-1, Math.min(1, -(toAim.x * pocket.inward.x + toAim.y * pocket.inward.y) / dist)));
    if (psi > (pocket.kind === 'corner' ? 40 : 30) * (Math.PI / 180)) continue;
    const ideal = { x: toAim.x / dist, y: toAim.y / dist };
    const phi = rng.uniform(0, maxCut);
    const side = rng.chance(0.5) ? 1 : -1;
    const err = Math.max(-4, Math.min(4, aimSd * rng.normal()));
    const dOb = rot2(ideal, (side * err * Math.PI) / 180);
    const c = rot2(ideal, -side * phi);
    const ghost = { x: o.x - 2 * R * dOb.x, y: o.y - 2 * R * dOb.y };
    const dc = rng.uniform(250, 1000);
    const cue = { x: ghost.x - dc * c.x, y: ghost.y - dc * c.y };
    if (!inside(cue, R + 30)) continue;
    const obEnd = { x: o.x + dOb.x * (dist - R), y: o.y + dOb.y * (dist - R) };
    const tangent = rot2(dOb, side * (Math.PI / 2));
    const cueAfter = { x: ghost.x + tangent.x * 700, y: ghost.y + tangent.y * 700 };
    const obj = pool[rng.int(0, pool.length - 1)] as SynthBall;
    const balls: SynthBall[] = [
      { id: 0, x: cue.x, y: cue.y, orientation: cueOrient },
      { id: obj.id, x: o.x, y: o.y, orientation: obj.orientation },
    ];
    const nDis = opts.distractors ?? rng.int(2, 4);
    for (const b of rng.shuffle(pool.filter((p) => p.id !== obj.id))) {
      if (balls.length >= 2 + nDis) break;
      const p = { x: rng.uniform(-hx + R + 5, hx - R - 5), y: rng.uniform(-hy + R + 5, hy - R - 5) };
      const clear =
        segDist(p, cue, ghost) > 4 * R &&
        segDist(p, o, obEnd) > 4 * R &&
        segDist(p, ghost, cueAfter) > 3 * R &&
        balls.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 3 * R);
      if (clear) balls.push({ id: b.id, x: p.x, y: p.y, orientation: b.orientation });
    }
    const scene: SynthScene = { ...base, balls, occluders: [] };
    const speed = rng.uniform(v0, v1);
    const { timelines, firstContact } = simulateShot(scene, {
      p: cue,
      v: { x: c.x * speed, y: c.y * speed },
      w: { x: 0, y: 0 },
    });
    if (!firstContact || firstContact.id !== obj.id) continue;
    const endTime = Math.max(
      0,
      ...timelines.map((tl) => {
        const last = tl.runs.at(-1);
        return last ? last.t0 + last.duration : 0;
      }),
    );
    const objDir = Math.atan2(firstContact.n.y, firstContact.n.x);
    return {
      scene,
      timelines,
      truth: {
        cueId: 0,
        objectId: obj.id,
        firstContactId: firstContact.id,
        objectDirRad: objDir,
        targetPocket: pocket.id,
        aimErrorDeg: err,
        cutAngleRad: phi,
        contactTime: firstContact.t,
        cueSpeed: speed,
        pocketed: timelines.filter((tl) => tl.pocketedAt !== null).map((tl) => tl.id),
        endTime,
      },
    };
  }
  throw new Error(`no valid cut shot for seed ${seed}`);
}

export interface MotionRenderOptions {
  readonly fps?: number;
  /** Exposure time, s (default 1/120). */
  readonly exposure?: number;
  /** Sub-frame samples per exposure (default 4). */
  readonly subSamples?: number;
}

export interface MotionFrame {
  readonly index: number;
  /** Capture time (start of exposure), s. */
  readonly t: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}

/** Scene with the balls where they are at time t (pocketed balls removed, rolled orientation). */
export function sceneAt(shot: MotionShot, t: number): SynthScene {
  const balls: SynthBall[] = [];
  const R = shot.scene.table.ballRadius;
  for (const tl of shot.timelines) {
    const b = ballAt(tl, t);
    if (!b.onTable) continue;
    let orientation = tl.orientation;
    if (b.travelled > 0) {
      const ang = b.travelled / R;
      orientation = mat3Mul(rodrigues(v3(-b.dir.y * ang, b.dir.x * ang, 0)), tl.orientation);
    }
    balls.push({ id: tl.id, x: b.x, y: b.y, orientation });
  }
  return { ...shot.scene, balls };
}

/**
 * Incremental renderer of a motion shot. Frames must be requested in increasing order
 * (index 0 = the strike; negative indices are pre-roll still frames).
 */
export class MotionRenderer {
  private readonly shot: MotionShot;
  private readonly fps: number;
  private readonly exposure: number;
  private readonly sub: number;
  private readonly W: number;
  private readonly H: number;
  /** Linear-light image of the state at the end of the previous exposure. */
  private readonly state: Float32Array;
  private prevEnd: number;
  readonly baseRenderMs: number;
  tracedPixels = 0;

  constructor(shot: MotionShot, opts: MotionRenderOptions = {}) {
    this.shot = shot;
    this.fps = opts.fps ?? 60;
    this.exposure = opts.exposure ?? 1 / 120;
    this.sub = opts.subSamples ?? 4;
    const f = renderScene(sceneAt(shot, -1), { keepLinear: true });
    this.baseRenderMs = f.renderMs;
    this.W = f.width;
    this.H = f.height;
    this.state = f.linear as Float32Array;
    this.prevEnd = -1;
  }

  /** Pixel box covering a ball at p with its shadows and ambient occlusion. */
  private ballBox(p: Vec2): { u0: number; v0: number; u1: number; v1: number } | null {
    const sc = this.shot.scene;
    const R = sc.table.ballRadius;
    let x0 = p.x - 3 * R;
    let x1 = p.x + 3 * R;
    let y0 = p.y - 3 * R;
    let y1 = p.y + 3 * R;
    for (const l of sc.lights) {
      const z = 2 * R;
      const f = z / (l.centre.z - z);
      const sx = p.x + (p.x - l.centre.x) * f;
      const sy = p.y + (p.y - l.centre.y) * f;
      const m = (R + (l.radius * z) / l.centre.z) * (l.centre.z / (l.centre.z - z)) + R + 4;
      x0 = Math.min(x0, sx - m);
      x1 = Math.max(x1, sx + m);
      y0 = Math.min(y0, sy - m);
      y1 = Math.max(y1, sy + m);
    }
    const { K, pose } = sc.camera;
    let u0 = Infinity;
    let v0 = Infinity;
    let u1 = -Infinity;
    let v1 = -Infinity;
    for (const z of [0, 2 * R]) {
      for (const [x, y] of [
        [x0, y0],
        [x1, y0],
        [x0, y1],
        [x1, y1],
      ] as const) {
        const q = project(K, pose, v3(x, y, z));
        if (!q) continue;
        u0 = Math.min(u0, q.u);
        v0 = Math.min(v0, q.v);
        u1 = Math.max(u1, q.u);
        v1 = Math.max(v1, q.v);
      }
    }
    if (!Number.isFinite(u0)) return null;
    const box = {
      u0: Math.max(0, Math.floor(u0) - 1),
      v0: Math.max(0, Math.floor(v0) - 1),
      u1: Math.min(this.W - 1, Math.ceil(u1) + 1),
      v1: Math.min(this.H - 1, Math.ceil(v1) + 1),
    };
    return box.u0 <= box.u1 && box.v0 <= box.v1 ? box : null;
  }

  frame(index: number): MotionFrame {
    const t = index / this.fps;
    const tEnd = t + this.exposure;
    const W = this.W;
    const H = this.H;
    // Sub-sample times: the last one is the end of the exposure (it becomes the new state).
    const times = Array.from({ length: this.sub }, (_, s) => t + (this.exposure * (s + 1)) / this.sub);
    // Dirty pixels: around every ball that moved since the end of the previous exposure.
    const dirty = new Uint8Array(W * H);
    let any = false;
    const checkTimes = [this.prevEnd, ...times];
    for (const tl of this.shot.timelines) {
      const ps = checkTimes.map((tt) => ballAt(tl, tt));
      const p0 = ps[0] as BallAt;
      const moved = ps.some((p) => p.onTable !== p0.onTable || Math.hypot(p.x - p0.x, p.y - p0.y) > 1e-3);
      if (!moved) continue;
      // Sample the path densely enough that consecutive boxes overlap.
      const R = this.shot.scene.table.ballRadius;
      const tA = this.prevEnd;
      const n = Math.max(2, Math.ceil(Math.hypot((ps.at(-1) as BallAt).x - p0.x, (ps.at(-1) as BallAt).y - p0.y) / R) + 1);
      for (let k = 0; k <= n; k++) {
        const p = ballAt(tl, tA + ((tEnd - tA) * k) / n);
        const box = this.ballBox(p);
        if (!box) continue;
        any = true;
        for (let v = box.v0; v <= box.v1; v++) dirty.fill(1, v * W + box.u0, v * W + box.u1 + 1);
      }
    }
    const out = new Float32Array(this.state);
    if (any) {
      const idx: number[] = [];
      for (let i = 0; i < W * H; i++) if (dirty[i]) idx.push(i);
      this.tracedPixels += idx.length * this.sub;
      const acc = new Float32Array(idx.length * 3);
      const px = new Float64Array(3);
      const jitter = [
        [-0.25, -0.25],
        [0.25, 0.25],
        [0.25, -0.25],
        [-0.25, 0.25],
      ] as const;
      times.forEach((tt, s) => {
        const tracer = createTracer(sceneAt(this.shot, tt));
        const last = s === times.length - 1;
        const [ju, jv] = last ? [0, 0] : (jitter[s % 4] as readonly [number, number]);
        for (let k = 0; k < idx.length; k++) {
          const i = idx[k] as number;
          const u = i % W;
          const v = (i - u) / W;
          tracer.sample(u + ju, v + jv, px, false);
          acc[k * 3] = (acc[k * 3] as number) + (px[0] as number);
          acc[k * 3 + 1] = (acc[k * 3 + 1] as number) + (px[1] as number);
          acc[k * 3 + 2] = (acc[k * 3 + 2] as number) + (px[2] as number);
          if (last) {
            this.state[i * 3] = px[0] as number;
            this.state[i * 3 + 1] = px[1] as number;
            this.state[i * 3 + 2] = px[2] as number;
          }
        }
      });
      const inv = 1 / this.sub;
      for (let k = 0; k < idx.length; k++) {
        const i = idx[k] as number;
        out[i * 3] = (acc[k * 3] as number) * inv;
        out[i * 3 + 1] = (acc[k * 3 + 1] as number) * inv;
        out[i * 3 + 2] = (acc[k * 3 + 2] as number) * inv;
      }
    }
    this.prevEnd = tEnd;
    const sc = this.shot.scene;
    const rgba = applyPost(out, W, H, sc.post, sc.camera.K, false, ((sc.seed ?? 0) * 7919 + index * 104729) >>> 0);
    return { index, t, width: W, height: H, rgba };
  }
}
