import type { ReactNode } from 'react';
import styles from './Panel.module.css';

export function Panel({
  title,
  children,
  accent,
}: {
  title?: string;
  children: ReactNode;
  accent?: boolean;
}) {
  return (
    <section className={styles.panel} data-accent={accent === true ? '' : undefined}>
      {title !== undefined && <h2 className={styles.title}>{title}</h2>}
      {children}
    </section>
  );
}
