import { getDb } from '../db.ts';
import type { BackupFile } from '../types.ts';
import { loadSettings } from './settings.ts';

export async function exportAll(now = Date.now()): Promise<BackupFile> {
  const db = getDb();
  const [players, sessions, games, shots, settings] = await Promise.all([
    db.players.toArray(),
    db.sessions.toArray(),
    db.games.toArray(),
    db.shots.toArray(),
    loadSettings(),
  ]);
  return {
    app: 'cue-vision',
    version: 1,
    exportedAt: now,
    players,
    sessions,
    games,
    shots,
    settings,
  };
}

export function parseBackup(text: string): BackupFile {
  const data = JSON.parse(text) as Partial<BackupFile>;
  if (data.app !== 'cue-vision' || data.version !== 1)
    throw new Error('not a Cue Vision backup file');
  for (const k of ['players', 'sessions', 'games', 'shots'] as const) {
    if (!Array.isArray(data[k])) throw new Error(`backup is missing ${k}`);
  }
  return data as BackupFile;
}

/** Merge a backup into the local database by id (existing rows with the same id are replaced). */
export async function importBackup(
  file: BackupFile,
): Promise<{ players: number; games: number; shots: number }> {
  const db = getDb();
  await db.transaction(
    'rw',
    [db.players, db.sessions, db.games, db.shots, db.settings],
    async () => {
      await db.players.bulkPut([...file.players]);
      await db.sessions.bulkPut([...file.sessions]);
      await db.games.bulkPut([...file.games]);
      await db.shots.bulkPut([...file.shots]);
      if (file.settings !== null) await db.settings.put({ key: 'app', value: file.settings });
    },
  );
  return { players: file.players.length, games: file.games.length, shots: file.shots.length };
}
