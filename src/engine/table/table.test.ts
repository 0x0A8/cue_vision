import { describe, expect, it } from 'vitest';
import { computeCushions } from './cushions.ts';
import { computeDiamonds } from './diamonds.ts';
import { tableLandmarks } from './landmarks.ts';
import { computePockets, getPocket, POCKET_IDS } from './pockets.ts';
import { BALL_DIAMETER_MM, TABLE_PRESETS } from './presets.ts';
import { createTableSpec, validateTableSpec } from './spec.ts';

describe('table spec', () => {
  it('uses presets and defaults', () => {
    const t = createTableSpec('8ft');
    expect(t.length).toBe(2235);
    expect(t.width).toBe(1118);
    expect(t.ballRadius * 2).toBeCloseTo(BALL_DIAMETER_MM);
    expect(t.cornerMouth).toBe(114);
    expect(t.sideMouth).toBe(127);
  });

  it('accepts custom sizes and overrides', () => {
    const t = createTableSpec('custom', {
      length: 2000,
      width: 1000,
      cornerMouth: 120,
      sideMouth: 130,
    });
    expect(t).toMatchObject({
      size: 'custom',
      length: 2000,
      width: 1000,
      cornerMouth: 120,
      sideMouth: 130,
    });
    expect(createTableSpec('custom').length).toBe(TABLE_PRESETS['9ft'].length);
  });

  it('rejects impossible tables', () => {
    expect(() => createTableSpec('custom', { length: 0 })).toThrow(/positive/);
    expect(() => createTableSpec('custom', { length: 1000, width: 2000 })).toThrow(/width/);
    expect(() => createTableSpec('9ft', { cornerMouth: 50 })).toThrow(/wider than a ball/);
    expect(() => createTableSpec('9ft', { sideMouth: 50 })).toThrow(/wider than a ball/);
    expect(() =>
      createTableSpec('custom', { length: 200, width: 150, cornerMouth: 60, sideMouth: 100 }),
    ).toThrow(/side pocket/);
    expect(() => createTableSpec('custom', { length: 2000, width: 150, cornerMouth: 110 })).toThrow(
      /corner pocket/,
    );
    const ok = createTableSpec('7ft');
    expect(() => {
      validateTableSpec(ok);
    }).not.toThrow();
  });
});

describe('pockets', () => {
  const t = createTableSpec('9ft');
  const pockets = computePockets(t);

  it('has six pockets in canonical order', () => {
    expect(pockets.map((p) => p.id)).toEqual(POCKET_IDS);
    expect(pockets.filter((p) => p.kind === 'corner')).toHaveLength(4);
  });

  it('places jaws so mouth widths match the spec', () => {
    for (const p of pockets) {
      expect(p.width).toBeCloseTo(p.kind === 'corner' ? t.cornerMouth : t.sideMouth, 9);
    }
  });

  it('points normals into the table and aim points past the mouth', () => {
    for (const p of pockets) {
      expect(Math.hypot(p.inward.x, p.inward.y)).toBeCloseTo(1, 12);
      // Moving from the mouth along the inward normal approaches the table centre.
      const before = Math.hypot(p.mouth.x, p.mouth.y);
      const after = Math.hypot(p.mouth.x + p.inward.x, p.mouth.y + p.inward.y);
      expect(after).toBeLessThan(before);
      // Aim point lies outside the mouth (further from centre).
      expect(Math.hypot(p.aim.x, p.aim.y)).toBeGreaterThan(before);
    }
  });

  it('corner jaws sit on the cushion lines', () => {
    const fl = getPocket(pockets, 'footLeft');
    expect(fl.jaws[0].y).toBeCloseTo(t.width / 2);
    expect(fl.jaws[1].x).toBeCloseTo(t.length / 2);
    expect(fl.inward.x).toBeCloseTo(-Math.SQRT1_2);
    const sr = getPocket(pockets, 'sideRight');
    expect(sr.mouth).toEqual({ x: 0, y: -t.width / 2 });
    expect(sr.inward).toEqual({ x: 0, y: 1 });
  });

  it('throws on unknown pocket ids', () => {
    expect(() => getPocket(pockets, 'nope' as 'headLeft')).toThrow(/unknown pocket/);
  });
});

describe('cushions', () => {
  it('connects jaw points around the table', () => {
    const t = createTableSpec('7ft');
    const cushions = computeCushions(t);
    const pockets = computePockets(t);
    expect(cushions).toHaveLength(6);
    const jaws = pockets.flatMap((p) => p.jaws);
    for (const c of cushions) {
      for (const end of [c.a, c.b]) {
        expect(jaws.some((j) => Math.hypot(j.x - end.x, j.y - end.y) < 1e-9)).toBe(true);
      }
      // inward normal is perpendicular to the segment
      const dx = c.b.x - c.a.x;
      const dy = c.b.y - c.a.y;
      expect(dx * c.inward.x + dy * c.inward.y).toBeCloseTo(0, 12);
    }
  });
});

describe('diamonds and landmarks', () => {
  it('follows WPA sight spacing', () => {
    const t = createTableSpec('9ft');
    const d = computeDiamonds(t);
    expect(d).toHaveLength(18);
    const firstLeft = d.find((x) => x.rail === 'left' && x.index === 1);
    expect(firstLeft?.position.x).toBeCloseTo((-3 * t.length) / 8);
    expect(firstLeft?.position.y).toBeCloseTo(t.width / 2 + 93.6);
    expect(d.some((x) => x.rail === 'left' && x.index === 4)).toBe(false);
    const foot2 = d.find((x) => x.rail === 'foot' && x.index === 2);
    expect(foot2?.position).toEqual({ x: t.length / 2 + 93.6, y: 0 });
  });

  it('computes head string and spots', () => {
    const t = createTableSpec('8ft');
    const l = tableLandmarks(t);
    expect(l.headStringX).toBeCloseTo(-t.length / 4);
    expect(l.footSpot).toEqual({ x: t.length / 4, y: 0 });
    expect(l.headSpot.x).toBeCloseTo(-t.length / 4);
  });
});
