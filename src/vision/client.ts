import type { CvCapabilities, VisionEvent } from './protocol.ts';
import { OPENCV_PATH } from './cv/version.ts';

export interface VisionReady {
  readonly caps: CvCapabilities;
  readonly initMs: number;
}

/** Owns the vision worker. One instance per app. */
export class VisionClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<VisionReady> | null = null;

  init(baseUrl: string): Promise<VisionReady> {
    if (this.readyPromise) return this.readyPromise;
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { name: 'vision' });
    this.worker = worker;
    this.readyPromise = new Promise<VisionReady>((resolve, reject) => {
      const onMessage = (e: MessageEvent<VisionEvent>): void => {
        const ev = e.data;
        if (ev.type === 'ready') resolve({ caps: ev.caps, initMs: ev.initMs });
        else reject(new Error(ev.message));
      };
      worker.addEventListener('message', onMessage, { once: true });
      worker.addEventListener('error', (e) => {
        reject(new Error(e.message || 'vision worker failed to start'));
      });
    });
    const opencvUrl = new URL(baseUrl + OPENCV_PATH, self.location.href).href;
    worker.postMessage({ type: 'init', opencvUrl });
    return this.readyPromise;
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
  }
}
