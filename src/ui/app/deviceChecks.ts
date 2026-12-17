import { OPENCV_PATH } from '../../vision/cv/version.ts';

export type CheckLevel = 'ok' | 'warn' | 'fail' | 'pending';

export interface DeviceCheck {
  readonly id: string;
  readonly label: string;
  readonly level: CheckLevel;
  readonly detail: string;
}

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

/** Synchronous + async browser capability checks shown on Home (no network, no data leaves). */
export async function runDeviceChecks(): Promise<DeviceCheck[]> {
  const checks: DeviceCheck[] = [];
  checks.push({
    id: 'https',
    label: 'Secure context',
    level: window.isSecureContext ? 'ok' : 'fail',
    detail: window.isSecureContext ? 'HTTPS: camera allowed' : 'Open over HTTPS to use the camera',
  });
  // mediaDevices is undefined outside secure contexts even though the DOM types say otherwise.
  const mediaDevices = navigator.mediaDevices as MediaDevices | undefined;
  const hasCamera = typeof mediaDevices?.getUserMedia === 'function';
  checks.push({
    id: 'camera',
    label: 'Camera API',
    level: hasCamera ? 'ok' : 'fail',
    detail: hasCamera ? 'getUserMedia available' : 'Not available in this browser',
  });
  checks.push({
    id: 'wakelock',
    label: 'Screen wake lock',
    level: 'wakeLock' in navigator ? 'ok' : 'warn',
    detail:
      'wakeLock' in navigator
        ? 'Screen stays on during play'
        : 'Set auto-lock to Never while playing',
  });
  const installed = isStandalone();
  checks.push({
    id: 'install',
    label: 'Installed app',
    level: installed ? 'ok' : 'warn',
    detail: installed ? 'Running from home screen' : 'Add to Home Screen for offline + full screen',
  });
  let cached = false;
  if ('caches' in window) {
    const url = new URL(import.meta.env.BASE_URL + OPENCV_PATH, location.href).href;
    cached = (await caches.match(url, { ignoreSearch: true })) !== undefined;
  }
  checks.push({
    id: 'offline',
    label: 'Offline ready',
    level: cached ? 'ok' : 'pending',
    detail: cached ? 'App + vision engine cached' : 'Caching for offline use…',
  });
  let persisted = false;
  const storage = navigator.storage as StorageManager | undefined;
  if (typeof storage?.persisted === 'function') {
    persisted = await storage.persisted();
  }
  checks.push({
    id: 'storage',
    label: 'Persistent storage',
    level: persisted ? 'ok' : 'warn',
    detail: persisted ? 'Data protected from eviction' : 'Requested when you start a session',
  });
  return checks;
}
