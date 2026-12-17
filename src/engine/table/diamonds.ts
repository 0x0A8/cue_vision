import type { Vec2 } from '../types.ts';
import { DIAMOND_SETBACK_MM } from './presets.ts';
import type { TableSpec } from './spec.ts';

export interface Diamond {
  readonly rail: 'left' | 'right' | 'head' | 'foot';
  /** 1-based index from the head end (long rails) or from the right rail (end rails). */
  readonly index: number;
  readonly position: Vec2;
}

/**
 * Sight positions per the WPA equipment spec: long rails divided into eighths between
 * corner-pocket centre points (skipping the side pocket), end rails into quarters, each
 * sight set back DIAMOND_SETBACK_MM behind the cushion nose.
 */
export function computeDiamonds(spec: TableSpec): readonly Diamond[] {
  const hx = spec.length / 2;
  const hy = spec.width / 2;
  const out: Diamond[] = [];
  for (let k = 1; k <= 7; k++) {
    if (k === 4) continue;
    const x = -hx + (k * spec.length) / 8;
    out.push({ rail: 'left', index: k, position: { x, y: hy + DIAMOND_SETBACK_MM } });
    out.push({ rail: 'right', index: k, position: { x, y: -hy - DIAMOND_SETBACK_MM } });
  }
  for (let k = 1; k <= 3; k++) {
    const y = -hy + (k * spec.width) / 4;
    out.push({ rail: 'head', index: k, position: { x: -hx - DIAMOND_SETBACK_MM, y } });
    out.push({ rail: 'foot', index: k, position: { x: hx + DIAMOND_SETBACK_MM, y } });
  }
  return out;
}
