import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { defaultMarkerLayout } from '../../../engine/index.ts';
import { latestCalibration, saveCalibration } from '../../../data/repos/calibrations.ts';
import type { CalibrationRecord, CameraLens } from '../../../data/types.ts';
import type {
  CalibrationConfig,
  CalibrationResult,
  Pixel,
} from '../../../vision/protocol.ts';
import type { RectifiedPreview } from '../../../vision/client.ts';
import {
  acceptBlocker,
  deviceForLens,
  HEALTH_LABELS,
  healthLevel,
  hfovFor,
  isStoredCalibration,
} from '../../app/calibration.ts';
import { useSettings } from '../../app/stores/settings.ts';
import { useSystemStore } from '../../app/stores/system.ts';
import { startVision, vision as visionClient } from '../../app/vision.ts';
import { useCamera } from '../../camera/useCamera.ts';
import { useWakeLock } from '../../camera/wakeLock.ts';
import { StatusRow } from '../../components/StatusRow.tsx';
import { Button, Screen, ScreenHeader, Segmented } from '../../kit/index.tsx';
import s from './CalibrateScreen.module.css';

/** Frames per second sent to the worker while calibrating. */
const CALIB_FPS = 4;

const pts = (line: readonly (Pixel | null)[]): string =>
  line
    .filter((p): p is Pixel => p !== null)
    .map((p) => `${p.u.toFixed(1)},${p.v.toFixed(1)}`)
    .join(' ');

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function CalibrateScreen() {
  const { settings, update, table } = useSettings();
  const visionState = useSystemStore((st) => st.vision);
  const [preview, setPreview] = useState<RectifiedPreview | null>(null);
  const [result, setResult] = useState<CalibrationResult | null>(null);
  const [frame, setFrame] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saved, setSaved] = useState<CalibrationRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const live = preview === null;

  const cam = useCamera({ deviceId: settings.cameraDeviceId, enabled: live });
  useWakeLock(true);

  useEffect(() => {
    startVision();
    void latestCalibration().then((rec) => {
      if (rec !== undefined && isStoredCalibration(rec.data)) setSaved(rec);
    });
  }, []);

  const deviceLabel = useMemo(() => {
    const d = cam.devices.find((x) => x.deviceId === settings.cameraDeviceId);
    return d?.label ?? (settings.lens === 'ultraWide' ? 'Rear 0.5×' : 'Rear camera');
  }, [cam.devices, settings.cameraDeviceId, settings.lens]);

  const config = useMemo<CalibrationConfig>(
    () => ({
      table,
      layout: defaultMarkerLayout(settings.railHeightMm),
      hfovDeg: hfovFor(settings.lens, settings.hfovDeg),
      fSigmaRel: settings.hfovDeg !== null ? 0.05 : 0.15,
      deviceLabel,
    }),
    [table, settings.railHeightMm, settings.lens, settings.hfovDeg, deviceLabel],
  );

  const cameraLive = cam.status.state === 'live';
  const visionReady = visionState.state === 'ready';
  const { videoRef } = cam;

  // Calibration loop: configure, then send ~4 frames/s and show each result.
  useEffect(() => {
    if (!visionReady || !cameraLive || !live) return;
    const ctl: { stop: boolean } = { stop: false };
    const run = async (): Promise<void> => {
      await visionClient.configure(config);
      await visionClient.resetCalibration();
      // Results from the previous configuration (other lens / table size) are stale.
      setResult(null);
      while (!ctl.stop) {
        const t0 = performance.now();
        const el = videoRef.current;
        if (el !== null && el.readyState >= 2 && el.videoWidth > 0) {
          const bmp = await createImageBitmap(el);
          const size = { w: bmp.width, h: bmp.height };
          const r = await visionClient.calibrateFrame(bmp);
          if (ctl.stop as boolean) break;
          setFrame((f) => (f?.w === size.w && f.h === size.h ? f : size));
          setResult(r);
        }
        await sleep(Math.max(0, 1000 / CALIB_FPS - (performance.now() - t0)));
      }
    };
    run().catch((e: unknown) => {
      if (!ctl.stop) setError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      ctl.stop = true;
    };
  }, [visionReady, cameraLive, live, config, videoRef]);

  const blocker = acceptBlocker(result);

  const accept = useCallback(async () => {
    const cal = result?.calibration;
    const el = videoRef.current;
    if (cal == null || el === null) return;
    setBusy(true);
    try {
      const bmp = await createImageBitmap(el);
      await visionClient.setCalibration(cal);
      const rec = await saveCalibration(cal, { deviceLabel });
      setSaved(rec);
      setPreview(await visionClient.rectifiedPreview(bmp, 0.4));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [result, videoRef, deviceLabel]);

  const recalibrate = (): void => {
    setPreview(null);
    setResult(null);
  };

  const chooseLens = (lens: CameraLens): void => {
    const id = deviceForLens(cam.devices, lens);
    if (lens === 'ultraWide' && id === null) {
      setNote(
        'This browser does not expose a separate 0.5× camera. Use 1×, or set the field of view in Settings.',
      );
      return;
    }
    setNote(null);
    update({ lens, cameraDeviceId: id });
  };

  const ov = result?.overlay ?? null;
  const solve = result?.solve ?? null;
  const issues = solve?.issues ?? [];

  return (
    <Screen>
      <ScreenHeader
        title="Calibrate"
        right={
          <Link className={s.headerLink} to="/markers">
            Markers
          </Link>
        }
      />
      <div className={s.wrap}>
        <div className={s.view}>
          {live ? (
            <>
              <video ref={videoRef} className={s.video} muted playsInline />
              {frame !== null && result !== null && (
                <svg
                  className={s.overlay}
                  viewBox={`0 0 ${frame.w} ${frame.h}`}
                  preserveAspectRatio="xMidYMid meet"
                  aria-hidden
                >
                  {ov !== null && (
                    <>
                      <polygon className={s.outline} points={pts(ov.outline)} />
                      {ov.pockets.map((p) =>
                        p.mouth !== null ? (
                          <circle
                            key={p.id}
                            className={s.pocket}
                            cx={p.mouth.u}
                            cy={p.mouth.v}
                            r={frame.w / 90}
                          />
                        ) : null,
                      )}
                      <polyline className={s.headString} points={pts(ov.headString)} />
                      {ov.markers.map((m) => (
                        <polygon key={m.id} className={s.expected} points={pts(m.corners)} />
                      ))}
                    </>
                  )}
                  {result.detections.map((d) => (
                    <g key={d.id}>
                      <polygon className={s.marker} points={pts(d.corners)} />
                      <text
                        className={s.markerId}
                        x={d.corners[0].u}
                        y={d.corners[0].v}
                        fontSize={frame.w / 30}
                      >
                        {d.id}
                      </text>
                    </g>
                  ))}
                </svg>
              )}
              {cam.status.state !== 'live' && (
                <div className={s.centerMsg}>
                  {cam.status.state === 'error' ? cam.status.message : 'Starting camera…'}
                </div>
              )}
            </>
          ) : (
            <PreviewCanvas preview={preview} />
          )}
        </div>
        <aside className={s.side}>
          {live ? (
            <>
              <div className={s.row}>
                <span className={s.label}>Lens</span>
                <Segmented
                  label="Lens"
                  value={settings.lens === 'ultraWide' ? 'ultraWide' : 'wide'}
                  options={[
                    { value: 'wide', label: '1×' },
                    { value: 'ultraWide', label: '0.5×' },
                  ]}
                  onChange={chooseLens}
                />
              </div>
              <div className={s.row}>
                <span className={s.label}>Table</span>
                <Segmented
                  label="Table size"
                  value={settings.tableSize}
                  options={[
                    { value: '7ft', label: '7 ft' },
                    { value: '8ft', label: '8 ft' },
                    { value: '9ft', label: '9 ft' },
                    ...(settings.tableSize === 'custom'
                      ? [{ value: 'custom' as const, label: 'Custom' }]
                      : []),
                  ]}
                  onChange={(v) => {
                    update({ tableSize: v });
                  }}
                />
              </div>
              {note !== null && <p className={s.note}>{note}</p>}
              <p className={s.hint}>
                Mount the phone above the table so the whole cloth and all 4 markers are in view,
                then hold still.
              </p>
              {visionState.state !== 'ready' && (
                <p className={s.note}>
                  {visionState.state === 'error'
                    ? `Vision engine failed: ${visionState.message}`
                    : 'Loading vision engine (first time takes a few seconds)…'}
                </p>
              )}
              <ul className={s.health}>
                {(result?.health ?? []).map((h) => (
                  <StatusRow
                    key={h.id}
                    label={HEALTH_LABELS[h.id]}
                    level={healthLevel(h.status)}
                    detail={h.detail}
                  />
                ))}
              </ul>
              {issues.map((i, k) => (
                <p key={k} className={s.issue}>
                  {i.message}
                </p>
              ))}
              {error !== null && <p className={s.issue}>{error}</p>}
              <Button
                variant="primary"
                disabled={blocker !== null || busy}
                onClick={() => void accept()}
              >
                {busy ? 'Saving…' : 'Accept calibration'}
              </Button>
              {blocker !== null && <p className={s.hint}>{blocker}</p>}
              {saved !== null && (
                <p className={s.hint}>
                  Saved: {new Date(saved.createdAt).toLocaleString()} · {saved.deviceLabel}
                </p>
              )}
            </>
          ) : (
            <>
              <p className={s.ok}>Calibration saved.</p>
              <p className={s.hint}>
                This is the table seen from straight above. Straight rails and round pockets mean
                the calibration is good.
                {saved !== null && isStoredCalibration(saved.data)
                  ? ` Fit error ${saved.data.rms.toFixed(2)} px.`
                  : ''}
              </p>
              <Button onClick={recalibrate}>Recalibrate</Button>
              <Link className={s.doneLink} to="/">
                Done
              </Link>
            </>
          )}
        </aside>
      </div>
    </Screen>
  );
}

function PreviewCanvas({ preview }: { preview: RectifiedPreview }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (c === null) return;
    c.width = preview.image.width;
    c.height = preview.image.height;
    c.getContext('2d')?.putImageData(preview.image, 0, 0);
  }, [preview]);
  return <canvas ref={ref} className={s.video} aria-label="Top-down view of the table" />;
}
