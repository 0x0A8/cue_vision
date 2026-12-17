import { create } from 'zustand';
import { createTableSpec, type TableSpec } from '../../../engine/index.ts';
import { loadSettings, saveSettings } from '../../../data/repos/settings.ts';
import { DEFAULT_SETTINGS, type AppSettings } from '../../../data/types.ts';

interface SettingsState {
  readonly settings: AppSettings;
  readonly table: TableSpec;
  readonly loaded: boolean;
  load(): Promise<void>;
  update(patch: Partial<AppSettings>): void;
}

export function tableFromSettings(s: AppSettings): TableSpec {
  try {
    return createTableSpec(s.tableSize, {
      ...(s.tableSize === 'custom' ? { length: s.customLength, width: s.customWidth } : {}),
      cornerMouth: s.cornerMouth,
      sideMouth: s.sideMouth,
    });
  } catch {
    return createTableSpec('9ft');
  }
}

export const useSettings = create<SettingsState>()((set, get) => ({
  settings: DEFAULT_SETTINGS,
  table: tableFromSettings(DEFAULT_SETTINGS),
  loaded: false,
  load: async () => {
    const settings = await loadSettings();
    set({ settings, table: tableFromSettings(settings), loaded: true });
  },
  update: (patch) => {
    const settings = { ...get().settings, ...patch };
    set({ settings, table: tableFromSettings(settings) });
    void saveSettings(settings);
  },
}));
