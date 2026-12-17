import type { CheckLevel } from '../app/deviceChecks.ts';
import styles from './StatusRow.module.css';

export function StatusRow({
  label,
  level,
  detail,
}: {
  label: string;
  level: CheckLevel;
  detail: string;
}) {
  return (
    <li className={styles.row} data-level={level}>
      <span className={styles.dot} aria-hidden />
      <span className={styles.label}>{label}</span>
      <span className={styles.detail}>{detail}</span>
    </li>
  );
}
