import type { PlayerId } from '../../engine/index.ts';
import { getDb } from '../db.ts';
import { PLAYER_COLORS, type PlayerProfile, type SessionRecord } from '../types.ts';

export const DEFAULT_SIGMA_DEG = 1.0;

export async function listPlayers(
  opts: { includeArchived?: boolean } = {},
): Promise<PlayerProfile[]> {
  const all = await getDb().players.orderBy('createdAt').toArray();
  return all.filter(
    (p) => p.mergedInto === null && (opts.includeArchived === true || p.archivedAt === null),
  );
}

export async function getPlayer(id: PlayerId): Promise<PlayerProfile | undefined> {
  return getDb().players.get(id);
}

export async function createPlayer(
  name: string,
  opts: { id?: string; now?: number; color?: string } = {},
): Promise<PlayerProfile> {
  const trimmed = name.trim();
  if (trimmed === '') throw new Error('player name is required');
  const db = getDb();
  const count = await db.players.count();
  const player: PlayerProfile = {
    id: opts.id ?? crypto.randomUUID(),
    name: trimmed,
    color: opts.color ?? PLAYER_COLORS[count % PLAYER_COLORS.length] ?? '#22E6FF',
    sigmaAimDeg: DEFAULT_SIGMA_DEG,
    sigmaSource: 'manual',
    createdAt: opts.now ?? Date.now(),
    archivedAt: null,
    mergedInto: null,
  };
  await db.players.add(player);
  return player;
}

export async function updatePlayer(
  id: PlayerId,
  patch: Partial<Pick<PlayerProfile, 'name' | 'color' | 'sigmaAimDeg' | 'sigmaSource'>>,
): Promise<void> {
  if (patch.name?.trim() === '') throw new Error('player name is required');
  if (patch.sigmaAimDeg !== undefined && !(patch.sigmaAimDeg > 0 && patch.sigmaAimDeg < 10)) {
    throw new Error('σ must be between 0 and 10 degrees');
  }
  const clean = patch.name !== undefined ? { ...patch, name: patch.name.trim() } : patch;
  await getDb().players.update(id, clean);
}

export async function setArchived(
  id: PlayerId,
  archived: boolean,
  now = Date.now(),
): Promise<void> {
  await getDb().players.update(id, { archivedAt: archived ? now : null });
}

/**
 * Merge duplicate profile `fromId` into `intoId`: every reference in games and shots is rewritten
 * in one transaction, then `fromId` is kept (hidden) with mergedInto set, for an audit trail.
 */
export async function mergePlayers(fromId: PlayerId, intoId: PlayerId): Promise<void> {
  if (fromId === intoId) throw new Error('cannot merge a player into itself');
  const db = getDb();
  const swap = (id: PlayerId): PlayerId => (id === fromId ? intoId : id);
  await db.transaction('rw', [db.players, db.games, db.shots, db.sessions], async () => {
    const into = await db.players.get(intoId);
    const from = await db.players.get(fromId);
    if (into === undefined || from === undefined) throw new Error('unknown player');
    const games = await db.games.where('playerIds').equals(fromId).toArray();
    for (const g of games) {
      await db.games.put({
        ...g,
        playerIds: g.playerIds.map(swap),
        winnerIds: g.winnerIds.map(swap),
        breakerId: swap(g.breakerId),
        teams: g.teams === null ? null : { A: g.teams.A.map(swap), B: g.teams.B.map(swap) },
      });
    }
    const shots = await db.shots
      .filter(
        (s) =>
          s.shooterId === fromId || s.opponentIds.includes(fromId) || s.nextShooterId === fromId,
      )
      .toArray();
    for (const s of shots) {
      await db.shots.put({
        ...s,
        shooterId: swap(s.shooterId),
        opponentIds: s.opponentIds.map(swap),
        nextShooterId: s.nextShooterId === null ? null : swap(s.nextShooterId),
      });
    }
    const sessions = await db.sessions.where('playerIds').equals(fromId).toArray();
    for (const s of sessions) {
      await db.sessions.put({
        ...s,
        playerIds: s.playerIds.map(swap),
        state: rewriteIds(s.state, fromId, intoId) as SessionRecord['state'],
      });
    }
    await db.players.update(fromId, {
      mergedInto: intoId,
      archivedAt: from.archivedAt ?? Date.now(),
    });
  });
}

/** Deep-rewrite string values equal to `from` inside serialised session state. */
export function rewriteIds(value: unknown, from: string, to: string): unknown {
  if (typeof value === 'string') return value === from ? to : value;
  if (Array.isArray(value)) return value.map((v) => rewriteIds(v, from, to));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k === from ? to : k] = rewriteIds(v, from, to);
    return out;
  }
  return value;
}
