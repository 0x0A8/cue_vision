import { useCallback, useEffect, useRef, useState } from 'react';

export interface CameraDevice {
  readonly deviceId: string;
  readonly label: string;
  readonly lens: 'wide' | 'ultraWide' | 'tele' | 'unknown';
}

export type CameraStatus =
  | { readonly state: 'idle' }
  | { readonly state: 'starting' }
  | {
      readonly state: 'live';
      readonly width: number;
      readonly height: number;
      readonly fps: number | null;
    }
  | { readonly state: 'error'; readonly message: string };

/** Guess the lens from the browser's device label (iOS: "Back Ultra Wide Camera", etc.). */
export function lensFromLabel(label: string): CameraDevice['lens'] {
  const l = label.toLowerCase();
  if (l.includes('ultra')) return 'ultraWide';
  if (l.includes('tele')) return 'tele';
  if (l.includes('back') || l.includes('rear') || l.includes('environment') || l.includes('wide'))
    return 'wide';
  return 'unknown';
}

function describeError(e: unknown): string {
  if (e instanceof DOMException) {
    if (e.name === 'NotAllowedError')
      return 'Camera permission was denied. Allow camera access in your browser settings.';
    if (e.name === 'NotFoundError') return 'No camera found.';
    if (e.name === 'NotReadableError') return 'The camera is in use by another app.';
  }
  return e instanceof Error ? e.message : String(e);
}

/**
 * Rear camera stream at up to 1920×1080. Frames stay on the device: the stream only feeds a
 * <video> element and the vision worker.
 */
export function useCamera(opts: { deviceId: string | null; frameRate?: number; enabled: boolean }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>({ state: 'idle' });
  const [devices, setDevices] = useState<CameraDevice[]>([]);

  const refreshDevices = useCallback(async () => {
    const md = navigator.mediaDevices as MediaDevices | undefined;
    if (md === undefined) return;
    const all = await md.enumerateDevices();
    setDevices(
      all
        .filter((d) => d.kind === 'videoinput')
        .map((d) => ({
          deviceId: d.deviceId,
          label: d.label || 'Camera',
          lens: lensFromLabel(d.label),
        })),
    );
  }, []);

  useEffect(() => {
    if (!opts.enabled) return;
    let cancelled = false;
    const md = navigator.mediaDevices as MediaDevices | undefined;
    if (md === undefined) {
      queueMicrotask(() =>
        setStatus({ state: 'error', message: 'Camera needs HTTPS and a supported browser.' }),
      );
      return;
    }
    queueMicrotask(() => setStatus({ state: 'starting' }));
    const video: MediaTrackConstraints = {
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      frameRate: { ideal: opts.frameRate ?? 30 },
      ...(opts.deviceId !== null
        ? { deviceId: { exact: opts.deviceId } }
        : { facingMode: { ideal: 'environment' } }),
    };
    md.getUserMedia({ video, audio: false })
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const el = videoRef.current;
        if (el !== null) {
          el.srcObject = stream;
          el.muted = true;
          el.playsInline = true;
          await el.play().catch(() => undefined);
        }
        const settings = stream.getVideoTracks()[0]?.getSettings();
        setStatus({
          state: 'live',
          width: settings?.width ?? el?.videoWidth ?? 0,
          height: settings?.height ?? el?.videoHeight ?? 0,
          fps: settings?.frameRate ?? null,
        });
        await refreshDevices();
      })
      .catch((e: unknown) => {
        if (!cancelled) setStatus({ state: 'error', message: describeError(e) });
      });
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [opts.enabled, opts.deviceId, opts.frameRate, refreshDevices]);

  return { videoRef, status, devices };
}
