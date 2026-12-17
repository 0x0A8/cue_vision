/**
 * Live tracking session (SPEC §6.3, §6.7, §6.8), used by the vision worker. Independent of the
 * worker globals, so it runs unchanged in Node tests.
 *
 * Per frame: rectify to the low-res gray/RGBA image (0.25 px/mm), motion energy versus the
 * previous frame, occluder check versus the last rest image, one step of the motion FSM, and
 * (while moving / settling) one step of the Phase 6 tracker. When the FSM says a snapshot is
 * due, the per-pixel median of the last three full frames goes through `detectSnapshot`; the
 * result is classified (initial / noChange / placement / shot) and returned. Every ~5 s at
 * rest the markers are re-verified ('moved' re-solves the pose; 'bumped' pauses snapshots).
 *
 * The session keeps references to the last three frames it was given (the worker hands it a
 * fresh ImageData per frame); callers must not mutate a frame after passing it in.
 */
import type { BallId, TableState } from '../../engine/types.ts';
import type { RgbaImage } from '../calib/types.ts';
import type { CvModule } from '../cv/types.ts';
import {
  createDetectorState,
  detectSnapshot,
  disposeDetectorState,
  type DetectorState,
} from '../detect/index.ts';
import { rectToTable } from '../rectify/lut.ts';
import type { VisionSession } from '../session.ts';
import { ShotTracker } from '../track/tracker.ts';
import { classifySnapshot, type RestBall } from './classify.ts';
import { frameEnergy, occluderCheck, type OccluderRegion } from './energy.ts';
import { DEFAULT_FSM, MotionFsm, type FsmConfig } from './fsm.ts';
import {
  buildLowResMasks,
  LOW_RES_PX_PER_MM,
  LowResImager,
  type LowResFrame,
  type LowResMasks,
} from './lowres.ts';
import { median3 } from './median.ts';
import type { LiveFrameResult, LiveOptions, LiveSnapshot, ShotTracking } from './types.ts';

/** Energy above which a frame counts as a global change (camera moved, lights). */
export const GLOBAL_CHANGE_ENERGY = 0.25;

export const DEFAULT_LIVE_OPTIONS: LiveOptions = { settleMs: 1000, prior: null, offTable: [] };

export interface LiveTuning {
  readonly fsm: Partial<FsmConfig>;
  /** Marker re-verification interval at rest, ms (default 5000). */
  readonly verifyEveryMs: number;
  /** Re-verification interval while bumped, ms (default 1500). */
  readonly bumpedVerifyEveryMs: number;
  /** Floor of the motion noise threshold τ_n, gray levels (default 6). */
  readonly tauMin: number;
  /** Quiet time after which a static change region stops counting as an occluder, ms. */
  readonly staticOccluderMs: number;
}

export const DEFAULT_TUNING: LiveTuning = {
  fsm: {},
  verifyEveryMs: 5000,
  bumpedVerifyEveryMs: 1500,
  tauMin: 6,
  staticOccluderMs: 4000,
};

/** Coarse grid of table cells covered by an occluder during a motion segment. */
class OccluderCells {
  private readonly cells = new Set<number>();
  private static readonly SIZE = 50;

  clear(): void {
    this.cells.clear();
  }

  markBox(x0: number, y0: number, x1: number, y1: number): void {
    const s = OccluderCells.SIZE;
    for (let i = Math.floor(x0 / s) - 1; i <= Math.floor(x1 / s) + 1; i++) {
      for (let j = Math.floor(y0 / s) - 1; j <= Math.floor(y1 / s) + 1; j++) this.cells.add(i * 10007 + j);
    }
  }

  has(x: number, y: number): boolean {
    const s = OccluderCells.SIZE;
    return this.cells.has(Math.floor(x / s) * 10007 + Math.floor(y / s));
  }
}

export class LiveSession {
  private readonly cv: CvModule;
  private readonly vision: VisionSession;
  private readonly tuning: LiveTuning;
  private options: LiveOptions;
  private readonly fsm: MotionFsm;
  private readonly imager: LowResImager;
  private readonly detector: DetectorState;
  private masks: LowResMasks | null = null;
  private masksKey: unknown = null;
  private frames: RgbaImage[] = [];
  private prevGray: Uint8Array | null = null;
  /** Low-res images of the last accepted rest state (occluder reference, tracker background). */
  private restGray: Uint8Array | null = null;
  private restRgba: Uint8Array | null = null;
  /** Balls of the last rest state (positions + IDs). */
  private prevRest: RestBall[] | null = null;
  private tauN: number;
  private madEma: number | null = null;
  private quietSince: number | null = null;
  private tracker: ShotTracker | null = null;
  private readonly cells = new OccluderCells();
  private bumped = false;
  private lastVerify: number | null = null;

  constructor(cv: CvModule, vision: VisionSession, options: LiveOptions = DEFAULT_LIVE_OPTIONS, tuning: Partial<LiveTuning> = {}) {
    this.cv = cv;
    this.vision = vision;
    this.tuning = { ...DEFAULT_TUNING, ...tuning };
    this.options = options;
    this.fsm = new MotionFsm({ ...DEFAULT_FSM, ...this.tuning.fsm, settleMs: options.settleMs });
    this.imager = new LowResImager(cv);
    this.detector = createDetectorState();
    this.tauN = this.tuning.tauMin;
    this.prevRest = priorBalls(options.prior);
  }

  /** Restart: reset the FSM (next quiet period gives an `initial` snapshot). */
  start(options: LiveOptions): void {
    this.options = options;
    this.fsm.configure({ settleMs: options.settleMs });
    this.fsm.reset();
    this.frames = [];
    this.prevGray = null;
    this.restGray = null;
    this.restRgba = null;
    this.prevRest = priorBalls(options.prior);
    this.tracker = null;
    this.cells.clear();
    this.bumped = false;
    this.lastVerify = null;
    this.quietSince = null;
  }

  /** Replace the identification prior (after a user correction) without resetting motion. */
  setPrior(prior: TableState | null, offTable: readonly BallId[]): void {
    this.options = { ...this.options, prior, offTable };
    const balls = priorBalls(prior);
    if (balls) this.prevRest = balls;
  }

  private ensureMasks(): LowResMasks {
    const cal = this.vision.calibration;
    if (!cal) throw new Error('no active calibration');
    if (!this.masks || this.masksKey !== cal) {
      const r = this.vision.rectifier(LOW_RES_PX_PER_MM);
      this.masks = buildLowResMasks(r.geometry, cal.tableSpec, this.vision.silhouetteGrid);
      this.masksKey = cal;
    }
    return this.masks;
  }

  /** Process one camera frame captured at `t` (ms). */
  frame(img: RgbaImage, t: number): LiveFrameResult {
    const t0 = now();
    const cal = this.vision.calibration;
    if (!cal) throw new Error('no active calibration');
    const masks = this.ensureMasks();
    const rect = this.vision.rectifier(LOW_RES_PX_PER_MM);
    const low = this.imager.process(img, rect);
    this.frames.push(img);
    while (this.frames.length > 3) this.frames.shift();
    const g = rect.geometry;
    const R = cal.tableSpec.ballRadius;
    const s = g.pxPerMm;

    // Motion energy versus the previous frame.
    let energy = 0;
    if (this.prevGray) {
      const e = frameEnergy(low.gray, this.prevGray, masks.tableIdx, low.width, low.height, this.tauN);
      energy = e.energy;
      const st = this.fsm.state;
      if ((st === 'atRest' || st === 'settling') && energy < this.fsm.config.eLo) {
        this.madEma = this.madEma === null ? e.mad : 0.9 * this.madEma + 0.1 * e.mad;
        this.tauN = Math.max(this.tuning.tauMin, 4 * this.madEma);
      }
    }
    this.prevGray = low.gray;
    const quiet = energy < this.fsm.config.eLo;
    if (!quiet) this.quietSince = null;
    else this.quietSince ??= t;

    // Occluders versus the last rest image.
    let occluded = false;
    let regions: readonly OccluderRegion[] = [];
    if (this.restGray) {
      const oc = occluderCheck(low.gray, this.restGray, masks.roiIdx, masks.band, low.width, low.height, {
        ballAreaPx: Math.PI * (R * s) ** 2,
        ballDiamPx: 2 * R * s,
        tau: this.tauN * 1.25,
      });
      occluded = oc.occluded;
      regions = oc.regions;
      if (this.fsm.state === 'atRest' && quiet && oc.changed < 0.5 * Math.PI * (R * s) ** 2) {
        // Absorb sub-threshold drift (lighting, exposure) into the rest reference.
        this.restGray = low.gray;
      } else if (occluded && this.quietSince !== null && t - this.quietSince >= this.tuning.staticOccluderMs) {
        // A static change that has not moved for a long time (shadow, lighting): re-baseline.
        this.restGray = low.gray;
        occluded = false;
        regions = [];
      }
    }
    for (const r of regions) {
      const a = rectToTable(g, r.minX, r.maxY);
      const b = rectToTable(g, r.maxX, r.minY);
      this.cells.markBox(a.x, a.y, b.x, b.y);
    }

    const prevState = this.fsm.state;
    const step = this.fsm.step(t, energy, occluded);
    if (prevState === 'atRest' && step.state === 'moving') this.beginSegment(low);
    if (this.tracker && (step.state === 'moving' || step.state === 'settling')) {
      this.tracker.step(low.rgba, t / 1000);
    }

    let snapshot: LiveSnapshot | null = null;
    let snapshotMs: number | null = null;
    if (step.snapshotDue && !this.bumped && this.frames.length > 0) {
      const ts = now();
      snapshot = this.takeSnapshot(low, t);
      snapshotMs = now() - ts;
    }

    // Camera re-verification while at rest (or while bumped).
    // A global change (most of the table differs from the previous frame) is what a knocked
    // camera looks like: verify right away instead of waiting for rest.
    const global = energy > GLOBAL_CHANGE_ENERGY;
    const every = this.bumped || global ? this.tuning.bumpedVerifyEveryMs : this.tuning.verifyEveryMs;
    const idle = this.fsm.state === 'atRest' || this.bumped || global;
    if (snapshot === null && idle) {
      if (global && this.lastVerify !== null && !this.bumped) this.lastVerify = Math.min(this.lastVerify, t - every);
      if (this.lastVerify === null) this.lastVerify = t;
      else if (t - this.lastVerify >= every) {
        this.lastVerify = t;
        this.reverify(img);
      }
    }
    return {
      state: this.fsm.state,
      occluded,
      bumped: this.bumped,
      energy,
      snapshot,
      timings: { frameMs: now() - t0, snapshotMs },
    };
  }

  /** AT_REST → MOVING: start the tracker from the last rest state. */
  private beginSegment(low: LowResFrame): void {
    this.cells.clear();
    this.tracker = null;
    const cal = this.vision.calibration;
    const masks = this.masks;
    if (!cal || !masks || !this.restRgba || !this.prevRest) return;
    const rect = this.vision.rectifier(LOW_RES_PX_PER_MM);
    if (rect.geometry.width !== low.width) return;
    this.tracker = new ShotTracker({
      table: cal.tableSpec,
      geometry: rect.geometry,
      masks,
      silhouette: this.vision.silhouetteGrid,
      restBalls: this.prevRest,
      restRgba: this.restRgba,
    });
  }

  private takeSnapshot(low: LowResFrame, t: number): LiveSnapshot | null {
    const cal = this.vision.calibration;
    const sil = this.vision.silhouetteGrid;
    if (!cal || !sil) return null;
    const med = median3(this.frames);
    const res = detectSnapshot(med, {
      cv: this.cv,
      calibration: cal,
      silhouette: sil,
      prior: this.options.prior,
      offTable: this.options.offTable,
      state: this.detector,
    });
    if (res.occluded) {
      this.fsm.snapshotDone(false, t);
      return null;
    }
    const next: RestBall[] = res.balls.map((b) => ({ x: b.x, y: b.y, id: b.id }));
    const cells = this.cells;
    const kind = this.fsm.initial
      ? 'initial'
      : classifySnapshot(this.prevRest, next, {
          freeMotionFrames: this.fsm.freeMotionFrames,
          occludedAt: (x, y) => cells.has(x, y),
        });
    let tracking: ShotTracking | null = null;
    if (kind === 'shot' && this.tracker) {
      try {
        tracking = this.tracker.result();
      } catch {
        tracking = null;
      }
    }
    const snapshot: LiveSnapshot = { ...res, kind, freeMotionFrames: this.fsm.freeMotionFrames, tracking };
    this.fsm.snapshotDone(true, t);
    // The rest reference for the next segment: the median frame at low resolution.
    const rect = this.vision.rectifier(LOW_RES_PX_PER_MM);
    const restLow = this.imager.process(med, rect);
    this.restGray = restLow.gray;
    this.restRgba = restLow.rgba;
    this.prevGray = low.gray;
    this.prevRest = next;
    this.tracker = null;
    this.cells.clear();
    this.lastVerify = t;
    return snapshot;
  }

  private reverify(img: RgbaImage): void {
    const res = this.vision.verify(img);
    if (res.status === 'bumped') {
      this.bumped = true;
      return;
    }
    const wasBumped = this.bumped;
    this.bumped = false;
    if (res.status === 'moved' || wasBumped) {
      // New pose (rectifiers rebuilt by the vision session): new masks, fresh references, and a
      // fresh settle before the next snapshot (positions are in table mm, so the state survives).
      this.masks = null;
      this.prevGray = null;
      this.restGray = null;
      this.restRgba = null;
      this.tracker = null;
      this.fsm.reset(true);
    }
  }

  dispose(): void {
    this.imager.delete();
    disposeDetectorState(this.detector);
    this.frames = [];
  }
}

function priorBalls(prior: TableState | null): RestBall[] | null {
  return prior ? prior.balls.map((b) => ({ x: b.x, y: b.y, id: b.id })) : null;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
