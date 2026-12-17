// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createTableSpec } from '../../engine/index.ts';
import { previewLayout } from '../screens/home/previewLayout.ts';
import { Ball } from './Ball.tsx';
import { ballStyle, stripeBandPath } from './ballStyle.ts';
import { TableSvg } from './TableSvg.tsx';

afterEach(cleanup);

describe('ballStyle', () => {
  it('distinguishes cue, solids, stripes and the 8', () => {
    expect(ballStyle(0)).toEqual({ base: 'var(--ball-white)', band: null, showNumber: false });
    expect(ballStyle(3)).toEqual({ base: 'var(--ball-red)', band: null, showNumber: true });
    expect(ballStyle(11)).toEqual({
      base: 'var(--ball-white)',
      band: 'var(--ball-red)',
      showNumber: true,
    });
    expect(ballStyle(8).base).toBe('var(--ball-black)');
  });

  it('builds a closed band path whose corners lie on the circle', () => {
    const d = stripeBandPath(10, 6);
    expect(d.startsWith('M -8.000 -6.000')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
  });
});

describe('<Ball>', () => {
  const inSvg = (el: React.ReactElement) => render(<svg>{el}</svg>).container;

  it('draws a stripe band and number for stripes', () => {
    const c = inSvg(<Ball id={9} cx={0} cy={0} r={28} />);
    expect(c.querySelector('[data-part="stripe"]')).not.toBeNull();
    expect(c.textContent).toBe('9');
  });

  it('draws no number on the cue ball and no stripe on solids', () => {
    expect(inSvg(<Ball id={0} cx={0} cy={0} r={28} />).textContent).toBe('');
    expect(
      inSvg(<Ball id={4} cx={0} cy={0} r={28} />).querySelector('[data-part="stripe"]'),
    ).toBeNull();
  });

  it('flags low-confidence identification', () => {
    const c = inSvg(<Ball id={12} cx={0} cy={0} r={28} confidence={0.4} />);
    expect(c.querySelector('[data-part="low-confidence"]')).not.toBeNull();
    expect(
      inSvg(<Ball id={12} cx={0} cy={0} r={28} confidence={0.9} />).querySelector(
        '[data-part="low-confidence"]',
      ),
    ).toBeNull();
  });
});

describe('<TableSvg>', () => {
  it('renders pockets, balls and the recommendation overlay', () => {
    const spec = createTableSpec('8ft');
    const { balls, overlay } = previewLayout(spec);
    const { container } = render(<TableSvg spec={spec} balls={balls} overlay={overlay} />);
    expect(container.querySelectorAll('[data-pocket]')).toHaveLength(6);
    expect(container.querySelectorAll('[data-ball]')).toHaveLength(balls.length);
    for (const part of ['aim-line', 'ghost', 'cue-path', 'pocket-glow']) {
      expect(container.querySelector(`[data-part="${part}"]`)).not.toBeNull();
    }
  });

  it('flips table y to SVG y (table +y is drawn upwards)', () => {
    const spec = createTableSpec('9ft');
    const { container } = render(<TableSvg spec={spec} balls={[{ id: 1, x: 100, y: 200 }]} />);
    const g = container.querySelector('[data-ball="1"]');
    expect(g?.getAttribute('transform')).toBe('translate(100.00 -200.00)');
  });
});
