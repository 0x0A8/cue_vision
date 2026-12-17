import { sessionGames, sessionShots, type Session } from '../../game/index.ts';
import { getDb } from '../db.ts';
import type { SessionRecord } from '../types.ts';

/**
 * Persist a session and its derived games and shots in one transaction. Derived records are
 * rewritten wholesale (a correction can change any of them), so stats never replay racks.
 */
export interface SaveOptions {
  readonly source: SessionRecord['source'];
  readonly rest: SessionRecord['rest'];
  readonly endedAt?: number | null;
}

export async function saveSession(session: Session, opts: SaveOptions): Promise<void> {
  const db = getDb();
  const id = session.setup.id;
  const games = sessionGames(session);
  const shots = sessionShots(session);
  await db.transaction('rw', db.sessions, db.games, db.shots, async () => {
    await db.sessions.put({
      id,
      createdAt: session.setup.createdAt,
      endedAt: opts.endedAt ?? null,
      format: session.setup.format,
      playerIds: session.setup.players.map((p) => p.id),
      state: session,
      source: opts.source,
      rest: opts.rest,
    });
    await db.games.where('sessionId').equals(id).delete();
    await db.shots.where('sessionId').equals(id).delete();
    await db.games.bulkPut([...games]);
    await db.shots.bulkPut([...shots]);
  });
}

/** The most recent session that has not been ended, if any. */
export async function loadOpenSession(): Promise<SessionRecord | null> {
  const open = await getDb()
    .sessions.orderBy('createdAt')
    .reverse()
    .filter((s) => s.endedAt === null)
    .first();
  return open ?? null;
}

export async function listSessions(): Promise<SessionRecord[]> {
  return getDb().sessions.orderBy('createdAt').reverse().toArray();
}

export async function deleteSession(id: string): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.sessions, db.games, db.shots, async () => {
    await db.sessions.delete(id);
    await db.games.where('sessionId').equals(id).delete();
    await db.shots.where('sessionId').equals(id).delete();
  });
}
