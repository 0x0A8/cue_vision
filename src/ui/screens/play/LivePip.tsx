import type { RefObject } from 'react';
import type { LiveSnapshot } from '../../../vision/protocol.ts';
import { LOW_CONFIDENCE } from './liveRules.ts';
import s from './LivePip.module.css';

/**
 * Picture-in-picture camera preview with the last snapshot's detections. When closed the video
 * stays mounted (it feeds the vision loop) but is visually hidden.
 */
export function LivePip({
  videoRef,
  frame,
  snapshot,
  open,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  frame: { w: number; h: number } | null;
  snapshot: LiveSnapshot | null;
  open: boolean;
}) {
  return (
    <div className={s.pip} data-open={open ? '' : undefined} aria-hidden={!open}>
      <video ref={videoRef} className={s.video} muted playsInline />
      {open && frame !== null && snapshot !== null && (
        <svg
          className={s.overlay}
          viewBox={`0 0 ${String(frame.w)} ${String(frame.h)}`}
          preserveAspectRatio="xMidYMid meet"
        >
          {snapshot.balls.map((b, i) =>
            b.px === null ? null : (
              <g key={i}>
                <circle
                  className={s.ring}
                  data-low={b.id === null || b.confidence < LOW_CONFIDENCE ? '' : undefined}
                  cx={b.px.u}
                  cy={b.px.v}
                  r={frame.w / 55}
                />
                <text
                  className={s.label}
                  x={b.px.u}
                  y={b.px.v - frame.w / 45}
                  fontSize={frame.w / 40}
                  textAnchor="middle"
                >
                  {b.id === null ? '?' : String(b.id)}
                </text>
              </g>
            ),
          )}
        </svg>
      )}
    </div>
  );
}
