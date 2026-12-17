import { useCallback, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import {
  executeShot,
  mulberry32,
  placeBall,
  pocketAt,
  rackedState,
  recommendBallInHand,
  recommendBreak,
  removeBall,
  tableLandmarks,
  type BallId,
  type PlayerId,
  type TableState,
  type Vec2,
} from '../../../engine/index.ts';
import { currentRack, proposeNextRack, sessionStandings } from '../../../game/index.ts';
import { usePlayers } from '../../app/stores/players.ts';
import { useSession } from '../../app/stores/session.ts';
import { useSettings } from '../../app/stores/settings.ts';
import { NowShooting } from '../../components/NowShooting.tsx';
import { BreakCardView, RecCard } from '../../components/RecCard.tsx';
import { randomBreakSpread } from '../../components/breakLayout.ts';
import { Button, Dot, Sheet } from '../../kit/index.tsx';
import { Ball } from '../../table/Ball.tsx';
import type { TableOverlay } from '../../table/Overlays.tsx';
import { TableSvg, type TableBall } from '../../table/TableSvg.tsx';
import { useAnimatedBalls } from '../../table/useAnimatedBalls.ts';
import { useWakeLock } from '../../camera/wakeLock.ts';
import { useBallDrag } from '../../table/useBallDrag.ts';
import { useRecommendations } from '../sim/useRecommendations.ts';
import { legalTargets } from '../sim/simRules.ts';
import { CorrectSheet } from './CorrectSheet.tsx';
import { modeForShooter, rackStatus } from './gameMode.ts';
import { NextRackCard } from './NextRackCard.tsx';
import { LivePip } from './LivePip.tsx';
import { liveAction, looksLikeNewRack, lowConfidenceIds } from './liveRules.ts';
import { statusLabel, statusTone, useLiveVision } from './useLiveVision.ts';
import s from './PlayScreen.module.css';

const ALL_IDS: readonly BallId[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

function sameLayout(a: TableState, b: TableState): boolean {
  if (a.balls.length !== b.balls.length) return false;
  return a.balls.every((x) => {
    const y = b.balls.find((o) => o.id === x.id);
    return y !== undefined && Math.hypot(x.x - y.x, x.y - y.y) < 0.5;
  });
}

export function PlayScreen() {
  const navigate = useNavigate();
  const table = useSettings((st) => st.table);
  const settings = useSettings((st) => st.settings);
  const players = usePlayers((st) => st.players);
  const sess = useSession();
  const { session, rest } = sess;
  // A drag-and-drop edit, valid only while the rest state it started from is current.
  const [edit, setEdit] = useState<{ base: TableState; state: TableState } | null>(null);
  const [animate, setAnimate] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [menu, setMenu] = useState(false);
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const [note, setNote] = useState<string | null>(null);
  const [pipOpen, setPipOpen] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const draft = edit !== null && edit.base === rest ? edit.state : null;
  const setDraft = useCallback(
    (state: TableState | null) => {
      setEdit(state === null || rest === null ? null : { base: rest, state });
    },
    [rest],
  );

  const shown = draft ?? rest ?? { balls: [] };
  const rack = session === null ? null : currentRack(session);
  const rs = rack?.result.state ?? null;
  const format = session?.setup.format ?? 'singles';
  const shooterId = rs?.shooterId ?? null;
  const sigmaOf = (id: PlayerId | null): number =>
    session?.setup.players.find((p) => p.id === id)?.sigmaAimDeg ?? 1;
  const nameOf = (id: PlayerId): string => players.find((p) => p.id === id)?.name ?? '?';
  const colorOf = (id: PlayerId): string => players.find((p) => p.id === id)?.color ?? '#888';

  const mode = rs === null ? 'open' : modeForShooter(format, rs, shooterId);
  const recInput = useMemo(
    () =>
      rs === null || rs.finished || rs.breakPending
        ? null
        : {
            table,
            state: shown,
            mode,
            sigmaAimDeg: sigmaOf(shooterId),
            gamma: settings.gamma,
            sigmaFloorDeg: settings.sigmaFloorDeg,
          },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, shown, mode, shooterId, rs, settings.gamma, settings.sigmaFloorDeg],
  );

  const onDrop = useCallback(
    (id: BallId, p: Vec2) => {
      const base = draft ?? rest;
      if (base === null) return;
      setAnimate(false);
      const off =
        Math.abs(p.x) > table.length / 2 + table.ballRadius * 3 ||
        Math.abs(p.y) > table.width / 2 + table.ballRadius * 3;
      setDraft(
        off || pocketAt(table, p) !== null ? removeBall(base, id) : placeBall(table, base, id, p),
      );
    },
    [draft, rest, table, setDraft],
  );
  const { drag, onBallPointerDown } = useBallDrag(svgRef, onDrop);
  const { recs, pending } = useRecommendations(drag === null ? recInput : null);
  const rec = recs[0];

  const camera = sess.source === 'camera';
  const restOffTable = useMemo(
    () => ALL_IDS.filter((id) => rest === null || !rest.balls.some((b) => b.id === id)),
    [rest],
  );
  const live = useLiveVision({
    enabled: camera && session !== null,
    deviceId: settings.cameraDeviceId,
    settleMs: settings.settleMs,
    prior: rest,
    offTable: restOffTable,
    onSnapshot: (snap) => {
      const st = useSession.getState();
      const cur = st.rest;
      const now = st.session === null ? null : currentRack(st.session);
      if (cur === null || now === null) return;
      const a = liveAction(snap, { rackFinished: now.result.state.finished, rest: cur });
      if (a.type === 'ignore') return;
      setAnimate(true);
      if (a.type === 'draft') {
        setEdit({ base: cur, state: a.table });
        setNote(a.note);
        return;
      }
      setEdit(null);
      if (a.type === 'observe') {
        st.observe(a.table, a.tracking);
        setNote(a.note);
      } else {
        st.setRest(a.table);
        if (a.note !== null) setNote(a.note);
      }
    },
  });
  useWakeLock(camera);
  const lowIds = useMemo(() => {
    const snapTable = live.lastSnapshot?.table;
    return snapTable !== undefined && shown.balls === snapTable.balls
      ? new Set(lowConfidenceIds(live.lastSnapshot))
      : new Set<BallId>();
  }, [live.lastSnapshot, shown.balls]);

  const animated = useAnimatedBalls(shown.balls, animate);
  const balls: TableBall[] = useMemo(
    () =>
      animated.map((b) => {
        const moved = drag !== null && b.id === drag.id ? { ...b, ...drag.pos } : b;
        return lowIds.has(b.id) ? { ...moved, confidence: 0.4 } : moved;
      }),
    [animated, drag, lowIds],
  );

  if (session === null || rack === null || rs === null || rest === null) {
    return sess.loaded ? <Navigate to="/new" replace /> : null;
  }

  const tint = shooterId !== null ? colorOf(shooterId) : undefined;
  const breakCard = rs.breakPending && !rs.finished ? recommendBreak(table) : null;
  const cueNow = shown.balls.find((b) => b.id === 0);
  const overlay: TableOverlay | undefined =
    breakCard !== null && cueNow !== undefined && drag === null
      ? {
          aim: { from: cueNow, to: tableLandmarks(table).footSpot },
          ...(tint !== undefined ? { tint } : {}),
        }
      : rec !== undefined && drag === null
        ? {
            aim: rec.aimLine,
            ghost: rec.ghost,
            objectLine: rec.objectLine,
            cuePath: rec.cuePath,
            targetPocket: rec.pocket,
            ...(tint !== undefined ? { tint } : {}),
          }
        : undefined;
  const dirty = draft !== null && !sameLayout(draft, rest);
  const proposal = rs.finished ? proposeNextRack(session) : null;
  const standings = sessionStandings(session);
  const lastObs = rack.observations.at(-1);
  const lastShot =
    lastObs === undefined ? undefined : rack.result.shots.find((x) => x.id === lastObs.id);
  const offTable = ALL_IDS.filter((id) => !shown.balls.some((b) => b.id === id));
  const onTable = shown.balls.filter((b) => b.id !== 0).length;

  const playShot = (): void => {
    if (rec === undefined) return;
    const out = executeShot(table, shown, rec, sigmaOf(shooterId), mulberry32(seed));
    setSeed((x) => x + 1);
    setAnimate(true);
    const potted = out.pocketed.filter((id) => id !== 0);
    setNote(
      `${potted.length > 0 ? `Potted ${potted.join(', ')}` : 'Missed'}${out.scratched ? ' · scratch' : ''}`,
    );
    sess.observe(out.after, { firstContactBallId: out.firstContact });
  };

  const breakShot = (): void => {
    setSeed((x) => x + 1);
    setAnimate(true);
    setNote('Break simulated as a random spread.');
    sess.observe(randomBreakSpread(table, shown, mulberry32(seed)));
  };

  const suggestBallInHand = (): void => {
    const res = recommendBallInHand(shown, {
      table,
      legal: legalTargets(mode, shown),
      nextLegal: () => ({ legal: [], winsGame: false }),
      sigmaAimDeg: sigmaOf(shooterId),
      gamma: settings.gamma,
      behindHeadString: rs.ballInHand?.behindHeadString === true,
      maxResults: 1,
    });
    if (res === null) {
      setNote('No makeable shot from anywhere: play safe.');
      return;
    }
    setAnimate(true);
    sess.setRest(placeBall(table, shown, 0, res.placement));
  };

  const placeFromTray = (id: BallId): void => {
    const marks = tableLandmarks(table);
    const spot =
      id === 0
        ? rs.ballInHand?.behindHeadString === true
          ? { x: marks.headStringX - 200, y: 0 }
          : marks.headSpot
        : marks.footSpot;
    setAnimate(false);
    setDraft(placeBall(table, shown, id, spot));
  };

  const winnerText =
    rs.winnerIds.length > 0
      ? `${rs.winnerIds.map(nameOf).join(' & ')} won${rs.endReason !== null ? ` (${rs.endReason})` : ''}`
      : rs.endReason === 'reRack'
        ? '8 on the break'
        : 'Rack ended';

  return (
    <div className={s.screen}>
      <main className={s.tableArea}>
        <div className={s.table}>
          <TableSvg
            spec={table}
            balls={balls}
            {...(overlay !== undefined ? { overlay } : {})}
            {...(settings.feltColor !== null ? { felt: settings.feltColor } : {})}
            title="Live table"
            svgRef={svgRef}
            {...(!rs.finished ? { onBallPointerDown } : {})}
          />
          {camera && (
            <LivePip
              videoRef={live.videoRef}
              frame={live.frame}
              snapshot={live.lastSnapshot}
              open={pipOpen}
            />
          )}
          {proposal !== null && (
            <NextRackCard
              key={rack.setup.rackId}
              proposal={proposal}
              winnerText={winnerText}
              nameOf={nameOf}
              colorOf={colorOf}
              onConfirm={(breakerId) => {
                setAnimate(false);
                setNote(null);
                const snap = live.lastSnapshot;
                const racked =
                  camera && snap !== null && looksLikeNewRack(snap) ? snap.table : rackedState(table);
                sess.confirmNextRack(racked, { breakerId });
                if (camera) live.restart();
              }}
              onRespot={
                proposal.reRackOf !== null
                  ? () => {
                      sess.eightOnBreak('respot');
                    }
                  : null
              }
            />
          )}
        </div>
        {!rs.finished && (
          <div className={s.tray}>
            <span className={s.trayLabel}>Off table</span>
            {offTable.map((id) => (
              <button
                key={id}
                type="button"
                className={s.trayBall}
                aria-label={`Place ball ${String(id)}`}
                onClick={() => {
                  placeFromTray(id);
                }}
              >
                <svg viewBox="-30 -30 60 60" width={26} height={26}>
                  <Ball id={id} cx={0} cy={0} r={28} />
                </svg>
              </button>
            ))}
          </div>
        )}
      </main>
      <aside className={s.side}>
        <header className={s.head}>
          <Button
            variant="ghost"
            size="s"
            onClick={() => {
              void navigate('/');
            }}
          >
            ‹
          </Button>
          <span className={s.status}>{rackStatus(format, rs, onTable)}</span>
          <Button
            variant="ghost"
            size="s"
            onClick={() => {
              setMenu(true);
            }}
          >
            ⋯
          </Button>
        </header>
        {camera && (
          <div className={s.liveRow}>
            <span className={s.pill} data-tone={statusTone(live.status)}>
              {statusLabel(live.status)}
            </span>
            {live.fps !== null && <span className={s.fps}>{live.fps.toFixed(0)} fps</span>}
            <Button
              size="s"
              variant="ghost"
              active={pipOpen}
              onClick={() => {
                setPipOpen((o) => !o);
              }}
            >
              Cam
            </Button>
          </div>
        )}
        {camera && live.status.kind === 'noCalibration' && (
          <p className={s.msg}>
            The camera is not calibrated. <Link to="/calibrate">Calibrate</Link> first, then come
            back.
          </p>
        )}
        {camera && live.status.kind === 'error' && (
          <p className={s.msg}>{live.status.message}</p>
        )}
        {shooterId !== null && (
          <NowShooting
            name={nameOf(shooterId)}
            color={colorOf(shooterId)}
            label={rs.breakPending ? 'To break' : 'Now shooting'}
          />
        )}
        {rs.ballInHand !== null && !rs.finished && (
          <div className={s.bih}>
            <span>
              Ball in hand{rs.ballInHand.behindHeadString ? ' · behind the head string' : ''}
            </span>
            <Button size="s" onClick={suggestBallInHand}>
              Best spot
            </Button>
          </div>
        )}
        {breakCard !== null && <BreakCardView card={breakCard} />}
        {!rs.finished && breakCard === null && (
          <RecCard
            rec={rec}
            pending={pending}
            hasCue={shown.balls.some((b) => b.id === 0)}
            emptyText="No makeable shot: play safe."
          />
        )}
        {note !== null && <p className={s.msg}>{note}</p>}
        {!rs.finished && (
          <div className={s.actions}>
            {camera ? null : breakCard !== null ? (
              <Button variant="primary" disabled={dirty} onClick={breakShot}>
                Break
              </Button>
            ) : (
              <Button variant="primary" disabled={rec === undefined || dirty} onClick={playShot}>
                Play shot
              </Button>
            )}
            <div className={s.smallRow}>
              <Button
                size="s"
                title={
                  dirty
                    ? 'Record the moved balls as the result of a shot'
                    : 'Record a miss (nothing pocketed)'
                }
                onClick={() => {
                  setNote(dirty ? null : 'Miss / safety recorded.');
                  sess.observe(draft ?? shown);
                }}
              >
                {dirty ? 'Commit shot' : 'Miss / safe'}
              </Button>
              <Button
                size="s"
                variant="ghost"
                disabled={!dirty}
                onClick={() => {
                  if (draft !== null) sess.setRest(draft);
                }}
              >
                Adjust
              </Button>
              <Button
                size="s"
                variant="ghost"
                disabled={!dirty}
                onClick={() => {
                  setDraft(null);
                }}
              >
                Revert
              </Button>
            </div>
          </div>
        )}
        <Button
          disabled={lastObs === undefined}
          onClick={() => {
            setCorrecting(true);
          }}
        >
          Correct last shot
        </Button>
        <div className={s.standings}>
          {standings.players.map((p) => (
            <div key={p.playerId} className={s.standRow}>
              <Dot color={colorOf(p.playerId)} />
              <span className={s.standName}>{nameOf(p.playerId)}</span>
              <span className="num">
                {p.wins}–{p.losses}
              </span>
            </div>
          ))}
        </div>
      </aside>
      {correcting && lastObs !== undefined && (
        <CorrectSheet
          obs={lastObs}
          shot={lastShot}
          players={rack.setup.playerIds}
          nameOf={nameOf}
          onCorrect={(c) => {
            sess.correct(rack.setup.rackId, lastObs.id, c);
          }}
          onClose={() => {
            setCorrecting(false);
          }}
        />
      )}
      {menu && (
        <Sheet
          title="Game"
          onClose={() => {
            setMenu(false);
          }}
        >
          <div className={s.correct}>
            {!rs.finished &&
              rack.setup.playerIds.map((id) => (
                <Button
                  key={id}
                  onClick={() => {
                    const other = rack.setup.playerIds.find((x) => x !== id) ?? null;
                    sess.endRack('forfeit', other);
                    setMenu(false);
                  }}
                >
                  {nameOf(id)} concedes the rack
                </Button>
              ))}
            {!rs.finished && (
              <Button
                onClick={() => {
                  sess.endRack('abandoned', null);
                  setMenu(false);
                }}
              >
                Abandon rack (no result)
              </Button>
            )}
            <Button
              variant="danger"
              onClick={() => {
                void sess.endSession().then(() => navigate('/'));
              }}
            >
              End session
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
