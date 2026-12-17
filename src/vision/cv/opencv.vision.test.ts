import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { whenCvReady } from './ready.ts';
import { probeCapabilities } from './selfTest.ts';

describe('OpenCV.js build (Node)', () => {
  it('loads, has ArUco, and passes the marker round trip', async () => {
    const t0 = performance.now();
    const require = createRequire(import.meta.url);
    const cv = await whenCvReady(require('@techstark/opencv-js'));
    const caps = probeCapabilities(cv);
    const ms = performance.now() - t0;
    console.log(`[opencv] ${JSON.stringify(caps)} init ${ms.toFixed(0)} ms`);
    expect(caps.version).toMatch(/^5\./);
    expect(caps.threads).toBe(false);
    expect(caps.missing).toEqual([]);
    expect(caps.aruco).toBe(true);
    expect(caps.arucoSelfTest).toBe('pass');
  });
});
