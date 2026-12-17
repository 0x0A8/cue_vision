import { describe, expect, it } from 'vitest';
import { play, type Step } from '../__fixtures__/tables.ts';
import type { BreakRule, RotationRule, Teams } from '../types.ts';
import { defineSessionSetup } from './formats.ts';
import {
  applyCorrection,
  confirmRack,
  createSession,
  currentRack,
  endRackManually,
  proposeNextRack,
  recordObservation,
  resolveEightOnBreak,
  sessionGames,
  sessionShots,
  type NextRackProposal,
  type RackOverrides,
  type Session,
  type SessionRack,
} from './session.ts';
import { sessionStandings } from './standings.ts';

const ref = (id: string) => ({ id, sigmaAimDeg: 1 });

/** Breaker misses the break, the next shooter pots the 8 early: the breaker's side wins. */
const BREAKER_WINS: readonly Step[] = [{ pot: [] }, { pot: [8] }];
/** Breaker misses, next misses, the third shooter (breaker's side) pots the 8 early: breaker loses. */
const BREAKER_LOSES: readonly Step[] = [{ pot: [] }, { pot: [] }, { pot: [8] }];

function rack(s: Session): SessionRack {
  const r = currentRack(s);
  if (r === null) throw new Error('no rack');
  return r;
}
function proposal(s: Session): NextRackProposal {
  const p = proposeNextRack(s);
  if (p === null) throw new Error('no proposal');
  return p;
}
function first<T>(xs: readonly (T | undefined)[]): T {
  const x = xs[0];
  if (x === undefined) throw new Error('empty');
  return x;
}

let rackCounter = 0;
function playRack(session: Session, steps: readonly Step[], overrides?: RackOverrides): Session {
  const rackId = `rack${rackCounter++}`;
  let s = confirmRack(session, { rackId, startedAt: 100, ...(overrides ? { overrides } : {}) });
  for (const obs of play(steps, undefined, `${rackId}-`)) s = recordObservation(s, obs);
  return s;
}

function singlesSession(breakRule: BreakRule = 'alternate'): Session {
  return createSession(
    defineSessionSetup({
      id: 'S',
      players: [ref('A'), ref('B')],
      firstBreakerId: 'B',
      createdAt: 1,
      breakRule,
    }),
  );
}

const teams: Teams = { A: ['a1', 'a2'], B: ['b1', 'b2'] };
function doublesSession(
  breakRule: BreakRule = 'alternate',
  doublesOrder: 'continue' | 'restart' = 'continue',
): Session {
  return createSession(
    defineSessionSetup({
      id: 'D',
      players: ['a1', 'a2', 'b1', 'b2'].map(ref),
      teams,
      format: 'doubles',
      firstBreakerId: 'a1',
      createdAt: 1,
      breakRule,
      doublesOrder,
    }),
  );
}

function rotationSession(
  rotationRule: RotationRule,
  breakRule: BreakRule = 'alternate',
  n = 4,
): Session {
  const ids = ['P', 'Q', 'R', 'S', 'T'].slice(0, n);
  return createSession(
    defineSessionSetup({
      id: 'R',
      players: ids.map(ref),
      format: 'rotation',
      firstBreakerId: 'Q',
      createdAt: 1,
      rotationRule,
      breakRule,
    }),
  );
}

describe('session lifecycle', () => {
  it('rejects invalid setups', () => {
    expect(() =>
      createSession(
        defineSessionSetup({ id: 'x', players: [ref('A')], firstBreakerId: 'Z', createdAt: 1 }),
      ),
    ).toThrow('invalid session setup: first breaker must be a player');
  });

  it('proposes, confirms, records and guards', () => {
    let s = singlesSession();
    expect(currentRack(s)).toBeNull();
    expect(() => recordObservation(s, first(play([{ pot: [] }])))).toThrow('no rack in progress');
    expect(() => endRackManually(s, { reason: 'abandoned', at: 1 })).toThrow('no rack in progress');
    expect(proposeNextRack(s)).toEqual({
      index: 0,
      playerIds: ['A', 'B'],
      teams: null,
      breakerId: 'B',
      inningOrder: ['B', 'A'],
      upNext: [],
      reRackOf: null,
    });
    s = confirmRack(s, { rackId: 'x0', startedAt: 10 });
    expect(proposeNextRack(s)).toBeNull();
    expect(() => confirmRack(s, { rackId: 'x1', startedAt: 10 })).toThrow('still in progress');
    const [o0, o1, o2] = play([{ pot: [] }, { pot: [8] }, { pot: [] }], undefined, 'x0-');
    s = recordObservation(s, first([o0]));
    expect(() => recordObservation(s, first([o0]))).toThrow('duplicate observation');
    s = recordObservation(s, first([o1]));
    expect(currentRack(s)?.result.state.winnerIds).toEqual(['B']);
    // Observations after the rack ended are dropped.
    expect(recordObservation(s, first([o2]))).toBe(s);
    expect(() => confirmRack(s, { rackId: 'x0', startedAt: 10 })).toThrow('duplicate rack id');
    expect(sessionShots(s)).toHaveLength(2);
    expect(sessionGames(s)[0]).toMatchObject({
      id: 'x0',
      winnerIds: ['B'],
      endReason: 'earlyEight',
      startedAt: 10,
    });
  });

  it('validates overrides', () => {
    const s = singlesSession();
    expect(() =>
      confirmRack(s, { rackId: 'y', startedAt: 1, overrides: { playerIds: ['A'] } }),
    ).toThrow('invalid players');
    expect(() =>
      confirmRack(s, { rackId: 'y', startedAt: 1, overrides: { playerIds: ['A', 'A'] } }),
    ).toThrow('invalid players');
    expect(() =>
      confirmRack(s, { rackId: 'y', startedAt: 1, overrides: { playerIds: ['A', 'Z'] } }),
    ).toThrow('invalid players');
    expect(() =>
      confirmRack(s, { rackId: 'y', startedAt: 1, overrides: { breakerId: 'Z' } }),
    ).toThrow('not at the table');
    const d = doublesSession();
    expect(() =>
      confirmRack(d, {
        rackId: 'y',
        startedAt: 1,
        overrides: { teams: { A: ['a1', 'a2', 'b1'], B: ['b2'] } },
      }),
    ).toThrow('invalid players');
    const ok = confirmRack(s, { rackId: 'y', startedAt: 1, overrides: { breakerId: 'A' } });
    expect(currentRack(ok)?.setup).toMatchObject({ breakerId: 'A', inningOrder: ['A', 'B'] });
  });
});

describe('break rule × format: singles', () => {
  it('alternate: the other player from the previous breaker', () => {
    let s = playRack(singlesSession('alternate'), BREAKER_WINS);
    expect(proposeNextRack(s)?.breakerId).toBe('A');
    s = playRack(s, BREAKER_WINS);
    expect(proposeNextRack(s)?.breakerId).toBe('B');
  });

  it('winner and loser', () => {
    const w = playRack(singlesSession('winner'), BREAKER_LOSES);
    expect(proposeNextRack(w)?.breakerId).toBe('A');
    const w2 = playRack(singlesSession('winner'), BREAKER_WINS);
    expect(proposeNextRack(w2)?.breakerId).toBe('B');
    const l = playRack(singlesSession('loser'), BREAKER_WINS);
    expect(proposeNextRack(l)?.breakerId).toBe('A');
  });

  it('a rack without a winner falls back to alternate', () => {
    let s = singlesSession('winner');
    s = confirmRack(s, { rackId: 'z', startedAt: 1 });
    s = endRackManually(s, { reason: 'abandoned', at: 5 });
    expect(proposeNextRack(s)?.breakerId).toBe('A');
    expect(sessionStandings(s).players).toEqual([
      { playerId: 'A', wins: 0, losses: 0, racksPlayed: 1 },
      { playerId: 'B', wins: 0, losses: 0, racksPlayed: 1 },
    ]);
  });
});

describe('break rule × format: doubles', () => {
  it('teammates alternate within racks and across racks (continue)', () => {
    let s = playRack(doublesSession(), BREAKER_LOSES);
    const r0 = rack(s);
    expect(r0.setup.inningOrder).toEqual(['a1', 'b1', 'a2', 'b2']);
    expect(r0.result.shots.map((x) => x.shooterId)).toEqual(['a1', 'b1', 'a2']);
    expect(r0.result.state).toMatchObject({ winnerIds: ['b1', 'b2'], winnerTeam: 'B' });
    // alternate → team B breaks; B's last shooter was b1 → b2; A's last was a2 → a1.
    const p = proposal(s);
    expect(p).toMatchObject({
      breakerId: 'b2',
      inningOrder: ['b2', 'a1', 'b1', 'a2'],
      teams,
      upNext: [],
    });
    s = playRack(s, BREAKER_WINS);
    expect(rack(s).result.shots.map((x) => x.shooterId)).toEqual(['b2', 'a1']);
    // B won again; alternate → A breaks with a2 (a1 shot last).
    expect(proposeNextRack(s)).toMatchObject({
      breakerId: 'a2',
      inningOrder: ['a2', 'b1', 'a1', 'b2'],
    });
    expect(sessionStandings(s)).toEqual({
      players: [
        { playerId: 'a1', wins: 0, losses: 2, racksPlayed: 2 },
        { playerId: 'a2', wins: 0, losses: 2, racksPlayed: 2 },
        { playerId: 'b1', wins: 2, losses: 0, racksPlayed: 2 },
        { playerId: 'b2', wins: 2, losses: 0, racksPlayed: 2 },
      ],
      teams: [
        { team: 'A', wins: 0, losses: 2 },
        { team: 'B', wins: 2, losses: 0 },
      ],
    });
  });

  it('restart: each team opens with the member who did not open last rack', () => {
    const s = playRack(doublesSession('alternate', 'restart'), BREAKER_LOSES);
    expect(proposeNextRack(s)).toMatchObject({
      breakerId: 'b2',
      inningOrder: ['b2', 'a2', 'b1', 'a1'],
    });
  });

  it('winner and loser pick the team', () => {
    const w = playRack(doublesSession('winner'), BREAKER_WINS);
    expect(proposeNextRack(w)?.breakerId).toBe('a2');
    expect(sessionStandings(w).teams).toEqual([
      { team: 'A', wins: 1, losses: 0 },
      { team: 'B', wins: 0, losses: 1 },
    ]);
    const l = playRack(doublesSession('loser'), BREAKER_WINS);
    expect(proposeNextRack(l)?.breakerId).toBe('b2');
  });

  it('team override recomputes the breaker and order', () => {
    const s = playRack(doublesSession(), BREAKER_WINS);
    const swapped: Teams = { A: ['a1', 'b1'], B: ['a2', 'b2'] };
    const next = confirmRack(s, { rackId: 'dx', startedAt: 1, overrides: { teams: swapped } });
    const setup = rack(next).setup;
    expect(setup.teams).toEqual(swapped);
    expect(setup.playerIds).toEqual(['a1', 'b1', 'a2', 'b2']);
    // The previous breaker a1 is now in team A → alternate gives team B = (a2, b2), who never shot → a2.
    expect(setup.breakerId).toBe('a2');
    expect(setup.inningOrder[0]).toBe('a2');
  });
});

describe('break rule × format: rotation (winner stays)', () => {
  it('queue: loser to the back, challenger breaks under alternate', () => {
    let s = rotationSession('winnerStays');
    expect(proposeNextRack(s)).toMatchObject({
      playerIds: ['Q', 'R'],
      breakerId: 'Q',
      upNext: ['S'],
    });
    s = playRack(s, BREAKER_WINS); // Q beats R
    expect(s.rotation.queue).toEqual(['S', 'P']);
    expect(proposeNextRack(s)).toMatchObject({
      playerIds: ['Q', 'S'],
      breakerId: 'S',
      upNext: ['P'],
    });
    s = playRack(s, BREAKER_WINS); // S beats Q
    expect(proposeNextRack(s)).toMatchObject({
      playerIds: ['S', 'P'],
      breakerId: 'P',
      upNext: ['R'],
    });
    expect(sessionStandings(s).players).toEqual([
      { playerId: 'P', wins: 0, losses: 0, racksPlayed: 0 },
      { playerId: 'Q', wins: 1, losses: 1, racksPlayed: 2 },
      { playerId: 'R', wins: 0, losses: 1, racksPlayed: 1 },
      { playerId: 'S', wins: 1, losses: 0, racksPlayed: 1 },
    ]);
  });

  it('winner rule: the champion breaks; loser rule: the challenger', () => {
    const w = playRack(rotationSession('winnerStays', 'winner'), BREAKER_LOSES); // R beats Q
    expect(proposeNextRack(w)).toMatchObject({ playerIds: ['R', 'S'], breakerId: 'R' });
    const l = playRack(rotationSession('winnerStays', 'loser'), BREAKER_LOSES);
    expect(proposeNextRack(l)).toMatchObject({ playerIds: ['R', 'S'], breakerId: 'S' });
  });

  it('manual override: picked player leaves the queue, the skipped challenger stays up next', () => {
    let s = playRack(rotationSession('winnerStays'), BREAKER_WINS); // pair Q,S proposed; queue [P, R]
    s = confirmRack(s, { rackId: 'ov', startedAt: 1, overrides: { playerIds: ['Q', 'P'] } });
    expect(s.rotation.queue).toEqual(['S', 'R']);
    expect(rack(s).setup).toMatchObject({ playerIds: ['Q', 'P'], breakerId: 'P' });
  });

  it('3 players cycle through the queue', () => {
    let s = rotationSession('winnerStays', 'alternate', 3);
    expect(proposeNextRack(s)).toMatchObject({ playerIds: ['Q', 'R'], upNext: ['P'] });
    s = playRack(s, BREAKER_LOSES); // R beats Q
    expect(proposeNextRack(s)).toMatchObject({
      playerIds: ['R', 'P'],
      breakerId: 'P',
      upNext: ['Q'],
    });
  });
});

describe('break rule × format: rotation (round-robin)', () => {
  it('cycles all pairs; override does not stall the schedule', () => {
    let s = rotationSession('roundRobin', 'alternate', 3); // roster from Q: Q, R, P → QR, PQ, RP
    expect(proposeNextRack(s)).toMatchObject({
      playerIds: ['Q', 'R'],
      breakerId: 'Q',
      upNext: ['P', 'Q'],
    });
    s = playRack(s, BREAKER_WINS); // Q beats R
    expect(proposeNextRack(s)).toMatchObject({
      playerIds: ['P', 'Q'],
      breakerId: 'P',
      upNext: ['R', 'P'],
    });
    s = playRack(s, BREAKER_WINS, { playerIds: ['R', 'P'] }); // override instead of P-Q; P beats R
    expect(s.rotation.scheduleIndex).toBe(1);
    // Q-R → R-P: P is the incoming player.
    expect(rack(s).setup.breakerId).toBe('P');
    // The schedule moves on to its next pair (R-P again); same pair → alternate gives R.
    expect(proposeNextRack(s)).toMatchObject({
      playerIds: ['R', 'P'],
      breakerId: 'R',
      upNext: ['Q', 'R'],
    });
  });

  it('winner / loser rules', () => {
    const w = playRack(rotationSession('roundRobin', 'winner', 3), BREAKER_LOSES); // R beats Q; next P,Q
    // The winner R is not at the table → fewer breaks: P (0) vs Q (1).
    expect(proposeNextRack(w)?.breakerId).toBe('P');
    const l = playRack(rotationSession('roundRobin', 'loser', 3), BREAKER_LOSES);
    // The loser Q stays at the table and breaks.
    expect(proposeNextRack(l)?.breakerId).toBe('Q');
  });
});

describe('re-rack after an 8 on the break', () => {
  it('proposes a re-rack with the same players and breaker; respot resumes the rack', () => {
    let s = rotationSession('winnerStays');
    s = confirmRack(s, { rackId: 'rr', startedAt: 1 });
    s = recordObservation(s, first(play([{ pot: [8, 3] }], undefined, 'rr-')));
    expect(rack(s).result.state.endReason).toBe('reRack');
    expect(proposeNextRack(s)).toMatchObject({
      playerIds: ['Q', 'R'],
      breakerId: 'Q',
      reRackOf: 'rr',
      upNext: ['S'],
    });
    expect(sessionStandings(s).players.every((p) => p.racksPlayed === 0)).toBe(true);
    const respot = resolveEightOnBreak(s, 'rr', 'respot');
    expect(rack(respot).result.state).toMatchObject({ finished: false, shooterId: 'Q' });
    expect(proposeNextRack(respot)).toBeNull();
    const back = resolveEightOnBreak(respot, 'rr', 'reRack');
    expect(rack(back).result.state.endReason).toBe('reRack');
    const next = confirmRack(s, { rackId: 'rr2', startedAt: 2 });
    expect(next.rotation.queue).toEqual(['S', 'P']);
    expect(() => resolveEightOnBreak(next, 'rr', 'respot')).toThrow('only the latest rack');
    expect(() => resolveEightOnBreak(next, 'nope', 'respot')).toThrow('unknown rack');
  });

  it('with a scratch the incoming player breaks the re-rack (singles and round-robin)', () => {
    let s = singlesSession();
    s = confirmRack(s, { rackId: 'q', startedAt: 1 });
    s = recordObservation(s, first(play([{ pot: [8, 0] }], undefined, 'q-')));
    expect(proposeNextRack(s)).toMatchObject({
      breakerId: 'A',
      inningOrder: ['A', 'B'],
      reRackOf: 'q',
    });
    // After the re-rack is played, alternate looks at the re-rack's breaker.
    s = playRack(s, BREAKER_WINS);
    expect(proposeNextRack(s)?.breakerId).toBe('B');

    let rr = rotationSession('roundRobin', 'alternate', 3);
    rr = confirmRack(rr, { rackId: 'w', startedAt: 1 });
    rr = recordObservation(rr, first(play([{ pot: [8, 0] }], undefined, 'w-')));
    expect(proposeNextRack(rr)).toMatchObject({ playerIds: ['Q', 'R'], breakerId: 'R' });
    rr = confirmRack(rr, { rackId: 'w2', startedAt: 1 });
    expect(rr.rotation.scheduleIndex).toBe(0);
  });

  it('a re-rack override that drops the re-rack breaker uses the break rule', () => {
    let s = rotationSession('winnerStays');
    s = confirmRack(s, { rackId: 'v', startedAt: 1 });
    s = recordObservation(s, first(play([{ pot: [8] }], undefined, 'v-')));
    s = confirmRack(s, { rackId: 'v2', startedAt: 1, overrides: { playerIds: ['R', 'S'] } });
    expect(rack(s).setup.breakerId).toBe('R');
  });
});

describe('corrections through the session', () => {
  it('changing the shooter re-derives the rack and the next proposal', () => {
    let s = playRack(singlesSession(), [{ pot: [] }, { pot: [] }, { pot: [8] }]); // B, A, B → B loses
    const played = rack(s);
    expect(played.result.state.winnerIds).toEqual(['A']);
    s = applyCorrection(s, played.setup.rackId, `${played.setup.rackId}-2`, {
      type: 'setShooter',
      playerId: 'A',
    });
    const fixed = rack(s);
    expect(fixed.result.shots.map((x) => x.shooterId)).toEqual(['B', 'A', 'A']);
    expect(fixed.result.state.winnerIds).toEqual(['B']);
    expect(fixed.observations[2]?.corrections).toEqual([{ type: 'setShooter', playerId: 'A' }]);
    expect(proposeNextRack(s)?.breakerId).toBe('A');
    expect(() =>
      applyCorrection(s, played.setup.rackId, 'nope', { type: 'notAShot', value: true }),
    ).toThrow('unknown observation');
    expect(() => applyCorrection(s, 'nope', 'x', { type: 'notAShot', value: true })).toThrow(
      'unknown rack',
    );
    expect(() =>
      applyCorrection(s, played.setup.rackId, `${played.setup.rackId}-0`, {
        type: 'setShooter',
        playerId: 'Z',
      }),
    ).toThrow('not in rack');
    const unpinned = applyCorrection(s, played.setup.rackId, `${played.setup.rackId}-2`, {
      type: 'setShooter',
      playerId: null,
    });
    expect(rack(unpinned).result.state.winnerIds).toEqual(['A']);
  });

  it('notAShot on the losing shot re-opens the rack, which then accepts observations', () => {
    let s = playRack(singlesSession(), [{ pot: [] }, { pot: [8] }]);
    const id = rack(s).setup.rackId;
    s = applyCorrection(s, id, `${id}-1`, { type: 'notAShot', value: true });
    expect(rack(s).result.state).toMatchObject({ finished: false, shooterId: 'A' });
    const extra = first(play([{ pot: [3] }], [0, 3, 8], 'extra-'));
    s = recordObservation(s, extra);
    expect(rack(s).result.shots.map((x) => x.id)).toEqual([`${id}-0`, 'extra-0']);
  });
});

describe('manual ends and solo', () => {
  it('forfeit with a winner counts in the standings', () => {
    let s = singlesSession();
    s = confirmRack(s, { rackId: 'f', startedAt: 1 });
    expect(() => endRackManually(s, { reason: 'forfeit', at: 2, winnerId: 'Z' })).toThrow(
      'not in the rack',
    );
    s = endRackManually(s, { reason: 'forfeit', at: 2, winnerId: 'A' });
    expect(rack(s).manualEnd).toEqual({ reason: 'forfeit', winnerId: 'A', at: 2 });
    expect(sessionGames(s)[0]).toMatchObject({
      endReason: 'forfeit',
      winnerIds: ['A'],
      endedAt: 2,
    });
    expect(sessionStandings(s).players[0]).toEqual({
      playerId: 'A',
      wins: 1,
      losses: 0,
      racksPlayed: 1,
    });
    expect(() => endRackManually(s, { reason: 'forfeit', at: 3 })).toThrow('no rack in progress');
    // A correction keeps the manual end.
    const c = applyCorrection(
      recordObservation(
        confirmRack(singlesSession(), { rackId: 'g', startedAt: 1 }),
        first(play([{ pot: [] }], undefined, 'g-')),
      ),
      'g',
      'g-0',
      { type: 'foul', fouls: ['other'] },
    );
    const ended = endRackManually(c, { reason: 'abandoned', at: 4 });
    const again = applyCorrection(ended, 'g', 'g-0', { type: 'foul', fouls: [] });
    expect(rack(again).result.state.endReason).toBe('abandoned');
  });

  it('solo: same player every rack; cleared racks count as played only', () => {
    let s = createSession(
      defineSessionSetup({ id: 'solo', players: [ref('A')], firstBreakerId: 'A', createdAt: 1 }),
    );
    expect(proposeNextRack(s)).toMatchObject({
      playerIds: ['A'],
      breakerId: 'A',
      inningOrder: ['A'],
    });
    s = confirmRack(s, { rackId: 'so', startedAt: 1 });
    for (const o of play(
      [{ pot: [1, 2, 3, 4, 5, 6, 7, 8] }, { pot: [9, 10, 11, 12, 13, 14, 15] }],
      undefined,
      'so-',
    )) {
      s = recordObservation(s, o);
    }
    expect(rack(s).result.state).toMatchObject({ endReason: 'soloCleared', winnerIds: ['A'] });
    expect(sessionStandings(s)).toEqual({
      players: [{ playerId: 'A', wins: 0, losses: 0, racksPlayed: 1 }],
      teams: null,
    });
    expect(proposeNextRack(s)).toMatchObject({ index: 1, breakerId: 'A' });
  });
});
