import { describe, expect, it } from 'vitest';
import { secureIndex, slotFrames } from './randomPick.ts';

describe('random breaker', () => {
  it('rejects biased draws and maps into range', () => {
    const seq = [0xffff_ffff, 7];
    let i = 0;
    const fake = (a: Uint32Array<ArrayBuffer>): Uint32Array => {
      a[0] = seq[i++] ?? 0;
      return a;
    };
    expect(secureIndex(3, fake)).toBe(1);
    expect(() => secureIndex(0)).toThrow();
    const real = secureIndex(5);
    expect(real).toBeGreaterThanOrEqual(0);
    expect(real).toBeLessThan(5);
  });
  it('slot frames land on the winner and slow down', () => {
    const f = slotFrames(4, 2);
    expect(f.at(-1)?.index).toBe(2);
    expect(f.at(-1)?.at).toBeGreaterThan(1000);
    expect(f.at(-1)?.at).toBeLessThan(1500);
    const gaps = f.slice(1).map((x, j) => x.at - (f[j]?.at ?? 0));
    expect(gaps.at(-1)).toBeGreaterThan(gaps[0] ?? 0);
  });
});
