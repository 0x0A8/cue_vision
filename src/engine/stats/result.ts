/**
 * Turns lists of per-event values into uniform {@link StatResult}s.
 * Proportions are means of 0/1 events, so one event shape serves every stat.
 */
import type { StatResult, TrendPoint } from './types.ts';
import { wilson } from './wilson.ts';

export interface StatEvent {
  /** ms epoch */
  readonly t: number;
  readonly sessionId: string;
  readonly x: number;
}

/** Trailing window of the rolling series used when all events come from one session. */
export const ROLLING_WINDOW = 10;

function mean(xs: readonly number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/** Events sorted by time (stable for equal times). */
export function sortEvents(events: readonly StatEvent[]): StatEvent[] {
  return [...events].sort((a, b) => a.t - b.t);
}

/**
 * Sparkline series. With events from two or more sessions: one point per session (its mean,
 * at the session's first event time). Within a single session: a trailing rolling mean over
 * the last {@link ROLLING_WINDOW} events, one point per event.
 */
export function trendOf(
  events: readonly StatEvent[],
  window: number = ROLLING_WINDOW,
): TrendPoint[] {
  const sorted = sortEvents(events);
  const bySession = new Map<string, { t: number; xs: number[] }>();
  for (const e of sorted) {
    const entry = bySession.get(e.sessionId);
    if (entry) entry.xs.push(e.x);
    else bySession.set(e.sessionId, { t: e.t, xs: [e.x] });
  }
  if (bySession.size >= 2) {
    return [...bySession.values()].map((s) => ({ t: s.t, value: mean(s.xs) }));
  }
  return sorted.map((e, i) => ({
    t: e.t,
    value: mean(sorted.slice(Math.max(0, i - window + 1), i + 1).map((s) => s.x)),
  }));
}

interface ResultOptions {
  readonly secondary?: Readonly<Record<string, number>>;
  readonly note?: string;
}

function base(events: readonly StatEvent[], threshold: number, opts: ResultOptions): StatResult {
  const n = events.length;
  const result: StatResult = {
    value: n > 0 ? mean(events.map((e) => e.x)) : null,
    n,
    qualified: n >= threshold,
    secondary: opts.secondary ?? {},
    trend: trendOf(events),
  };
  return opts.note === undefined ? result : { ...result, note: opts.note };
}

/** Mean of event values (shape quality, break spread, aim bias). */
export function meanResult(
  events: readonly StatEvent[],
  threshold: number,
  opts: ResultOptions = {},
): StatResult {
  return base(events, threshold, opts);
}

/** Proportion of 0/1 events, with a 95% Wilson interval. */
export function proportionResult(
  events: readonly StatEvent[],
  threshold: number,
  opts: ResultOptions = {},
): StatResult {
  const result = base(events, threshold, opts);
  let successes = 0;
  for (const e of events) successes += e.x;
  const ci = wilson(successes, events.length);
  return ci === null ? result : { ...result, ci };
}
