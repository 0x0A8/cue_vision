import type {
  CalibrationConfig,
  CalibrationResult,
  CvCapabilities,
  FrameImage,
  LiveFrameResult,
  LiveOptions,
  StoredCalibration,
  VerificationResult,
  VisionCommand,
  VisionEvent,
} from './protocol.ts';
import type { BallId, TableState } from '../engine/types.ts';
import { OPENCV_PATH } from './cv/version.ts';

export interface VisionReady {
  readonly caps: CvCapabilities;
  readonly initMs: number;
}

export interface RectifiedPreview {
  readonly image: ImageData;
  readonly pxPerMm: number;
  readonly x0: number;
  readonly y0: number;
}

type Pending = { resolve: (ev: VisionEvent) => void; reject: (err: Error) => void };

/** Distributes Omit over a union. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type RequestCommand = DistributiveOmit<Exclude<VisionCommand, { type: 'init' }>, 'requestId'>;

/** Owns the vision worker. One instance per app. */
export class VisionClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<VisionReady> | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  init(baseUrl: string): Promise<VisionReady> {
    if (this.readyPromise) return this.readyPromise;
    // Vite dev serves the worker as an ES module; the production build is a classic (iife) worker.
    // Vite needs a literal `type` per constructor, hence the two branches.
    const worker = isDev()
      ? new Worker(new URL('./worker.ts', import.meta.url), { name: 'vision', type: 'module' })
      : new Worker(new URL('./worker.ts', import.meta.url), { name: 'vision', type: 'classic' });
    this.worker = worker;
    this.readyPromise = new Promise<VisionReady>((resolve, reject) => {
      let started = false;
      worker.addEventListener('message', (e: MessageEvent<VisionEvent>) => {
        const ev = e.data;
        if (!started && ev.type === 'ready') {
          started = true;
          resolve({ caps: ev.caps, initMs: ev.initMs });
          return;
        }
        if (!started && ev.type === 'error' && ev.requestId === undefined) {
          started = true;
          reject(new Error(ev.message));
          return;
        }
        if ('requestId' in ev) {
          const p = this.pending.get(ev.requestId);
          if (!p) return;
          this.pending.delete(ev.requestId);
          if (ev.type === 'error') p.reject(new Error(ev.message));
          else p.resolve(ev);
        }
      });
      worker.addEventListener('error', (e) => {
        const err = new Error(e.message || 'vision worker failed');
        if (!started) reject(err);
        for (const p of this.pending.values()) p.reject(err);
        this.pending.clear();
      });
    });
    const opencvUrl = new URL(baseUrl + OPENCV_PATH, self.location.href).href;
    worker.postMessage({ type: 'init', opencvUrl } satisfies VisionCommand);
    return this.readyPromise;
  }

  private request(cmd: RequestCommand, transfer: Transferable[] = []): Promise<VisionEvent> {
    const worker = this.worker;
    if (!worker) return Promise.reject(new Error('vision worker not started'));
    const requestId = this.nextId++;
    return new Promise<VisionEvent>((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      worker.postMessage({ ...cmd, requestId }, transfer);
    });
  }

  async configure(config: CalibrationConfig): Promise<void> {
    await this.request({ type: 'configure', config });
  }

  async resetCalibration(): Promise<void> {
    await this.request({ type: 'resetCalibration' });
  }

  /** Send one frame for calibration. An ImageBitmap is transferred (unusable afterwards). */
  async calibrateFrame(image: FrameImage, timestamp = Date.now()): Promise<CalibrationResult> {
    const ev = await this.request({ type: 'calibrateFrame', image, timestamp }, transferOf(image));
    if (ev.type !== 'calibration') throw new Error(`unexpected reply ${ev.type}`);
    return ev.result;
  }

  async setCalibration(calibration: StoredCalibration | null): Promise<void> {
    await this.request({ type: 'setCalibration', calibration });
  }

  async rectifiedPreview(image: FrameImage, pxPerMm = 0.5): Promise<RectifiedPreview> {
    const ev = await this.request({ type: 'rectifiedPreview', image, pxPerMm }, transferOf(image));
    if (ev.type !== 'rectifiedPreview') throw new Error(`unexpected reply ${ev.type}`);
    return { image: ev.image, pxPerMm: ev.pxPerMm, x0: ev.x0, y0: ev.y0 };
  }

  async verify(image: FrameImage): Promise<VerificationResult> {
    const ev = await this.request({ type: 'verify', image }, transferOf(image));
    if (ev.type !== 'verification') throw new Error(`unexpected reply ${ev.type}`);
    return ev.result;
  }

  async startLive(options: LiveOptions): Promise<void> {
    await this.request({ type: 'startLive', options });
  }

  async setLivePrior(prior: TableState | null, offTable: readonly BallId[]): Promise<void> {
    await this.request({ type: 'setLivePrior', prior, offTable });
  }

  /** Send one live frame. An ImageBitmap is transferred (unusable afterwards). */
  async liveFrame(image: FrameImage, timestamp: number): Promise<LiveFrameResult> {
    const ev = await this.request({ type: 'liveFrame', image, timestamp }, transferOf(image));
    if (ev.type !== 'live') throw new Error(`unexpected reply ${ev.type}`);
    return ev.result;
  }

  async stopLive(): Promise<void> {
    await this.request({ type: 'stopLive' });
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    for (const p of this.pending.values()) p.reject(new Error('vision worker terminated'));
    this.pending.clear();
  }
}

function transferOf(image: FrameImage): Transferable[] {
  return typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap ? [image] : [];
}

/** Vite's import.meta.env.DEV (the worker tsconfig has no vite/client types). */
function isDev(): boolean {
  return (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;
}
