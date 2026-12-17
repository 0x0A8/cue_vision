/** Synthetic-test metrics: merged into tools/synth/output/metrics.json under a top-level key. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OUTPUT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'output');
const FILE = join(OUTPUT_DIR, 'metrics.json');

export function mergeMetrics(key: string, value: unknown): void {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  let all: Record<string, unknown> = {};
  if (existsSync(FILE)) {
    try {
      all = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, unknown>;
    } catch {
      all = {};
    }
  }
  all[key] = value;
  writeFileSync(FILE, `${JSON.stringify(all, null, 2)}\n`);
}

/** Fixed-width text table for console output. */
export function formatTable(rows: readonly (readonly (string | number)[])[]): string {
  const cells = rows.map((r) => r.map((c) => (typeof c === 'number' ? c.toFixed(c >= 100 ? 0 : 2) : c)));
  const widths: number[] = [];
  for (const r of cells) r.forEach((c, i) => (widths[i] = Math.max(widths[i] ?? 0, c.length)));
  return cells.map((r) => r.map((c, i) => c.padStart(widths[i] ?? 0)).join('  ')).join('\n');
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))] as number;
}
