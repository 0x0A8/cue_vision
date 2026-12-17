import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  confirmRack,
  createSession,
  defineSessionSetup,
  recordObservation,
} from '../game/index.ts';
import { play } from '../game/__fixtures__/tables.ts';
import { CueVisionDb, getDb, setDbForTests } from './db.ts';
import { deleteSession, listSessions, loadOpenSession, saveSession } from './repos/sessions.ts';
import { loadHistory } from './repos/history.ts';

const REST = { balls: [{ id: 0 as const, x: 1, y: 2, confidence: 1 }] };
let n = 0;
beforeEach(() => {
  n += 1;
  setDbForTests(new CueVisionDb(`sessions-${n}`));
});

function sampleSession(id: string, createdAt: number) {
  let s = createSession(
    defineSessionSetup({
      id,
      players: [
        { id: 'a', sigmaAimDeg: 1 },
        { id: 'b', sigmaAimDeg: 1.5 },
      ],
      firstBreakerId: 'a',
      createdAt,
    }),
  );
  s = confirmRack(s, { rackId: `${id}-r0`, startedAt: createdAt });
  for (const o of play([{ pot: [1] }, { pot: [] }, { pot: [9] }], undefined, id)) {
    s = recordObservation(s, o);
  }
  return s;
}

describe('sessions repo', () => {
  it('saves a session with its derived games and shots, and rewrites them', async () => {
    const s = sampleSession('s1', 10);
    await saveSession(s, { source: 'sim', rest: REST });
    const db = getDb();
    expect(await db.shots.where('sessionId').equals('s1').count()).toBe(3);
    expect(await db.games.where('sessionId').equals('s1').count()).toBe(1);
    expect((await loadOpenSession())?.rest).toEqual(REST);

    await saveSession(s, { source: 'sim', rest: null, endedAt: 99 });
    expect(await db.shots.count()).toBe(3);
    expect(await loadOpenSession()).toBeNull();

    const h = await loadHistory();
    expect(h.shots).toHaveLength(3);
    expect(h.sessions[0]?.source).toBe('sim');
    expect(h.loadedAt).toBeGreaterThan(0);
  });

  it('lists newest first and deletes everything for a session', async () => {
    await saveSession(sampleSession('s1', 10), { source: 'camera', rest: null });
    await saveSession(sampleSession('s2', 20), { source: 'sim', rest: REST });
    expect((await listSessions()).map((x) => x.id)).toEqual(['s2', 's1']);
    expect((await loadOpenSession())?.id).toBe('s2');
    await deleteSession('s2');
    expect((await listSessions()).map((x) => x.id)).toEqual(['s1']);
    expect(await getDb().shots.where('sessionId').equals('s2').count()).toBe(0);
  });
});
