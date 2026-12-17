import type { BreakCard, Recommendation } from '../../engine/index.ts';
import { POCKET_LABEL } from './pocketLabel.ts';
import { TipIcon } from './TipIcon.tsx';
import s from './RecCard.module.css';

export function RecCard({
  rec,
  pending,
  hasCue,
  emptyText = 'No makeable shot. Try ball in hand or move a ball.',
}: {
  rec: Recommendation | undefined;
  pending: boolean;
  hasCue: boolean;
  emptyText?: string;
}) {
  if (rec === undefined) {
    return (
      <div className={s.card} data-pending={pending ? '' : undefined}>
        <p className={s.none}>
          {!hasCue
            ? 'Put the cue ball on the table (tap it in the tray).'
            : pending
              ? 'Thinking…'
              : emptyText}
        </p>
      </div>
    );
  }
  return (
    <div className={s.card} data-pending={pending ? '' : undefined}>
      <div className={s.bigRow}>
        <span className={`num ${s.big}`}>{Math.round(rec.pMake * 100)}%</span>
        <span className={s.target}>
          {rec.targetBall} → {POCKET_LABEL[rec.pocket]}
        </span>
      </div>
      <div className={s.facts}>
        <Fact label="Cut" value={`${rec.cutAngleDeg.toFixed(0)}°`} />
        <Fact label="Speed" value={rec.speed.class} />
        <Fact label="Shot" value={rec.option} />
        <Fact label="Scratch" value={`${Math.round(rec.scratchRisk * 100)}%`} />
        <Fact label="Leave" value={`${Math.round(rec.leaveBestP * 100)}%`} />
        <div className={s.tip}>
          <TipIcon offset={rec.tip.offset} size={40} />
          <span>{rec.tip.label}</span>
        </div>
      </div>
      <p className={s.reason}>{rec.reasoning}</p>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className={s.fact}>
      <span className={s.factLabel}>{label}</span>
      <span className={`num ${s.factValue}`}>{value}</span>
    </div>
  );
}

export function BreakCardView({ card }: { card: BreakCard }) {
  return (
    <div className={s.card}>
      <div className={s.bigRow}>
        <span className={`num ${s.big}`}>BREAK</span>
      </div>
      <div className={s.facts}>
        <Fact label="Speed" value={`${card.speed.class} · ${card.speed.mps.toFixed(1)} m/s`} />
        <div className={s.tip}>
          <TipIcon offset={card.tip.offset} size={40} />
          <span>{card.tip.label}</span>
        </div>
      </div>
      <p className={s.reason}>{card.text}</p>
    </div>
  );
}
