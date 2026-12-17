import Dexie, { type EntityTable } from 'dexie';
import type {
  AppSettings,
  CalibrationRecord,
  GameRecord,
  PlayerProfile,
  SessionRecord,
  ShotRecord,
} from './types.ts';

interface SettingsRow {
  readonly key: string;
  readonly value: AppSettings;
}

/** IndexedDB schema (SPEC §10). Migrations: add `version(n).upgrade()`; never destructive. */
export class CueVisionDb extends Dexie {
  players!: EntityTable<PlayerProfile, 'id'>;
  sessions!: EntityTable<SessionRecord, 'id'>;
  games!: EntityTable<GameRecord, 'id'>;
  shots!: EntityTable<ShotRecord, 'id'>;
  calibrations!: EntityTable<CalibrationRecord, 'id'>;
  settings!: EntityTable<SettingsRow, 'key'>;

  constructor(name = 'cue-vision') {
    super(name);
    this.version(1).stores({
      players: 'id, name, archivedAt, createdAt',
      sessions: 'id, createdAt, endedAt, format, *playerIds',
      games: 'id, sessionId, [sessionId+index], *playerIds, *winnerIds, startedAt',
      shots: 'id, gameId, sessionId, [gameId+index], shooterId, *opponentIds, timestamp',
      calibrations: 'id, createdAt',
      settings: 'key',
    });
  }
}

let instance: CueVisionDb | null = null;

export function getDb(): CueVisionDb {
  instance ??= new CueVisionDb();
  return instance;
}

/** Tests only: use a fresh database. */
export function setDbForTests(db: CueVisionDb): void {
  instance = db;
}
