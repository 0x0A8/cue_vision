import { useEffect, useRef, useState } from 'react';
import type { BallId } from '../../engine/index.ts';
import type { TableBall } from './TableSvg.tsx';

const DURATION_MS = 380;

/** Ease-out cubic: physical-feeling deceleration, like a ball rolling to rest. */
const ease = (t: number): number => 1 - (1 - t) ** 3;

/**
 * Glide balls from their previous positions to new ones whenever `balls` changes (e.g. a new
 * rest state). New balls appear in place;
 * removed balls vanish (the pocketed tray shows them). Respects prefers-reduced-motion.
 */
export function useAnimatedBalls(
  balls: readonly TableBall[],
  animate = true,
): readonly TableBall[] {
  const [shown, setShown] = useState<readonly TableBall[]>(balls);
  const fromRef = useRef<readonly TableBall[]>(balls);
  const frame = useRef<number | null>(null);

  const [reduce] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    if (reduce || !animate) {
      fromRef.current = balls;
      return;
    }
    const from = new Map<BallId, TableBall>(fromRef.current.map((b) => [b.id, b]));
    const t0 = performance.now();
    const tick = (now: number): void => {
      const k = ease(Math.min(1, (now - t0) / DURATION_MS));
      const next = balls.map((b) => {
        const f = from.get(b.id);
        if (f === undefined) return b;
        return { ...b, x: f.x + (b.x - f.x) * k, y: f.y + (b.y - f.y) * k };
      });
      fromRef.current = next;
      setShown(next);
      if (k < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [balls, reduce, animate]);

  return reduce || !animate ? balls : shown;
}
