import { describe, expect, it } from 'vitest';
import { createTableSpec } from '../table/spec.ts';
import { recommendBreak } from './break.ts';

describe('recommendBreak', () => {
  it('returns the fixed break card on the head string', () => {
    const table = createTableSpec('8ft');
    const card = recommendBreak(table);
    expect(card.kind).toBe('break');
    expect(card.cueBall).toEqual({ x: -table.length / 4, y: 0 });
    expect(card.speed).toEqual({ class: 'firm', mps: 3.6 });
    expect(card.tip).toEqual({ offset: 0, label: 'center' });
    expect(card.text).toContain('head string');
    expect(recommendBreak(table, { firm: 5 }).speed.mps).toBe(5);
  });
});
