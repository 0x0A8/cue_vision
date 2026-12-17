import type { Vec2 } from '../types.ts';
import type { TableSpec } from './spec.ts';

/** Head string x (break line), foot spot, head spot. */
export function tableLandmarks(spec: TableSpec): {
  readonly headStringX: number;
  readonly footSpot: Vec2;
  readonly headSpot: Vec2;
} {
  return {
    headStringX: -spec.length / 4,
    footSpot: { x: spec.length / 4, y: 0 },
    headSpot: { x: -spec.length / 4, y: 0 },
  };
}
