import { useEffect, useMemo, useState } from 'react';
import {
  bestShotProbability,
  computeDashboard,
  computeHeadToHead,
  type GameFormat,
  type HeadToHeadScope,
  type ScopeFilter,
  type StatsContext,
  type StatsFilter,
} from '../../../engine/index.ts';
import { loadHistory, type History } from '../../../data/repos/history.ts';
import { usePlayers } from '../../app/stores/players.ts';
import { useSettings } from '../../app/stores/settings.ts';
import { Panel } from '../../components/Panel.tsx';
import { StatCard } from '../../components/StatCard.tsx';
import { Dot, Screen, ScreenHeader, Scroll, Segmented } from '../../kit/index.tsx';
import { ShapeHeatmap } from './ShapeHeatmap.tsx';
import { statCards } from './statCards.ts';
import s from './StatsScreen.module.css';

type Range = 'all' | '30d' | '7d' | 'last';
type FormatPick = 'all' | GameFormat;
const DAY = 86_400_000;

export function StatsScreen() {
  const players = usePlayers((st) => st.players);
  const table = useSettings((st) => st.table);
  const active = useMemo(
    () => players.filter((p) => p.archivedAt === null && p.mergedInto === null),
    [players],
  );
  const [history, setHistory] = useState<History | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [range, setRange] = useState<Range>('all');
  const [format, setFormat] = useState<FormatPick>('all');
  const [opponent, setOpponent] = useState<string>('');
  const [scope, setScope] = useState<HeadToHeadScope>('mutual');

  useEffect(() => {
    void loadHistory().then(setHistory);
  }, []);

  const pid: string | null = useMemo(() => playerId ?? active[0]?.id ?? null, [playerId, active]);
  const ctx: StatsContext = useMemo(
    () => ({
      table,
      bestP: (state, legal, sigma) => bestShotProbability(table, state, legal, sigma).p,
    }),
    [table],
  );

  const scopeFilter: ScopeFilter | null = useMemo(() => {
    if (pid === null || history === null) return null;
    const lastSession = history.sessions.filter((x) => x.playerIds.includes(pid)).at(-1)?.id;
    return {
      ...(range === '30d' ? { from: history.loadedAt - 30 * DAY } : {}),
      ...(range === '7d' ? { from: history.loadedAt - 7 * DAY } : {}),
      ...(range === 'last' && lastSession !== undefined ? { sessionIds: [lastSession] } : {}),
      ...(format !== 'all' ? { formats: [format] } : {}),
    };
  }, [pid, history, range, format]);

  const dash = useMemo(() => {
    if (scopeFilter === null || history === null || pid === null) return null;
    const filter: StatsFilter = { ...scopeFilter, playerId: pid };
    return computeDashboard(history.shots, history.games, filter, ctx);
  }, [scopeFilter, history, pid, ctx]);

  const h2h = useMemo(() => {
    if (pid === null || history === null || scopeFilter === null) return null;
    if (opponent === '' || opponent === pid) return null;
    return computeHeadToHead(history.shots, history.games, pid, opponent, scope, ctx, scopeFilter);
  }, [pid, opponent, scope, history, scopeFilter, ctx]);

  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? '?';
  const colorOf = (id: string): string => players.find((p) => p.id === id)?.color ?? '#888';

  return (
    <Screen>
      <ScreenHeader title="Stats" />
      <Scroll>
        {active.length === 0 ? (
          <p className={s.empty}>Add a player and play a session to see stats.</p>
        ) : (
          <div className={s.layout}>
            <div className={s.filters}>
              <Segmented
                label="Player"
                value={pid ?? ''}
                options={active.map((p) => ({
                  value: p.id,
                  label: (
                    <span className={s.who}>
                      <Dot color={p.color} />
                      {p.name}
                    </span>
                  ),
                }))}
                onChange={setPlayerId}
              />
              <Segmented
                label="Range"
                value={range}
                options={[
                  { value: 'all', label: 'All time' },
                  { value: '30d', label: '30 days' },
                  { value: '7d', label: '7 days' },
                  { value: 'last', label: 'Last session' },
                ]}
                onChange={setRange}
              />
              <Segmented
                label="Format"
                value={format}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'singles', label: 'Singles' },
                  { value: 'doubles', label: 'Doubles' },
                  { value: 'rotation', label: 'Rotation' },
                  { value: 'solo', label: 'Solo' },
                ]}
                onChange={setFormat}
              />
            </div>
            {dash === null ? (
              <p className={s.empty}>Loading…</p>
            ) : (
              <>
                <div className={s.cards}>
                  {statCards(dash).map((c) => (
                    <StatCard
                      key={c.key}
                      title={c.title}
                      value={c.value}
                      {...(c.unit !== undefined ? { unit: c.unit } : {})}
                      explanation={c.explanation}
                      n={c.n}
                      qualified={c.qualified}
                      trend={c.trend}
                      secondary={c.secondary}
                      source={c.source}
                      {...(c.unavailable !== undefined ? { unavailable: c.unavailable } : {})}
                      info={c.info.map((t) => (
                        <p key={t}>{t}</p>
                      ))}
                    />
                  ))}
                </div>
                <div className={s.split}>
                  <Panel title="Where your cue ball stops">
                    <div className={s.heat}>
                      <ShapeHeatmap table={table} bins={dash.shape.heatmap} />
                    </div>
                    <p className={s.note}>
                      Colour: next-shot make chance (magenta low, cyan high). Opacity: how often.
                    </p>
                  </Panel>
                  <Panel title="Head to head">
                    <Segmented
                      label="Opponent"
                      value={opponent}
                      options={[
                        { value: '', label: 'None' },
                        ...active
                          .filter((p) => p.id !== pid)
                          .map((p) => ({ value: p.id, label: p.name })),
                      ]}
                      onChange={setOpponent}
                    />
                    {h2h !== null && pid !== null && (
                      <div className={s.h2h}>
                        <Segmented
                          label="Scope"
                          value={scope}
                          options={[
                            { value: 'mutual', label: 'Games vs each other' },
                            { value: 'all', label: 'All games' },
                          ]}
                          onChange={setScope}
                        />
                        <div className={s.record}>
                          <span style={{ color: colorOf(pid) }} className="num">
                            {h2h.record.aWins}
                          </span>
                          <span className={s.dash}>–</span>
                          <span style={{ color: colorOf(opponent) }} className="num">
                            {h2h.record.bWins}
                          </span>
                        </div>
                        {h2h.streak !== null && (
                          <p className={s.note}>
                            {nameOf(h2h.streak.playerId)} has won the last {h2h.streak.length}.
                          </p>
                        )}
                        <table className={s.cmp}>
                          <thead>
                            <tr>
                              <th />
                              <th>{nameOf(pid)}</th>
                              <th>{nameOf(opponent)}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {statCards(h2h.a).map((c, i) => {
                              const o = statCards(h2h.b)[i];
                              return (
                                <tr key={c.key}>
                                  <td>{c.title}</td>
                                  <td className="num" data-dim={c.qualified ? undefined : ''}>
                                    {c.value}
                                    {c.value !== '–' ? c.unit : ''}
                                  </td>
                                  <td
                                    className="num"
                                    data-dim={o?.qualified === true ? undefined : ''}
                                  >
                                    {o?.value}
                                    {o !== undefined && o.value !== '–' ? o.unit : ''}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Panel>
                </div>
              </>
            )}
          </div>
        )}
      </Scroll>
    </Screen>
  );
}
