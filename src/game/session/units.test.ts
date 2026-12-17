import { describe, expect, it } from 'vitest';
import { WPA_RULES } from '../rules/config.ts';
import type { SessionSetup } from '../types.ts';
import { rotationBreaker, sideBreaker } from './breakRule.ts';
import { doublesInningOrder, nextTeamMember, otherTeam, teamOf, teamOpener } from './doubles.ts';
import {
  allowedFormats,
  defineSessionSetup,
  playersPerRack,
  validateSessionSetup,
} from './formats.ts';
import {
  advanceWinnerStays,
  initialWinnerStays,
  overrideWinnerStays,
  roundRobinPair,
  roundRobinSchedule,
  rotateTo,
} from './rotation.ts';

const ref = (id: string) => ({ id, sigmaAimDeg: 1 });

describe('formats', () => {
  it('player count → formats (SPEC §8.2 table)', () => {
    expect(allowedFormats(0)).toEqual([]);
    expect(allowedFormats(1)).toEqual(['solo']);
    expect(allowedFormats(2)).toEqual(['singles']);
    expect(allowedFormats(3)).toEqual(['rotation']);
    expect(allowedFormats(4)).toEqual(['rotation', 'doubles']);
    for (const n of [5, 6, 7, 8]) expect(allowedFormats(n)).toEqual(['rotation']);
    expect(allowedFormats(9)).toEqual([]);
    expect(allowedFormats(2.5)).toEqual([]);
    expect([
      playersPerRack('solo'),
      playersPerRack('singles'),
      playersPerRack('rotation'),
      playersPerRack('doubles'),
    ]).toEqual([1, 2, 2, 4]);
  });

  it('defineSessionSetup fills defaults', () => {
    const s = defineSessionSetup({
      id: 's',
      players: [ref('A'), ref('B')],
      firstBreakerId: 'A',
      createdAt: 1,
    });
    expect(s).toEqual({
      id: 's',
      format: 'singles',
      players: [ref('A'), ref('B')],
      teams: null,
      rotationRule: 'winnerStays',
      firstBreakerId: 'A',
      breakRule: 'alternate',
      doublesOrder: 'continue',
      rules: WPA_RULES,
      createdAt: 1,
    });
    const d = defineSessionSetup({
      id: 's',
      players: ['a', 'b', 'c', 'd'].map(ref),
      firstBreakerId: 'a',
      createdAt: 1,
      format: 'doubles',
      rules: { eightOnBreak: 'respot' },
    });
    expect(d.teams).toBeNull();
    expect(d.rules.eightOnBreak).toBe('respot');
    expect(
      defineSessionSetup({ id: 's', players: [], firstBreakerId: 'x', createdAt: 1 }).format,
    ).toBe('singles');
  });

  it('validateSessionSetup reports problems', () => {
    const ok: SessionSetup = defineSessionSetup({
      id: 's',
      players: ['a', 'b', 'c', 'd'].map(ref),
      firstBreakerId: 'a',
      createdAt: 1,
      format: 'doubles',
      teams: { A: ['a', 'b'], B: ['c', 'd'] },
    });
    expect(validateSessionSetup(ok)).toEqual([]);
    expect(validateSessionSetup({ ...ok, teams: null })).toEqual(['doubles needs teams']);
    expect(validateSessionSetup({ ...ok, teams: { A: ['a'], B: ['c', 'd'] } })).toEqual([
      'each team needs exactly 2 players',
    ]);
    expect(validateSessionSetup({ ...ok, teams: { A: ['a', 'a'], B: ['c', 'd'] } })).toEqual([
      'teams must split the 4 players',
    ]);
    expect(validateSessionSetup({ ...ok, teams: { A: ['a', 'x'], B: ['c', 'd'] } })).toEqual([
      'teams must split the 4 players',
    ]);
    expect(
      validateSessionSetup({
        ...ok,
        format: 'singles',
        firstBreakerId: 'z',
        players: [ref('a'), { id: 'a', sigmaAimDeg: 0 }],
      }),
    ).toEqual([
      'player ids must be unique',
      'first breaker must be a player',
      'sigmaAimDeg must be > 0',
    ]);
    expect(validateSessionSetup({ ...ok, format: 'solo' })).toEqual([
      'format solo is not allowed with 4 players',
    ]);
  });
});

describe('doubles helpers', () => {
  const teams = { A: ['a1', 'a2'], B: ['b1', 'b2'] } as const;

  it('team lookups', () => {
    expect(teamOf(teams, 'a2')).toBe('A');
    expect(teamOf(teams, 'b1')).toBe('B');
    expect(teamOf(teams, 'x')).toBeNull();
    expect(otherTeam('A')).toBe('B');
    expect(otherTeam('B')).toBe('A');
    expect(nextTeamMember(teams.A, 'a1')).toBe('a2');
    expect(nextTeamMember(teams.A, 'a2')).toBe('a1');
    expect(nextTeamMember(teams.A, null)).toBe('a1');
    expect(nextTeamMember(teams.A, 'b1')).toBe('a1');
    expect(() => nextTeamMember([], null)).toThrow('empty team');
  });

  it('inning order a1, b1, a2, b2', () => {
    expect(doublesInningOrder(teams, 'a1', 'b1')).toEqual(['a1', 'b1', 'a2', 'b2']);
    expect(doublesInningOrder(teams, 'b2', 'a2')).toEqual(['b2', 'a2', 'b1', 'a1']);
    expect(doublesInningOrder(teams, 'a1', 'zz')).toEqual(['a1', 'b1', 'a2', 'b2']);
    expect(() => doublesInningOrder(teams, 'zz', 'b1')).toThrow('not in a team');
  });

  it('team opener: continue vs restart', () => {
    const history = [
      { inningOrder: ['a1', 'b1', 'a2', 'b2'], shooterIds: ['a1', 'b1', 'a2', 'a2'] },
      { inningOrder: ['b2', 'a1', 'b1', 'a2'], shooterIds: ['b2'] },
    ];
    expect(teamOpener(teams.A, history, 'continue')).toBe('a1');
    expect(teamOpener(teams.B, history, 'continue')).toBe('b1');
    expect(teamOpener(teams.A, history, 'restart')).toBe('a2');
    expect(teamOpener(teams.B, history, 'restart')).toBe('b1');
    expect(teamOpener(teams.A, [], 'continue', 'a2')).toBe('a2');
    expect(teamOpener(teams.A, [], 'continue', 'b1')).toBe('a1');
    expect(teamOpener(teams.A, [], 'continue')).toBe('a1');
  });
});

describe('rotation helpers', () => {
  it('rotateTo', () => {
    expect(rotateTo(['a', 'b', 'c'], 'b')).toEqual(['b', 'c', 'a']);
    expect(rotateTo(['a', 'b', 'c'], 'a')).toEqual(['a', 'b', 'c']);
    expect(rotateTo(['a', 'b', 'c'], 'z')).toEqual(['a', 'b', 'c']);
  });

  it('winner stays: loser to the back, challenger from the head', () => {
    const s0 = initialWinnerStays(['P', 'Q', 'R', 'S'], 'Q');
    expect(s0).toEqual({ pair: ['Q', 'R'], queue: ['S', 'P'] });
    const s1 = advanceWinnerStays(s0, 'R');
    expect(s1).toEqual({ pair: ['R', 'S'], queue: ['P', 'Q'] });
    expect(advanceWinnerStays(s1, null)).toEqual({ pair: ['R', 'P'], queue: ['Q', 'S'] });
    expect(advanceWinnerStays({ pair: ['A', 'B'], queue: [] }, 'B')).toEqual({
      pair: ['B', 'A'],
      queue: [],
    });
    expect(() => initialWinnerStays(['A'], 'A')).toThrow('at least 2');
  });

  it('override keeps the skipped challenger up next', () => {
    expect(overrideWinnerStays({ pair: ['Q', 'S'], queue: ['P', 'R'] }, ['Q', 'P'])).toEqual({
      pair: ['Q', 'P'],
      queue: ['S', 'R'],
    });
    expect(overrideWinnerStays({ pair: ['Q', 'S'], queue: ['P', 'R'] }, ['R', 'P'])).toEqual({
      pair: ['R', 'P'],
      queue: ['Q', 'S'],
    });
  });

  it('round-robin: every pair exactly once per cycle, first player first', () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8]) {
      const roster = Array.from({ length: n }, (_, i) => `p${i}`);
      const schedule = roundRobinSchedule(roster);
      expect(schedule).toHaveLength((n * (n - 1)) / 2);
      const keys = new Set(schedule.map((p) => [...p].sort().join('-')));
      expect(keys.size).toBe(schedule.length);
      expect(schedule[0]).toContain('p0');
    }
    expect(roundRobinSchedule(['A', 'B', 'C'])).toEqual([
      ['A', 'B'],
      ['C', 'A'],
      ['B', 'C'],
    ]);
    expect(roundRobinSchedule(['A'])).toEqual([]);
    const s = roundRobinSchedule(['A', 'B', 'C']);
    expect(roundRobinPair(s, 3)).toEqual(['A', 'B']);
    expect(roundRobinPair(s, -1)).toEqual(['B', 'C']);
    expect(() => roundRobinPair([], 0)).toThrow('empty');
  });
});

describe('break rules', () => {
  const sides = ['A', 'B'] as const;
  it('singles / doubles sides', () => {
    expect(sideBreaker('alternate', { breakerSide: 'A', winnerSide: 'A' }, sides)).toBe('B');
    expect(sideBreaker('alternate', { breakerSide: 'B', winnerSide: null }, sides)).toBe('A');
    expect(sideBreaker('winner', { breakerSide: 'A', winnerSide: 'B' }, sides)).toBe('B');
    expect(sideBreaker('winner', { breakerSide: 'A', winnerSide: null }, sides)).toBe('B');
    expect(sideBreaker('loser', { breakerSide: 'A', winnerSide: 'A' }, sides)).toBe('B');
    expect(sideBreaker('loser', { breakerSide: 'B', winnerSide: 'A' }, sides)).toBe('B');
  });

  it('rotation: pair changes', () => {
    const prev = { playerIds: ['Q', 'R'], breakerId: 'Q', winnerId: 'Q' };
    // winner stays: Q champion vs S incoming
    expect(rotationBreaker('alternate', prev, ['Q', 'S'], {})).toBe('S');
    expect(rotationBreaker('loser', prev, ['Q', 'S'], {})).toBe('S');
    expect(rotationBreaker('winner', prev, ['Q', 'S'], {})).toBe('Q');
    // round-robin: loser R stays
    expect(rotationBreaker('loser', prev, ['R', 'S'], {})).toBe('R');
    expect(rotationBreaker('winner', prev, ['R', 'S'], { R: 2, S: 1 })).toBe('S');
    // both new: fewer breaks, ties to the first
    expect(rotationBreaker('alternate', prev, ['S', 'T'], { S: 1 })).toBe('T');
    expect(rotationBreaker('alternate', prev, ['S', 'T'], {})).toBe('S');
    // no winner
    const none = { ...prev, winnerId: null };
    expect(rotationBreaker('loser', none, ['Q', 'S'], {})).toBe('S');
    expect(rotationBreaker('winner', none, ['Q', 'S'], { Q: 3 })).toBe('S');
  });

  it('rotation: same pair uses singles semantics', () => {
    const prev = { playerIds: ['Q', 'R'], breakerId: 'R', winnerId: 'Q' };
    expect(rotationBreaker('alternate', prev, ['Q', 'R'], {})).toBe('Q');
    expect(rotationBreaker('winner', prev, ['R', 'Q'], {})).toBe('Q');
    expect(rotationBreaker('loser', prev, ['Q', 'R'], {})).toBe('R');
    expect(
      rotationBreaker('alternate', { ...prev, breakerId: 'Q', winnerId: null }, ['Q', 'R'], {}),
    ).toBe('R');
  });
});
