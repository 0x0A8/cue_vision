import { useEffect, useState } from 'react';
import {
  recommend,
  type Recommendation,
  type TableSpec,
  type TableState,
} from '../../../engine/index.ts';
import { legalTargets, nextLegalFn, type SimMode } from './simRules.ts';

export interface RecInput {
  readonly table: TableSpec;
  readonly state: TableState;
  readonly mode: SimMode;
  readonly sigmaAimDeg: number;
  readonly gamma: number;
  readonly sigmaFloorDeg: number;
}

export interface RecResult {
  readonly recs: readonly Recommendation[];
  readonly ms: number;
  readonly pending: boolean;
}

/**
 * Runs the recommender after the layout settles (a macrotask later), so dragging stays smooth
 * and a burst of changes only computes once.
 */
export function useRecommendations(input: RecInput | null): RecResult {
  const [result, setResult] = useState<{
    key: RecInput | null;
    recs: Recommendation[];
    ms: number;
  }>({ key: null, recs: [], ms: 0 });
  useEffect(() => {
    if (input === null) return;
    const t = window.setTimeout(() => {
      const t0 = performance.now();
      const recs = input.state.balls.some((b) => b.id === 0)
        ? recommend(input.state, {
            table: input.table,
            legal: legalTargets(input.mode, input.state),
            nextLegal: nextLegalFn(input.mode, input.state),
            sigmaAimDeg: input.sigmaAimDeg,
            gamma: input.gamma,
            make: { sigmaFloorRad: (input.sigmaFloorDeg * Math.PI) / 180 },
            maxResults: 3,
          })
        : [];
      setResult({ key: input, recs, ms: performance.now() - t0 });
    }, 30);
    return () => {
      window.clearTimeout(t);
    };
  }, [input]);
  return { recs: result.recs, ms: result.ms, pending: result.key !== input };
}
