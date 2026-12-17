import { create } from 'zustand';
import type { AimMeasurement, BallId, PlayerId, TableState } from '../../../engine/index.ts';
import {
  applyCorrection,
  confirmRack,
  createSession,
  currentRack,
  endRackManually,
  proposeNextRack,
  recordObservation,
  resolveEightOnBreak,
  type Correction,
  type EightOnBreakChoice,
  type RackOverrides,
  type Session,
  type SessionSetup,
} from '../../../game/index.ts';
import { loadOpenSession, saveSession } from '../../../data/repos/sessions.ts';
import { refreshAutoSigmas } from '../../../data/repos/sigma.ts';
import { usePlayers } from './players.ts';

export type SessionSource = 'camera' | 'sim';

/** Phase 6 measurements for one shot (absent fields = not measured). */
export interface ShotTrackingInput {
  readonly firstContactBallId?: BallId | null;
  readonly aim?: AimMeasurement | null;
}

interface SessionState {
  readonly session: Session | null;
  readonly source: SessionSource;
  /** The last committed rest state (the "before" of the next shot). */
  readonly rest: TableState | null;
  readonly loaded: boolean;
  resume(): Promise<void>;
  start(setup: SessionSetup, source: SessionSource, racked: TableState): void;
  /** A new rest state after a shot: records the observation (before = previous rest). */
  observe(after: TableState, tracking?: ShotTrackingInput): void;
  /** Replace the rest state without recording a shot (ball in hand placement, re-read). */
  setRest(rest: TableState): void;
  correct(rackId: string, observationId: string, c: Correction): void;
  confirmNextRack(racked: TableState, overrides?: RackOverrides): void;
  eightOnBreak(choice: EightOnBreakChoice): void;
  endRack(reason: 'forfeit' | 'abandoned', winnerId: PlayerId | null): void;
  endSession(): Promise<void>;
}

/** The newest after-state recorded in the session, or null before the first shot. */
function lastAfter(session: Session): TableState | null {
  const rack = currentRack(session);
  return rack?.observations.at(-1)?.after ?? null;
}

export const useSession = create<SessionState>()((set, get) => {
  const persist = (): Promise<void> => {
    const { session, source, rest } = get();
    return session !== null ? saveSession(session, { source, rest }) : Promise.resolve();
  };
  const commit = (session: Session, rest?: TableState | null): void => {
    set(rest === undefined ? { session } : { session, rest });
    void persist();
  };
  return {
    session: null,
    source: 'sim',
    rest: null,
    loaded: false,
    resume: async () => {
      const rec = await loadOpenSession();
      if (rec === null) {
        set({ loaded: true });
        return;
      }
      set({
        session: rec.state,
        source: rec.source,
        rest: rec.rest ?? lastAfter(rec.state),
        loaded: true,
      });
    },
    start: (setup, source, racked) => {
      let s = createSession(setup);
      s = confirmRack(s, { rackId: crypto.randomUUID(), startedAt: Date.now() });
      set({ source });
      commit(s, racked);
    },
    observe: (after, tracking) => {
      const { session, rest } = get();
      if (session === null || rest === null) return;
      const s = recordObservation(session, {
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        before: rest,
        after,
        corrections: [],
        ...(tracking?.firstContactBallId !== undefined
          ? { firstContactBallId: tracking.firstContactBallId }
          : {}),
        ...(tracking?.aim !== undefined ? { aim: tracking.aim } : {}),
      });
      commit(s, after);
      if (tracking?.aim != null) {
        // A tracked shot: re-estimate automatic σ once the shot is stored.
        void persist()
          .then(refreshAutoSigmas)
          .then((n) => (n > 0 ? usePlayers.getState().load() : undefined));
      }
    },
    setRest: (rest) => {
      set({ rest });
      void persist();
    },
    correct: (rackId, observationId, c) => {
      const { session } = get();
      if (session === null) return;
      commit(applyCorrection(session, rackId, observationId, c));
    },
    confirmNextRack: (racked, overrides) => {
      const { session } = get();
      if (session === null || proposeNextRack(session) === null) return;
      const s = confirmRack(session, {
        rackId: crypto.randomUUID(),
        startedAt: Date.now(),
        ...(overrides !== undefined ? { overrides } : {}),
      });
      commit(s, racked);
    },
    eightOnBreak: (choice) => {
      const { session } = get();
      const rack = session === null ? null : currentRack(session);
      if (session === null || rack === null) return;
      commit(resolveEightOnBreak(session, rack.setup.rackId, choice));
    },
    endRack: (reason, winnerId) => {
      const { session } = get();
      if (session === null) return;
      commit(
        endRackManually(session, {
          reason,
          at: Date.now(),
          ...(winnerId !== null ? { winnerId } : {}),
        }),
      );
    },
    endSession: async () => {
      const { session, source } = get();
      if (session === null) return;
      await saveSession(session, { source, rest: get().rest, endedAt: Date.now() });
      set({ session: null, rest: null });
    },
  };
});
