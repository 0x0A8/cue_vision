import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { runDeviceChecks, type DeviceCheck } from '../../app/deviceChecks.ts';
import { useSystemStore, type VisionStatus } from '../../app/stores/system.ts';
import { useSettings } from '../../app/stores/settings.ts';
import { startVision } from '../../app/vision.ts';
import { Panel } from '../../components/Panel.tsx';
import { StatusRow } from '../../components/StatusRow.tsx';
import { TableSvg } from '../../table/TableSvg.tsx';
import { useSession } from '../../app/stores/session.ts';
import { MENU, type MenuEntry } from './menu.ts';
import { previewLayout } from './previewLayout.ts';
import styles from './HomeScreen.module.css';

const RAD = 180 / Math.PI;

export function HomeScreen() {
  const spec = useSettings((st) => st.table);
  const { balls, overlay, geometry } = useMemo(() => previewLayout(spec), [spec]);
  const visionStatus = useSystemStore((s) => s.vision);
  const hasSession = useSession((s) => s.session !== null);
  const tiles: readonly MenuEntry[] = hasSession
    ? [
        { to: '/play', label: 'Resume', hint: 'Back to the table', primary: true },
        ...MENU.map((m) => ({ ...m, primary: false })),
      ]
    : MENU;
  const [checks, setChecks] = useState<DeviceCheck[]>([]);

  useEffect(() => {
    startVision();
    let alive = true;
    const refresh = (): void => {
      void runDeviceChecks().then((c) => {
        if (alive) setChecks(c);
      });
    };
    refresh();
    const t = window.setInterval(refresh, 4000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  return (
    <div className={styles.screen}>
      <main className={styles.tableArea}>
        <header className={styles.brand}>
          <span className={styles.brandDot} />
          <span className={styles.wordmark}>CUE VISION</span>
          <span className={styles.tag}>On-device · offline</span>
        </header>
        <div className={styles.table}>
          <TableSvg spec={spec} balls={balls} overlay={overlay} title="Table renderer preview" />
        </div>
        <nav className={styles.menu}>
          {tiles.map((m) => (
            <Link
              key={m.to}
              to={m.to}
              className={styles.tile}
              data-primary={m.primary === true ? '' : undefined}
            >
              <span className={styles.tileLabel}>{m.label}</span>
              <span className={styles.tileHint}>{m.hint}</span>
            </Link>
          ))}
        </nav>
      </main>
      <aside className={styles.side}>
        <Panel title="Shot geometry" accent>
          <div className={styles.bigRow}>
            <span className={`num ${styles.big}`}>{(geometry.cutAngle * RAD).toFixed(0)}°</span>
            <span className={styles.bigLabel}>cut on the 5</span>
          </div>
          <div className={styles.kv}>
            <span>Cue to contact</span>
            <span className="num">{(geometry.cueDistance / 1000).toFixed(2)} m</span>
            <span>Object to pocket</span>
            <span className="num">{(geometry.objectDistance / 1000).toFixed(2)} m</span>
          </div>
        </Panel>
        <Panel title="Device check">
          <ul className={styles.checks}>
            <VisionRow status={visionStatus} />
            {checks.map((c) => (
              <StatusRow key={c.id} label={c.label} level={c.level} detail={c.detail} />
            ))}
          </ul>
        </Panel>
        <p className={styles.privacy}>Camera frames never leave this device.</p>
      </aside>
    </div>
  );
}

function VisionRow({ status }: { status: VisionStatus }) {
  switch (status.state) {
    case 'idle':
    case 'loading':
      return <StatusRow label="Vision engine" level="pending" detail="Loading OpenCV…" />;
    case 'error':
      return <StatusRow label="Vision engine" level="fail" detail={status.message} />;
    case 'ready': {
      const { caps, initMs } = status;
      const ok = caps.aruco && caps.arucoSelfTest === 'pass' && caps.missing.length === 0;
      const detail = ok
        ? `OpenCV ${caps.version} · ArUco ✓ · ${Math.round(initMs)} ms`
        : `OpenCV ${caps.version} · missing: ${caps.missing.join(', ') || 'ArUco self-test'}`;
      return <StatusRow label="Vision engine" level={ok ? 'ok' : 'fail'} detail={detail} />;
    }
  }
}
