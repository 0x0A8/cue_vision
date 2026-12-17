import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { GameFacts, ShotFacts } from '../engine/index.ts';
import type { Session } from '../game/index.ts';
import { CueVisionDb, getDb, setDbForTests } from './db.ts';
import { exportAll, importBackup, parseBackup } from './repos/backup.ts';
import {
  createPlayer,
  listPlayers,
  mergePlayers,
  rewriteIds,
  setArchived,
  updatePlayer,
} from './repos/players.ts';
import { loadSettings, saveSettings } from './repos/settings.ts';
import { DEFAULT_SETTINGS } from './types.ts';

let n = 0;
beforeEach(() => {
  n += 1;
  setDbForTests(new CueVisionDb(`test-${n}`));
});

const game = (over: Partial<GameFacts>): GameFacts => ({
  id: 'g1',
  sessionId: 's1',
  index: 0,
  format: 'singles',
  playerIds: ['a', 'b'],
  teams: null,
  breakerId: 'a',
  winnerIds: ['a'],
  winnerTeam: null,
  endReason: 'eightMade',
  startedAt: 1,
  endedAt: 2,
  ...over,
});

const shot = (over: Partial<ShotFacts>): ShotFacts => ({
  id: 'sh1',
  gameId: 'g1',
  sessionId: 's1',
  index: 0,
  turnIndex: 0,
  timestamp: 1,
  format: 'singles',
  shooterId: 'a',
  teamId: null,
  opponentIds: ['b'],
  nextShooterId: 'b',
  type: 'break',
  before: { balls: [] },
  after: { balls: [] },
  legalAtStart: [],
  legalNextForShooter: [],
  legalNextForOpponent: [],
  pocketed: [],
  scratch: false,
  fouls: [],
  made: false,
  turnContinued: false,
  wonRack: false,
  lostRack: false,
  sigmaAtShotDeg: 1,
  nextShooterSigmaDeg: 1,
  aim: null,
  ...over,
});

describe('players', () => {
  it('creates, renames, archives and lists', async () => {
    const a = await createPlayer('  Alex ', { now: 1 });
    expect(a.name).toBe('Alex');
    expect(a.sigmaAimDeg).toBe(1);
    await createPlayer('Sam', { now: 2 });
    await updatePlayer(a.id, { name: 'Alexis', sigmaAimDeg: 1.4 });
    await setArchived(a.id, true);
    expect((await listPlayers()).map((p) => p.name)).toEqual(['Sam']);
    expect((await listPlayers({ includeArchived: true })).map((p) => p.name)).toEqual([
      'Alexis',
      'Sam',
    ]);
    await expect(createPlayer('  ')).rejects.toThrow();
    await expect(updatePlayer(a.id, { name: ' ' })).rejects.toThrow();
    await expect(updatePlayer(a.id, { sigmaAimDeg: 0 })).rejects.toThrow();
  });

  it('merges duplicates and rewrites every reference', async () => {
    await createPlayer('Alex', { id: 'a' });
    await createPlayer('Alex 2', { id: 'a2' });
    await createPlayer('Sam', { id: 'b' });
    const db = getDb();
    await db.games.add(
      game({ id: 'g1', playerIds: ['a2', 'b'], winnerIds: ['a2'], breakerId: 'a2' }),
    );
    await db.shots.add(shot({ id: 's1', shooterId: 'a2', opponentIds: ['b'], nextShooterId: 'b' }));
    await db.shots.add(
      shot({ id: 's2', shooterId: 'b', opponentIds: ['a2'], nextShooterId: 'a2' }),
    );
    await db.sessions.add({
      id: 'sess',
      createdAt: 1,
      endedAt: null,
      format: 'singles',
      playerIds: ['a2', 'b'],
      state: { players: [{ id: 'a2' }], byId: { a2: 3 } } as unknown as Session,
      source: 'sim',
      rest: null,
    });
    await mergePlayers('a2', 'a');
    const g = await db.games.get('g1');
    expect(g?.playerIds).toEqual(['a', 'b']);
    expect(g?.winnerIds).toEqual(['a']);
    expect(g?.breakerId).toBe('a');
    expect((await db.shots.get('s1'))?.shooterId).toBe('a');
    expect((await db.shots.get('s2'))?.opponentIds).toEqual(['a']);
    expect((await db.shots.get('s2'))?.nextShooterId).toBe('a');
    expect((await db.sessions.get('sess'))?.state).toEqual({
      players: [{ id: 'a' }],
      byId: { a: 3 },
    });
    expect((await listPlayers()).map((p) => p.id)).toEqual(['a', 'b']);
    await expect(mergePlayers('a', 'a')).rejects.toThrow();
    await expect(mergePlayers('zz', 'a')).rejects.toThrow();
  });

  it('rewrites ids deeply', () => {
    expect(rewriteIds([{ x: 'p' }, 'p', 3, null], 'p', 'q')).toEqual([{ x: 'q' }, 'q', 3, null]);
  });
});

describe('settings and backup', () => {
  it('defaults, saves and round-trips a backup', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    await saveSettings({ ...DEFAULT_SETTINGS, tableSize: '7ft' });
    expect((await loadSettings()).tableSize).toBe('7ft');
    await createPlayer('Alex', { id: 'a' });
    await getDb().games.add(game({}));
    await getDb().shots.add(shot({}));
    const file = await exportAll(5);
    const parsed = parseBackup(JSON.stringify(file));
    setDbForTests(new CueVisionDb('restore'));
    const counts = await importBackup(parsed);
    expect(counts).toEqual({ players: 1, games: 1, shots: 1 });
    expect((await loadSettings()).tableSize).toBe('7ft');
    expect(() => parseBackup('{"app":"x"}')).toThrow();
    expect(() => parseBackup('{"app":"cue-vision","version":1,"players":[]}')).toThrow();
  });
});
