import type { Vec2 } from '../../engine/index.ts';

/** Table mm (y up, seen from above) → SVG user units (y down). */
export const toSvg = (p: Vec2): Vec2 => ({ x: p.x, y: -p.y });
