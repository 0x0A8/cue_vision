/**
 * Hand-computed expectations for alice over the fixture league (fixtures/league.ts).
 */
import { describe, expect, it } from 'vitest';
import { ctx, game } from './fixtures/builders.ts';
import { T1, T2, T3, T4, games, shots } from './fixtures/league.ts';
import {
  computeDashboard,
  computeLiveSnapshot,
  sessionStandings,
  type StandingRow,
} from './index.ts';

const row = (
  playerId: string,
  wins: number,
  losses: number,
  shotsTaken: number,
  made: number,
  balls: number,
): StandingRow => ({
  playerId,
  played: wins + losses,
  wins,
  losses,
  winPct: wins + losses > 0 ? wins / (wins + losses) : null,
  shots: shotsTaken,
  made,
  potPct: shotsTaken > 0 ? made / shotsTaken : null,
  ballsPocketed: balls,
});

function expectSeries(trend: readonly { value: number }[], values: readonly number[]): void {
  expect(trend).toHaveLength(values.length);
  values.forEach((v, i) => {
    expect(trend[i]?.value).toBeCloseTo(v, 10);
  });
}

describe('dashboard: alice over the league', () => {
  const d = computeDashboard(shots, games, { playerId: 'alice' }, ctx);

  it('pot %: 7 of 11 non-break shots', () => {
    expect([d.potPct.value, d.potPct.n, d.potPct.qualified]).toEqual([7 / 11, 11, false]);
    expect(d.potPct.secondary).toEqual({ totalPocketed: 7, ballsPerShot: 7 / 11 });
    expect(d.potPct.ci?.lo).toBeCloseTo(0.3538012, 6);
    expect(d.potPct.trend).toEqual([
      { t: T1 + 2000, value: 0.6 },
      { t: T2 + 3000, value: 0.5 },
      { t: T3 + 2000, value: 0.5 },
      { t: T4 + 202_000, value: 1 },
    ]);
  });

  it('shape: seven continued shots, solo misses included', () => {
    expect(d.shape.n).toBe(7);
    expect(d.shape.value).toBeCloseTo((0.6 + 0.8 + 0.7 + 0.4 + 0.5 + 0.1 + 0.65) / 7, 12);
    expect(d.shape.secondary).toEqual({ last: 0.65 });
    expect(d.shape.heatmap).toHaveLength(1);
    expect(d.shape.heatmap[0]?.count).toBe(7);
    expectSeries(d.shape.trend, [0.7, 0.4, 0.3, 0.65]);
  });

  it('aim error: two measurements, one excluded', () => {
    expect([d.aimError.value, d.aimError.n]).toEqual([0.5, 2]);
    expect(d.aimError.secondary['sd']).toBeCloseTo(Math.SQRT2, 12);
    expect(d.aimError.secondary['excluded']).toBe(1);
    expect(d.aimError.secondary['measured']).toBe(3);
  });

  it('run-out: 2 of 4 opportunities (cluster in g3, the 8 only in g1)', () => {
    expect([d.runout.value, d.runout.n, d.runout.qualified]).toEqual([0.5, 4, false]);
    expect(d.runout.trend.map((p) => p.value)).toEqual([0, 1, 1]);
  });

  it('sell-out: 1 of 2 misses', () => {
    expect([d.sellout.value, d.sellout.n]).toEqual([0.5, 2]);
  });

  it('break spread: 200, 100 and 180 mm', () => {
    expect(d.breakSpread.value).toBeCloseTo(160, 10);
    expect(d.breakSpread.n).toBe(3);
    expect(d.breakSpread.secondary).toEqual({ ballsMadeTotal: 3, ballsMadePerBreak: 1 });
    expectSeries(d.breakSpread.trend, [200, 100, 180]);
  });

  it('win rate: 3 of 5 (solo and abandoned excluded)', () => {
    expect([d.winRate.value, d.winRate.n]).toEqual([0.6, 5]);
  });

  it('standings for every session alice played, oldest first', () => {
    expect(d.standings.map((s) => [s.sessionId, s.startedAt])).toEqual([
      ['s1', T1],
      ['s2', T2],
      ['s3', T3],
      ['s4', T4],
    ]);
    expect(d.standings[0]?.rows).toEqual([row('alice', 1, 1, 5, 3, 3), row('bob', 1, 1, 3, 2, 2)]);
    expect(d.standings[1]?.rows).toEqual([
      row('alice', 1, 0, 2, 1, 1),
      row('carol', 1, 0, 1, 1, 1),
      row('bob', 0, 1, 1, 0, 0),
      row('dan', 0, 1, 2, 1, 1),
    ]);
    expect(d.standings[2]?.rows).toEqual([row('alice', 0, 0, 2, 1, 1)]);
    expect(d.standings[3]?.rows).toEqual([
      row('alice', 1, 1, 2, 2, 2),
      row('bob', 1, 1, 1, 1, 1),
      row('carol', 1, 1, 1, 1, 1),
    ]);
  });

  it('filters: format, session, date range, opponent', () => {
    const pot = (f: Omit<Parameters<typeof computeDashboard>[2], 'playerId'>) =>
      computeDashboard(shots, games, { playerId: 'alice', ...f }, ctx).potPct;
    expect(pot({ formats: ['singles'] }).value).toBe(0.6);
    expect(pot({ sessionIds: ['s2'] }).value).toBe(0.5);
    expect(pot({ from: T3 }).value).toBe(0.75);
    expect(pot({ opponentId: 'carol' }).value).toBe(1);
    const solo = computeDashboard(shots, games, { playerId: 'alice', formats: ['solo'] }, ctx);
    expect(solo.sellout.note).toBe('not applicable in solo');
    expect(solo.winRate.n).toBe(0);
    expect(solo.runout.value).toBe(1);
  });

  it('ignores records after ctx.now', () => {
    const early = computeDashboard(
      shots,
      games,
      { playerId: 'alice' },
      { ...ctx, now: T1 + 500_000 },
    );
    expect(early.potPct.n).toBe(5);
    expect(early.winRate.n).toBe(2);
    expect(early.standings.map((s) => s.sessionId)).toEqual(['s1']);
    expect(sessionStandings(shots, games, 's1', T1 + 3500).rows).toEqual([
      row('alice', 0, 0, 2, 1, 1),
    ]);
  });
});

describe('live snapshot', () => {
  it("current shooter's session pot %, shape last and mean, standings", () => {
    const live = computeLiveSnapshot(shots, games, 's1', 'alice', ctx);
    expect(live.sessionId).toBe('s1');
    expect(live.shooterId).toBe('alice');
    expect([live.potPct.value, live.potPct.n]).toEqual([0.6, 5]);
    expect(live.shapeLast).toBe(0.7);
    expect(live.shapeSessionMean).toBeCloseTo(0.7, 12);
    expect(live.standings.map((r) => r.playerId)).toEqual(['alice', 'bob']);
  });

  it('has no shape before the shooter keeps the table', () => {
    const live = computeLiveSnapshot(shots, games, 's2', 'bob', ctx);
    expect(live.shapeLast).toBeNull();
    expect(live.shapeSessionMean).toBeNull();
    expect(live.potPct.value).toBe(0);
    // dan kept the table once; the fixture scores untagged tables as 0
    expect(computeLiveSnapshot(shots, games, 's2', 'dan', ctx).shapeLast).toBe(0);
  });
});

describe('session standings ordering', () => {
  it('wins desc, then losses asc, then player id', () => {
    const mk = (id: string, playerIds: string[], winner: string) =>
      game({
        id,
        sessionId: 'q',
        format: 'singles',
        playerIds,
        breakerId: winner,
        winnerIds: [winner],
        startedAt: 10,
      });
    const st = sessionStandings(
      [],
      [mk('q1', ['a', 'b'], 'a'), mk('q2', ['c', 'b'], 'c'), mk('q3', ['d', 'c'], 'd')],
      'q',
    );
    expect(st.rows.map((r) => [r.playerId, r.wins, r.losses])).toEqual([
      ['a', 1, 0],
      ['d', 1, 0],
      ['c', 1, 1],
      ['b', 0, 2],
    ]);
    expect(st.startedAt).toBe(10);
    expect(sessionStandings([], [], 'none')).toEqual({
      sessionId: 'none',
      startedAt: null,
      rows: [],
    });
  });
});
