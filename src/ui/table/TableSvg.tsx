import { useMemo, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from 'react';
import {
  computeDiamonds,
  computePockets,
  tableLandmarks,
  type BallId,
  type Pocket,
  type TableSpec,
  type Vec2,
} from '../../engine/index.ts';
import { Ball } from './Ball.tsx';
import { toSvg } from './coords.ts';
import { Overlays, type TableOverlay } from './Overlays.tsx';
import { TableDefs } from './TableDefs.tsx';
import styles from './TableSvg.module.css';

export interface TableBall {
  readonly id: BallId;
  readonly x: number;
  readonly y: number;
  readonly confidence?: number;
}

export interface TableSvgProps {
  readonly spec: TableSpec;
  readonly balls: readonly TableBall[];
  readonly overlay?: TableOverlay;
  /** Cloth colour override (e.g. sampled from the real table). */
  readonly felt?: string;
  readonly title?: string;
  /** Makes balls draggable: called on pointer-down over a ball (with a finger-sized hit area). */
  readonly onBallPointerDown?: (id: BallId, e: ReactPointerEvent<SVGElement>) => void;
  readonly svgRef?: Ref<SVGSVGElement>;
  /** Extra SVG content drawn above the balls, in SVG user units (use toSvg for table points). */
  readonly children?: ReactNode;
}

/** Visual rail dimensions in mm (cosmetic only; physics uses the cushion nose lines). */
const CUSHION_MM = 52;
const RAIL_MM = 150;
const CORNER_RADIUS_MM = 46;

export function TableSvg({
  spec,
  balls,
  overlay,
  felt,
  title,
  onBallPointerDown,
  svgRef,
  children,
}: TableSvgProps) {
  const pockets = useMemo(() => computePockets(spec), [spec]);
  const diamonds = useMemo(() => computeDiamonds(spec), [spec]);
  const marks = tableLandmarks(spec);
  const hx = spec.length / 2;
  const hy = spec.width / 2;
  const r = spec.ballRadius;
  const outerX = hx + RAIL_MM;
  const outerY = hy + RAIL_MM;
  const feltColor = felt ?? 'var(--felt)';

  return (
    <svg
      ref={svgRef}
      className={styles.svg}
      viewBox={`${-outerX} ${-outerY} ${outerX * 2} ${outerY * 2}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={title ?? 'Pool table'}
    >
      <TableDefs />
      {/* Rails */}
      <rect
        x={-outerX}
        y={-outerY}
        width={outerX * 2}
        height={outerY * 2}
        rx={CORNER_RADIUS_MM * 1.6}
        fill="url(#cv-wood)"
      />
      <rect
        x={-outerX}
        y={-outerY}
        width={outerX * 2}
        height={outerY * 2}
        rx={CORNER_RADIUS_MM * 1.6}
        fill="url(#cv-wood-grain)"
      />
      <rect
        x={-outerX + 10}
        y={-outerY + 10}
        width={outerX * 2 - 20}
        height={outerY * 2 - 20}
        rx={CORNER_RADIUS_MM * 1.3}
        fill="none"
        stroke="#000"
        strokeOpacity={0.35}
        strokeWidth={3}
      />
      {/* Cushions */}
      <rect
        x={-hx - CUSHION_MM}
        y={-hy - CUSHION_MM}
        width={(hx + CUSHION_MM) * 2}
        height={(hy + CUSHION_MM) * 2}
        fill="var(--cushion)"
        style={felt !== undefined ? { fill: `color-mix(in oklab, ${felt} 82%, black)` } : undefined}
      />
      {/* Playing surface */}
      <rect x={-hx} y={-hy} width={hx * 2} height={hy * 2} fill={feltColor} />
      <rect
        x={-hx}
        y={-hy}
        width={hx * 2}
        height={hy * 2}
        fill={feltColor}
        filter="url(#cv-cloth)"
      />
      <rect x={-hx} y={-hy} width={hx * 2} height={hy * 2} fill="url(#cv-felt-light)" />
      <rect x={-hx} y={-hy} width={hx * 2} height={hy * 2} fill="url(#cv-felt-vignette)" />
      {/* Cushion nose: shadow on the cloth + highlight on the rubber edge */}
      <rect
        x={-hx}
        y={-hy}
        width={hx * 2}
        height={hy * 2}
        fill="none"
        stroke="#000"
        strokeOpacity={0.35}
        strokeWidth={10}
      />
      <rect
        x={-hx - 6}
        y={-hy - 6}
        width={hx * 2 + 12}
        height={hy * 2 + 12}
        fill="none"
        stroke="#fff"
        strokeOpacity={0.08}
        strokeWidth={3}
      />
      {/* Head string and foot spot */}
      <line
        x1={marks.headStringX}
        y1={-hy}
        x2={marks.headStringX}
        y2={hy}
        stroke="#fff"
        strokeOpacity={0.07}
        strokeWidth={3}
      />
      <circle cx={marks.footSpot.x} cy={-marks.footSpot.y} r={5} fill="#fff" opacity={0.25} />
      {/* Pockets */}
      {pockets.map((p) => (
        <PocketShape key={p.id} pocket={p} r={r} />
      ))}
      {/* Diamonds */}
      {diamonds.map((d) => {
        const s = toSvg(d.position);
        const vertical = d.rail === 'head' || d.rail === 'foot';
        return (
          <path
            key={`${d.rail}-${d.index}`}
            d={diamondPath(s, vertical)}
            fill="var(--diamond)"
            opacity={0.85}
          />
        );
      })}
      {overlay !== undefined && <Overlays overlay={overlay} pockets={pockets} r={r} />}
      {/* Balls */}
      {balls.map((b) => {
        const s = toSvg(b);
        return (
          <Ball
            key={b.id}
            id={b.id}
            cx={s.x}
            cy={s.y}
            r={r}
            spin={((b.id * 37) % 60) - 30}
            {...(b.confidence !== undefined ? { confidence: b.confidence } : {})}
          />
        );
      })}
      {children}
      {onBallPointerDown !== undefined &&
        balls.map((b) => {
          const s = toSvg(b);
          return (
            <circle
              key={`hit-${b.id}`}
              cx={s.x}
              cy={s.y}
              r={r * 1.9}
              fill="transparent"
              style={{ cursor: 'grab', touchAction: 'none' }}
              data-hit={b.id}
              onPointerDown={(e) => {
                onBallPointerDown(b.id, e);
              }}
            />
          );
        })}
    </svg>
  );
}

function PocketShape({ pocket, r }: { pocket: Pocket; r: number }) {
  const out = { x: -pocket.inward.x, y: -pocket.inward.y };
  const depth = pocket.kind === 'corner' ? 70 : 60;
  const [ja, jb] = pocket.jaws;
  const poly = [
    ja,
    { x: ja.x + out.x * depth, y: ja.y + out.y * depth },
    { x: jb.x + out.x * depth, y: jb.y + out.y * depth },
    jb,
  ]
    .map((p) => `${p.x},${-p.y}`)
    .join(' ');
  const holeCentre = toSvg({
    x: pocket.mouth.x + out.x * r * (pocket.kind === 'corner' ? 1.25 : 1.05),
    y: pocket.mouth.y + out.y * r * (pocket.kind === 'corner' ? 1.25 : 1.05),
  });
  const holeR = pocket.width * (pocket.kind === 'corner' ? 0.56 : 0.5);
  return (
    <g data-pocket={pocket.id}>
      <polygon points={poly} fill="var(--pocket)" />
      <circle cx={holeCentre.x} cy={holeCentre.y} r={holeR + 6} fill="#1c1208" />
      <circle cx={holeCentre.x} cy={holeCentre.y} r={holeR} fill="url(#cv-pocket)" />
    </g>
  );
}

function diamondPath(c: Vec2, vertical: boolean): string {
  const a = vertical ? 7 : 13;
  const b = vertical ? 13 : 7;
  return `M ${c.x - a} ${c.y} L ${c.x} ${c.y - b} L ${c.x + a} ${c.y} L ${c.x} ${c.y + b} Z`;
}
