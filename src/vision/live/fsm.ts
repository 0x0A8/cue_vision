/**
 * Motion / rest state machine core (SPEC §6.7), pure: fed one (time, energy, occluded) sample
 * per processed frame, it decides the state and when a rest snapshot is due.
 *
 * AT_REST  ──E > eHi for `hiFrames` frames, or an occluder appears──► MOVING
 * MOVING   ──E < eLo and no occluder──► SETTLING(t0)
 * SETTLING ──E > eHi or occluder──► MOVING
 * SETTLING ──quiet for ≥ settleMs──► snapshot due (the caller runs detection, then reports
 *            `snapshotDone(accepted)`: accepted → AT_REST, rejected → keep settling)
 *
 * After `reset()` (start of live tracking) the machine is SETTLING with `initial` set, so the
 * first quiet period produces the initial snapshot.
 */
import type { MotionState } from './types.ts';

export interface FsmConfig {
  /** Energy above which a frame counts as motion. */
  readonly eHi: number;
  /** Energy below which a frame counts as quiet. */
  readonly eLo: number;
  /** Quiet time before a snapshot, ms. */
  readonly settleMs: number;
  /** Consecutive high-energy frames needed to leave AT_REST (default 2). */
  readonly hiFrames: number;
  /** After a rejected snapshot, wait this long before trying again, ms. */
  readonly retryMs: number;
}

export const DEFAULT_FSM: FsmConfig = {
  eHi: 4e-4,
  eLo: 1.5e-4,
  settleMs: 1000,
  hiFrames: 2,
  retryMs: 500,
};

export interface FsmStep {
  readonly state: MotionState;
  /** State entered on this frame, if it changed. */
  readonly entered: MotionState | null;
  /** Run snapshot detection now. */
  readonly snapshotDue: boolean;
}

export class MotionFsm {
  private cfg: FsmConfig;
  private st: MotionState = 'settling';
  private quietSince = 0;
  private hiCount = 0;
  private started = false;
  private nextTry = 0;
  /** No snapshot has been accepted since the last reset. */
  initial = true;
  /** Frames with E > eHi and no occluder in the current motion segment. */
  freeMotionFrames = 0;
  /** An occluder was seen at some point in the current segment. */
  sawOccluder = false;

  constructor(cfg: FsmConfig = DEFAULT_FSM) {
    this.cfg = cfg;
  }

  get state(): MotionState {
    return this.st;
  }

  get config(): FsmConfig {
    return this.cfg;
  }

  configure(cfg: Partial<FsmConfig>): void {
    this.cfg = { ...this.cfg, ...cfg };
  }

  /** Back to the initial SETTLING state (start of live tracking or after a camera move). */
  reset(keepInitial = false): void {
    this.st = 'settling';
    this.started = false;
    this.hiCount = 0;
    this.freeMotionFrames = 0;
    this.sawOccluder = false;
    this.nextTry = 0;
    if (!keepInitial) this.initial = true;
  }

  step(t: number, energy: number, occluded: boolean): FsmStep {
    const c = this.cfg;
    const hi = energy > c.eHi;
    if (!this.started) {
      this.started = true;
      this.quietSince = t;
      this.nextTry = t + c.settleMs;
    }
    if (occluded) this.sawOccluder = true;
    if (hi && !occluded && this.st !== 'atRest') this.freeMotionFrames++;
    const prev = this.st;
    switch (this.st) {
      case 'atRest': {
        this.hiCount = hi ? this.hiCount + 1 : 0;
        if (hi && !occluded) this.freeMotionFrames++;
        if (occluded || this.hiCount >= c.hiFrames) {
          this.st = 'moving';
          this.hiCount = 0;
        } else if (!hi) {
          // A single blip that did not continue is not motion.
          this.freeMotionFrames = 0;
        }
        break;
      }
      case 'moving':
        if (energy < c.eLo && !occluded) {
          this.st = 'settling';
          this.quietSince = t;
          this.nextTry = t + c.settleMs;
        }
        break;
      case 'settling':
        if (hi || occluded) this.st = 'moving';
        break;
    }
    const due = this.st === 'settling' && t - this.quietSince >= c.settleMs && t >= this.nextTry;
    return { state: this.st, entered: this.st !== prev ? this.st : null, snapshotDue: due };
  }

  /** Report the outcome of a due snapshot taken at time t. */
  snapshotDone(accepted: boolean, t: number): void {
    if (accepted) {
      this.st = 'atRest';
      this.initial = false;
      this.freeMotionFrames = 0;
      this.sawOccluder = false;
      this.hiCount = 0;
    } else {
      this.nextTry = t + this.cfg.retryMs;
    }
  }
}
