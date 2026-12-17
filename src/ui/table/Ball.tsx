import { memo } from 'react';
import type { BallId } from '../../engine/index.ts';
import { ballStyle, stripeBandPath } from './ballStyle.ts';

export interface BallProps {
  readonly id: BallId;
  /** SVG-space centre (already converted from table coordinates). */
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  /** 0..1 identification confidence; below 0.6 shows an amber "?" halo. */
  readonly confidence?: number;
  /** Rotation of the stripe/number in degrees, for a less uniform look. */
  readonly spin?: number;
}

/** Glossy SVG pool ball. Shared gradients/filters live in <TableDefs>. */
export const Ball = memo(function Ball({ id, cx, cy, r, confidence = 1, spin = 0 }: BallProps) {
  const s = ballStyle(id);
  const lowConfidence = confidence < 0.6;
  return (
    <g transform={`translate(${cx.toFixed(2)} ${cy.toFixed(2)})`} data-ball={id}>
      <ellipse
        cx={r * 0.16}
        cy={r * 0.22}
        rx={r * 1.02}
        ry={r * 0.96}
        fill="#000"
        opacity={0.45}
        filter="url(#cv-soft-shadow)"
      />
      <g transform={`rotate(${spin})`}>
        <circle r={r} fill={s.base} />
        {s.band !== null && (
          <path d={stripeBandPath(r, r * 0.52)} fill={s.band} data-part="stripe" />
        )}
        {s.showNumber && (
          <>
            <circle r={r * 0.47} fill="var(--ball-white)" />
            <text
              y={r * 0.02}
              textAnchor="middle"
              dominantBaseline="central"
              fontFamily="var(--font-num)"
              fontWeight={700}
              fontSize={r * (id >= 10 ? 0.52 : 0.62)}
              fill="#111"
            >
              {id}
            </text>
          </>
        )}
      </g>
      <circle r={r} fill="url(#cv-ball-shade)" />
      <ellipse
        cx={-r * 0.36}
        cy={-r * 0.4}
        rx={r * 0.26}
        ry={r * 0.17}
        transform={`rotate(-35 ${-r * 0.36} ${-r * 0.4})`}
        fill="#fff"
        opacity={0.75}
      />
      {lowConfidence && (
        <>
          <circle
            r={r * 1.35}
            fill="none"
            stroke="var(--warning)"
            strokeWidth={r * 0.1}
            strokeDasharray={`${r * 0.35} ${r * 0.25}`}
            data-part="low-confidence"
          />
          <text
            x={r * 1.1}
            y={-r * 1.1}
            fontFamily="var(--font-num)"
            fontWeight={700}
            fontSize={r * 0.9}
            fill="var(--warning)"
          >
            ?
          </text>
        </>
      )}
    </g>
  );
});
