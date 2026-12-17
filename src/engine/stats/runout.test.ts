import { describe, expect, it } from 'vitest';
import type { GameFacts } from '../records.ts';
import {
  ALL,
  OPEN,
  SOLIDS,
  STRIPES,
  ball,
  ctx,
  game,
  grid,
  rack,
  table,
  without,
} from './fixtures/builders.ts';
import { computeRunout, fullGroupOnTable, isRunoutOpportunity, turnStart } from './runout.ts';
import { groupTurns } from './turns.ts';

const D = 2 * ctx.table.ballRadius;

const mk = (id: string, startedAt = 0): GameFacts =>
  game({
    id,
    sessionId: 's',
    format: 'singles',
    playerIds: ['a', 'b'],
    breakerId: 'a',
    winnerIds: ['a'],
    startedAt,
  });

/** Solid 1 pocketed; stripes 11 and 12 are 70 mm apart. */
const stripeCluster = table(
  ...grid(without(ALL, [1, 11, 12]), 200).balls,
  ball(11, 600, 400),
  ball(12, 670, 400),
);

const r1 = (g: GameFacts) =>
  rack(g, [
    { by: 'a' },
    { by: 'b' },
    { by: 'a', legal: SOLIDS, pocketed: [1] },
    { by: 'a', legal: [8], pocketed: [8], won: true },
  ]);
const r2 = rack(mk('r2', 100_000), [
  { by: 'a', pocketed: [1], after: grid(without(ALL, [1]), 200) },
  { by: 'a' },
  { by: 'b', legal: STRIPES, before: stripeCluster },
  { by: 'a', legal: SOLIDS, pocketed: [8], won: true },
]);
const r3 = rack(mk('r3', 200_000), [{ by: 'a', pocketed: [8], won: true, continued: true }]);
const r4 = rack(mk('r4', 300_000), [{ by: 'a', pocketed: [8], lost: true, continued: true }]);
const all = [...r1(mk('r1')), ...r2, ...r3, ...r4];

describe('run-out conversion', () => {
  it('full group on the table', () => {
    const full = grid(ALL, 200);
    expect(fullGroupOnTable(full, SOLIDS)).toBe(true);
    expect(fullGroupOnTable(full, [9, 10])).toBe(true);
    expect(fullGroupOnTable(grid(without(ALL, [3]), 200), SOLIDS)).toBe(false);
    expect(fullGroupOnTable(full, [1, 8])).toBe(false);
    expect(fullGroupOnTable(full, [])).toBe(false);
  });

  it('evaluates break turns on the post-break state only when the breaker continues', () => {
    const turns = groupTurns(all);
    expect(turns.map((t) => turnStart(t)?.state ?? null)).toEqual([
      null, // dry break
      all[0]?.after,
      all[1]?.after,
      all[4]?.after, // break, continued
      stripeCluster,
      all[6]?.after,
      null, // won on the break
      null, // lost on the break
    ]);
    expect(turns.map((t) => isRunoutOpportunity(t, D))).toEqual([
      false,
      true, // open table, no clusters
      true, // all seven solids, no clusters
      true,
      false, // stripe cluster
      false, // solid 1 is gone
      false,
      false,
    ]);
  });

  it('converts when the shooter wins within the turn', () => {
    const a = computeRunout(all, { playerId: 'a' }, ctx);
    expect(a.value).toBe(0.5);
    expect(a.n).toBe(2);
    expect(a.ci).toBeDefined();
    const b = computeRunout(all, { playerId: 'b' }, ctx);
    expect(b.value).toBe(0);
    expect(b.n).toBe(1);
  });

  it('uses the 10-rack threshold', () => {
    const racks = (n: number) =>
      Array.from({ length: n }, (_, i) => r1(mk(`q${i}`, i * 100_000))).flat();
    expect(computeRunout(racks(9), { playerId: 'a' }, ctx).qualified).toBe(false);
    const r = computeRunout(racks(10), { playerId: 'a' }, ctx);
    expect(r.qualified).toBe(true);
    expect(r.value).toBe(1);
  });

  it('honours the filter on the first shot of the turn', () => {
    expect(computeRunout(all, { playerId: 'a', sessionIds: ['other'] }, ctx).n).toBe(0);
    expect(computeRunout(all, { playerId: 'a', formats: ['singles'] }, ctx).n).toBe(2);
    expect(OPEN).toHaveLength(14);
  });
});
