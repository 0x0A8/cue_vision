import { describe, expect, it } from 'vitest';
import type { GameFormat, Group } from '../engine/records.ts';
import type { BallId } from '../engine/types.ts';
import scenarios from './__fixtures__/racks.json';
import { ctx, FULL_RACK, play, rackSetup, type Step } from './__fixtures__/tables.ts';
import { replayRack } from './replay.ts';
import type { RulesConfig } from './rules/config.ts';
import type { Teams } from './types.ts';

interface Scenario {
  readonly name: string;
  readonly format: GameFormat;
  readonly playerIds: readonly string[];
  readonly breakerId: string;
  readonly rules?: Partial<RulesConfig>;
  readonly start?: readonly BallId[];
  readonly steps: readonly Step[];
  readonly expect: {
    readonly shooters: readonly string[];
    readonly turnIndex?: readonly number[];
    readonly made: readonly boolean[];
    readonly continued: readonly boolean[];
    readonly endReason: string | null;
    readonly winnerIds: readonly string[];
    readonly groupByPlayer?: Readonly<Record<string, Group>>;
  };
}

describe('replayRack: JSON fixture racks', () => {
  for (const s of scenarios as unknown as readonly Scenario[]) {
    it(s.name, () => {
      const setup = rackSetup({ playerIds: s.playerIds, breakerId: s.breakerId });
      const r = replayRack(setup, play(s.steps, s.start), ctx(s.format, s.rules));
      expect(r.shots.map((x) => x.shooterId)).toEqual(s.expect.shooters);
      expect(r.shots.map((x) => x.made)).toEqual(s.expect.made);
      expect(r.shots.map((x) => x.turnContinued)).toEqual(s.expect.continued);
      if (s.expect.turnIndex) expect(r.shots.map((x) => x.turnIndex)).toEqual(s.expect.turnIndex);
      expect(r.state.endReason).toBe(s.expect.endReason);
      expect(r.state.winnerIds).toEqual(s.expect.winnerIds);
      expect(r.game.winnerIds).toEqual(s.expect.winnerIds);
      if (s.expect.groupByPlayer) expect(r.state.groupByPlayer).toEqual(s.expect.groupByPlayer);
      const last = r.shots.at(-1);
      if (s.expect.endReason !== null && last && s.format !== 'solo') {
        expect(last.wonRack || last.lostRack).toBe(true);
        expect(last.nextShooterId).toBeNull();
        expect(last.legalNextForShooter).toEqual([]);
      }
    });
  }
});

const singles = rackSetup({ playerIds: ['A', 'B'], breakerId: 'A' });

describe('replayRack: singles shot facts', () => {
  it('fills every derived field', () => {
    const obs = play([{ pot: [3, 10] }, { pot: [1] }, { pot: [] }, { pot: [9] }, { pot: [0] }]);
    const r = replayRack(singles, obs, ctx('singles'));
    const [brk, s1, s2, s3, s4] = r.shots;
    expect(brk).toMatchObject({
      id: 'o0',
      gameId: 'r0',
      sessionId: 's1',
      index: 0,
      turnIndex: 0,
      timestamp: 1000,
      format: 'singles',
      shooterId: 'A',
      teamId: null,
      opponentIds: ['B'],
      nextShooterId: 'A',
      type: 'break',
      legalAtStart: [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15],
      legalNextForShooter: [1, 2, 4, 5, 6, 7, 9, 11, 12, 13, 14, 15],
      legalNextForOpponent: [1, 2, 4, 5, 6, 7, 9, 11, 12, 13, 14, 15],
      pocketed: [3, 10],
      scratch: false,
      fouls: [],
      made: true,
      turnContinued: true,
      wonRack: false,
      lostRack: false,
      sigmaAtShotDeg: 1.0,
      nextShooterSigmaDeg: 1.0,
      aim: null,
    });
    expect(s1).toMatchObject({
      type: 'shot',
      legalNextForShooter: [2, 4, 5, 6, 7],
      legalNextForOpponent: [9, 11, 12, 13, 14, 15],
    });
    expect(s2).toMatchObject({ made: false, nextShooterId: 'B', nextShooterSigmaDeg: 1.5 });
    expect(s3).toMatchObject({
      shooterId: 'B',
      turnIndex: 1,
      opponentIds: ['A'],
      sigmaAtShotDeg: 1.5,
    });
    expect(s4).toMatchObject({
      scratch: true,
      fouls: ['scratch'],
      made: false,
      nextShooterId: 'A',
    });
    expect(r.state).toMatchObject({
      shotCount: 5,
      turnIndex: 2,
      breakPending: false,
      openTable: false,
      shooterId: 'A',
      legal: [2, 4, 5, 6, 7],
      ballInHand: { behindHeadString: false },
      finished: false,
      endReason: null,
      endedAt: null,
    });
    expect(r.game).toMatchObject({
      endReason: null,
      endedAt: null,
      breakerId: 'A',
      startedAt: 500,
    });
  });

  it('before the break', () => {
    const r = replayRack(singles, [], ctx('singles'));
    expect(r.state).toMatchObject({
      breakPending: true,
      openTable: true,
      shooterId: 'A',
      turnIndex: 0,
      legal: [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15],
    });
  });

  it('unknown sigma falls back to the default', () => {
    const r = replayRack(singles, play([{ pot: [] }]), { ...ctx('singles'), players: {} });
    expect(r.shots[0]?.sigmaAtShotDeg).toBe(1.0);
  });

  it('scratch on the break: ball in hand behind the head string for the opponent', () => {
    const r = replayRack(singles, play([{ pot: [1, 0] }]), ctx('singles'));
    expect(r.shots[0]).toMatchObject({ made: false, turnContinued: false, fouls: ['scratch'] });
    expect(r.state).toMatchObject({ shooterId: 'B', ballInHand: { behindHeadString: true } });
  });

  it('a foul on the next shot gives ball in hand anywhere and clears afterwards', () => {
    const obs = play([{ pot: [] }, { pot: [0] }, { pot: [] }]);
    const r1 = replayRack(singles, obs.slice(0, 2), ctx('singles'));
    expect(r1.state.ballInHand).toEqual({ behindHeadString: false });
    const r2 = replayRack(singles, obs, ctx('singles'));
    expect(r2.state.ballInHand).toBeNull();
  });

  it('a won rack ignores later observations', () => {
    const obs = play([
      { pot: [1, 2, 3, 4, 5, 6, 7] },
      { pot: [9] },
      { pot: [] },
      { pot: [8] },
      { pot: [] },
    ]);
    // break pockets all solids but the table stays open; shot 2 assigns stripes to A ...
    const r = replayRack(singles, obs, ctx('singles'));
    expect(r.state.groupByPlayer).toEqual({ A: 'stripes', B: 'solids' });
    // ... A misses, B is on the 8 and wins.
    expect(r.shots.map((s) => s.shooterId)).toEqual(['A', 'A', 'A', 'B']);
    expect(r.shots[3]).toMatchObject({ legalAtStart: [8], made: true, wonRack: true });
    expect(r.state).toMatchObject({
      finished: true,
      winnerIds: ['B'],
      shooterId: null,
      legal: [],
      endedAt: 1030,
      ignoredObservationIds: ['o4'],
    });
    expect(r.game).toMatchObject({ endReason: 'eightMade', endedAt: 1030, winnerIds: ['B'] });
  });
});

describe('replayRack: 8 on the break', () => {
  it('re-rack by default: the breaker re-breaks, no winner', () => {
    const r = replayRack(singles, play([{ pot: [8, 2] }, { pot: [] }]), ctx('singles'));
    expect(r.state).toMatchObject({
      finished: true,
      endReason: 'reRack',
      reRackBreakerId: 'A',
      winnerIds: [],
      ignoredObservationIds: ['o1'],
    });
    expect(r.shots[0]).toMatchObject({ wonRack: false, lostRack: false, turnContinued: false });
    expect(r.game.endReason).toBe('reRack');
    expect(r.game.endedAt).toBe(1000);
  });

  it('with a scratch, the incoming player breaks the re-rack', () => {
    const r = replayRack(singles, play([{ pot: [8, 0] }]), ctx('singles'));
    expect(r.state).toMatchObject({ endReason: 'reRack', reRackBreakerId: 'B' });
  });

  it('respot option: the 8 comes back and the breaker continues', () => {
    const obs = play([{ pot: [8, 3], reappear: [8] }, { pot: [1] }]);
    const r = replayRack(singles, obs, ctx('singles', { eightOnBreak: 'respot' }));
    expect(r.shots[0]).toMatchObject({
      pocketed: [3, 8],
      turnContinued: true,
      nextShooterId: 'A',
      legalNextForShooter: [1, 2, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15],
    });
    expect(r.state.groupByPlayer).toEqual({ A: 'solids', B: 'stripes' });
    expect(r.state.finished).toBe(false);
  });

  it('respot with a scratch: opponent has ball in hand behind the head string', () => {
    const r = replayRack(
      singles,
      play([{ pot: [8, 0] }]),
      ctx('singles', { eightOnBreakWithFoul: 'respot' }),
    );
    expect(r.state).toMatchObject({
      finished: false,
      shooterId: 'B',
      ballInHand: { behindHeadString: true },
      legal: [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15],
    });
  });

  it('the rack setup choice overrides the rules (Next rack card alternative)', () => {
    const r = replayRack(
      { ...singles, eightOnBreakChoice: 'respot' },
      play([{ pot: [8] }]),
      ctx('singles'),
    );
    expect(r.state).toMatchObject({ finished: false, shooterId: 'A' });
  });

  it('8 jumped off the table on the break counts as a foul', () => {
    const obs = play([{ pot: [], corrections: [{ type: 'eightOffTable', value: true }] }]);
    const r = replayRack(singles, obs, ctx('singles'));
    expect(r.shots[0]?.fouls).toEqual(['other']);
    expect(r.state).toMatchObject({ endReason: 'reRack', reRackBreakerId: 'B' });
  });
});

describe('replayRack: corrections', () => {
  const base: readonly Step[] = [{ pot: [] }, { pot: [9] }, { pot: [] }, { pot: [1] }, { pot: [] }];

  it('baseline', () => {
    const r = replayRack(singles, play(base), ctx('singles'));
    expect(r.shots.map((s) => s.shooterId)).toEqual(['A', 'B', 'B', 'A', 'A']);
  });

  it('setShooter reassigns that shot and re-derives later shooters', () => {
    const steps = base.map((s, i) =>
      i === 1 ? { ...s, corrections: [{ type: 'setShooter' as const, playerId: 'A' }] } : s,
    );
    const r = replayRack(singles, play(steps), ctx('singles'));
    expect(r.shots.map((s) => s.shooterId)).toEqual(['A', 'A', 'A', 'B', 'B']);
    expect(r.shots.map((s) => s.turnIndex)).toEqual([0, 0, 0, 1, 1]);
    // The break's next shooter follows the pin, and A now owns stripes.
    expect(r.shots[0]).toMatchObject({ nextShooterId: 'A', nextShooterSigmaDeg: 1.0 });
    expect(r.state.groupByPlayer).toEqual({ A: 'stripes', B: 'solids' });
    // Unpinning restores the original derivation.
    const unpinned = steps.map((s, i) =>
      i === 1 ? { ...s, corrections: [{ type: 'setShooter' as const, playerId: null }] } : s,
    );
    expect(
      replayRack(singles, play(unpinned), ctx('singles')).shots.map((s) => s.shooterId),
    ).toEqual(['A', 'B', 'B', 'A', 'A']);
  });

  it('a pinned shooter outside the inning order keeps the cursor', () => {
    const steps: readonly Step[] = [
      { pot: [], corrections: [{ type: 'setShooter', playerId: 'Z' }] },
      { pot: [] },
    ];
    const r = replayRack(singles, play(steps), ctx('singles'));
    expect(r.shots[0]).toMatchObject({
      shooterId: 'Z',
      opponentIds: ['A', 'B'],
      sigmaAtShotDeg: 1.0,
    });
    expect(r.shots[1]?.shooterId).toBe('B');
  });

  it('markPocketed: a ball vision still sees counts as pocketed (and vice versa)', () => {
    const steps: readonly Step[] = [
      { pot: [] },
      { pot: [], corrections: [{ type: 'markPocketed', ballId: 12, pocketed: true }] },
    ];
    const r = replayRack(singles, play(steps), ctx('singles'));
    expect(r.shots[1]).toMatchObject({
      shooterId: 'B',
      pocketed: [12],
      made: true,
      turnContinued: true,
    });
    expect(r.state.groupByPlayer).toEqual({ A: 'solids', B: 'stripes' });
    // A phantom 12 in later snapshots is ignored.
    const later = replayRack(singles, play([...steps, { pot: [12] }]), ctx('singles'));
    expect(later.shots[2]).toMatchObject({ pocketed: [], made: false });

    const notPocketed = replayRack(
      singles,
      play([
        { pot: [] },
        { pot: [5], corrections: [{ type: 'markPocketed', ballId: 5, pocketed: false }] },
      ]),
      ctx('singles'),
    );
    expect(notPocketed.shots[1]).toMatchObject({ pocketed: [], made: false });
    expect(notPocketed.state.shooterId).toBe('A');
  });

  it('a foul toggle turns a make into a turn change', () => {
    const steps: readonly Step[] = [
      { pot: [] },
      { pot: [9], corrections: [{ type: 'foul', fouls: ['wrongBallFirst'] }] },
    ];
    const r = replayRack(singles, play(steps), ctx('singles'));
    expect(r.shots[1]).toMatchObject({
      made: false,
      turnContinued: false,
      fouls: ['wrongBallFirst'],
      nextShooterId: 'A',
    });
    expect(r.state).toMatchObject({ openTable: true, ballInHand: { behindHeadString: false } });
  });

  it('notAShot observations are skipped', () => {
    const steps: readonly Step[] = [
      { pot: [] },
      { pot: [], corrections: [{ type: 'notAShot', value: true }] },
      { pot: [] },
    ];
    const r = replayRack(singles, play(steps), ctx('singles'));
    expect(r.shots.map((s) => [s.id, s.index, s.shooterId])).toEqual([
      ['o0', 0, 'A'],
      ['o2', 1, 'B'],
    ]);
  });

  it('Phase 6 aim measurement passes through to the shot facts', () => {
    const aim = {
      firstObjectBallId: 2 as const,
      directionRad: 0.3,
      inferredPocketId: 'footLeft' as const,
      aimErrorDeg: -0.8,
      cutAngleRad: 0.4,
      cueDistance: 600,
      firstContactBallId: 2 as const,
    };
    const r = replayRack(singles, play([{ pot: [1] }, { pot: [2], aim }]), ctx('singles'));
    expect(r.shots[0]?.aim).toBeNull();
    expect(r.shots[1]?.aim).toEqual(aim);
  });

  it('Phase 6 first contact: wrong ball first and no contact are fouls; a foul correction overrides', () => {
    const wrong = replayRack(
      singles,
      play([{ pot: [1] }, { pot: [2], firstContact: 8 }]),
      ctx('singles'),
    );
    expect(wrong.shots[1]).toMatchObject({ fouls: ['wrongBallFirst'], made: false });
    const legal = replayRack(
      singles,
      play([{ pot: [1] }, { pot: [2], firstContact: 3 }]),
      ctx('singles'),
    );
    expect(legal.shots[1]).toMatchObject({ fouls: [], made: true });
    const noContact = replayRack(
      singles,
      play([{ pot: [] }, { pot: [], firstContact: null }]),
      ctx('singles'),
    );
    expect(noContact.shots[1]?.fouls).toEqual(['other']);
    const cleared = replayRack(
      singles,
      play([
        { pot: [1] },
        { pot: [2], firstContact: 8, corrections: [{ type: 'foul', fouls: [] }] },
      ]),
      ctx('singles'),
    );
    expect(cleared.shots[1]).toMatchObject({ fouls: [], made: true });
    const onBreak = replayRack(singles, play([{ pot: [1], firstContact: 9 }]), ctx('singles'));
    expect(onBreak.shots[0]?.fouls).toEqual([]);
  });
});

describe('replayRack: doubles', () => {
  const teams: Teams = { A: ['a1', 'a2'], B: ['b1', 'b2'] };
  const setup = rackSetup({
    playerIds: ['a1', 'a2', 'b1', 'b2'],
    teams,
    breakerId: 'a1',
    inningOrder: ['a1', 'b1', 'a2', 'b2'],
  });
  const players = { a1: 1, a2: 2, b1: 3, b2: 4 };

  it('innings alternate teams and members; teams share groups', () => {
    const obs = play([
      { pot: [] },
      { pot: [3] },
      { pot: [] },
      { pot: [] },
      { pot: [] },
      { pot: [] },
    ]);
    const r = replayRack(setup, obs, ctx('doubles', {}, players));
    expect(r.shots.map((s) => s.shooterId)).toEqual(['a1', 'b1', 'b1', 'a2', 'b2', 'a1']);
    expect(r.shots[1]).toMatchObject({ teamId: 'B', opponentIds: ['a1', 'a2'], sigmaAtShotDeg: 3 });
    expect(r.shots[2]).toMatchObject({
      legalNextForShooter: [1, 2, 4, 5, 6, 7],
      legalNextForOpponent: [9, 10, 11, 12, 13, 14, 15],
      nextShooterId: 'a2',
      nextShooterSigmaDeg: 2,
    });
    expect(r.state.groupByPlayer).toEqual({
      a1: 'stripes',
      a2: 'stripes',
      b1: 'solids',
      b2: 'solids',
    });
    expect(r.state.shooterId).toBe('b1');
  });

  it('a win credits the whole team', () => {
    const obs = play([{ pot: [1, 2, 3, 4, 5, 6, 7] }, { pot: [9] }, { pot: [] }, { pot: [8] }]);
    const r = replayRack(setup, obs, ctx('doubles', {}, players));
    // a1 breaks (open), a1 takes stripes with the 9, misses; b1 is on the 8 and wins.
    expect(r.shots.map((s) => s.shooterId)).toEqual(['a1', 'a1', 'a1', 'b1']);
    expect(r.state).toMatchObject({ winnerIds: ['b1', 'b2'], winnerTeam: 'B' });
    expect(r.game).toMatchObject({ winnerTeam: 'B', teams });
  });

  it('a pinned player who is in no team is their own side', () => {
    const obs = play([{ pot: [], corrections: [{ type: 'setShooter', playerId: 'zz' }] }]);
    const r = replayRack(setup, obs, ctx('doubles', {}, players));
    expect(r.shots[0]).toMatchObject({ teamId: null, opponentIds: ['a1', 'a2', 'b1', 'b2'] });
    expect(r.shots[0]?.legalNextForOpponent).toEqual([]);
  });
});

describe('replayRack: solo and manual ends', () => {
  const solo = rackSetup({ playerIds: ['A'], breakerId: 'A' });

  it('solo shot facts', () => {
    const r = replayRack(solo, play([{ pot: [8] }, { pot: [0] }]), ctx('solo'));
    expect(r.shots[0]).toMatchObject({
      legalAtStart: FULL_RACK.slice(1),
      opponentIds: [],
      nextShooterId: null,
      nextShooterSigmaDeg: null,
      legalNextForOpponent: [],
      made: true,
      turnContinued: true,
    });
    expect(r.state).toMatchObject({
      openTable: false,
      shooterId: 'A',
      ballInHand: { behindHeadString: false },
    });
  });

  it('forfeit with a winner and abandoned without one', () => {
    const forfeit = replayRack(singles, play([{ pot: [] }]), {
      ...ctx('singles'),
      manualEnd: { reason: 'forfeit', winnerId: 'B', at: 9000 },
    });
    expect(forfeit.state).toMatchObject({
      finished: true,
      endReason: 'forfeit',
      winnerIds: ['B'],
      endedAt: 9000,
    });
    expect(forfeit.game).toMatchObject({ endReason: 'forfeit', winnerIds: ['B'], endedAt: 9000 });
    const abandoned = replayRack(singles, [], {
      ...ctx('singles'),
      manualEnd: { reason: 'abandoned', winnerId: null, at: 9000 },
    });
    expect(abandoned.state).toMatchObject({
      finished: true,
      winnerIds: [],
      breakPending: false,
      shooterId: null,
    });
  });

  it('a natural end wins over a manual end', () => {
    const r = replayRack(singles, play([{ pot: [] }, { pot: [8] }]), {
      ...ctx('singles'),
      manualEnd: { reason: 'abandoned', winnerId: null, at: 9000 },
    });
    expect(r.state.endReason).toBe('earlyEight');
  });

  it('an empty inning order falls back to the breaker', () => {
    const r = replayRack({ ...singles, inningOrder: [] }, play([{ pot: [] }]), ctx('singles'));
    expect(r.state.shooterId).toBe('A');
  });
});
