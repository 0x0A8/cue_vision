import { useEffect, useMemo, useState } from 'react';
import { applyCorrection, type Correction, type Session } from '../../../game/index.ts';
import { listSessions, saveSession } from '../../../data/repos/sessions.ts';
import type { SessionRecord } from '../../../data/types.ts';
import { usePlayers } from '../../app/stores/players.ts';
import { useSession } from '../../app/stores/session.ts';
import { useSettings } from '../../app/stores/settings.ts';
import { POCKET_LABEL } from '../../components/pocketLabel.ts';
import { Button, Screen, ScreenHeader, Segmented } from '../../kit/index.tsx';
import type { TableOverlay } from '../../table/Overlays.tsx';
import { TableSvg } from '../../table/TableSvg.tsx';
import { useAnimatedBalls } from '../../table/useAnimatedBalls.ts';
import { CorrectSheet } from '../play/CorrectSheet.tsx';
import { reviewSteps, stepMetrics } from './reviewModel.ts';
import s from './ReviewScreen.module.css';

const pct = (v: number | null): string => (v === null ? '–' : `${String(Math.round(v * 100))}%`);

export function ReviewScreen() {
  const table = useSettings((st) => st.table);
  const players = usePlayers((st) => st.players);
  const live = useSession();
  const [records, setRecords] = useState<SessionRecord[] | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<'before' | 'after'>('after');
  const [correcting, setCorrecting] = useState(false);

  useEffect(() => {
    void listSessions().then(setRecords);
  }, []);

  const record = records?.find((r) => r.id === sessionId) ?? records?.[0] ?? null;
  const session: Session | null =
    record === null
      ? null
      : live.session !== null && live.session.setup.id === record.id
        ? live.session
        : record.state;
  const steps = useMemo(() => (session === null ? [] : reviewSteps(session)), [session]);
  const i = Math.min(index, Math.max(0, steps.length - 1));
  const step = steps[i];
  const metrics = useMemo(
    () => (step === undefined ? null : stepMetrics(table, step)),
    [table, step],
  );
  const balls =
    step === undefined ? [] : (phase === 'before' ? step.obs.before : step.obs.after).balls;
  const shown = useAnimatedBalls(balls);
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? '?';

  const go = (to: number): void => {
    setIndex(to);
    setPhase('before');
    window.setTimeout(() => {
      setPhase('after');
    }, 450);
  };

  const correct = (c: Correction): void => {
    if (step === undefined || session === null || record === null) return;
    if (live.session !== null && live.session.setup.id === record.id) {
      live.correct(step.rackId, step.obs.id, c);
      return;
    }
    const next = applyCorrection(session, step.rackId, step.obs.id, c);
    const updated: SessionRecord = { ...record, state: next };
    setRecords((rs) => rs?.map((r) => (r.id === record.id ? updated : r)) ?? null);
    void saveSession(next, { source: record.source, rest: record.rest, endedAt: record.endedAt });
  };

  const rec = metrics?.recommended ?? null;
  const overlay: TableOverlay | undefined =
    rec !== null && phase === 'before'
      ? { aim: rec.aimLine, ghost: rec.ghost, objectLine: rec.objectLine, targetPocket: rec.pocket }
      : undefined;
  const shot = step?.shot;

  return (
    <Screen>
      <ScreenHeader
        title="Review"
        right={
          records !== null && records.length > 1 ? (
            <select
              className={s.select}
              value={record?.id ?? ''}
              onChange={(e) => {
                setSessionId(e.target.value);
                setIndex(0);
              }}
            >
              {records.map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(r.createdAt).toLocaleString()} · {r.playerIds.map(nameOf).join(', ')}
                </option>
              ))}
            </select>
          ) : undefined
        }
      />
      {step === undefined ? (
        <p className={s.empty}>{records === null ? 'Loading…' : 'No shots recorded yet.'}</p>
      ) : (
        <div className={s.layout}>
          <div className={s.table}>
            <TableSvg
              spec={table}
              balls={shown}
              {...(overlay !== undefined ? { overlay } : {})}
              title="Shot replay"
            />
          </div>
          <aside className={s.side}>
            <div className={s.stepHead}>
              <span className="num">
                Rack {step.rackIndex + 1} · shot {i + 1}/{steps.length}
              </span>
              <Segmented
                label="Show"
                value={phase}
                options={[
                  { value: 'before', label: 'Before' },
                  { value: 'after', label: 'After' },
                ]}
                onChange={setPhase}
              />
            </div>
            <input
              type="range"
              className={s.scrub}
              min={0}
              max={steps.length - 1}
              value={i}
              aria-label="Shot"
              onChange={(e) => {
                go(Number(e.target.value));
              }}
            />
            <div className={s.row}>
              <Button
                size="s"
                disabled={i === 0}
                onClick={() => {
                  go(i - 1);
                }}
              >
                ‹ Prev
              </Button>
              <Button
                size="s"
                disabled={i >= steps.length - 1}
                onClick={() => {
                  go(i + 1);
                }}
              >
                Next ›
              </Button>
              <Button
                size="s"
                onClick={() => {
                  setCorrecting(true);
                }}
              >
                Correct
              </Button>
            </div>
            {shot === undefined ? (
              <p className={s.muted}>Not counted (not a shot, or after the rack ended).</p>
            ) : (
              <dl className={s.metrics}>
                <dt>Shooter</dt>
                <dd>{nameOf(shot.shooterId)}</dd>
                <dt>Result</dt>
                <dd>
                  {shot.type === 'break' ? 'Break · ' : ''}
                  {shot.made ? 'Made' : 'Missed'}
                  {shot.pocketed.length > 0 ? ` (${shot.pocketed.join(', ')})` : ''}
                  {shot.scratch ? ' · scratch' : ''}
                  {shot.fouls.filter((f) => f !== 'scratch').length > 0 ? ' · foul' : ''}
                </dd>
                <dt>Best chance before</dt>
                <dd className="num">{pct(metrics?.bestBefore ?? null)}</dd>
                <dt>Recommended</dt>
                <dd>
                  {rec === null
                    ? '–'
                    : `${String(rec.targetBall)} → ${POCKET_LABEL[rec.pocket]} (${pct(rec.pMake)})`}
                  {metrics?.followedRec === true ? ' ✓' : ''}
                </dd>
                <dt>Shape (next shot)</dt>
                <dd className="num">{pct(metrics?.shape ?? null)}</dd>
                <dt>σ at the time</dt>
                <dd className="num">{shot.sigmaAtShotDeg.toFixed(2)}°</dd>
                {shot.aim !== null && (
                  <>
                    <dt>Aim error</dt>
                    <dd className="num">{shot.aim.aimErrorDeg.toFixed(1)}°</dd>
                  </>
                )}
              </dl>
            )}
          </aside>
        </div>
      )}
      {correcting && step !== undefined && session !== null && (
        <CorrectSheet
          obs={step.obs}
          shot={step.shot}
          players={session.racks[step.rackIndex]?.setup.playerIds ?? []}
          nameOf={nameOf}
          onCorrect={correct}
          onClose={() => {
            setCorrecting(false);
          }}
        />
      )}
    </Screen>
  );
}
