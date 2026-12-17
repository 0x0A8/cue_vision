/**
 * Turns (innings): maximal runs of consecutive shots by the same shooter within a rack.
 */
import type { GameFormat, PlayerId, ShotFacts } from '../records.ts';

export interface Turn {
  readonly gameId: string;
  readonly sessionId: string;
  readonly format: GameFormat;
  readonly shooterId: PlayerId;
  /** Non-empty, in shot order. */
  readonly shots: readonly ShotFacts[];
  readonly first: ShotFacts;
  readonly last: ShotFacts;
}

interface Run {
  readonly first: ShotFacts;
  last: ShotFacts;
  readonly shots: ShotFacts[];
}

/**
 * Groups shots into turns. Games keep the order in which they first appear; shots within a game
 * are ordered by their index.
 */
export function groupTurns(shots: readonly ShotFacts[]): Turn[] {
  const byGame = new Map<string, ShotFacts[]>();
  for (const s of shots) {
    const list = byGame.get(s.gameId);
    if (list) list.push(s);
    else byGame.set(s.gameId, [s]);
  }
  const turns: Turn[] = [];
  for (const list of byGame.values()) {
    const runs: Run[] = [];
    for (const s of [...list].sort((a, b) => a.index - b.index)) {
      const current = runs.at(-1);
      if (current !== undefined && current.first.shooterId === s.shooterId) {
        current.shots.push(s);
        current.last = s;
      } else {
        runs.push({ first: s, last: s, shots: [s] });
      }
    }
    for (const run of runs) {
      turns.push({
        gameId: run.first.gameId,
        sessionId: run.first.sessionId,
        format: run.first.format,
        shooterId: run.first.shooterId,
        shots: run.shots,
        first: run.first,
        last: run.last,
      });
    }
  }
  return turns;
}
