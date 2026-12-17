/** Uniform index in [0, n) from crypto.getRandomValues (rejection sampling, no modulo bias). */
export function secureIndex(
  n: number,
  values: (a: Uint32Array<ArrayBuffer>) => Uint32Array = (a) => crypto.getRandomValues(a),
): number {
  if (n <= 0) throw new Error('n must be positive');
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    const v = values(buf)[0] ?? 0;
    if (v < limit) return v % n;
  }
}

/**
 * Slot-machine frames for the random breaker: the highlighted index at each frame, slowing down
 * and landing on `winner` after about 1.2 s.
 */
export function slotFrames(
  n: number,
  winner: number,
  frames = 18,
): { index: number; at: number }[] {
  const out: { index: number; at: number }[] = [];
  let t = 0;
  for (let i = 0; i < frames; i++) {
    const k = i / (frames - 1);
    t += 30 + 110 * k * k;
    out.push({ index: (winner - (frames - 1 - i) + n * frames) % n, at: Math.round(t) });
  }
  return out;
}
