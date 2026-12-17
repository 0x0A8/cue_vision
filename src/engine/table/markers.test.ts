import { describe, expect, it } from 'vitest';
import { computeDiamonds } from './diamonds.ts';
import {
  DEFAULT_RAIL_TOP_HEIGHT_MM,
  MARKER_CARD_LENGTH_MM,
  MARKER_CARD_WIDTH_MM,
  MARKER_CENTRE_FROM_TIP_MM,
  MARKER_IDS,
  MARKER_SIZE_MM,
  defaultMarkerLayout,
  markerCardOutline,
  markerCentre,
  markerCentre3D,
  markerCorners3D,
  markerUp0,
  rotateQuarter,
  validateMarkerLayout,
  type MarkerLayout,
} from './markers.ts';
import { createTableSpec } from './spec.ts';

const spec = createTableSpec('9ft');
const layout = defaultMarkerLayout();

describe('marker layout', () => {
  it('matches the printed card geometry', () => {
    expect(MARKER_SIZE_MM).toBe(55);
    expect(MARKER_CARD_WIDTH_MM).toBe(70);
    expect(MARKER_CARD_LENGTH_MM).toBe(94);
    expect(MARKER_CENTRE_FROM_TIP_MM).toBe(59);
    expect(layout).toEqual({ kind: 'firstDiamond', railTopHeight: DEFAULT_RAIL_TOP_HEIGHT_MM });
    expect(defaultMarkerLayout(41).railTopHeight).toBe(41);
  });

  it('puts each centre 59 mm from the first diamond towards the corner', () => {
    const d = computeDiamonds(spec);
    const first = (rail: 'left' | 'right', idx: number) =>
      d.find((x) => x.rail === rail && x.index === idx)?.position;
    const expected = [first('left', 1), first('left', 7), first('right', 7), first('right', 1)];
    for (const id of MARKER_IDS) {
      const c = markerCentre(spec, layout, id);
      const dia = expected[id];
      expect(dia).toBeDefined();
      if (!dia) continue;
      expect(c.y).toBeCloseTo(dia.y, 9);
      expect(Math.abs(c.x) - Math.abs(dia.x)).toBeCloseTo(59, 9);
      expect(Math.sign(c.x)).toBe(Math.sign(dia.x));
    }
    expect(markerCentre(spec, layout, 0)).toEqual({ x: -(3 * 2540) / 8 - 59, y: 635 + 93.6 });
    expect(markerCentre3D(spec, layout, 2)).toEqual({
      x: (3 * 2540) / 8 + 59,
      y: -(635 + 93.6),
      z: 38,
    });
  });

  it('supports custom centres', () => {
    const custom: MarkerLayout = {
      kind: 'custom',
      railTopHeight: 30,
      centres: [
        { x: -1000, y: 700 },
        { x: 1000, y: 700 },
        { x: 1000, y: -700 },
        { x: 0, y: -700 },
      ],
    };
    expect(markerCentre3D(spec, custom, 1)).toEqual({ x: 1000, y: 700, z: 30 });
    expect(markerUp0(spec, custom, 1)).toEqual({ x: -1, y: 0 });
    expect(markerUp0(spec, custom, 0)).toEqual({ x: 1, y: 0 });
    expect(markerUp0(spec, custom, 3)).toEqual({ x: 1, y: 0 });
  });

  it('rotates by quarter turns', () => {
    const v = { x: 1, y: 2 };
    expect(rotateQuarter(v, 0)).toEqual({ x: 1, y: 2 });
    expect(rotateQuarter(v, 1)).toEqual({ x: -2, y: 1 });
    expect(rotateQuarter(v, 2)).toEqual({ x: -1, y: -2 });
    expect(rotateQuarter(v, 3)).toEqual({ x: 2, y: -1 });
    expect(rotateQuarter(v, -1)).toEqual({ x: 2, y: -1 });
    expect(rotateQuarter(v, 5)).toEqual({ x: -2, y: 1 });
  });

  it('orders corners clockwise seen from above, top edge on the up side', () => {
    for (const id of MARKER_IDS) {
      for (const k of [0, 1, 2, 3]) {
        const cs = markerCorners3D(spec, layout, id, k);
        const c = markerCentre(spec, layout, id);
        const u = rotateQuarter(markerUp0(spec, layout, id), k);
        // Signed area (counter-clockwise positive) is negative: clockwise seen from above.
        let area = 0;
        for (let i = 0; i < 4; i++) {
          const a = cs[i];
          const b = cs[(i + 1) % 4];
          if (!a || !b) throw new Error('corner');
          area += a.x * b.y - b.x * a.y;
          expect(a.z).toBe(38);
        }
        expect(area / 2).toBeCloseTo(-(55 * 55), 6);
        // TL and TR lie on the up side.
        const top = { x: (cs[0].x + cs[1].x) / 2 - c.x, y: (cs[0].y + cs[1].y) / 2 - c.y };
        expect(top.x * u.x + top.y * u.y).toBeCloseTo(27.5, 9);
        // Rotating by one quarter turn cycles the corners.
        const next = markerCorners3D(spec, layout, id, k + 1);
        expect(next[1].x).toBeCloseTo(cs[0].x, 9);
        expect(next[1].y).toBeCloseTo(cs[0].y, 9);
      }
    }
    expect(markerCorners3D(spec, layout, 0)).toEqual(markerCorners3D(spec, layout, 0, 0));
  });

  it('builds the card outline with the tip on the diamond', () => {
    const out = markerCardOutline(spec, layout, 0);
    expect(out).toHaveLength(5);
    const tip = out[0];
    expect(tip?.x).toBeCloseTo((-3 * 2540) / 8, 9);
    expect(tip?.y).toBeCloseTo(635 + 93.6, 9);
    const rotated = markerCardOutline(spec, layout, 2, 1);
    const c = markerCentre(spec, layout, 2);
    expect(Math.hypot((rotated[0]?.x ?? 0) - c.x, (rotated[0]?.y ?? 0) - c.y)).toBeCloseTo(59, 9);
  });

  it('validates layouts', () => {
    expect(() => {
      validateMarkerLayout(layout);
    }).not.toThrow();
    expect(() => {
      validateMarkerLayout({ kind: 'firstDiamond', railTopHeight: -1 });
    }).toThrow(/rail-top/);
    expect(() => {
      validateMarkerLayout({ kind: 'firstDiamond', railTopHeight: Number.NaN });
    }).toThrow(/rail-top/);
    const base = { kind: 'custom', railTopHeight: 38 } as const;
    expect(() => {
      validateMarkerLayout({
        ...base,
        centres: [
          { x: 0, y: 0 },
          { x: 500, y: 0 },
          { x: 1000, y: 0 },
          { x: 1500, y: Number.POSITIVE_INFINITY },
        ],
      });
    }).toThrow(/finite/);
    expect(() => {
      validateMarkerLayout({
        ...base,
        centres: [
          { x: 0, y: 0 },
          { x: 500, y: 0 },
          { x: 1000, y: 0 },
          { x: 1010, y: 0 },
        ],
      });
    }).toThrow(/markers 2 and 3 overlap/);
    expect(() => {
      validateMarkerLayout({
        ...base,
        centres: [
          { x: 0, y: 0 },
          { x: 500, y: 0 },
          { x: 1000, y: 0 },
          { x: 1500, y: 0 },
        ],
      });
    }).not.toThrow();
  });
});
