import type { BallId, PlayerId, ShotFacts } from '../../../engine/index.ts';
import type { Correction, ShotObservation, UserFoulKind } from '../../../game/index.ts';
import { Button, Segmented, Sheet } from '../../kit/index.tsx';
import { Ball } from '../../table/Ball.tsx';
import s from './PlayScreen.module.css';

const FOULS: readonly { kind: UserFoulKind; label: string }[] = [
  { kind: 'wrongBallFirst', label: 'Wrong ball first' },
  { kind: 'noRail', label: 'No rail' },
  { kind: 'other', label: 'Other foul' },
];

/** The one-tap correction sheet (SPEC §9.4) for one shot. */
export function CorrectSheet({
  obs,
  shot,
  players,
  nameOf,
  onCorrect,
  onClose,
}: {
  obs: ShotObservation;
  shot: ShotFacts | undefined;
  players: readonly PlayerId[];
  nameOf: (id: PlayerId) => string;
  onCorrect: (c: Correction) => void;
  onClose: () => void;
}) {
  const pocketed = new Set<BallId>(shot?.pocketed ?? []);
  const fouls = new Set(shot?.fouls ?? []);
  const notAShot = obs.corrections.some((c) => c.type === 'notAShot' && c.value);
  const eightOff = obs.corrections.some((c) => c.type === 'eightOffTable' && c.value);
  const ids = obs.before.balls
    .map((b) => b.id)
    .filter((id) => id !== 0)
    .sort((a, b) => a - b);
  return (
    <Sheet title="Correct this shot" onClose={onClose}>
      <div className={s.correct}>
        <span className={s.groupLabel}>Shooter</span>
        <Segmented
          label="Shooter"
          value={shot?.shooterId ?? ''}
          options={players.map((p) => ({ value: p, label: nameOf(p) }))}
          onChange={(playerId) => {
            onCorrect({ type: 'setShooter', playerId });
          }}
        />
        <span className={s.groupLabel}>Pocketed on this shot (tap to toggle)</span>
        <div className={s.ballGrid}>
          {ids.map((id) => (
            <button
              key={id}
              type="button"
              className={s.ballToggle}
              data-on={pocketed.has(id) ? '' : undefined}
              aria-pressed={pocketed.has(id)}
              aria-label={`Ball ${String(id)}`}
              onClick={() => {
                onCorrect({ type: 'markPocketed', ballId: id, pocketed: !pocketed.has(id) });
              }}
            >
              <svg viewBox="-30 -30 60 60" width={30} height={30}>
                <Ball id={id} cx={0} cy={0} r={27} />
              </svg>
            </button>
          ))}
        </div>
        <span className={s.groupLabel}>Fouls</span>
        <div className={s.row}>
          {FOULS.map((f) => (
            <Button
              key={f.kind}
              size="s"
              active={fouls.has(f.kind)}
              onClick={() => {
                const next = new Set(fouls);
                next.delete('scratch');
                if (next.has(f.kind)) next.delete(f.kind);
                else next.add(f.kind);
                onCorrect({ type: 'foul', fouls: [...next] as UserFoulKind[] });
              }}
            >
              {f.label}
            </Button>
          ))}
        </div>
        <div className={s.row}>
          <Button
            size="s"
            active={notAShot}
            onClick={() => {
              onCorrect({ type: 'notAShot', value: !notAShot });
            }}
          >
            Not a shot
          </Button>
          {pocketed.has(8) && (
            <Button
              size="s"
              active={eightOff}
              onClick={() => {
                onCorrect({ type: 'eightOffTable', value: !eightOff });
              }}
            >
              8 left the table
            </Button>
          )}
        </div>
        <p className={s.hint}>
          Wrong ball numbers? Fix them on the table: drag balls or use the tray, then “Adjust”.
        </p>
      </div>
    </Sheet>
  );
}
