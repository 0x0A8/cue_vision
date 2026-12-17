/**
 * Multi-frame marker aggregation (SPEC §6.2.1: median of corners over ~10 frames) and the
 * marker jitter used by the "camera not moving" health item.
 */
import type { Pixel } from '../rectify/cameraModel.ts';
import { median } from './linalg.ts';
import type { MarkerDetection } from './types.ts';

export interface AggregatedMarkers {
  /** Per-id median corners, for ids seen in at least `minFrames` frames. */
  readonly markers: readonly MarkerDetection[];
  /** Frames each id was seen in. */
  readonly seen: Readonly<Record<number, number>>;
  /** RMS distance of corners from their per-id median over all frames, px (0 for 1 frame). */
  readonly jitterPx: number;
  readonly frames: number;
}

export function aggregateDetections(
  frames: readonly (readonly MarkerDetection[])[],
  minFrames = 1,
): AggregatedMarkers {
  const byId = new Map<number, MarkerDetection[]>();
  for (const f of frames) {
    for (const d of f) {
      const list = byId.get(d.id) ?? [];
      list.push(d);
      byId.set(d.id, list);
    }
  }
  const markers: MarkerDetection[] = [];
  const seen: Record<number, number> = {};
  let sq = 0;
  let n = 0;
  for (const [id, list] of [...byId.entries()].sort((a, b) => a[0] - b[0])) {
    seen[id] = list.length;
    if (list.length < minFrames) continue;
    const corners = [0, 1, 2, 3].map((j) => ({
      u: median(list.map((d) => (d.corners[j] as Pixel).u)),
      v: median(list.map((d) => (d.corners[j] as Pixel).v)),
    }));
    for (const d of list) {
      for (let j = 0; j < 4; j++) {
        const c = d.corners[j] as Pixel;
        const m = corners[j] as Pixel;
        sq += (c.u - m.u) ** 2 + (c.v - m.v) ** 2;
        n++;
      }
    }
    markers.push({
      id,
      corners: [corners[0] as Pixel, corners[1] as Pixel, corners[2] as Pixel, corners[3] as Pixel],
    });
  }
  return { markers, seen, jitterPx: n > 0 ? Math.sqrt(sq / n) : 0, frames: frames.length };
}

/** Rolling window of per-frame detections (keeps the last `size` frames). */
export class DetectionWindow {
  private readonly frames: MarkerDetection[][] = [];
  private readonly size: number;

  constructor(size = 10) {
    this.size = size;
  }

  push(dets: readonly MarkerDetection[]): void {
    this.frames.push(dets.slice());
    while (this.frames.length > this.size) this.frames.shift();
  }

  clear(): void {
    this.frames.length = 0;
  }

  get length(): number {
    return this.frames.length;
  }

  aggregate(minFraction = 0.5): AggregatedMarkers {
    return aggregateDetections(this.frames, Math.max(1, Math.ceil(this.frames.length * minFraction)));
  }
}
