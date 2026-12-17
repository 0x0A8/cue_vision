import { useCallback, useEffect, useRef, useState } from 'react';
import type { BallId, TableState } from '../../../engine/index.ts';
import { latestCalibration } from '../../../data/repos/calibrations.ts';
import type { LiveFrameResult, LiveSnapshot, MotionState } from '../../../vision/protocol.ts';
import { isStoredCalibration } from '../../app/calibration.ts';
import { useSystemStore } from '../../app/stores/system.ts';
import { startVision, vision } from '../../app/vision.ts';
import { useCamera } from '../../camera/useCamera.ts';

export type LiveStatus =
  | { readonly kind: 'starting'; readonly detail: string }
  | { readonly kind: 'noCalibration' }
  | { readonly kind: 'error'; readonly message: string }
  | {
      readonly kind: 'running';
      readonly state: MotionState;
      readonly occluded: boolean;
      readonly bumped: boolean;
    };

export interface LiveVisionOptions {
  readonly enabled: boolean;
  readonly deviceId: string | null;
  readonly settleMs: number;
  /** The game's current rest state (identification prior). */
  readonly prior: TableState | null;
  readonly offTable: readonly BallId[];
  readonly onSnapshot: (snap: LiveSnapshot) => void;
}

/** Cap on frames per second sent to the worker (it also applies backpressure). */
const MAX_FPS = 60;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Resolves when the video presents a new frame (fallback: ~30 fps timer). */
function nextVideoFrame(el: HTMLVideoElement): Promise<void> {
  if ('requestVideoFrameCallback' in el) {
    return new Promise((r) => {
      el.requestVideoFrameCallback(() => {
        r();
      });
    });
  }
  return sleep(33);
}

/** Short label for the status pill. */
export function statusLabel(st: LiveStatus): string {
  switch (st.kind) {
    case 'starting':
      return st.detail;
    case 'noCalibration':
      return 'Not calibrated';
    case 'error':
      return 'Camera error';
    case 'running':
      if (st.bumped) return 'Camera bumped';
      if (st.occluded) return 'Occluded';
      return st.state === 'atRest' ? 'At rest' : st.state === 'moving' ? 'Moving' : 'Settling';
  }
}

export type StatusTone = 'ok' | 'busy' | 'warn' | 'bad';

export function statusTone(st: LiveStatus): StatusTone {
  if (st.kind === 'error' || st.kind === 'noCalibration') return 'bad';
  if (st.kind === 'starting') return 'busy';
  if (st.bumped) return 'bad';
  if (st.occluded) return 'warn';
  return st.state === 'atRest' ? 'ok' : 'busy';
}

/**
 * Camera → vision worker live loop for camera-driven sessions. Frames stay on the device: they
 * go from the <video> element to the worker and nowhere else.
 */
export function useLiveVision(opts: LiveVisionOptions) {
  const visionState = useSystemStore((st) => st.vision);
  const cam = useCamera({ deviceId: opts.deviceId, enabled: opts.enabled, frameRate: 60 });
  const [calibrated, setCalibrated] = useState<boolean | null>(null);
  const [result, setResult] = useState<LiveFrameResult | null>(null);
  const [lastSnapshot, setLastSnapshot] = useState<LiveSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [frame, setFrame] = useState<{ w: number; h: number } | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const [generation, setGeneration] = useState(0);

  // Latest values for the loop without restarting it.
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });
  const running = useRef(false);

  useEffect(() => {
    if (!opts.enabled) return;
    startVision();
  }, [opts.enabled]);

  const visionReady = visionState.state === 'ready';

  // Load the saved calibration into the worker.
  useEffect(() => {
    if (!opts.enabled || !visionReady) return;
    let cancelled = false;
    void latestCalibration()
      .then(async (rec) => {
        if (rec === undefined || !isStoredCalibration(rec.data)) {
          if (!cancelled) setCalibrated(false);
          return;
        }
        await vision.setCalibration(rec.data);
        if (!cancelled) setCalibrated(true);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [opts.enabled, visionReady]);

  const cameraLive = cam.status.state === 'live';
  const { videoRef } = cam;

  // The live loop.
  useEffect(() => {
    if (!opts.enabled || !visionReady || calibrated !== true || !cameraLive) return;
    const ctl: { stop: boolean } = { stop: false };
    const run = async (): Promise<void> => {
      const o = latest.current;
      await vision.startLive({ settleMs: o.settleMs, prior: o.prior, offTable: o.offTable });
      running.current = true;
      let count = 0;
      let windowStart = performance.now();
      while (!ctl.stop) {
        const el = videoRef.current;
        // Only new camera frames: a repeated frame would read as "no motion" and break the
        // motion state machine (the camera runs at 15-60 fps, this loop could run faster).
        if (el !== null) await nextVideoFrame(el);
        const t0 = performance.now();
        if (el !== null && el.readyState >= 2 && el.videoWidth > 0) {
          const bmp = await createImageBitmap(el);
          const size = { w: bmp.width, h: bmp.height };
          const r = await vision.liveFrame(bmp, t0);
          if (ctl.stop as boolean) break;
          setFrame((f) => (f?.w === size.w && f.h === size.h ? f : size));
          setResult(r);
          if (r.snapshot !== null) {
            setLastSnapshot(r.snapshot);
            latest.current.onSnapshot(r.snapshot);
          }
          count += 1;
          const now = performance.now();
          if (now - windowStart > 1000) {
            setFps((count * 1000) / (now - windowStart));
            count = 0;
            windowStart = now;
          }
        }
        await sleep(Math.max(0, 1000 / MAX_FPS - (performance.now() - t0)));
      }
    };
    run().catch((e: unknown) => {
      if (!ctl.stop) setError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      ctl.stop = true;
      running.current = false;
      void vision.stopLive().catch(() => undefined);
    };
  }, [opts.enabled, visionReady, calibrated, cameraLive, videoRef, generation]);

  // Keep the worker's identification prior in step with the game (corrections, manual edits).
  const { prior, offTable } = opts;
  useEffect(() => {
    if (!running.current) return;
    void vision.setLivePrior(prior, offTable).catch(() => undefined);
  }, [prior, offTable]);

  /** Restart tracking (e.g. after a re-rack) so a fresh initial snapshot is emitted. */
  const restart = useCallback(() => {
    setGeneration((g) => g + 1);
  }, []);

  let status: LiveStatus;
  if (error !== null) status = { kind: 'error', message: error };
  else if (cam.status.state === 'error') status = { kind: 'error', message: cam.status.message };
  else if (visionState.state === 'error')
    status = { kind: 'error', message: `Vision engine: ${visionState.message}` };
  else if (calibrated === false) status = { kind: 'noCalibration' };
  else if (!visionReady) status = { kind: 'starting', detail: 'Loading vision' };
  else if (!cameraLive) status = { kind: 'starting', detail: 'Starting camera' };
  else if (result === null) status = { kind: 'starting', detail: 'Looking at the table' };
  else
    status = {
      kind: 'running',
      state: result.state,
      occluded: result.occluded,
      bumped: result.bumped,
    };

  return { status, videoRef, frame, lastSnapshot, result, fps, restart };
}
