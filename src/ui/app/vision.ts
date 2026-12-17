import { VisionClient } from '../../vision/client.ts';
import { latestCalibration } from '../../data/repos/calibrations.ts';
import { isStoredCalibration } from './calibration.ts';
import { useSystemStore, type VisionStatus } from './stores/system.ts';

/** App-wide vision worker. Lazily started so the 13 MB engine never blocks first paint. */
export const vision = new VisionClient();

export function startVision(): void {
  const store = useSystemStore.getState();
  if (store.vision.state === 'loading' || store.vision.state === 'ready') return;
  const setVision = (v: VisionStatus): void => {
    useSystemStore.getState().setVision(v);
  };
  setVision({ state: 'loading' });
  vision
    .init(import.meta.env.BASE_URL)
    .then(({ caps, initMs }) => {
      setVision({ state: 'ready', caps, initMs });
      // Restore the last saved calibration so the worker can rectify right away.
      return latestCalibration().then((rec) => {
        if (rec !== undefined && isStoredCalibration(rec.data))
          return vision.setCalibration(rec.data);
        return undefined;
      });
    })
    .catch((err: unknown) => {
      setVision({ state: 'error', message: err instanceof Error ? err.message : String(err) });
    });
}
