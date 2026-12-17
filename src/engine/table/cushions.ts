import type { Vec2 } from '../types.ts';
import type { TableSpec } from './spec.ts';

export type CushionId = 'head' | 'foot' | 'leftHead' | 'leftFoot' | 'rightHead' | 'rightFoot';

/** A straight cushion nose segment between two jaw points. */
export interface Cushion {
  readonly id: CushionId;
  readonly a: Vec2;
  readonly b: Vec2;
  /** Unit normal pointing into the table. */
  readonly inward: Vec2;
}

export function computeCushions(spec: TableSpec): readonly Cushion[] {
  const hx = spec.length / 2;
  const hy = spec.width / 2;
  const a = spec.cornerMouth / Math.SQRT2;
  const s = spec.sideMouth / 2;
  return [
    { id: 'head', a: { x: -hx, y: -hy + a }, b: { x: -hx, y: hy - a }, inward: { x: 1, y: 0 } },
    { id: 'foot', a: { x: hx, y: -hy + a }, b: { x: hx, y: hy - a }, inward: { x: -1, y: 0 } },
    { id: 'leftHead', a: { x: -hx + a, y: hy }, b: { x: -s, y: hy }, inward: { x: 0, y: -1 } },
    { id: 'leftFoot', a: { x: s, y: hy }, b: { x: hx - a, y: hy }, inward: { x: 0, y: -1 } },
    { id: 'rightHead', a: { x: -hx + a, y: -hy }, b: { x: -s, y: -hy }, inward: { x: 0, y: 1 } },
    { id: 'rightFoot', a: { x: s, y: -hy }, b: { x: hx - a, y: -hy }, inward: { x: 0, y: 1 } },
  ];
}
