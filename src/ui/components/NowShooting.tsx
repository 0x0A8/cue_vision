import s from './NowShooting.module.css';

export function NowShooting({
  name,
  color,
  label = 'Now shooting',
}: {
  name: string;
  color: string;
  label?: string;
}) {
  return (
    <div className={s.badge} style={{ ['--pc' as string]: color }}>
      <span className={s.dot} />
      <span className={s.label}>{label}</span>
      <span className={s.name}>{name}</span>
    </div>
  );
}
