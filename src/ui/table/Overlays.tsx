import type { Pocket, PocketId, Vec2 } from '../../engine/index.ts';
import { toSvg } from './coords.ts';
import styles from './TableSvg.module.css';

export interface TableOverlay {
  /** Cue ball centre → ghost ball centre. */
  readonly aim?: { readonly from: Vec2; readonly to: Vec2 };
  readonly ghost?: Vec2;
  /** Object ball → pocket aim point. */
  readonly objectLine?: { readonly from: Vec2; readonly to: Vec2 };
  /** Predicted cue ball path after contact (polyline, table mm). */
  readonly cuePath?: readonly Vec2[];
  readonly targetPocket?: PocketId;
  /** Shooter colour mixed subtly into the aim line. */
  readonly tint?: string;
}

interface Props {
  readonly overlay: TableOverlay;
  readonly pockets: readonly Pocket[];
  readonly r: number;
}

export function Overlays({ overlay, pockets, r }: Props) {
  const aimColor =
    overlay.tint !== undefined
      ? `color-mix(in oklab, var(--cyan) 80%, ${overlay.tint})`
      : 'var(--cyan)';
  const pocket = pockets.find((p) => p.id === overlay.targetPocket);
  return (
    <g className={styles.overlays} pointerEvents="none">
      {pocket !== undefined && (
        <circle
          className={styles.pocketGlow}
          cx={toSvg(pocket.mouth).x}
          cy={toSvg(pocket.mouth).y}
          r={pocket.width * 0.55}
          fill="var(--cyan)"
          filter="url(#cv-pocket-glow)"
          data-part="pocket-glow"
        />
      )}
      {overlay.objectLine !== undefined && (
        <Line
          a={overlay.objectLine.from}
          b={overlay.objectLine.to}
          stroke="var(--cyan)"
          width={r * 0.09}
          opacity={0.55}
        />
      )}
      {overlay.cuePath !== undefined && overlay.cuePath.length > 1 && (
        <>
          <polyline
            points={overlay.cuePath.map((p) => `${p.x},${-p.y}`).join(' ')}
            fill="none"
            stroke="var(--magenta)"
            strokeOpacity={0.7}
            strokeWidth={r * 0.12}
            strokeDasharray={`${r * 0.45} ${r * 0.35}`}
            strokeLinecap="round"
            strokeLinejoin="round"
            data-part="cue-path"
          />
          <circle
            {...centre(overlay.cuePath[overlay.cuePath.length - 1])}
            r={r}
            fill="none"
            stroke="var(--magenta)"
            strokeOpacity={0.7}
            strokeWidth={r * 0.1}
            strokeDasharray={`${r * 0.3} ${r * 0.22}`}
          />
        </>
      )}
      {overlay.aim !== undefined && (
        <Line
          a={overlay.aim.from}
          b={overlay.aim.to}
          stroke={aimColor}
          width={r * 0.16}
          filter="url(#cv-glow)"
          data-part="aim-line"
        />
      )}
      {overlay.ghost !== undefined && (
        <circle
          {...centre(overlay.ghost)}
          r={r}
          fill="var(--cyan-soft)"
          stroke={aimColor}
          strokeWidth={r * 0.1}
          filter="url(#cv-glow)"
          data-part="ghost"
        />
      )}
    </g>
  );
}

function centre(p: Vec2 | undefined): { cx: number; cy: number } {
  const s = toSvg(p ?? { x: 0, y: 0 });
  return { cx: s.x, cy: s.y };
}

function Line(props: {
  a: Vec2;
  b: Vec2;
  stroke: string;
  width: number;
  opacity?: number;
  filter?: string;
  'data-part'?: string;
}) {
  const a = toSvg(props.a);
  const b = toSvg(props.b);
  return (
    <line
      x1={a.x}
      y1={a.y}
      x2={b.x}
      y2={b.y}
      stroke={props.stroke}
      strokeWidth={props.width}
      strokeOpacity={props.opacity ?? 1}
      strokeLinecap="round"
      filter={props.filter}
      data-part={props['data-part']}
    />
  );
}
