import { getDb } from '../db.ts';
import { DEFAULT_SETTINGS, type AppSettings } from '../types.ts';

const KEY = 'app';

export async function loadSettings(): Promise<AppSettings> {
  const row = await getDb().settings.get(KEY);
  return { ...DEFAULT_SETTINGS, ...(row?.value ?? {}) };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await getDb().settings.put({ key: KEY, value: settings });
}
