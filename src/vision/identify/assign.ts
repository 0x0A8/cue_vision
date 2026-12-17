/**
 * Joint identification (SPEC §6.6): Hungarian assignment of detections × available ball IDs,
 * with one "unknown" dummy column per detection.
 *
 *   c(d, id) = [max_id' log P(f_d | id') − log P(f_d | id)] + λ_d · ‖p_d − p_prev(id)‖ / 10 mm
 *
 * The distance term applies only to IDs in the previous rest state; a detection within 8 mm of
 * a previous ball keeps that ID (a fixed bonus that outweighs appearance). Unknown costs τ_unknown. Confidence is the
 * assignment margin Δc (cost increase of the best assignment with the chosen pairing
 * forbidden) mapped through 1 − exp(−Δc / κ). Pure TS.
 */
import type { BallId, TableState, Vec2 } from '../../engine/types.ts';
import { solveAssignment } from './hungarian.ts';

export interface AssignParams {
  readonly unknownCost: number;
  readonly confidenceKappa: number;
  readonly lambdaDistance: number;
  /** Prior positions within this distance keep their ID (default 8 mm). */
  readonly keepRadius?: number;
}

export interface AssignInput {
  /** Per detection: log-likelihood of every ball id (length 16, index = id). */
  readonly logLik: readonly ArrayLike<number>[];
  /** Detection centres, table mm. */
  readonly positions: readonly Vec2[];
  /** IDs that may be assigned (on the table). */
  readonly available: readonly BallId[];
  /** Previous rest state (temporal prior), or null. */
  readonly prior: TableState | null;
}

export interface AssignResult {
  readonly ids: readonly (BallId | null)[];
  readonly confidence: readonly number[];
  /** Total cost of the optimal assignment. */
  readonly cost: number;
}

const FORBIDDEN = 1e6;
/** A ball that did not move keeps its ID (the prior already holds user corrections). */
const KEEP_COST = -20;

/** Margin → confidence. */
export function marginConfidence(delta: number, kappa: number): number {
  if (!(delta > 0)) return 0;
  return 1 - Math.exp(-delta / kappa);
}

/** Cost matrix (rows = detections, columns = available IDs then unknown dummies). */
export function buildCostMatrix(inp: AssignInput, p: AssignParams): { cost: Float64Array; cols: number } {
  const n = inp.positions.length;
  const ids = inp.available;
  const cols = ids.length + n;
  const cost = new Float64Array(n * cols);
  const keep = p.keepRadius ?? 8;
  const prev = new Map<BallId, Vec2>();
  for (const b of inp.prior?.balls ?? []) prev.set(b.id, b);
  for (let d = 0; d < n; d++) {
    const ll = inp.logLik[d] as ArrayLike<number>;
    let best = -Infinity;
    // Relative to the best of all 16 IDs: looking exactly like a pocketed ball costs too.
    for (let id = 0; id < 16; id++) best = Math.max(best, ll[id] as number);
    if (!Number.isFinite(best)) best = 0;
    const pos = inp.positions[d] as Vec2;
    ids.forEach((id, j) => {
      let c = best - (ll[id] as number);
      const q = prev.get(id);
      if (q) {
        const dist = Math.hypot(pos.x - q.x, pos.y - q.y);
        c = dist <= keep ? KEEP_COST : c + (p.lambdaDistance * dist) / 10;
      }
      cost[d * cols + j] = Math.min(FORBIDDEN / 10, c);
    });
    for (let j = ids.length; j < cols; j++) cost[d * cols + j] = p.unknownCost;
  }
  return { cost, cols };
}

export function assignIds(inp: AssignInput, p: AssignParams): AssignResult {
  const n = inp.positions.length;
  if (n === 0) return { ids: [], confidence: [], cost: 0 };
  const { cost, cols } = buildCostMatrix(inp, p);
  const best = solveAssignment(cost, n, cols);
  const ids: (BallId | null)[] = [];
  const confidence: number[] = [];
  for (let d = 0; d < n; d++) {
    const j = best.rowToCol[d] as number;
    if (j >= inp.available.length) {
      ids.push(null);
      confidence.push(0);
      continue;
    }
    ids.push(inp.available[j] as BallId);
    const saved = cost[d * cols + j] as number;
    cost[d * cols + j] = FORBIDDEN;
    const alt = solveAssignment(cost, n, cols);
    cost[d * cols + j] = saved;
    confidence.push(marginConfidence(alt.cost - best.cost, p.confidenceKappa));
  }
  return { ids, confidence, cost: best.cost };
}

/** Ball count rose by ≥ 3 versus the prior: a new rack, re-identify without the prior. */
export function isRerack(prior: TableState | null, detections: number): boolean {
  return prior !== null && detections >= prior.balls.length + 3;
}
