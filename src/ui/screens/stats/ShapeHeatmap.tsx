import type { HexBin, TableSpec } from '../../../engine/index.ts';
import { TableSvg } from '../../table/TableSvg.tsx';

function hexPoints(cx: number, cy: number, size: number): string {
  const pts: string[] = [];
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 30) * Math.PI) / 180;
    pts.push(`${(cx + size * Math.cos(a)).toFixed(1)},${(cy + size * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

/** Cue-ball rest positions, hex-binned, coloured by mean shape quality (magenta → cyan). */
export function ShapeHeatmap({
  table,
  bins,
  spacing = 100,
}: {
  table: TableSpec;
  bins: readonly HexBin[];
  spacing?: number;
}) {
  const size = spacing / Math.sqrt(3);
  return (
    <TableSvg spec={table} balls={[]} title="Shape heatmap">
      <g pointerEvents="none">
        {bins.map((b) => (
          <polygon
            key={`${String(b.q)},${String(b.r)}`}
            points={hexPoints(b.x, -b.y, size * 0.96)}
            fill={`color-mix(in oklab, var(--cyan) ${Math.round(b.mean * 100)}%, var(--magenta))`}
            fillOpacity={Math.min(0.9, 0.3 + b.count * 0.12)}
          >
            <title>{`${String(Math.round(b.mean * 100))}% · n=${String(b.count)}`}</title>
          </polygon>
        ))}
      </g>
    </TableSvg>
  );
}
