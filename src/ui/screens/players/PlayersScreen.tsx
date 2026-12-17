import { useEffect, useState } from 'react';
import { PLAYER_COLORS, type PlayerProfile } from '../../../data/types.ts';
import { usePlayers } from '../../app/stores/players.ts';
import { Panel } from '../../components/Panel.tsx';
import {
  Button,
  Dot,
  Field,
  NumberInput,
  Screen,
  ScreenHeader,
  Scroll,
  Sheet,
  TextInput,
} from '../../kit/index.tsx';
import s from './PlayersScreen.module.css';

export function PlayersScreen() {
  const { players, archived, load, create } = usePlayers();
  const [editing, setEditing] = useState<PlayerProfile | null>(null);
  const [name, setName] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    void load();
  }, [load]);

  const add = (): void => {
    if (name.trim() === '') return;
    void create(name).then(() => {
      setName('');
    });
  };

  return (
    <Screen>
      <ScreenHeader title="Players" />
      <Scroll>
        <div className={s.layout}>
          <Panel title="New player">
            <form
              className={s.newRow}
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <TextInput
                placeholder="Name"
                value={name}
                maxLength={24}
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
              <Button type="submit" variant="primary" disabled={name.trim() === ''}>
                Add
              </Button>
            </form>
          </Panel>
          <Panel title={`Profiles · ${players.length}`}>
            {players.length === 0 && (
              <p className={s.empty}>
                No players yet. Add one above, or inline when starting a session.
              </p>
            )}
            <ul className={s.list}>
              {players.map((p) => (
                <PlayerRow key={p.id} p={p} onEdit={() => setEditing(p)} />
              ))}
            </ul>
            {archived.length > 0 && (
              <Button variant="ghost" size="s" onClick={() => setShowArchived((v) => !v)}>
                {showArchived ? 'Hide' : 'Show'} archived ({archived.length})
              </Button>
            )}
            {showArchived && (
              <ul className={s.list}>
                {archived.map((p) => (
                  <PlayerRow key={p.id} p={p} onEdit={() => setEditing(p)} />
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </Scroll>
      {editing !== null && <EditPlayer player={editing} onClose={() => setEditing(null)} />}
    </Screen>
  );
}

function PlayerRow({ p, onEdit }: { p: PlayerProfile; onEdit: () => void }) {
  return (
    <li className={s.row}>
      <Dot color={p.color} />
      <span className={s.name}>{p.name}</span>
      <span className={`num ${s.sigma}`}>
        σ {p.sigmaAimDeg.toFixed(2)}°{p.sigmaSource === 'auto' ? ' auto' : ''}
      </span>
      <Button size="s" onClick={onEdit}>
        Edit
      </Button>
    </li>
  );
}

function EditPlayer({ player, onClose }: { player: PlayerProfile; onClose: () => void }) {
  const { update, archive, merge, players } = usePlayers();
  const [name, setName] = useState(player.name);
  const [sigma, setSigma] = useState(player.sigmaAimDeg);
  const [color, setColor] = useState(player.color);
  const [mergeInto, setMergeInto] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const run = (p: Promise<void>): void => {
    p.then(onClose).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : String(e));
    });
  };
  const others = players.filter((q) => q.id !== player.id);
  return (
    <Sheet title="Edit player" onClose={onClose}>
      <Field label="Name">
        <TextInput value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Colour">
        <div className={s.swatches}>
          {PLAYER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`colour ${c}`}
              className={s.swatch}
              data-on={c === color ? '' : undefined}
              style={{ background: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
      </Field>
      <Field label="Aim precision σ (degrees). Lower = more accurate. Default 1.0°.">
        <NumberInput value={sigma} min={0.1} max={5} step={0.05} onChange={setSigma} />
      </Field>
      {error !== null && <p className={s.error}>{error}</p>}
      <Button
        variant="primary"
        onClick={() =>
          run(update(player.id, { name, color, sigmaAimDeg: sigma, sigmaSource: 'manual' }))
        }
      >
        Save
      </Button>
      <Button onClick={() => run(archive(player.id, player.archivedAt === null))}>
        {player.archivedAt === null ? 'Archive' : 'Unarchive'}
      </Button>
      {others.length > 0 && (
        <Field label="Merge this duplicate into… (moves all games and stats)">
          <div className={s.newRow}>
            <select
              className={s.select}
              value={mergeInto}
              onChange={(e) => setMergeInto(e.target.value)}
            >
              <option value="">Choose a player</option>
              {others.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
            <Button
              variant="danger"
              disabled={mergeInto === ''}
              onClick={() => run(merge(player.id, mergeInto))}
            >
              Merge
            </Button>
          </div>
        </Field>
      )}
    </Sheet>
  );
}
