import type { Vec2 } from '../../engine/index.ts';

/** Table mm (y up, seen from above) → SVG user units (y down). */
export const toSvg = (p: Vec2): Vec2 => ({ x: p.x, y: -p.y });

/** Convert a pointer position to table millimetres using the SVG's current transform. */
export function clientToTable(svg: SVGSVGElement, clientX: number, clientY: number): Vec2 | null {
  const ctm = svg.getScreenCTM();
  if (ctm === null) return null;
  const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
  return { x: pt.x, y: -pt.y };
}
