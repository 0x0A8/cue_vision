import type { GameFacts, PlayerId, ShotFacts, TableSizeId, TableState } from '../engine/index.ts';
import { WPA_RULES, type RulesConfig, type Session } from '../game/index.ts';

/** Player palette: avoids ball colours so player tints never read as a ball. */
export const PLAYER_COLORS = [
  '#22E6FF',
  '#FF4FD8',
  '#3DDC97',
  '#FFC857',
  '#8C7BFF',
  '#FF8A5B',
  '#4FC3F7',
  '#C6FF5A',
  '#FF6B9A',
  '#7FFFD4',
  '#F5F5F5',
  '#B39DDB',
] as const;

export interface PlayerProfile {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: string;
  readonly sigmaAimDeg: number;
  readonly sigmaSource: 'manual' | 'auto';
  readonly createdAt: number;
  readonly archivedAt: number | null;
  readonly mergedInto: PlayerId | null;
}

export type CameraLens = 'wide' | 'ultraWide' | 'tele' | 'unknown';

export interface AppSettings {
  readonly tableSize: TableSizeId | 'custom';
  readonly customLength: number;
  readonly customWidth: number;
  readonly cornerMouth: number;
  readonly sideMouth: number;
  readonly markerPreset: 'firstDiamond' | 'custom';
  readonly railHeightMm: number;
  readonly lens: CameraLens;
  /** Horizontal FOV override in degrees; null = per-lens default. */
  readonly hfovDeg: number | null;
  readonly pxPerMm: number;
  readonly settleMs: number;
  readonly gamma: number;
  readonly sigmaFloorDeg: number;
  readonly feltColor: string | null;
  readonly cameraDeviceId: string | null;
  /** 8-ball rules for new sessions (WPA defaults). */
  readonly rules: RulesConfig;
}

export const DEFAULT_SETTINGS: AppSettings = {
  tableSize: '9ft',
  customLength: 2540,
  customWidth: 1270,
  cornerMouth: 114,
  sideMouth: 127,
  markerPreset: 'firstDiamond',
  railHeightMm: 38,
  lens: 'wide',
  hfovDeg: null,
  pxPerMm: 0.5,
  settleMs: 1000,
  gamma: 0.6,
  sigmaFloorDeg: 0.25,
  feltColor: null,
  cameraDeviceId: null,
  rules: WPA_RULES,
};

/** Persisted session: setup is the game layer's SessionSetup, stored as plain JSON. */
export interface SessionRecord {
  readonly id: string;
  readonly createdAt: number;
  readonly endedAt: number | null;
  readonly format: GameFacts['format'];
  readonly playerIds: readonly PlayerId[];
  /** The game-layer session (setup + racks + observations), stored as plain JSON. */
  readonly state: Session;
  /** Camera play or Sim Mode (drag and drop). */
  readonly source: 'camera' | 'sim';
  /** The current rest state (before the next shot), so a reload resumes mid-rack. */
  readonly rest: TableState | null;
}

export type GameRecord = GameFacts;
export type ShotRecord = ShotFacts;

export interface CalibrationRecord {
  readonly id: string;
  readonly createdAt: number;
  readonly deviceLabel: string;
  readonly data: unknown;
}

export interface BackupFile {
  readonly app: 'cue-vision';
  readonly version: 1;
  readonly exportedAt: number;
  readonly players: readonly PlayerProfile[];
  readonly sessions: readonly SessionRecord[];
  readonly games: readonly GameRecord[];
  readonly shots: readonly ShotRecord[];
  readonly settings: AppSettings | null;
}
