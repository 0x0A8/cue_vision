import { describe, expect, it } from 'vitest';
import {
  add,
  angleBetween,
  cross,
  distance,
  dot,
  length,
  normalize,
  perp,
  rotate,
  scale,
  sub,
  vec,
} from './vec2.ts';

describe('vec2', () => {
  it('does arithmetic', () => {
    expect(add(vec(1, 2), vec(3, 4))).toEqual({ x: 4, y: 6 });
    expect(sub(vec(1, 2), vec(3, 4))).toEqual({ x: -2, y: -2 });
    expect(scale(vec(1, -2), 3)).toEqual({ x: 3, y: -6 });
    expect(dot(vec(1, 2), vec(3, 4))).toBe(11);
    expect(cross(vec(1, 0), vec(0, 1))).toBe(1);
    expect(length(vec(3, 4))).toBe(5);
    expect(distance(vec(1, 1), vec(4, 5))).toBe(5);
    expect(perp(vec(1, 0))).toEqual({ x: -0, y: 1 });
  });

  it('normalizes and rejects zero', () => {
    const n = normalize(vec(0, 5));
    expect(n).toEqual({ x: 0, y: 1 });
    expect(() => normalize(vec(0, 0))).toThrow();
  });

  it('measures angles accurately near 0 and π', () => {
    expect(angleBetween(vec(1, 0), vec(0, 2))).toBeCloseTo(Math.PI / 2);
    expect(angleBetween(vec(1, 0), vec(-1, 0))).toBeCloseTo(Math.PI);
    expect(angleBetween(vec(0.1, 0.1), vec(0.1, 0.1))).toBe(0);
    expect(angleBetween(vec(1, 0), vec(1, 1e-9))).toBeCloseTo(1e-9, 15);
    expect(angleBetween(vec(1e8, 1), vec(1e8, 1))).toBe(0);
  });
});

describe('rotate', () => {
  it('rotates counter-clockwise', () => {
    const r = rotate({ x: 1, y: 0 }, Math.PI / 2);
    expect(r.x).toBeCloseTo(0);
    expect(r.y).toBeCloseTo(1);
  });
});
