/**
 * Phase 6 ball tracker on low-res rectified frames (SPEC §6.8).
 *
 * - Foreground: per-pixel RGB L1 distance to the pre-shot background (the last rest frame with
 *   the balls inpainted), thresholded at an adaptive noise level and majority-filtered, then
 *   connected components. Components touching the rail band (arms) or shaped like a cue stick
 *   are occluders and never measure a ball.
 * - Identity by origin: one track per rest ball, started at its rest position with its ID.
 * - Association: constant-velocity Kalman prediction per track, Hungarian assignment of tracks
 *   to component "slots" (a component offers as many slots as balls it could contain), then
 *   components shared by several tracks are split by nearest predicted centre (a few Lloyd
 *   iterations), which separates touching balls at contact.
 * - Physics gate: a resting non-cue ball may only start moving away from a moving ball next to
 *   it (this prevents the classic identity swap on a stun shot, where the cue ball stops where
 *   the object ball was and the object ball runs on along the cue ball's predicted path).
 * - Each measurement keeps the blob's second-moment streak axis (motion blur is signal).
 */
import type { TableSpec } from '../../engine/table/spec.ts';
import type { BallId, Vec2 } from '../../engine/types.ts';
import { solveAssignment } from '../identify/hungarian.ts';
import { rectToTable, tableToRect, type RectifiedGeometry } from '../rectify/lut.ts';
import { sampleSilhouette, type SilhouetteGrid } from '../rectify/silhouette.ts';
import { analyzeShot, type TrackData, type TrackSample } from './analyze.ts';
import { ballRegion, inpaintRegions } from './background.ts';
import { labelComponents, majorityFilter, momentsOf, type Component } from './components.ts';
import { CvKalman, type KalmanOptions } from './kalman.ts';
import { isOccluderComponent } from './occluder.ts';
import type { ShotTracking } from '../live/types.ts';

export interface RestBall {
  readonly id: BallId | null;
  readonly x: number;
  readonly y: number;
}

export interface TrackerMasks {
  /** Where balls can be (playing surface + pocket mouths). */
  readonly roi: Uint8Array;
  readonly roiIdx: Int32Array;
  /** Rail band: changes here belong to people. */
  readonly band: Uint8Array;
}

export interface TrackerInit {
  readonly table: TableSpec;
  readonly geometry: RectifiedGeometry;
  readonly masks: TrackerMasks;
  readonly silhouette: SilhouetteGrid | null;
  readonly restBalls: readonly RestBall[];
  /** Low-res RGBA of the rest frame the balls were detected in. */
  readonly restRgba: Uint8Array;
}

interface Track {
  readonly id: BallId | null;
  readonly rest: Vec2;
  readonly kf: CvKalman;
  /** Measured centroid minus true position at rest (shadow / shading bias), mm. */
  bias: Vec2;
  departed: boolean;
  ended: boolean;
  missed: number;
  lastMeas: { t: number; x: number; y: number } | null;
  readonly samples: TrackSample[];
}

interface Blob {
  readonly comp: Component;
  /** Centroid, table mm (before bias correction). */
  readonly x: number;
  readonly y: number;
  /** Equivalent radius, mm. */
  readonly r: number;
  readonly slots: number;
}

const KALMAN: KalmanOptions = { q: 2e7, measSigma: 2.5, posSigma0: 2, velSigma0: 30 };
const BIG = 1e9;

export class ShotTracker {
  private readonly init: TrackerInit;
  private readonly bg: Uint8Array;
  private readonly tracks: Track[];
  private readonly w: number;
  private readonly h: number;
  private readonly s: number;
  private readonly R: number;
  /** Expected single-ball blob area, px. */
  private readonly a1: number;
  private lastT: number | null = null;
  private frameCount = 0;
  /** Union of occluder pixels seen, for diagnostics. */
  occluderFrames = 0;

  constructor(init: TrackerInit) {
    this.init = init;
    const g = init.geometry;
    this.w = g.width;
    this.h = g.height;
    this.s = g.pxPerMm;
    this.R = init.table.ballRadius;
    this.a1 = Math.PI * (this.R * this.s) ** 2 * 1.2;
    const regions = init.restBalls.map((b) => ballRegion(g, init.silhouette, this.R, b, 0.7 * this.R));
    this.bg = inpaintRegions(init.restRgba, this.w, this.h, regions);
    this.tracks = init.restBalls.map((b) => ({
      id: b.id,
      rest: { x: b.x, y: b.y },
      kf: new CvKalman(b.x, b.y, KALMAN),
      bias: { x: 0, y: 0 },
      departed: false,
      ended: false,
      missed: 0,
      lastMeas: null,
      samples: [],
    }));
    this.measureRestBias();
  }

  /** Frames processed so far. */
  get frames(): number {
    return this.frameCount;
  }

  /** Foreground components of a frame versus the background. */
  private foreground(rgba: Uint8Array): { comps: Component[]; labels: Int32Array; weight: Float32Array } {
    const { roiIdx, band } = this.init.masks;
    const bg = this.bg;
    const n = this.w * this.h;
    const d = new Uint16Array(n);
    const hist = new Int32Array(766);
    // Band pixels are included so that arms reaching in form components touching the band.
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const v =
        Math.abs((rgba[p] as number) - (bg[p] as number)) +
        Math.abs((rgba[p + 1] as number) - (bg[p + 1] as number)) +
        Math.abs((rgba[p + 2] as number) - (bg[p + 2] as number));
      d[i] = v;
    }
    for (let k = 0; k < roiIdx.length; k++) {
      const v = d[roiIdx[k] as number] as number;
      hist[v] = (hist[v] as number) + 1;
    }
    let acc = 0;
    let med = 0;
    for (let v = 0; v < 766; v++) {
      acc += hist[v] as number;
      if (acc >= roiIdx.length / 2) {
        med = v;
        break;
      }
    }
    const tau = Math.max(24, 3.5 * med + 8);
    const mask = new Uint8Array(n);
    const weight = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = d[i] as number;
      if (v > tau) {
        mask[i] = 1;
        weight[i] = Math.min(1, (v - tau) / tau + 0.25);
      }
    }
    const filtered = majorityFilter(mask, this.w, this.h).mask;
    const { labels, components } = labelComponents(filtered, this.w, this.h, {
      weight,
      band,
      minArea: Math.max(4, Math.round(0.15 * this.a1)),
    });
    return { comps: components, labels, weight };
  }

  private toTable(u: number, v: number): Vec2 {
    return rectToTable(this.init.geometry, u, v);
  }

  /** Silhouette-corrected table position of a blob centroid at (u, v). */
  private corrected(u: number, v: number): Vec2 {
    const p = this.toTable(u, v);
    const sil = this.init.silhouette;
    if (!sil) return p;
    const e = sampleSilhouette(sil, p.x, p.y);
    return { x: p.x - e.dx, y: p.y - e.dy };
  }

  private measureRestBias(): void {
    const { comps, labels, weight } = this.foreground(this.init.restRgba);
    const ballComps = comps.filter((c) => c.band < 3);
    const blobs = ballComps.map((c) => this.blobOf(c));
    for (const b of blobs) {
      const owners = this.tracks.filter((t) => Math.hypot(t.rest.x - b.x, t.rest.y - b.y) < b.r + this.R);
      if (owners.length === 0) continue;
      const reach = owners.map(() => this.reach(owners.length, 0, 0));
      const parts = this.split(b.comp, labels, weight, owners.map((t) => t.rest), reach);
      owners.forEach((t, k) => {
        const m = parts[k];
        if (!m) return;
        const p = this.corrected(m.cx, m.cy);
        const bias = { x: p.x - t.rest.x, y: p.y - t.rest.y };
        if (Math.hypot(bias.x, bias.y) < 0.5 * this.R) t.bias = bias;
      });
    }
  }

  /** Pixel reach of a ball's share of a blob, mm: more for a lone owner and for blur. */
  private reach(owners: number, speed: number, dt: number): number {
    return 1.5 * this.R + 0.6 * speed * dt + (owners === 1 ? this.R : 0);
  }

  private blobOf(c: Component): Blob {
    const m = momentsOf(c);
    const p = this.toTable(m.cx, m.cy);
    const r = Math.sqrt(c.area / Math.PI) / this.s;
    const slots = Math.max(1, Math.min(6, Math.round(c.area / this.a1) + 1));
    return { comp: c, x: p.x, y: p.y, r, slots };
  }

  /**
   * Split a component's pixels among centres (table mm) by nearest centre, refining the
   * centres with a few Lloyd iterations; pixels farther than `reach` mm from every centre are
   * ignored. Returns per-centre weighted moments in pixels (null when empty).
   */
  private split(
    c: Component,
    labels: Int32Array,
    weight: Float32Array,
    centres: readonly Vec2[],
    reach: number | readonly number[],
  ): (ReturnType<typeof momentsOf> & { w: number })[] {
    const g = this.init.geometry;
    let cs = centres.map((p) => tableToRect(g, p.x, p.y));
    const reachPx = centres.map((_, k) => (typeof reach === 'number' ? reach : (reach[k] as number)) * this.s);
    let out: (ReturnType<typeof momentsOf> & { w: number })[] = [];
    for (let iter = 0; iter < 3; iter++) {
      const acc = cs.map(() => ({ w: 0, sx: 0, sy: 0, sxx: 0, sxy: 0, syy: 0 }));
      for (let y = c.minY; y <= c.maxY; y++) {
        for (let x = c.minX; x <= c.maxX; x++) {
          const i = y * this.w + x;
          if (labels[i] !== c.label) continue;
          let best = -1;
          let bd = Infinity;
          for (let k = 0; k < cs.length; k++) {
            const q = cs[k] as { u: number; v: number };
            const dd = (x - q.u) ** 2 + (y - q.v) ** 2;
            if (dd < bd && dd <= (reachPx[k] as number) ** 2) {
              bd = dd;
              best = k;
            }
          }
          if (best < 0) continue;
          const a = acc[best] as (typeof acc)[number];
          const wt = weight[i] as number;
          a.w += wt;
          a.sx += wt * x;
          a.sy += wt * y;
          a.sxx += wt * x * x;
          a.sxy += wt * x * y;
          a.syy += wt * y * y;
        }
      }
      out = acc.map((a) => (a.w > 0 ? { ...momentsOf(a), w: a.w } : { cx: NaN, cy: NaN, major: 0, minor: 0, angle: 0, w: 0 }));
      if (cs.length === 1 && iter === 0 && typeof reach === 'number') {
        // A single owner: one pass with the whole reach is enough.
        break;
      }
      cs = out.map((m, k) => (m.w > 0 ? { u: m.cx, v: m.cy } : (cs[k] as { u: number; v: number })));
    }
    return out;
  }

  /** Is a resting track allowed to leave its rest position towards `z`? */
  private mayDepart(t: Track, z: Vec2, occluderNear: boolean): boolean {
    if (t.id === 0) return true;
    if (t.id === null && occluderNear) return true;
    const dx = z.x - t.rest.x;
    const dy = z.y - t.rest.y;
    for (const m of this.tracks) {
      if (m === t || !m.departed || m.ended || !m.lastMeas) continue;
      const hx = t.rest.x - m.lastMeas.x;
      const hy = t.rest.y - m.lastMeas.y;
      const reach = 3 * this.R + m.kf.speed * 0.05;
      if (Math.hypot(hx, hy) > reach) continue;
      if (dx * hx + dy * hy > 0) return true;
    }
    return false;
  }

  /** Process one low-res RGBA frame captured at time t (seconds). */
  step(rgba: Uint8Array, t: number): void {
    this.frameCount++;
    const dt = this.lastT === null ? 1 / 30 : Math.max(1e-3, t - this.lastT);
    this.lastT = t;
    const { comps, labels, weight } = this.foreground(rgba);
    const R = this.R;
    const occl: Component[] = [];
    const blobs: Blob[] = [];
    const occParams = { ballAreaPx: this.a1, ballDiamPx: 2 * R * this.s, tau: 0 };
    for (const c of comps) {
      if (isOccluderComponent(c, occParams)) occl.push(c);
      else blobs.push(this.blobOf(c));
    }
    if (occl.length > 0) this.occluderFrames++;
    const active = this.tracks.filter((tr) => !tr.ended);
    for (const tr of active) if (tr.departed) tr.kf.predict(dt);
    // Cost matrix: tracks × (blob slots + one private dummy per track).
    const slotBlob: number[] = [];
    blobs.forEach((b, k) => {
      for (let s = 0; s < b.slots; s++) slotBlob.push(k);
    });
    const nCols = slotBlob.length + active.length;
    const cost = new Float64Array(active.length * nCols).fill(BIG);
    const gates = active.map((tr) =>
      tr.departed ? R + 3 * tr.kf.posSigma + 0.5 * tr.kf.speed * dt + 25 : 3.5 * R,
    );
    active.forEach((tr, i) => {
      const gate = gates[i] as number;
      slotBlob.forEach((k, j) => {
        const b = blobs[k] as Blob;
        const e = Math.max(0, Math.hypot(b.x - tr.kf.x, b.y - tr.kf.y) - Math.max(0, b.r - R));
        // Later slots of the same blob cost a little more, so single blobs fill first.
        const slotIdx = j - slotBlob.indexOf(k);
        if (e <= gate) cost[i * nCols + j] = e + slotIdx * 0.5;
      });
      cost[i * nCols + slotBlob.length + i] = gate;
    });
    const { rowToCol } = solveAssignment(cost, active.length, nCols);
    // Group tracks per blob.
    const owners = new Map<number, Track[]>();
    active.forEach((tr, i) => {
      const j = rowToCol[i] as number;
      if (j < 0 || j >= slotBlob.length || (cost[i * nCols + j] as number) >= BIG) return;
      const k = slotBlob[j] as number;
      const list = owners.get(k) ?? [];
      list.push(tr);
      owners.set(k, list);
    });
    const measured = new Set<Track>();
    for (const [k, list] of owners) {
      const b = blobs[k] as Blob;
      const centres = list.map((tr) => ({ x: tr.kf.x, y: tr.kf.y }));
      const reach = list.map((tr) => this.reach(list.length, tr.kf.speed, dt));
      const parts = this.split(b.comp, labels, weight, centres, reach);
      list.forEach((tr, idx) => {
        const m = parts[idx];
        if (!m || m.w < 0.2 * this.a1) return;
        const p = this.corrected(m.cx, m.cy);
        const z = { x: p.x - tr.bias.x, y: p.y - tr.bias.y };
        if (!tr.departed) {
          const disp = Math.hypot(z.x - tr.rest.x, z.y - tr.rest.y);
          if (disp > 0.5 * R) {
            const near = occl.some((o) => {
              const q = this.toTable((o.minX + o.maxX) / 2, (o.minY + o.maxY) / 2);
              const half = (Math.max(o.maxX - o.minX, o.maxY - o.minY) / 2) / this.s;
              return Math.hypot(q.x - tr.rest.x, q.y - tr.rest.y) < half + 3 * R;
            });
            if (!this.mayDepart(tr, z, near)) return;
            tr.departed = true;
            const tPrev = tr.lastMeas?.t ?? t - dt;
            const span = Math.max(dt, t - tPrev);
            tr.kf.reset(z.x, z.y, (z.x - tr.rest.x) / span, (z.y - tr.rest.y) / span, 3, 600);
          } else {
            tr.kf.update(z.x, z.y);
          }
        } else if (tr.kf.mahalanobis2(z.x, z.y) > 36 && tr.lastMeas) {
          // A collision or cushion: restart the velocity from the last two measurements.
          const span = Math.max(dt, t - tr.lastMeas.t);
          tr.kf.reset(z.x, z.y, (z.x - tr.lastMeas.x) / span, (z.y - tr.lastMeas.y) / span, 3, 600);
        } else {
          tr.kf.update(z.x, z.y);
        }
        // Streak: excess of the major over the minor axis (a disc has equal axes).
        const L = Math.sqrt(Math.max(0, 12 * (m.major ** 2 - m.minor ** 2))) / this.s;
        tr.samples.push({
          t,
          x: z.x,
          y: z.y,
          streak: L > R ? { angle: -m.angle, length: L } : null,
          shared: list.length > 1,
        });
        tr.lastMeas = { t, x: z.x, y: z.y };
        tr.missed = 0;
        measured.add(tr);
      });
    }
    for (const tr of active) {
      if (measured.has(tr) || !tr.departed) continue;
      tr.missed++;
      if (tr.missed > 8) tr.ended = true;
    }
  }

  /** Track data for analysis (rest positions + measured samples). */
  trackData(): TrackData[] {
    return this.tracks.map((t) => ({ id: t.id, rest: t.rest, samples: t.samples }));
  }

  result(): ShotTracking {
    return analyzeShot(this.trackData(), this.init.table, this.frameCount);
  }
}
