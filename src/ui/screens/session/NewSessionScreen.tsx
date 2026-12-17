import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { rackedState, type GameFormat, type PlayerId } from '../../../engine/index.ts';
import {
  allowedFormats,
  defineSessionSetup,
  validateSessionSetup,
  MAX_PLAYERS,
  type BreakRule,
  type RotationRule,
  type SessionSetup,
} from '../../../game/index.ts';
import { latestCalibration } from '../../../data/repos/calibrations.ts';
import { isStoredCalibration } from '../../app/calibration.ts';
import { usePlayers } from '../../app/stores/players.ts';
import { useSession, type SessionSource } from '../../app/stores/session.ts';
import { useSettings } from '../../app/stores/settings.ts';
import { Panel } from '../../components/Panel.tsx';
import {
  Button,
  Dot,
  Screen,
  ScreenHeader,
  Scroll,
  Segmented,
  TextInput,
} from '../../kit/index.tsx';
import { secureIndex, slotFrames } from './randomPick.ts';
import s from './NewSessionScreen.module.css';

const FORMAT_LABEL: Record<GameFormat, string> = {
  solo: 'Solo practice',
  singles: 'Singles 8-ball',
  doubles: 'Doubles (2 v 2)',
  rotation: 'Rotation',
};

export function NewSessionScreen() {
  const navigate = useNavigate();
  const { players, create } = usePlayers();
  const settings = useSettings((st) => st.settings);
  const table = useSettings((st) => st.table);
  const start = useSession((st) => st.start);
  const [picked, setPicked] = useState<PlayerId[]>([]);
  const [newName, setNewName] = useState('');
  const [formatPick, setFormatPick] = useState<GameFormat | null>(null);
  const [rotationRule, setRotationRule] = useState<RotationRule>('winnerStays');
  const [breakRule, setBreakRule] = useState<BreakRule>('alternate');
  const [breaker, setBreaker] = useState<PlayerId | null>(null);
  const [spinning, setSpinning] = useState<PlayerId | null>(null);
  // Camera when a calibration exists (the user can still pick drag and drop).
  const [calibrated, setCalibrated] = useState<boolean | null>(null);
  const [sourcePick, setSourcePick] = useState<SessionSource | null>(null);
  const source: SessionSource = sourcePick ?? (calibrated === true ? 'camera' : 'sim');
  useEffect(() => {
    void latestCalibration().then((rec) => {
      setCalibrated(rec !== undefined && isStoredCalibration(rec.data));
    });
  }, []);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      timers.current.forEach((t) => {
        window.clearTimeout(t);
      });
    },
    [],
  );

  const formats = allowedFormats(picked.length);
  const format: GameFormat | null =
    formatPick !== null && formats.includes(formatPick) ? formatPick : (formats[0] ?? null);
  const breakerId = breaker !== null && picked.includes(breaker) ? breaker : (picked[0] ?? null);
  const nameOf = (id: PlayerId): string => players.find((p) => p.id === id)?.name ?? '?';
  const colorOf = (id: PlayerId): string => players.find((p) => p.id === id)?.color ?? '#888';

  const setupFor = (id: string, createdAt: number): SessionSetup | null => {
    if (format === null || breakerId === null) return null;
    return defineSessionSetup({
      id,
      players: picked.map((id) => ({
        id,
        sigmaAimDeg: players.find((p) => p.id === id)?.sigmaAimDeg ?? 1,
      })),
      firstBreakerId: breakerId,
      createdAt,
      format,
      teams:
        format === 'doubles'
          ? { A: [picked[0] ?? '', picked[2] ?? ''], B: [picked[1] ?? '', picked[3] ?? ''] }
          : null,
      rotationRule,
      breakRule,
      rules: settings.rules,
    });
  };
  const setup = setupFor('preview', 0);
  const errors = setup === null ? ['Pick at least one player.'] : validateSessionSetup(setup);

  const toggle = (id: PlayerId): void => {
    setPicked((cur) =>
      cur.includes(id)
        ? cur.filter((x) => x !== id)
        : cur.length < MAX_PLAYERS
          ? [...cur, id]
          : cur,
    );
  };

  const addPlayer = (): void => {
    const name = newName.trim();
    if (name === '') return;
    void create(name).then((p) => {
      setNewName('');
      setPicked((cur) => (cur.length < MAX_PLAYERS ? [...cur, p.id] : cur));
    });
  };

  const randomBreaker = (): void => {
    if (picked.length === 0) return;
    const winner = secureIndex(picked.length);
    for (const { index, at } of slotFrames(picked.length, winner)) {
      timers.current.push(
        window.setTimeout(() => {
          setSpinning(picked[index] ?? null);
        }, at),
      );
    }
    const last = slotFrames(picked.length, winner).at(-1)?.at ?? 1200;
    timers.current.push(
      window.setTimeout(() => {
        setSpinning(null);
        setBreaker(picked[winner] ?? null);
      }, last + 250),
    );
  };

  const go = (): void => {
    if (setup === null || errors.length > 0) return;
    if (source === 'camera' && calibrated !== true) return;
    const real = setupFor(crypto.randomUUID(), Date.now());
    if (real === null) return;
    start(real, source, rackedState(table));
    void navigate('/play');
  };

  return (
    <Screen>
      <ScreenHeader
        title="New session"
        right={
          <Button
            variant="primary"
            disabled={
              errors.length > 0 ||
              spinning !== null ||
              (source === 'camera' && calibrated !== true)
            }
            onClick={go}
          >
            Start
          </Button>
        }
      />
      <Scroll>
        <div className={s.grid}>
          <Panel title={`Players · ${String(picked.length)}`}>
            <p className={s.hint}>Tap in playing order. Doubles: 1 & 3 vs 2 & 4.</p>
            <div className={s.chips}>
              {players.map((p) => {
                const at = picked.indexOf(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={s.chip}
                    data-on={at >= 0 ? '' : undefined}
                    onClick={() => {
                      toggle(p.id);
                    }}
                  >
                    <Dot color={p.color} />
                    {p.name}
                    {at >= 0 && <span className={`num ${s.order}`}>{at + 1}</span>}
                  </button>
                );
              })}
            </div>
            <form
              className={s.addRow}
              onSubmit={(e) => {
                e.preventDefault();
                addPlayer();
              }}
            >
              <TextInput
                placeholder="New player"
                value={newName}
                maxLength={24}
                onChange={(e) => {
                  setNewName(e.target.value);
                }}
              />
              <Button type="submit" disabled={newName.trim() === ''}>
                Add
              </Button>
            </form>
          </Panel>

          <Panel title="Input">
            <Segmented
              label="Input"
              value={source}
              options={[
                { value: 'camera', label: 'Camera' },
                { value: 'sim', label: 'Drag and drop' },
              ]}
              onChange={setSourcePick}
            />
            <p className={s.hint}>
              {source === 'camera'
                ? calibrated === true
                  ? 'The camera tracks the balls and records each shot when the table settles.'
                  : 'Camera input needs a calibration first.'
                : 'Record each shot by dragging balls on the table.'}
              {source === 'camera' && calibrated !== true && (
                <>
                  {' '}
                  <Link to="/calibrate">Calibrate</Link>
                </>
              )}
            </p>
          </Panel>

          <Panel title="Format">
            {formats.length > 1 && format !== null ? (
              <Segmented
                label="Format"
                value={format}
                options={formats.map((f) => ({ value: f, label: FORMAT_LABEL[f] }))}
                onChange={setFormatPick}
              />
            ) : (
              <p className={s.value}>{format === null ? '–' : FORMAT_LABEL[format]}</p>
            )}
            {format === 'doubles' && picked.length === 4 && (
              <p className={s.hint}>
                Team A: {nameOf(picked[0] ?? '')} & {nameOf(picked[2] ?? '')} · Team B:{' '}
                {nameOf(picked[1] ?? '')} & {nameOf(picked[3] ?? '')}
              </p>
            )}
            {format === 'rotation' && (
              <Segmented
                label="Rotation"
                value={rotationRule}
                options={[
                  { value: 'winnerStays', label: 'Winner stays' },
                  { value: 'roundRobin', label: 'Round robin' },
                ]}
                onChange={setRotationRule}
              />
            )}
            {format !== 'solo' && format !== null && (
              <>
                <span className={s.label}>Later racks are broken by</span>
                <Segmented
                  label="Break rule"
                  value={breakRule}
                  options={[
                    { value: 'alternate', label: 'Alternate' },
                    { value: 'winner', label: 'Winner' },
                    { value: 'loser', label: 'Loser' },
                  ]}
                  onChange={setBreakRule}
                />
              </>
            )}
          </Panel>

          <Panel title="First break">
            <div className={s.chips}>
              {picked.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={s.chip}
                  data-on={(spinning ?? breakerId) === id ? '' : undefined}
                  data-spin={spinning === id ? '' : undefined}
                  style={{ ['--pc' as string]: colorOf(id) }}
                  onClick={() => {
                    setBreaker(id);
                  }}
                >
                  <Dot color={colorOf(id)} />
                  {nameOf(id)}
                </button>
              ))}
            </div>
            <Button onClick={randomBreaker} disabled={picked.length < 2 || spinning !== null}>
              🎲 Random
            </Button>
          </Panel>

          {errors.length > 0 && picked.length > 0 && (
            <ul className={s.errors}>
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      </Scroll>
    </Screen>
  );
}
