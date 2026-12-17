/// <reference lib="webworker" />
// Classic worker (Vite worker.format = 'iife') so OpenCV's UMD bundle can load via importScripts.
import { whenCvReady } from './cv/ready.ts';
import { probeCapabilities } from './cv/selfTest.ts';
import type { VisionCommand, VisionEvent } from './protocol.ts';

declare const self: DedicatedWorkerGlobalScope & { cv?: unknown };

function post(ev: VisionEvent): void {
  self.postMessage(ev);
}

self.onmessage = (e: MessageEvent<VisionCommand>) => {
  // Only one command so far; a discriminated switch arrives with the second (Phase 2).
  init(e.data.opencvUrl);
};

function init(opencvUrl: string): void {
  const t0 = performance.now();
  try {
    self.importScripts(opencvUrl);
  } catch (err) {
    post({ type: 'error', message: `failed to load OpenCV: ${String(err)}` });
    return;
  }
  whenCvReady(self.cv)
    .then((cv) => {
      post({ type: 'ready', caps: probeCapabilities(cv), initMs: performance.now() - t0 });
    })
    .catch((err: unknown) => {
      post({ type: 'error', message: `OpenCV init failed: ${String(err)}` });
    });
}
