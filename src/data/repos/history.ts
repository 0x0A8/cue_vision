import type { GameRecord, SessionRecord, ShotRecord } from '../types.ts';
import { getDb } from '../db.ts';

export interface History {
  readonly shots: readonly ShotRecord[];
  readonly games: readonly GameRecord[];
  readonly sessions: readonly SessionRecord[];
  /** When this snapshot was read (ms epoch); relative date filters are anchored here. */
  readonly loadedAt: number;
}

/** Everything stats need. Personal-scale data (thousands of shots) fits comfortably in memory. */
export async function loadHistory(): Promise<History> {
  const db = getDb();
  const [shots, games, sessions] = await Promise.all([
    db.shots.orderBy('timestamp').toArray(),
    db.games.orderBy('startedAt').toArray(),
    db.sessions.orderBy('createdAt').toArray(),
  ]);
  return { shots, games, sessions, loadedAt: Date.now() };
}
