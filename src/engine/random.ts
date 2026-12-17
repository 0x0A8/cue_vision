/**
 * Seeded randomness for the engine. Engine code never calls Math.random: every stochastic
 * routine takes an `Rng`, so tests and Sim Mode replays are reproducible.
 */

/** A source of uniform numbers in [0, 1). */
export type Rng = () => number;

/** mulberry32: a small, fast 32-bit generator with a full 2^32 period. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normal deviate N(mean, sd²) by the Box-Muller transform (one sample per call). */
export function gaussian(rng: Rng, mean = 0, sd = 1): number {
  // 1 - u lies in (0, 1], so the logarithm is always finite.
  const u1 = 1 - rng();
  const u2 = rng();
  return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
