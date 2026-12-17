import { useCallback, useMemo, useRef, useState } from 'react';
import {
  executeShot,
  mulberry32,
  pocketAt,
  recommendBreak,
  placeBall,
  rackedState,
  recommendBallInHand,
  removeBall,
  spreadState,
  tableLandmarks,
  type BallId,
  type Recommendation,
  type TableState,
  type Vec2,
} from '../../../engine/index.ts';
import { usePlayers } from '../../app/stores/players.ts';
import { useSettings } from '../../app/stores/settings.ts';
import { BreakCardView, RecCard } from '../../components/RecCard.tsx';
import { looksRacked, randomBreakSpread } from '../../components/breakLayout.ts';
import { Button, Segmented } from '../../kit/index.tsx';
import { Ball } from '../../table/Ball.tsx';
import { TableSvg, type TableBall } from '../../table/TableSvg.tsx';
import type { TableOverlay } from '../../table/Overlays.tsx';
import { useAnimatedBalls } from '../../table/useAnimatedBalls.ts';
import { useBallDrag } from '../../table/useBallDrag.ts';
import { useNavigate } from 'react-router';
import { legalTargets, modeAfterPots, SIM_MODES, type SimMode } from './simRules.ts';
import { useRecommendations } from './useRecommendations.ts';
import s from './SimScreen.module.css';

const ALL_IDS: readonly BallId[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const NINE_IDS: readonly BallId[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const SIGMA_PRESETS = [
  { value: 0.6, label: '0.6°' },
  { value: 1, label: '1°' },
  { value: 1.5, label: '1.5°' },
  { value: 2.5, label: '2.5°' },
] as const;

export function SimScreen() {
  const navigate = useNavigate();
  const table = useSettings((st) => st.table);
  const settings = useSettings((st) => st.settings);
  const players = usePlayers((st) => st.players);
  const [state, setState] = useState<TableState>(() => rackedState(table));
  const [history, setHistory] = useState<TableState[]>([]);
  const [mode, setMode] = useState<SimMode>('open');
  const firstSigma = players.find((p) => p.archivedAt === null)?.sigmaAimDeg;
  const [sigma, setSigma] = useState<number>(firstSigma ?? 1.5);
  const [pick, setPick] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [seed, setSeed] = useState(1);
  const [animate, setAnimate] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const commit = useCallback(
    (next: TableState, msg: string | null = null, glide = false) => {
      setAnimate(glide);
      setHistory((h) => [...h.slice(-30), state]);
      setState(next);
      setPick(0);
      setMessage(msg);
    },
    [state],
  );

  const onDrop = useCallback(
    (id: BallId, p: Vec2) => {
      const off =
        Math.abs(p.x) > table.length / 2 + table.ballRadius * 3 ||
        Math.abs(p.y) > table.width / 2 + table.ballRadius * 3;
      if (id !== 0 && (off || pocketAt(table, p) !== null)) {
        commit(removeBall(state, id));
        return;
      }
      commit(placeBall(table, state, id, p));
    },
    [table, state, commit],
  );
  const { drag, onBallPointerDown } = useBallDrag(svgRef, onDrop);

  const recInput = useMemo(
    () => ({
      table,
      state,
      mode,
      sigmaAimDeg: sigma,
      gamma: settings.gamma,
      sigmaFloorDeg: settings.sigmaFloorDeg,
    }),
    [table, state, mode, sigma, settings.gamma, settings.sigmaFloorDeg],
  );
  const { recs, ms, pending } = useRecommendations(drag === null ? recInput : null);
  const rec: Recommendation | undefined = recs[Math.min(pick, recs.length - 1)];

  const animated = useAnimatedBalls(state.balls, animate);
  const shown: TableBall[] = useMemo(
    () => animated.map((b) => (drag !== null && b.id === drag.id ? { ...b, ...drag.pos } : b)),
    [animated, drag],
  );

  const racked = looksRacked(table, state);
  const breakCard = racked ? recommendBreak(table) : null;
  const cueNow = state.balls.find((b) => b.id === 0);
  const overlay: TableOverlay | undefined =
    breakCard !== null && cueNow !== undefined && drag === null
      ? { aim: { from: cueNow, to: tableLandmarks(table).footSpot } }
      : rec !== undefined && drag === null && !racked
        ? {
            aim: rec.aimLine,
            ghost: rec.ghost,
            objectLine: rec.objectLine,
            cuePath: rec.cuePath,
            targetPocket: rec.pocket,
          }
        : undefined;

  const offTable = ALL_IDS.filter((id) => !state.balls.some((b) => b.id === id));
  const legal = legalTargets(mode, state);

  const play = (): void => {
    if (rec === undefined) return;
    const out = executeShot(table, state, rec, sigma, mulberry32(seed));
    setSeed((x) => x + 1);
    const potted = out.pocketed.filter((id) => id !== 0);
    let next = out.after;
    let msg = potted.length > 0 ? `Potted ${potted.join(', ')}.` : 'Missed.';
    if (out.scratched) {
      next = placeBall(table, next, 0, tableLandmarks(table).headSpot);
      msg += ' Scratch: cue ball back in hand.';
    }
    setMode((m) => modeAfterPots(m, potted));
    commit(next, msg, true);
  };

  const breakShot = (): void => {
    const next = randomBreakSpread(table, state, mulberry32(seed));
    setSeed((x) => x + 1);
    setMode('open');
    commit(next, 'Break simulated as a random spread (no multi-ball physics yet).', true);
  };

  const ballInHand = (): void => {
    const res = recommendBallInHand(state, {
      table,
      legal,
      nextLegal: () => ({ legal: [], winsGame: false }),
      sigmaAimDeg: sigma,
      gamma: settings.gamma,
      maxResults: 3,
    });
    if (res === null) {
      setMessage('No makeable shot from anywhere.');
      return;
    }
    commit(placeBall(table, state, 0, res.placement), 'Cue ball placed for the best shot.');
  };

  const placeFromTray = (id: BallId): void => {
    const spot = id === 0 ? tableLandmarks(table).headSpot : tableLandmarks(table).footSpot;
    commit(placeBall(table, state, id, spot));
  };

  return (
    <div className={s.screen}>
      <main className={s.tableArea}>
        <div className={s.table}>
          <TableSvg
            spec={table}
            balls={shown}
            {...(overlay !== undefined ? { overlay } : {})}
            {...(settings.feltColor !== null ? { felt: settings.feltColor } : {})}
            title="Sim table"
            svgRef={svgRef}
            onBallPointerDown={onBallPointerDown}
          />
        </div>
        <div className={s.tray}>
          <span className={s.trayLabel}>Off table</span>
          {offTable.length === 0 && (
            <span className={s.trayEmpty}>drag a ball into a pocket to remove it</span>
          )}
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
              <svg viewBox="-30 -30 60 60" width={28} height={28}>
                <Ball id={id} cx={0} cy={0} r={28} />
              </svg>
            </button>
          ))}
        </div>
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
          <span className={s.title}>SIM</span>
          <Button
            size="s"
            variant="ghost"
            disabled={history.length === 0}
            onClick={() => {
              const prev = history[history.length - 1];
              if (prev === undefined) return;
              setHistory((h) => h.slice(0, -1));
              setState(prev);
              setMessage(null);
            }}
          >
            Undo
          </Button>
        </header>
        <Segmented label="Targets" value={mode} options={SIM_MODES} onChange={setMode} />
        <Segmented
          label="Recommendation"
          value={Math.min(pick, Math.max(0, recs.length - 1))}
          options={[0, 1, 2]
            .filter((i) => i < Math.max(1, recs.length))
            .map((i) => ({ value: i, label: i === 0 ? 'Best' : `Alt ${String(i)}` }))}
          onChange={setPick}
        />
        {breakCard !== null ? (
          <BreakCardView card={breakCard} />
        ) : (
          <RecCard rec={rec} pending={pending} hasCue={state.balls.some((b) => b.id === 0)} />
        )}
        {message !== null && <p className={s.msg}>{message}</p>}
        <div className={s.actions}>
          {breakCard !== null ? (
            <Button variant="primary" onClick={breakShot}>
              Break
            </Button>
          ) : (
            <Button variant="primary" disabled={rec === undefined} onClick={play}>
              Play shot
            </Button>
          )}
          <Button onClick={ballInHand} disabled={legal.length === 0}>
            Ball in hand
          </Button>
        </div>
        <div className={s.group}>
          <span className={s.groupLabel}>Aim precision σ</span>
          <Segmented
            label="Aim precision"
            value={sigma}
            options={SIGMA_PRESETS}
            onChange={setSigma}
          />
        </div>
        <div className={s.group}>
          <span className={s.groupLabel}>Layouts</span>
          <div className={s.racks}>
            <Button
              size="s"
              onClick={() => {
                setMode('open');
                commit(rackedState(table));
              }}
            >
              8-ball rack
            </Button>
            <Button
              size="s"
              onClick={() => {
                setMode('nine');
                setSeed((x) => x + 1);
                commit(withCue(table, spreadState(table, NINE_IDS, seed)));
              }}
            >
              9-ball spread
            </Button>
            <Button
              size="s"
              onClick={() => {
                setSeed((x) => x + 1);
                commit(withCue(table, spreadState(table, ALL_IDS.slice(1), seed)));
              }}
            >
              Random 15
            </Button>
          </div>
        </div>
        <p className={s.foot}>
          {recs.length > 0 ? `${String(recs.length)} options · ${ms.toFixed(0)} ms` : ' '}
        </p>
      </aside>
    </div>
  );
}

function withCue(table: Parameters<typeof placeBall>[0], st: TableState): TableState {
  return placeBall(table, st, 0, tableLandmarks(table).headSpot);
}
