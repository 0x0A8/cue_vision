/**
 * Pure session reducer (SPEC §8): racks, the Next rack card proposal, observations, corrections
 * and manual rack ends. Every change replays the affected rack; nothing derived is edited in place.
 */
import type { GameFacts, PlayerId, ShotFacts } from '../../engine/records.ts';
import { replayRack } from '../replay.ts';
import { upsertCorrection } from '../shot/corrections.ts';
import type {
  Correction,
  EightOnBreakChoice,
  ManualEnd,
  RackSetup,
  ReplayContext,
  ReplayResult,
  SessionSetup,
  ShotObservation,
  Teams,
} from '../types.ts';
import { rotationBreaker, sideBreaker } from './breakRule.ts';
import {
  doublesInningOrder,
  otherTeam,
  teamOf,
  teamOpener,
  type DoublesHistoryRack,
} from './doubles.ts';
import { playersPerRack, validateSessionSetup } from './formats.ts';
import {
  advanceWinnerStays,
  initialWinnerStays,
  overrideWinnerStays,
  roundRobinPair,
  roundRobinSchedule,
  rotateTo,
  type Pair,
} from './rotation.ts';

export interface SessionRack {
  readonly setup: RackSetup;
  readonly observations: readonly ShotObservation[];
  readonly manualEnd: ManualEnd | null;
  /** Derived by replayRack; rewritten on every change to this rack. */
  readonly result: ReplayResult;
}

export interface RotationState {
  /** Winner stays: waiting players, head first (excludes the pair at the table). */
  readonly queue: readonly PlayerId[];
  /** Round-robin: schedule position of the latest confirmed rack (-1 before the first). */
  readonly scheduleIndex: number;
}

export interface Session {
  readonly setup: SessionSetup;
  readonly racks: readonly SessionRack[];
  readonly rotation: RotationState;
}

/** What the Next rack card shows. */
export interface NextRackProposal {
  readonly index: number;
  readonly playerIds: readonly PlayerId[];
  readonly teams: Teams | null;
  readonly breakerId: PlayerId;
  readonly inningOrder: readonly PlayerId[];
  /** Rotation: who is up after this rack (next challenger, or the next round-robin pair). */
  readonly upNext: readonly PlayerId[];
  /** Set when this is a re-rack after an 8 on the break in that rack (the card offers 'respot'). */
  readonly reRackOf: string | null;
}

export interface RackOverrides {
  readonly playerIds?: readonly PlayerId[];
  readonly teams?: Teams;
  readonly breakerId?: PlayerId;
}

export interface ConfirmRackInput {
  readonly rackId: string;
  readonly startedAt: number;
  readonly overrides?: RackOverrides;
}

export function createSession(setup: SessionSetup): Session {
  const errors = validateSessionSetup(setup);
  if (errors.length > 0) throw new Error(`invalid session setup: ${errors.join('; ')}`);
  return { setup, racks: [], rotation: { queue: [], scheduleIndex: -1 } };
}

function replayContext(setup: SessionSetup, manualEnd: ManualEnd | null): ReplayContext {
  const players: Record<PlayerId, number> = {};
  for (const p of setup.players) players[p.id] = p.sigmaAimDeg;
  return { players, format: setup.format, rules: setup.rules, manualEnd };
}

function buildRack(
  session: Session,
  setup: RackSetup,
  observations: readonly ShotObservation[],
  manualEnd: ManualEnd | null,
): SessionRack {
  const result = replayRack(setup, observations, replayContext(session.setup, manualEnd));
  return { setup, observations, manualEnd, result };
}

export function currentRack(session: Session): SessionRack | null {
  return session.racks.at(-1) ?? null;
}

function isVoid(rack: SessionRack): boolean {
  return rack.result.state.endReason === 'reRack';
}

function breakCounts(session: Session): Record<PlayerId, number> {
  const counts: Record<PlayerId, number> = {};
  for (const rack of session.racks) {
    if (isVoid(rack)) continue;
    counts[rack.setup.breakerId] = (counts[rack.setup.breakerId] ?? 0) + 1;
  }
  return counts;
}

function doublesHistory(session: Session): readonly DoublesHistoryRack[] {
  return session.racks.map((r) => ({
    inningOrder: r.setup.inningOrder,
    shooterIds: r.result.shots.map((s) => s.shooterId),
  }));
}

function asPair(ids: readonly PlayerId[]): Pair {
  const [a, b] = ids;
  if (a === undefined || b === undefined) throw new Error('a rotation rack needs 2 players');
  return [a, b];
}

function teamOpenerFor(session: Session, members: readonly PlayerId[]): PlayerId {
  return teamOpener(
    members,
    doublesHistory(session),
    session.setup.doublesOrder,
    session.setup.firstBreakerId,
  );
}

/** Breaker by the session's break rule for the given table, ignoring re-racks. */
function ruleBreaker(
  session: Session,
  playerIds: readonly PlayerId[],
  teams: Teams | null,
): PlayerId {
  const { setup } = session;
  const prev = session.racks.filter((r) => !isVoid(r)).at(-1);
  const first = playerIds[0];
  if (first === undefined) throw new Error('a rack needs players');
  if (setup.format === 'solo') return first;
  if (prev === undefined) {
    if (playerIds.includes(setup.firstBreakerId)) return setup.firstBreakerId;
    if (setup.format === 'doubles' && teams !== null) return teamOpenerFor(session, teams.A);
    return first;
  }
  const prevWinner = prev.result.state.winnerIds[0] ?? null;
  if (setup.format === 'doubles' && teams !== null) {
    const breakerSide = teamOf(teams, prev.setup.breakerId) ?? 'B';
    const winnerSide = prevWinner === null ? null : teamOf(teams, prevWinner);
    const team = sideBreaker(setup.breakRule, { breakerSide, winnerSide }, ['A', 'B']);
    return teamOpenerFor(session, teams[team]);
  }
  const pair = asPair(playerIds);
  if (setup.format === 'rotation') {
    return rotationBreaker(
      setup.breakRule,
      { playerIds: prev.setup.playerIds, breakerId: prev.setup.breakerId, winnerId: prevWinner },
      pair,
      breakCounts(session),
    );
  }
  const winnerSide = prevWinner !== null && pair.includes(prevWinner) ? prevWinner : null;
  return sideBreaker(setup.breakRule, { breakerSide: prev.setup.breakerId, winnerSide }, pair);
}

function inningOrderFor(
  session: Session,
  playerIds: readonly PlayerId[],
  teams: Teams | null,
  breakerId: PlayerId,
): readonly PlayerId[] {
  if (session.setup.format === 'doubles' && teams !== null) {
    const breakerTeam = teamOf(teams, breakerId) ?? 'A';
    const others = teams[otherTeam(breakerTeam)];
    return doublesInningOrder(teams, breakerId, teamOpenerFor(session, others));
  }
  return [breakerId, ...playerIds.filter((p) => p !== breakerId)];
}

interface Plan {
  readonly proposal: NextRackProposal;
  /** Rotation state assumed by the proposal (before any override). */
  readonly rotation: RotationState;
}

function plan(session: Session): Plan | null {
  const last = currentRack(session);
  if (last !== null && !last.result.state.finished) return null;
  const { setup } = session;
  const roster = setup.players.map((p) => p.id);
  const reRack = last !== null && isVoid(last) ? last : null;
  let playerIds: readonly PlayerId[];
  let teams: Teams | null = null;
  let upNext: readonly PlayerId[] = [];
  let rotation = session.rotation;

  if (setup.format === 'doubles') {
    teams = last?.setup.teams ?? setup.teams;
    /* v8 ignore next */
    if (teams === null) throw new Error('doubles needs teams');
    playerIds = [...teams.A, ...teams.B];
  } else if (setup.format !== 'rotation') {
    playerIds = roster;
  } else if (setup.rotationRule === 'winnerStays') {
    let state;
    if (last === null) state = initialWinnerStays(roster, setup.firstBreakerId);
    else {
      const current = { pair: asPair(last.setup.playerIds), queue: session.rotation.queue };
      state =
        reRack !== null
          ? current
          : advanceWinnerStays(current, last.result.state.winnerIds[0] ?? null);
    }
    playerIds = state.pair;
    upNext = state.queue.slice(0, 1);
    rotation = { queue: state.queue, scheduleIndex: -1 };
  } else {
    const schedule = roundRobinSchedule(rotateTo(roster, setup.firstBreakerId));
    const index =
      last === null
        ? 0
        : reRack !== null
          ? session.rotation.scheduleIndex
          : session.rotation.scheduleIndex + 1;
    playerIds =
      last !== null && reRack !== null ? last.setup.playerIds : roundRobinPair(schedule, index);
    upNext = roundRobinPair(schedule, index + 1);
    rotation = { queue: [], scheduleIndex: index };
  }

  const reRackBreaker = reRack?.result.state.reRackBreakerId ?? null;
  const breakerId =
    reRackBreaker !== null && playerIds.includes(reRackBreaker)
      ? reRackBreaker
      : ruleBreaker(session, playerIds, teams);
  return {
    proposal: {
      index: session.racks.length,
      playerIds,
      teams,
      breakerId,
      inningOrder: inningOrderFor(session, playerIds, teams, breakerId),
      upNext,
      reRackOf: reRack?.setup.rackId ?? null,
    },
    rotation,
  };
}

/** The Next rack card, or null while a rack is in progress. */
export function proposeNextRack(session: Session): NextRackProposal | null {
  return plan(session)?.proposal ?? null;
}

function sameMembers(a: readonly PlayerId[], b: readonly PlayerId[]): boolean {
  return a.length === b.length && a.every((p) => b.includes(p));
}

/** Starts the next rack from the proposal, with the card's optional overrides. */
export function confirmRack(session: Session, input: ConfirmRackInput): Session {
  const p = plan(session);
  if (p === null) throw new Error('the current rack is still in progress');
  const { setup } = session;
  const overrides = input.overrides ?? {};
  const roster = setup.players.map((pl) => pl.id);
  if (session.racks.some((r) => r.setup.rackId === input.rackId)) {
    throw new Error(`duplicate rack id ${input.rackId}`);
  }

  const teams = setup.format === 'doubles' ? (overrides.teams ?? p.proposal.teams) : null;
  const playerIds =
    teams !== null ? [...teams.A, ...teams.B] : (overrides.playerIds ?? p.proposal.playerIds);
  if (
    playerIds.length !== playersPerRack(setup.format) ||
    new Set(playerIds).size !== playerIds.length ||
    playerIds.some((id) => !roster.includes(id)) ||
    (teams !== null && (teams.A.length !== 2 || teams.B.length !== 2))
  ) {
    throw new Error('invalid players for this rack');
  }
  const proposedTeams = p.proposal.teams;
  const unchanged =
    sameMembers(playerIds, p.proposal.playerIds) &&
    (teams === null ||
      proposedTeams === null ||
      (sameMembers(teams.A, proposedTeams.A) && sameMembers(teams.B, proposedTeams.B)));
  let breakerId = overrides.breakerId;
  if (breakerId === undefined) {
    breakerId = unchanged ? p.proposal.breakerId : ruleBreaker(session, playerIds, teams);
  } else if (!playerIds.includes(breakerId)) {
    throw new Error(`breaker ${breakerId} is not at the table`);
  }

  let rotation = p.rotation;
  if (setup.format === 'rotation' && setup.rotationRule === 'winnerStays' && !unchanged) {
    const overridden = overrideWinnerStays(
      { pair: asPair(p.proposal.playerIds), queue: p.rotation.queue },
      asPair(playerIds),
    );
    rotation = { queue: overridden.queue, scheduleIndex: -1 };
  }

  const rackSetup: RackSetup = {
    rackId: input.rackId,
    sessionId: setup.id,
    index: session.racks.length,
    playerIds,
    teams,
    breakerId,
    inningOrder: inningOrderFor(session, playerIds, teams, breakerId),
    startedAt: input.startedAt,
    eightOnBreakChoice: null,
  };
  return {
    ...session,
    rotation,
    racks: [...session.racks, buildRack(session, rackSetup, [], null)],
  };
}

function replaceRack(session: Session, index: number, rack: SessionRack): Session {
  return { ...session, racks: session.racks.map((r, i) => (i === index ? rack : r)) };
}

/** Appends a rest-state shot observation to the current rack (ignored once the rack is over). */
export function recordObservation(session: Session, obs: ShotObservation): Session {
  const rack = currentRack(session);
  if (rack === null) throw new Error('no rack in progress');
  if (rack.result.state.finished) return session;
  if (rack.observations.some((o) => o.id === obs.id)) {
    throw new Error(`duplicate observation id ${obs.id}`);
  }
  return replaceRack(
    session,
    session.racks.length - 1,
    buildRack(session, rack.setup, [...rack.observations, obs], rack.manualEnd),
  );
}

function findRack(session: Session, rackId: string): number {
  const index = session.racks.findIndex((r) => r.setup.rackId === rackId);
  if (index < 0) throw new Error(`unknown rack ${rackId}`);
  return index;
}

/** Stores a correction on one observation (replacing one with the same key) and replays the rack. */
export function applyCorrection(
  session: Session,
  rackId: string,
  obsId: string,
  correction: Correction,
): Session {
  const index = findRack(session, rackId);
  const rack = session.racks[index];
  /* v8 ignore next */
  if (rack === undefined) throw new Error(`unknown rack ${rackId}`);
  if (!rack.observations.some((o) => o.id === obsId)) {
    throw new Error(`unknown observation ${obsId}`);
  }
  if (
    correction.type === 'setShooter' &&
    correction.playerId !== null &&
    !rack.setup.playerIds.includes(correction.playerId)
  ) {
    throw new Error(`player ${correction.playerId} is not in rack ${rackId}`);
  }
  const observations = rack.observations.map((o) =>
    o.id === obsId ? { ...o, corrections: upsertCorrection(o.corrections, correction) } : o,
  );
  return replaceRack(session, index, buildRack(session, rack.setup, observations, rack.manualEnd));
}

/**
 * The Next rack card's alternative after an 8 on the break: 'respot' continues the voided rack
 * (the 8 is spotted), 'reRack' restores the re-rack. Only for the latest rack.
 */
export function resolveEightOnBreak(
  session: Session,
  rackId: string,
  choice: EightOnBreakChoice,
): Session {
  const index = findRack(session, rackId);
  if (index !== session.racks.length - 1) throw new Error('only the latest rack can change');
  const rack = session.racks[index];
  /* v8 ignore next */
  if (rack === undefined) throw new Error(`unknown rack ${rackId}`);
  const setup: RackSetup = { ...rack.setup, eightOnBreakChoice: choice };
  return replaceRack(session, index, buildRack(session, setup, rack.observations, rack.manualEnd));
}

/** Forfeit / concede or abandon the current rack (a game-menu action). */
export function endRackManually(
  session: Session,
  end: { readonly reason: ManualEnd['reason']; readonly at: number; readonly winnerId?: PlayerId },
): Session {
  const rack = currentRack(session);
  if (rack === null || rack.result.state.finished) throw new Error('no rack in progress');
  const winnerId = end.winnerId ?? null;
  if (winnerId !== null && !rack.setup.playerIds.includes(winnerId)) {
    throw new Error(`winner ${winnerId} is not in the rack`);
  }
  const manualEnd: ManualEnd = { reason: end.reason, winnerId, at: end.at };
  return replaceRack(
    session,
    session.racks.length - 1,
    buildRack(session, rack.setup, rack.observations, manualEnd),
  );
}

/** Every derived shot of the session, rack by rack. */
export function sessionShots(session: Session): readonly ShotFacts[] {
  return session.racks.flatMap((r) => r.result.shots);
}

/** Game facts of every rack (re-racked racks have no winner and a null end reason). */
export function sessionGames(session: Session): readonly GameFacts[] {
  return session.racks.map((r) => r.result.game);
}
