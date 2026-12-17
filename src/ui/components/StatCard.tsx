import { useState, type ReactNode } from 'react';
import { Sheet } from '../kit/index.tsx';
import { Sparkline } from './Sparkline.tsx';
import s from './StatCard.module.css';

export interface StatCardProps {
  readonly title: string;
  readonly value: string;
  readonly unit?: string;
  readonly explanation: string;
  readonly n: number;
  /** false → greyed out (sample too small to trust). */
  readonly qualified: boolean;
  readonly trend: readonly number[];
  readonly secondary?: readonly { label: string; value: string }[];
  readonly source: 'S' | 'M';
  readonly info: ReactNode;
  readonly unavailable?: string;
}

export function StatCard(p: StatCardProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={s.card}
        data-dim={p.qualified ? undefined : ''}
        onClick={() => setOpen(true)}
      >
        <div className={s.head}>
          <span className={s.title}>{p.title}</span>
          <span className={s.badge}>{p.source === 'S' ? 'snapshot' : 'motion'}</span>
        </div>
        {p.unavailable !== undefined ? (
          <div className={s.unavailable}>{p.unavailable}</div>
        ) : (
          <>
            <div className={s.valueRow}>
              <span className={`num ${s.value}`}>{p.value}</span>
              {p.unit !== undefined && <span className={s.unit}>{p.unit}</span>}
            </div>
            <Sparkline values={p.trend} color={p.qualified ? 'var(--cyan)' : 'var(--text-faint)'} />
          </>
        )}
        <div className={s.foot}>
          <span className={s.explain}>{p.explanation}</span>
          <span className={`num ${s.n}`}>n={p.n}</span>
        </div>
        {p.secondary !== undefined && p.secondary.length > 0 && (
          <div className={s.secondary}>
            {p.secondary.map((x) => (
              <span key={x.label}>
                {x.label} <b className="num">{x.value}</b>
              </span>
            ))}
          </div>
        )}
      </button>
      {open && (
        <Sheet title={p.title} onClose={() => setOpen(false)}>
          <div className={s.info}>{p.info}</div>
          {!p.qualified && (
            <p className={s.warn}>
              Greyed out: not enough qualifying events yet for a reliable number.
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}
