import { useEffect, useRef, useState, type ReactNode } from 'react';
import { exportAll, importBackup, parseBackup } from '../../../data/repos/backup.ts';

import { TABLE_PRESETS } from '../../../engine/index.ts';
import { WPA_RULES, type RulesConfig } from '../../../game/index.ts';
import { useSettings } from '../../app/stores/settings.ts';
import { useSystemStore } from '../../app/stores/system.ts';
import { Panel } from '../../components/Panel.tsx';
import {
  Button,
  Field,
  NumberInput,
  Screen,
  ScreenHeader,
  Scroll,
  Segmented,
} from '../../kit/index.tsx';
import s from './SettingsScreen.module.css';

export function SettingsScreen() {
  const { settings, update, table } = useSettings();
  const vision = useSystemStore((st) => st.vision);
  return (
    <Screen>
      <ScreenHeader title="Settings" />
      <Scroll>
        <div className={s.grid}>
          <Panel title="Table">
            <Row label="Size">
              <Segmented
                label="Table size"
                value={settings.tableSize}
                options={[
                  { value: '7ft', label: '7 ft' },
                  { value: '8ft', label: '8 ft' },
                  { value: '9ft', label: '9 ft' },
                  { value: 'custom', label: 'Custom' },
                ]}
                onChange={(v) => update({ tableSize: v })}
              />
            </Row>
            {settings.tableSize === 'custom' && (
              <div className={s.pair}>
                <Field label="Playing length, cushion to cushion (mm)">
                  <NumberInput
                    value={settings.customLength}
                    min={1200}
                    max={3000}
                    onChange={(v) => update({ customLength: v })}
                  />
                </Field>
                <Field label="Playing width (mm)">
                  <NumberInput
                    value={settings.customWidth}
                    min={600}
                    max={1600}
                    onChange={(v) => update({ customWidth: v })}
                  />
                </Field>
              </div>
            )}
            <p className={s.note}>
              Playing surface {table.length} × {table.width} mm
              {settings.tableSize !== 'custom' &&
                ` (standard ${settings.tableSize}: ${TABLE_PRESETS[settings.tableSize].length} × ${TABLE_PRESETS[settings.tableSize].width})`}
            </p>
            <div className={s.pair}>
              <Field label="Corner pocket mouth (mm)">
                <NumberInput
                  value={settings.cornerMouth}
                  min={90}
                  max={140}
                  onChange={(v) => update({ cornerMouth: v })}
                />
              </Field>
              <Field label="Side pocket mouth (mm)">
                <NumberInput
                  value={settings.sideMouth}
                  min={100}
                  max={150}
                  onChange={(v) => update({ sideMouth: v })}
                />
              </Field>
            </div>
          </Panel>

          <Panel title="Camera & markers">
            <Row label="Lens">
              <Segmented
                label="Lens"
                value={settings.lens}
                options={[
                  { value: 'wide', label: '1×' },
                  { value: 'ultraWide', label: '0.5×' },
                  { value: 'tele', label: '2×+' },
                ]}
                onChange={(v) => update({ lens: v, hfovDeg: null })}
              />
            </Row>
            <Row label="Markers">
              <Segmented
                label="Marker placement"
                value={settings.markerPreset}
                options={[
                  { value: 'firstDiamond', label: 'First diamond' },
                  { value: 'custom', label: 'Custom' },
                ]}
                onChange={(v) => update({ markerPreset: v })}
              />
            </Row>
            <div className={s.pair}>
              <Field label="Field of view override (°, blank = auto)">
                <NumberInput
                  value={settings.hfovDeg ?? NaN}
                  min={30}
                  max={130}
                  onChange={(v) => update({ hfovDeg: v })}
                />
              </Field>
              <Field label="Rail top height above cloth (mm)">
                <NumberInput
                  value={settings.railHeightMm}
                  min={25}
                  max={60}
                  onChange={(v) => update({ railHeightMm: v })}
                />
              </Field>
            </div>
            <div className={s.pair}>
              <Field label="Analysis resolution (px per mm)">
                <NumberInput
                  value={settings.pxPerMm}
                  min={0.3}
                  max={1}
                  step={0.05}
                  onChange={(v) => update({ pxPerMm: v })}
                />
              </Field>
              <Field label="Settle time before a rest snapshot (ms)">
                <NumberInput
                  value={settings.settleMs}
                  min={500}
                  max={3000}
                  step={100}
                  onChange={(v) => update({ settleMs: v })}
                />
              </Field>
            </div>
          </Panel>

          <Panel title="Recommendations">
            <div className={s.pair}>
              <Field label="Position weight γ (0 = only pot the ball)">
                <NumberInput
                  value={settings.gamma}
                  min={0}
                  max={2}
                  step={0.1}
                  onChange={(v) => update({ gamma: v })}
                />
              </Field>
              <Field label="Error floor σ_floor (°)">
                <NumberInput
                  value={settings.sigmaFloorDeg}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) => update({ sigmaFloorDeg: v })}
                />
              </Field>
            </div>
            <p className={s.note}>Each player's aim precision σ is set on the Players screen.</p>
          </Panel>

          <RulesPanel />

          <DataPanel />

          <Panel title="About">
            <p className={s.note}>
              Vision engine:{' '}
              {vision.state === 'ready'
                ? `OpenCV ${vision.caps.version}, ArUco ${vision.caps.arucoSelfTest}`
                : vision.state}
            </p>
            <p className={s.note}>
              Camera frames never leave this device. No accounts, analytics or uploads. Your data
              lives in this browser's storage; use Export to keep a backup.
            </p>
          </Panel>
        </div>
      </Scroll>
    </Screen>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={s.row}>
      <span className={s.rowLabel}>{label}</span>
      {children}
    </div>
  );
}

function DataPanel() {
  const [msg, setMsg] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const storage = navigator.storage as StorageManager | undefined;
    if (typeof storage?.persisted === 'function') void storage.persisted().then(setPersisted);
  }, []);
  const doExport = async (): Promise<void> => {
    const data = await exportAll();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cue-vision-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg(
      `Exported ${data.players.length} players, ${data.games.length} racks, ${data.shots.length} shots.`,
    );
  };
  const doImport = async (file: File): Promise<void> => {
    try {
      const counts = await importBackup(parseBackup(await file.text()));
      setMsg(`Imported ${counts.players} players, ${counts.games} racks, ${counts.shots} shots.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Panel title="Data">
      <div className={s.buttons}>
        <Button onClick={() => void doExport()}>Export backup</Button>
        <Button onClick={() => fileRef.current?.click()}>Import backup</Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f !== undefined) void doImport(f);
          }}
        />
        {persisted === false && (
          <Button
            onClick={() => {
              void navigator.storage.persist().then(setPersisted);
            }}
          >
            Protect storage
          </Button>
        )}
      </div>
      <p className={s.note}>
        Storage:{' '}
        {persisted === null
          ? 'unknown'
          : persisted
            ? 'protected from automatic clean-up'
            : 'not yet protected'}
      </p>
      {msg !== null && <p className={s.note}>{msg}</p>}
    </Panel>
  );
}

function RulesPanel() {
  const { settings, update } = useSettings();
  const r = settings.rules;
  const set = (patch: Partial<RulesConfig>): void => {
    update({ rules: { ...r, ...patch } });
  };
  return (
    <Panel title="8-ball rules (new sessions)">
      <Row label="After the break">
        <Segmented
          label="Break assigns groups"
          value={r.breakAssigns ? 'assign' : 'open'}
          options={[
            { value: 'open', label: 'Table open (WPA)' },
            { value: 'assign', label: 'Balls made assign' },
          ]}
          onChange={(v) => {
            set({ breakAssigns: v === 'assign' });
          }}
        />
      </Row>
      <Row label="Both groups made, open table">
        <Segmented
          label="Both groups"
          value={r.openTableBothGroups}
          options={[
            { value: 'stayOpen', label: 'Stays open (WPA)' },
            { value: 'majority', label: 'Majority' },
          ]}
          onChange={(v) => {
            set({ openTableBothGroups: v });
          }}
        />
      </Row>
      <Row label="8 on the break">
        <Segmented
          label="8 on the break"
          value={r.eightOnBreak}
          options={[
            { value: 'reRack', label: 'Re-rack (WPA)' },
            { value: 'respot', label: 'Spot the 8' },
          ]}
          onChange={(v) => {
            set({ eightOnBreak: v });
          }}
        />
      </Row>
      <Row label="8 on the break + foul">
        <Segmented
          label="8 on the break with a foul"
          value={r.eightOnBreakWithFoul}
          options={[
            { value: 'reRack', label: 'Re-rack (WPA)' },
            { value: 'respot', label: 'Spot the 8' },
          ]}
          onChange={(v) => {
            set({ eightOnBreakWithFoul: v });
          }}
        />
      </Row>
      <Row label="Scratch on the break">
        <Segmented
          label="Scratch on the break"
          value={r.scratchOnBreak}
          options={[
            { value: 'behindHeadString', label: 'Behind head string (WPA)' },
            { value: 'anywhere', label: 'Anywhere' },
          ]}
          onChange={(v) => {
            set({ scratchOnBreak: v });
          }}
        />
      </Row>
      <p className={s.note}>
        No called shots: any legal ball pocketed counts. The 8 is legal once your group is cleared;
        pocketing it early, or with a scratch or foul, loses. Fouls the camera cannot see (wrong
        ball first, no rail) are flagged with “Correct last shot”.
      </p>
      <Button
        size="s"
        variant="ghost"
        onClick={() => {
          update({ rules: WPA_RULES });
        }}
      >
        Reset to WPA
      </Button>
    </Panel>
  );
}
