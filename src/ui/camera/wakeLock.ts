import { useEffect } from 'react';

/** Keep the screen awake while `active` (re-acquired when the page becomes visible again). */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let disposed = false;
    const acquire = (): void => {
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (disposed) void l.release();
          else lock = l;
        })
        .catch(() => undefined);
    };
    const onVis = (): void => {
      if (document.visibilityState === 'visible') acquire();
    };
    acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release();
    };
  }, [active]);
}
