/** Player count → allowed formats (SPEC §8.2) and session setup validation. */
import type { GameFormat, PlayerId } from '../../engine/records.ts';
import { WPA_RULES, type RulesConfig } from '../rules/config.ts';
import type {
  BreakRule,
  DoublesOrder,
  PlayerRef,
  RotationRule,
  SessionSetup,
  Teams,
} from '../types.ts';

export const MAX_PLAYERS = 8;

/** 1: solo; 2: singles; 4: rotation or doubles; 3 and 5-8: rotation. First entry is the default. */
export function allowedFormats(playerCount: number): readonly GameFormat[] {
  if (!Number.isInteger(playerCount) || playerCount < 1 || playerCount > MAX_PLAYERS) return [];
  if (playerCount === 1) return ['solo'];
  if (playerCount === 2) return ['singles'];
  if (playerCount === 4) return ['rotation', 'doubles'];
  return ['rotation'];
}

/** Players at the table in one rack. */
export function playersPerRack(format: GameFormat): number {
  if (format === 'solo') return 1;
  if (format === 'doubles') return 4;
  return 2;
}

function teamErrors(teams: Teams | null, ids: readonly PlayerId[]): string[] {
  if (teams === null) return ['doubles needs teams'];
  const members = [...teams.A, ...teams.B];
  if (teams.A.length !== 2 || teams.B.length !== 2) return ['each team needs exactly 2 players'];
  if (new Set(members).size !== 4 || members.some((p) => !ids.includes(p))) {
    return ['teams must split the 4 players'];
  }
  return [];
}

/** Human-readable problems with a setup (empty = valid). */
export function validateSessionSetup(setup: SessionSetup): readonly string[] {
  const ids = setup.players.map((p) => p.id);
  const errors: string[] = [];
  if (new Set(ids).size !== ids.length) errors.push('player ids must be unique');
  if (!allowedFormats(ids.length).includes(setup.format)) {
    errors.push(`format ${setup.format} is not allowed with ${ids.length} players`);
  }
  if (setup.format === 'doubles') errors.push(...teamErrors(setup.teams, ids));
  if (!ids.includes(setup.firstBreakerId)) errors.push('first breaker must be a player');
  if (setup.players.some((p) => !(p.sigmaAimDeg > 0))) errors.push('sigmaAimDeg must be > 0');
  return errors;
}

export interface SessionSetupInput {
  readonly id: string;
  readonly players: readonly PlayerRef[];
  readonly firstBreakerId: PlayerId;
  readonly createdAt: number;
  /** Defaults to the first allowed format for the player count. */
  readonly format?: GameFormat;
  readonly teams?: Teams | null;
  readonly rotationRule?: RotationRule;
  readonly breakRule?: BreakRule;
  readonly doublesOrder?: DoublesOrder;
  readonly rules?: Partial<RulesConfig>;
}

/** Fills defaults: format by player count, alternate break, winner stays, WPA rules. */
export function defineSessionSetup(input: SessionSetupInput): SessionSetup {
  const format = input.format ?? allowedFormats(input.players.length)[0] ?? 'singles';
  return {
    id: input.id,
    format,
    players: input.players,
    teams: format === 'doubles' ? (input.teams ?? null) : null,
    rotationRule: input.rotationRule ?? 'winnerStays',
    firstBreakerId: input.firstBreakerId,
    breakRule: input.breakRule ?? 'alternate',
    doublesOrder: input.doublesOrder ?? 'continue',
    rules: { ...WPA_RULES, ...input.rules },
    createdAt: input.createdAt,
  };
}
