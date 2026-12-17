/// <reference lib="webworker" />
// Production: classic worker (Vite worker.format = 'iife'), OpenCV's UMD bundle loads via
// importScripts. Dev: Vite serves this file as an ES module worker, where importScripts throws,
// so we fetch the bundle and evaluate it in global scope instead (it defines globalThis.cv).
import { whenCvReady } from './cv/ready.ts';
import { probeCapabilities } from './cv/selfTest.ts';
import type { CvModule } from './cv/types.ts';
import type { FrameImage, VisionCommand, VisionEvent } from './protocol.ts';
import { LiveSession } from './live/liveSession.ts';
import { VisionSession } from './session.ts';

declare const self: DedicatedWorkerGlobalScope & { cv?: unknown };

let session: VisionSession | null = null;
let live: LiveSession | null = null;
let cvModule: CvModule | null = null;

function post(ev: VisionEvent, transfer: Transferable[] = []): void {
  self.postMessage(ev, transfer);
}

async function loadOpenCv(url: string): Promise<void> {
  try {
    self.importScripts(url);
    return;
  } catch (err) {
    // Module workers have no importScripts (TypeError); anything else is a real load failure.
    if (!(err instanceof TypeError)) throw err;
  }
  const code = await (await fetch(url)).text();
  (0, eval)(code);
}

async function init(opencvUrl: string): Promise<void> {
  const t0 = performance.now();
  try {
    await loadOpenCv(opencvUrl);
  } catch (err) {
    post({ type: 'error', message: `failed to load OpenCV: ${String(err)}` });
    return;
  }
  try {
    const cv: CvModule = await whenCvReady(self.cv ?? (globalThis as { cv?: unknown }).cv);
    cvModule = cv;
    session = new VisionSession(cv);
    post({ type: 'ready', caps: probeCapabilities(cv), initMs: performance.now() - t0 });
  } catch (err) {
    post({ type: 'error', message: `OpenCV init failed: ${String(err)}` });
  }
}

/** ImageBitmap → ImageData via OffscreenCanvas (closes the bitmap). */
function toImageData(image: FrameImage): ImageData {
  if (image instanceof ImageData) return image;
  const canvas = new OffscreenCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable in worker');
  ctx.drawImage(image, 0, 0);
  image.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function handle(cmd: Exclude<VisionCommand, { type: 'init' }>, s: VisionSession): void {
  switch (cmd.type) {
    case 'configure':
      s.configure(cmd.config);
      post({ type: 'configured', requestId: cmd.requestId });
      return;
    case 'resetCalibration':
      s.resetCalibration();
      post({ type: 'configured', requestId: cmd.requestId });
      return;
    case 'calibrateFrame': {
      const result = s.calibrateFrame(toImageData(cmd.image), cmd.timestamp);
      post({ type: 'calibration', requestId: cmd.requestId, result });
      return;
    }
    case 'setCalibration':
      s.setCalibration(cmd.calibration);
      post({ type: 'calibrationSet', requestId: cmd.requestId, active: cmd.calibration !== null });
      return;
    case 'rectifiedPreview': {
      const r = s.rectify(toImageData(cmd.image), cmd.pxPerMm ?? 0.5);
      const image = new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height);
      post(
        { type: 'rectifiedPreview', requestId: cmd.requestId, image, pxPerMm: r.pxPerMm, x0: r.x0, y0: r.y0 },
        [image.data.buffer],
      );
      return;
    }
    case 'verify': {
      const result = s.verify(toImageData(cmd.image));
      post({ type: 'verification', requestId: cmd.requestId, result });
      return;
    }
    case 'startLive': {
      if (!cvModule) throw new Error('vision worker not initialised');
      if (live) live.start(cmd.options);
      else live = new LiveSession(cvModule, s, cmd.options);
      post({ type: 'configured', requestId: cmd.requestId });
      return;
    }
    case 'setLivePrior':
      if (!live) throw new Error('live tracking not started');
      live.setPrior(cmd.prior, cmd.offTable);
      post({ type: 'configured', requestId: cmd.requestId });
      return;
    case 'liveFrame': {
      if (!live) throw new Error('live tracking not started');
      const result = live.frame(toImageData(cmd.image), cmd.timestamp);
      post({ type: 'live', requestId: cmd.requestId, result });
      return;
    }
    case 'stopLive':
      live?.dispose();
      live = null;
      post({ type: 'configured', requestId: cmd.requestId });
      return;
  }
}

self.onmessage = (e: MessageEvent<VisionCommand>) => {
  const cmd = e.data;
  if (cmd.type === 'init') {
    void init(cmd.opencvUrl);
    return;
  }
  if (!session) {
    post({ type: 'error', requestId: cmd.requestId, message: 'vision worker not initialised' });
    return;
  }
  try {
    handle(cmd, session);
  } catch (err) {
    post({ type: 'error', requestId: cmd.requestId, message: String(err) });
  }
};
