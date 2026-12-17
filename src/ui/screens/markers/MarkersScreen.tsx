import { Panel } from '../../components/Panel.tsx';
import { Screen, ScreenHeader, Scroll } from '../../kit/index.tsx';
import s from './MarkersScreen.module.css';

const BASE = import.meta.env.BASE_URL;

export function MarkersScreen() {
  return (
    <Screen>
      <ScreenHeader title="Calibration markers" />
      <Scroll>
        <div className={s.grid}>
          <Panel title="1 · Print" accent>
            <div className={s.links}>
              <a
                className={s.link}
                href={`${BASE}markers/cue-vision-markers-letter.pdf`}
                target="_blank"
                rel="noreferrer"
              >
                US Letter PDF
              </a>
              <a
                className={s.link}
                href={`${BASE}markers/cue-vision-markers-a4.pdf`}
                target="_blank"
                rel="noreferrer"
              >
                A4 PDF
              </a>
            </div>
            <ul className={s.list}>
              <li>
                Print page 1 at <b>100% / "Actual size"</b>. Turn off "Fit to page".
              </li>
              <li>
                Measure the bar: it must be exactly <b>10 cm</b>.
              </li>
              <li>
                <b>Matte</b> paper or card stock. No glossy paper or lamination (glare).
              </li>
              <li>Cut along the dashed lines. Optional: glue onto thin cardboard to keep flat.</li>
            </ul>
          </Panel>
          <Panel title="2 · Place">
            <svg viewBox="0 0 220 120" className={s.diagram} aria-label="Marker placement diagram">
              <rect x="10" y="10" width="200" height="100" rx="8" fill="#4a2814" />
              <rect x="22" y="22" width="176" height="76" fill="var(--felt)" />
              {[
                [22, 22],
                [110, 22],
                [198, 22],
                [22, 98],
                [110, 98],
                [198, 98],
              ].map(([x, y]) => (
                <circle key={`${x}-${y}`} cx={x} cy={y} r="5" fill="#000" />
              ))}
              {[
                { id: 0, x: 44, y: 16, dir: -1 },
                { id: 1, x: 176, y: 16, dir: 1 },
                { id: 2, x: 176, y: 104, dir: 1 },
                { id: 3, x: 44, y: 104, dir: -1 },
              ].map((m) => (
                <g key={m.id}>
                  <path
                    d={`M ${m.x - 3} ${m.y - 2} L ${m.x} ${m.y} L ${m.x - 3} ${m.y + 2} Z`}
                    fill="var(--diamond)"
                    transform={m.dir < 0 ? `rotate(180 ${m.x} ${m.y})` : undefined}
                  />
                  <rect
                    x={m.dir < 0 ? m.x - 15 : m.x + 1}
                    y={m.y - 4}
                    width="14"
                    height="8"
                    fill="#fff"
                  />
                  <text
                    x={m.dir < 0 ? m.x - 8 : m.x + 8}
                    y={m.y + 3}
                    fontSize="7"
                    fontWeight="700"
                    textAnchor="middle"
                    fill="#000"
                  >
                    {m.id}
                  </text>
                </g>
              ))}
              <text
                x="4"
                y="64"
                fontSize="7"
                fill="var(--text-dim)"
                transform="rotate(-90 4 64)"
                textAnchor="middle"
              >
                HEAD (break)
              </text>
            </svg>
            <ul className={s.list}>
              <li>Stand at the head end (where you break). Left/right are your left/right.</li>
              <li>
                Left rail: <b>0</b> near you, <b>1</b> far end. Right rail: <b>3</b> near you,{' '}
                <b>2</b> far end.
              </li>
              <li>
                Touch each card's <b>tip</b> to the centre of the <b>first diamond</b> from the
                corner, card pointing to the corner pocket, edges parallel to the rail.
              </li>
              <li>The square's rotation doesn't matter; the card number does.</li>
            </ul>
          </Panel>
          <Panel title="3 · Tape">
            <ul className={s.list}>
              <li>
                Low-tack <b>painter's tape</b> (blue/green masking). Not duct tape, clear tape or
                Blu-Tack.
              </li>
              <li>A rolled loop under the label band and under the far end works best.</li>
              <li>Never cover the black square or its white border. Keep the card flat.</li>
              <li>If a card gets knocked, the app re-locates it or asks you to put it back.</li>
            </ul>
          </Panel>
        </div>
      </Scroll>
    </Screen>
  );
}
