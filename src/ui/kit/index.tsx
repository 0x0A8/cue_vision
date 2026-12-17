import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useNavigate } from 'react-router';
import s from './kit.module.css';

export function Button({
  variant,
  size,
  active,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'danger';
  size?: 's';
  active?: boolean;
}) {
  return (
    <button
      type="button"
      {...rest}
      className={className !== undefined ? `${s.btn} ${className}` : s.btn}
      data-variant={variant}
      data-size={size}
      data-active={active === true ? '' : undefined}
    />
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className={s.seg} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={s.segItem}
          data-on={o.value === value ? '' : undefined}
          onClick={() => {
            onChange(o.value);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className={s.field}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={s.input} />;
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <input
      className={s.input}
      type="number"
      inputMode="decimal"
      value={Number.isFinite(value) ? value : ''}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (Number.isFinite(v)) onChange(v);
      }}
    />
  );
}

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <div className={s.backdrop} onClick={onClose} />
      <aside className={s.sheet} role="dialog" aria-label={title}>
        <header className={s.sheetHead}>
          <h2 className={s.sheetTitle}>{title}</h2>
          <Button variant="ghost" size="s" onClick={onClose} aria-label="Close">
            ✕
          </Button>
        </header>
        <div className={s.sheetBody}>{children}</div>
      </aside>
    </>
  );
}

export function ScreenHeader({
  title,
  back = '/',
  right,
}: {
  title: string;
  back?: string | null;
  right?: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <header className={s.header}>
      {back !== null && (
        <Button
          variant="ghost"
          size="s"
          aria-label="Back"
          onClick={() => {
            void navigate(back);
          }}
        >
          ‹ Back
        </Button>
      )}
      <h1 className={s.headerTitle}>{title}</h1>
      {right !== undefined && <div className={s.headerRight}>{right}</div>}
    </header>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return <div className={s.screen}>{children}</div>;
}

export function Scroll({ children }: { children: ReactNode }) {
  return <div className={s.scroll}>{children}</div>;
}

export function Dot({ color }: { color: string }) {
  return <span className={s.dot} style={{ background: color, boxShadow: `0 0 8px ${color}` }} />;
}
