import { useState } from 'react';
import type { PlayerId } from '../../../engine/index.ts';
import type { NextRackProposal } from '../../../game/index.ts';
import { Button, Dot } from '../../kit/index.tsx';
import s from './PlayScreen.module.css';

/** Between racks: who plays and who breaks. One tap to confirm (SPEC §8.2). */
export function NextRackCard({
  proposal,
  winnerText,
  nameOf,
  colorOf,
  onConfirm,
  onRespot,
}: {
  proposal: NextRackProposal;
  winnerText: string;
  nameOf: (id: PlayerId) => string;
  colorOf: (id: PlayerId) => string;
  onConfirm: (breakerId: PlayerId) => void;
  onRespot: (() => void) | null;
}) {
  const [breaker, setBreaker] = useState<PlayerId>(proposal.breakerId);
  return (
    <div className={s.nextCard} role="dialog" aria-label="Next rack">
      <span className={s.groupLabel}>{winnerText}</span>
      <h2 className={s.nextTitle}>
        {proposal.reRackOf !== null ? 'Re-rack' : `Rack ${String(proposal.index + 1)}`}
      </h2>
      <span className={s.groupLabel}>Breaks (tap to change)</span>
      <div className={s.row}>
        {proposal.playerIds.map((id) => (
          <Button
            key={id}
            active={breaker === id}
            onClick={() => {
              setBreaker(id);
            }}
          >
            <Dot color={colorOf(id)} /> {nameOf(id)}
          </Button>
        ))}
      </div>
      {proposal.upNext.length > 0 && (
        <p className={s.hint}>Up next: {proposal.upNext.map(nameOf).join(' v ')}</p>
      )}
      <div className={s.row}>
        <Button
          variant="primary"
          onClick={() => {
            onConfirm(breaker);
          }}
        >
          Rack ’em
        </Button>
        {onRespot !== null && <Button onClick={onRespot}>Spot the 8 instead</Button>}
      </div>
    </div>
  );
}
