import type { SevenStats, StatResult } from '../../../engine/index.ts';

export interface CardModel {
  readonly key: keyof SevenStats;
  readonly title: string;
  readonly value: string;
  readonly unit?: string;
  readonly explanation: string;
  readonly n: number;
  readonly qualified: boolean;
  readonly trend: readonly number[];
  readonly secondary: readonly { label: string; value: string }[];
  readonly source: 'S' | 'M';
  readonly info: readonly string[];
  readonly unavailable?: string;
}

const pct = (v: number | null): string => (v === null ? '–' : `${Math.round(v * 100)}`);
const fix = (v: number | null, d = 1): string => (v === null ? '–' : v.toFixed(d));
const ciText = (r: StatResult): string | null =>
  r.ci === undefined ? null : `95% CI ${pct(r.ci.lo)}–${pct(r.ci.hi)}%`;

function base(r: StatResult) {
  return { n: r.n, qualified: r.qualified, trend: r.trend.map((p) => p.value) };
}

/** Pure mapping from the stats engine to the seven dashboard cards (docs/SPEC.md §11). */
export function statCards(s: SevenStats): CardModel[] {
  const cards: CardModel[] = [
    {
      key: 'potPct',
      title: 'Pot %',
      value: pct(s.potPct.value),
      unit: '%',
      explanation: 'Non-break shots that pocketed a legal ball',
      ...base(s.potPct),
      secondary: [
        { label: 'balls/shot', value: fix(s.potPct.secondary['ballsPerShot'] ?? null, 2) },
        ...(ciText(s.potPct) !== null ? [{ label: '', value: ciText(s.potPct) ?? '' }] : []),
      ],
      source: 'S',
      info: [
        'made ÷ shots, over your non-break shots.',
        'A shot is made when it pockets a ball you were allowed to hit, without a scratch or a foul you flagged.',
        'Safeties count as misses: the app cannot know you meant to miss.',
        'The interval is a 95% Wilson interval.',
      ],
    },
    {
      key: 'shape',
      title: 'Shape',
      value: pct(s.shape.value),
      unit: '%',
      explanation: 'Your best make chance on the next shot',
      ...base(s.shape),
      secondary: [{ label: 'last', value: `${pct(s.shape.secondary['last'] ?? null)}%` }],
      source: 'S',
      info: [
        'After every shot where you kept the table, the engine finds the best make probability among your next legal balls, using your aim precision σ at the time.',
        'The card shows the mean. 100% would mean you always left yourself a hanger.',
        'The heatmap below shows where your cue ball stopped, coloured by that value.',
      ],
    },
    {
      key: 'aimError',
      title: 'Aim error',
      value: fix(s.aimError.value),
      unit: '°',
      explanation: 'Mean signed cut error (+ = overcut)',
      ...base(s.aimError),
      secondary: [
        { label: 'SD', value: `${fix(s.aimError.secondary['sd'] ?? null)}°` },
        { label: 'excluded', value: String(s.aimError.secondary['excluded'] ?? 0) },
      ],
      source: 'M',
      info: [
        'Measured from the object ball’s initial direction compared with the direction to the pocket (motion tracking).',
        'Positive means you overcut (hit it too thin), negative undercut.',
        'SD is your shot-to-shot precision. Errors beyond 6° are treated as safeties or misreads and excluded.',
      ],
    },
    {
      key: 'runout',
      title: 'Run-out',
      value: pct(s.runout.value),
      unit: '%',
      explanation: 'Open-table turns you converted to a win',
      ...base(s.runout),
      secondary: ciText(s.runout) !== null ? [{ label: '', value: ciText(s.runout) ?? '' }] : [],
      source: 'S',
      info: [
        'Opportunity: a turn starting with an open table or your full group on the table, and no clusters.',
        'Conversion: you win the rack in that same turn.',
      ],
    },
    {
      key: 'sellout',
      title: 'Sell-out',
      value: pct(s.sellout.value),
      unit: '%',
      explanation: 'Misses that left the opponent an easy shot',
      ...base(s.sellout),
      secondary: [],
      source: 'S',
      info: [
        'For each turn that ended on a clean miss: did the next shooter have a shot of at least 70% (with their σ)?',
        'Lower is better. Not shown in solo practice.',
      ],
    },
    {
      key: 'breakSpread',
      title: 'Break spread',
      value: s.breakSpread.value === null ? '–' : (s.breakSpread.value / 10).toFixed(1),
      unit: 'cm',
      explanation: 'Mean distance between neighbouring balls after the break',
      ...base(s.breakSpread),
      secondary: [
        {
          label: 'balls/break',
          value: fix(s.breakSpread.secondary['ballsMadePerBreak'] ?? null),
        },
      ],
      source: 'S',
      info: [
        'After each of your breaks: for every ball, the distance to its nearest neighbour, averaged.',
        'Bigger means a better spread.',
      ],
    },
    {
      key: 'winRate',
      title: 'Win rate',
      value: pct(s.winRate.value),
      unit: '%',
      explanation: 'Racks won (solo excluded)',
      ...base(s.winRate),
      secondary: [
        { label: 'W', value: String(s.winRate.secondary['wins'] ?? 0) },
        { label: 'L', value: String(s.winRate.secondary['losses'] ?? 0) },
        { label: 'breaking', value: `${pct(s.winRate.breaking.value)}%` },
        { label: 'not', value: `${pct(s.winRate.notBreaking.value)}%` },
      ],
      source: 'S',
      info: [
        'Finished racks with a winner, singles, doubles (team result) and rotation.',
        'Breaking means your side broke that rack.',
      ],
    },
  ];
  return cards.map((c) =>
    c.n === 0 && c.key === 'aimError'
      ? { ...c, unavailable: 'Needs motion tracking (phase 6) shots.' }
      : c,
  );
}
