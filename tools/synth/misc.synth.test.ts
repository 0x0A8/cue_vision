import { describe, expect, it } from 'vitest';
import { renderScene } from './render.ts';
import { randomScene } from './scene.ts';
import { DICT_4X4_50_BITS, arucoCellWhite } from './aruco.ts';
import { numberInk } from './font.ts';
import { loadCv } from './testkit.ts';

describe('synthetic renderer', () => {
  it('uses the exact DICT_4X4_50 bits OpenCV generates', async () => {
    const cv = await loadCv();
    const dict = cv.getPredefinedDictionary(cv.DICT_4X4_50);
    try {
      for (let id = 0; id < DICT_4X4_50_BITS.length; id++) {
        const m = new cv.Mat();
        try {
          cv.generateImageMarker(dict, id, 6, m, 1);
          for (let r = 0; r < 6; r++) {
            for (let c = 0; c < 6; c++) {
              expect(m.data[r * 6 + c] === 255, `id ${id} cell ${r},${c}`).toBe(arucoCellWhite(id, r, c));
            }
          }
        } finally {
          m.delete();
        }
      }
    } finally {
      dict.delete();
    }
    expect(() => arucoCellWhite(99, 1, 1)).toThrow(/not in DICT/);
  });

  it('draws digits', () => {
    expect(numberInk(1, 0, 0)).toBe(true);
    expect(numberInk(1, -0.6, 0)).toBe(false);
    expect(numberInk(12, 5, 0)).toBe(false);
  });

  it('is deterministic and reports complete truth', () => {
    const scene = randomScene(7, 'overhead', { width: 320, height: 180, ballCount: 16, occluderChance: 1 });
    const a = renderScene(scene);
    const b = renderScene(randomScene(7, 'overhead', { width: 320, height: 180, ballCount: 16, occluderChance: 1 }));
    expect(Buffer.from(a.rgba).equals(Buffer.from(b.rgba))).toBe(true);
    expect(a.truth.balls).toHaveLength(16);
    expect(new Set(a.truth.balls.map((x) => x.id)).size).toBe(16);
    expect(a.truth.markers).toHaveLength(4);
    expect(a.truth.occluders).toEqual(['cue', 'hand']);
    for (const ball of a.truth.balls) {
      expect(Math.abs(ball.x)).toBeLessThan(scene.table.length / 2);
      expect(ball.visibleFraction).toBeGreaterThanOrEqual(0);
      expect(ball.visibleFraction).toBeLessThanOrEqual(1);
    }
    // The cue ball (first ball) has the cue tip next to it; something is likely occluded.
    expect(a.truth.balls.some((x) => x.occludedBy !== null) || a.truth.balls.every((x) => x.visible)).toBe(true);
  });

  it('renders 1280×720 within budget', () => {
    const f = renderScene(randomScene(11, 'angled', { ballCount: 16, occluderChance: 1 }));
    console.log(`[synth] 1280x720 angled, 16 balls + cue + hand: ${f.renderMs.toFixed(0)} ms`);
    expect(f.renderMs).toBeLessThan(4000);
  });
});
