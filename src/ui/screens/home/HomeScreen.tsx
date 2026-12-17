import { useEffect, useMemo, useState } from 'react';
import { createTableSpec } from '../../../engine/index.ts';
import { runDeviceChecks, type DeviceCheck } from '../../app/deviceChecks.ts';
import { useSystemStore, type VisionStatus } from '../../app/stores/system.ts';
import { startVision } from '../../app/vision.ts';
import { Panel } from '../../components/Panel.tsx';
import { StatusRow } from '../../components/StatusRow.tsx';
import { TableSvg } from '../../table/TableSvg.tsx';
import { previewLayout } from './previewLayout.ts';
import styles from './HomeScreen.module.css';

const RAD = 180 / Math.PI;

export function HomeScreen() {
  const spec = useMemo(() => createTableSpec('9ft'), []);
  const { balls, overlay, geometry } = useMemo(() => previewLayout(spec), [spec]);
  const visionStatus = useSystemStore((s) => s.vision);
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
          <span className={styles.tag}>Renderer preview</span>
        </header>
        <div className={styles.table}>
          <TableSvg spec={spec} balls={balls} overlay={overlay} title="Table renderer preview" />
        </div>
        {/* TODO(stub:T-001): replace the roadmap strip with navigation once Sim Mode lands. */}
        <footer className={styles.bar}>
          <span className={styles.barLabel}>Next up</span>
          <span className={styles.chip}>Phase 1 · Sim Mode + shot engine</span>
          <span className={styles.chip}>Phase 2 · Calibration</span>
          <span className={styles.chip}>Phase 3 · Ball detection</span>
        </footer>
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
