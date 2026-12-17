import { describe, expect, it } from 'vitest';
import type { SevenStats, StatResult } from '../../../engine/index.ts';
import { statCards } from './statCards.ts';

const r = (value: number | null, n: number, extra: Partial<StatResult> = {}): StatResult => ({
  value,
  n,
  qualified: n >= 20,
  secondary: {},
  trend: [],
  ...extra,
});

const stats: SevenStats = {
  potPct: r(0.62, 40, { ci: { lo: 0.5, hi: 0.72 }, secondary: { ballsPerShot: 0.7 } }),
  shape: { ...r(0.55, 30, { secondary: { last: 0.8 } }), heatmap: [] },
  aimError: r(null, 0),
  runout: r(0.2, 5),
  sellout: r(0.1, 12),
  breakSpread: r(312, 11, { secondary: { ballsMadePerBreak: 1.2 } }),
  winRate: {
    ...r(0.6, 10, { secondary: { wins: 6, losses: 4 } }),
    byOpponent: {},
    breaking: r(0.7, 5),
    notBreaking: r(0.5, 5),
    byFormat: { singles: r(0.6, 10), doubles: r(null, 0), rotation: r(null, 0) },
    byPartner: {},
  },
};

describe('statCards', () => {
  it('maps the seven stats with units and secondary values', () => {
    const cards = statCards(stats);
    expect(cards.map((c) => c.key)).toEqual([
      'potPct',
      'shape',
      'aimError',
      'runout',
      'sellout',
      'breakSpread',
      'winRate',
    ]);
    expect(cards[0]?.value).toBe('62');
    expect(cards[0]?.secondary.map((s) => s.value)).toEqual(['0.70', '95% CI 50–72%']);
    expect(cards[2]?.unavailable).toContain('motion');
    expect(cards[5]?.value).toBe('31.2');
    expect(cards[6]?.secondary[0]).toEqual({ label: 'W', value: '6' });
    expect(cards[3]?.qualified).toBe(false);
  });
});
