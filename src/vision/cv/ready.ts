import type { CvModule } from './types.ts';

/**
 * Resolves once an OpenCV.js module object is initialised. Handles the three shapes Emscripten
 * builds expose: a Promise, an already-initialised module, or a module awaiting
 * onRuntimeInitialized. Never `await`s the module directly: Emscripten modules can carry a
 * `then` that would recurse.
 */
export function whenCvReady(mod: unknown): Promise<CvModule> {
  if (mod instanceof Promise) return mod as Promise<CvModule>;
  const m = mod as CvModule & { onRuntimeInitialized?: () => void };
  if (typeof m.Mat === 'function') return Promise.resolve(m);
  return new Promise((resolve) => {
    m.onRuntimeInitialized = () => {
      resolve(m);
    };
  });
}
