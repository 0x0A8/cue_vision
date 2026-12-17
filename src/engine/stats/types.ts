/**
 * Shared shapes for the statistics engine (docs/SPEC.md §11).
 * Every stat returns a {@link StatResult}; UI cards render them uniformly.
 */
import type { TableSpec } from '../table/spec.ts';
import type { BallId, TableState } from '../types.ts';

/** A closed interval, e.g. a 95% Wilson interval for a proportion. */
export interface Interval {
  readonly lo: number;
  readonly hi: number;
}

/** One sparkline point: time (ms epoch) and the stat's value at that point. */
export interface TrendPoint {
  readonly t: number;
  readonly value: number;
}

export interface StatResult {
  /** Proportions are in [0, 1]; means are in the stat's unit. null when there is no data. */
  readonly value: number | null;
  /** Number of qualifying events. */
  readonly n: number;
  /** n reaches the sample-size threshold; otherwise the card greys out. */
  readonly qualified: boolean;
  /** 95% Wilson interval, proportions only and only when n > 0. */
  readonly ci?: Interval;
  readonly secondary: Readonly<Record<string, number>>;
  /** Per-session series across several sessions, or a rolling series within one session. */
  readonly trend: readonly TrendPoint[];
  /** Why value is null or the stat does not apply, for the info sheet. */
  readonly note?: string;
}

/**
 * Best make probability over the legal balls on a table, using a shooter's aim sigma.
 * Injected so stats do not depend on the make-probability model.
 */
export type BestPFn = (state: TableState, legal: readonly BallId[], sigmaAimDeg: number) => number;

export interface StatsContext {
  readonly bestP: BestPFn;
  readonly table: TableSpec;
  /** Records stamped after this time (ms epoch) are ignored. */
  readonly now?: number;
}

/** Shot-based stats grey out below this many qualifying events. */
export const SHOT_THRESHOLD = 20;
/** Per-rack and per-game stats (run-out, break spread, win rate) grey out below this. */
export const RACK_THRESHOLD = 10;
