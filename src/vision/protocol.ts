/** Messages between the UI thread and the vision worker. Plain structured-clone-safe data only. */
import type { CvCapabilities } from './cv/selfTest.ts';

export type VisionCommand = { readonly type: 'init'; readonly opencvUrl: string };

export type VisionEvent =
  | { readonly type: 'ready'; readonly caps: CvCapabilities; readonly initMs: number }
  | { readonly type: 'error'; readonly message: string };

export type { CvCapabilities };
