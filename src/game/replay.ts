/**
 * Event-sourced rack replay (SPEC §9.1): the rack state is a pure fold over the shot observations
 * and their corrections. Every correction re-runs it; the result is deterministic.
 */
import type {
  FoulKind,
  GameFacts,
  GameFormat,
  Group,
  PlayerId,
  ShotFacts,
  TeamId,
} from '../engine/records.ts';
import type { BallId } from '../engine/types.ts';
import type { EightOnBreakChoice } from './rules/config.ts';
import { ruleEightBallShot, type RackEnd, type ShotRuling } from './rules/eightBall.ts';
import { legalBalls, OBJECT_BALLS, otherGroup } from './rules/legal.ts';
import { ruleSoloShot } from './rules/solo.ts';
import { resolveCorrections, type ResolvedCorrections } from './shot/corrections.ts';
import { inferShot } from './shot/infer.ts';
import {
  DEFAULT_SIGMA_AIM_DEG,
  type BallInHand,
  type RackEndReason,
  type RackSetup,
  type RackState,
  type ReplayContext,
  type ReplayResult,
  type ShotObservation,
} from './types.ts';

/** Sides of a rack: a player (solo, singles, rotation) or a team (doubles). */
interface Sides {
  sideOf(playerId: PlayerId): string;
  members(side: string): readonly PlayerId[];
  other(side: string): string | null;
  teamOf(playerId: PlayerId): TeamId | null;
}

function teamOfPlayer(setup: RackSetup, playerId: PlayerId): TeamId | null {
  if (setup.teams === null) return null;
  if (setup.teams.A.includes(playerId)) return 'A';
  if (setup.teams.B.includes(playerId)) return 'B';
  return null;
}

function makeSides(setup: RackSetup, format: GameFormat): Sides {
  if (format === 'doubles' && setup.teams !== null) {
    const teams = setup.teams;
    return {
      sideOf: (p) => teamOfPlayer(setup, p) ?? p,
      members: (side) => (side === 'A' ? teams.A : side === 'B' ? teams.B : [side]),
      other: (side) => (side === 'A' ? 'B' : side === 'B' ? 'A' : null),
      teamOf: (p) => teamOfPlayer(setup, p),
    };
  }
  return {
    sideOf: (p) => p,
    members: (side) => [side],
    other: (side) => {
      const others = setup.playerIds.filter((p) => p !== side);
      return others.length === 1 ? (others[0] ?? null) : null;
    },
    teamOf: () => null,
  };
}

/** Fouls of a shot: scratch from the snapshots, the rest from the user or first-contact detection. */
function shotFouls(
  obs: ShotObservation,
  c: ResolvedCorrections,
  scratch: boolean,
  isBreak: boolean,
  legalAtStart: readonly BallId[],
): readonly FoulKind[] {
  const fouls: FoulKind[] = scratch ? ['scratch'] : [];
  if (c.fouls !== null) {
    fouls.push(...c.fouls);
  } else if (!isBreak && obs.firstContactBallId !== undefined) {
    if (obs.firstContactBallId === null) fouls.push('other');
    else if (!legalAtStart.includes(obs.firstContactBallId)) fouls.push('wrongBallFirst');
  }
  // A ball jumped off the table is a foul (WPA).
  if (c.eightOffTable && !fouls.includes('other')) fouls.push('other');
  return fouls;
}

interface Draft extends Omit<ShotFacts, 'nextShooterId' | 'nextShooterSigmaDeg'> {
  readonly predictedNext: PlayerId | null;
}

interface Ending {
  readonly reason: RackEndReason;
  readonly winnerSide: string | null;
  readonly reRackBreakerId: PlayerId | null;
  readonly at: number;
}

export function replayRack(
  setup: RackSetup,
  observations: readonly ShotObservation[],
  ctx: ReplayContext,
): ReplayResult {
  const format = ctx.format;
  const solo = format === 'solo';
  const sides = makeSides(setup, format);
  const order = setup.inningOrder.length > 0 ? setup.inningOrder : [setup.breakerId];
  const sigma = (p: PlayerId): number => ctx.players[p] ?? DEFAULT_SIGMA_AIM_DEG;
  const opponentsOf = (p: PlayerId): readonly PlayerId[] => {
    if (solo) return [];
    const other = sides.other(sides.sideOf(p));
    return other === null ? setup.playerIds.filter((q) => q !== p) : sides.members(other);
  };

  const groups = new Map<string, Group>();
  const groupOf = (side: string): Group | null => groups.get(side) ?? null;
  const legalFor = (side: string | null, onTable: readonly BallId[]): readonly BallId[] =>
    side === null ? [] : legalBalls(onTable, groupOf(side), solo);

  const removed = new Set<BallId>();
  let onTable: readonly BallId[] = [0, ...OBJECT_BALLS];
  let shooter = setup.breakerId;
  let cursor = Math.max(0, order.indexOf(shooter));
  let ballInHand: BallInHand | null = null;
  let ending: Ending | null = null;
  let turnIndex = 0;
  let prevShooter: PlayerId | null = null;
  const drafts: Draft[] = [];
  const ignored: string[] = [];

  for (const obs of observations) {
    const c = resolveCorrections(obs.corrections);
    if (c.notAShot) continue;
    if (ending !== null) {
      ignored.push(obs.id);
      continue;
    }
    if (c.shooterId !== null) {
      shooter = c.shooterId;
      const pos = order.indexOf(shooter);
      if (pos >= 0) cursor = pos;
    }
    if (prevShooter !== null && prevShooter !== shooter) turnIndex += 1;
    const isBreak = drafts.length === 0;
    const side = sides.sideOf(shooter);
    const openTable = !solo && groupOf(side) === null;

    const inferred = inferShot(obs.before, obs.after, c, removed);
    const legalAtStart = legalFor(side, inferred.onTableBefore);
    const fouls = shotFouls(obs, c, inferred.scratch, isBreak, legalAtStart);
    const foul = fouls.length > 0;
    const eightChoice: EightOnBreakChoice =
      setup.eightOnBreakChoice ?? (foul ? ctx.rules.eightOnBreakWithFoul : ctx.rules.eightOnBreak);

    const ruling: ShotRuling = solo
      ? ruleSoloShot({
          isBreak,
          legalAtStart,
          pocketed: inferred.pocketed,
          fouls,
          onTableAfter: inferred.onTableAfter,
          rules: ctx.rules,
        })
      : ruleEightBallShot({
          isBreak,
          legalAtStart,
          pocketed: inferred.pocketed,
          fouls,
          openTable,
          eightOffTable: c.eightOffTable,
          rules: ctx.rules,
          eightOnBreakChoice: eightChoice,
        });

    for (const id of inferred.pocketed) {
      if (!(ruling.respotEight && id === 8)) removed.add(id);
    }
    onTable = ruling.respotEight
      ? [...inferred.onTableAfter, 8 as BallId].sort((a, b) => a - b)
      : inferred.onTableAfter;
    if (ruling.assign !== null) {
      groups.set(side, ruling.assign);
      const other = sides.other(side);
      if (other !== null) groups.set(other, otherGroup(ruling.assign));
    }

    const end: RackEnd | null = ruling.end;
    let next: PlayerId | null;
    if (end !== null) {
      next = null;
    } else if (ruling.continues) {
      next = shooter;
    } else {
      cursor = (cursor + 1) % order.length;
      next = order[cursor] ?? shooter;
    }

    let wonRack = false;
    let lostRack = false;
    if (end !== null) {
      if (end.result === 'reRack') {
        const incoming = order[(cursor + 1) % order.length] ?? shooter;
        ending = {
          reason: 'reRack',
          winnerSide: null,
          reRackBreakerId: end.incomingBreaks ? incoming : shooter,
          at: obs.timestamp,
        };
      } else {
        wonRack = end.result === 'win';
        lostRack = !wonRack;
        ending = {
          reason: end.reason,
          winnerSide: wonRack ? side : sides.other(side),
          reRackBreakerId: null,
          at: obs.timestamp,
        };
      }
    }

    const opponentSide = solo ? null : sides.other(side);
    drafts.push({
      id: obs.id,
      gameId: setup.rackId,
      sessionId: setup.sessionId,
      index: drafts.length,
      turnIndex,
      timestamp: obs.timestamp,
      format,
      shooterId: shooter,
      teamId: sides.teamOf(shooter),
      opponentIds: opponentsOf(shooter),
      type: isBreak ? 'break' : 'shot',
      before: obs.before,
      after: obs.after,
      legalAtStart,
      legalNextForShooter: end === null ? legalFor(side, onTable) : [],
      legalNextForOpponent: end === null ? legalFor(opponentSide, onTable) : [],
      pocketed: inferred.pocketed,
      scratch: inferred.scratch,
      fouls,
      made: ruling.made,
      turnContinued: end === null && ruling.continues,
      wonRack,
      lostRack,
      sigmaAtShotDeg: sigma(shooter),
      aim: obs.aim ?? null,
      predictedNext: next,
    });

    ballInHand = ruling.ballInHand;
    prevShooter = shooter;
    if (next !== null) shooter = next;
  }

  const shots: ShotFacts[] = drafts.map((d, i) => {
    const { predictedNext, ...rest } = d;
    const following = drafts[i + 1];
    const nextShooterId = solo ? null : (following?.shooterId ?? predictedNext);
    return {
      ...rest,
      nextShooterId,
      nextShooterSigmaDeg: nextShooterId === null ? null : sigma(nextShooterId),
    };
  });

  if (ending === null && ctx.manualEnd) {
    const m = ctx.manualEnd;
    ending = {
      reason: m.reason,
      winnerSide: m.winnerId === null ? null : sides.sideOf(m.winnerId),
      reRackBreakerId: null,
      at: m.at,
    };
  }

  const finished = ending !== null;
  const winnerIds = ending?.winnerSide == null ? [] : sides.members(ending.winnerSide);
  const winnerTeam: TeamId | null =
    format === 'doubles' && winnerIds[0] !== undefined ? sides.teamOf(winnerIds[0]) : null;
  const groupByPlayer: Record<PlayerId, Group> = {};
  for (const p of setup.playerIds) {
    const g = groupOf(sides.sideOf(p));
    if (g !== null) groupByPlayer[p] = g;
  }
  const lastShooter = drafts.at(-1)?.shooterId;
  const state: RackState = {
    rackId: setup.rackId,
    shotCount: drafts.length,
    turnIndex: lastShooter !== undefined && lastShooter !== shooter ? turnIndex + 1 : turnIndex,
    breakPending: drafts.length === 0 && !finished,
    openTable: !solo && groups.size === 0,
    groupByPlayer,
    shooterId: finished ? null : shooter,
    legal: finished ? [] : legalFor(sides.sideOf(shooter), onTable),
    ballInHand: finished ? null : ballInHand,
    finished,
    winnerIds,
    winnerTeam,
    endReason: ending?.reason ?? null,
    reRackBreakerId: ending?.reRackBreakerId ?? null,
    endedAt: ending?.at ?? null,
    ignoredObservationIds: ignored,
  };

  const game: GameFacts = {
    id: setup.rackId,
    sessionId: setup.sessionId,
    index: setup.index,
    format,
    playerIds: setup.playerIds,
    teams: setup.teams,
    breakerId: setup.breakerId,
    winnerIds,
    winnerTeam,
    endReason: ending?.reason ?? null,
    startedAt: setup.startedAt,
    endedAt: ending?.at ?? null,
  };

  return { shots, state, game };
}
