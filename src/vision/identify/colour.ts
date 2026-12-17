/** Colour helpers for identification: sRGB decoding and CIE L*a*b* (D65) from linear RGB. */

/** 8-bit sRGB → linear, as a lookup table. */
export const SRGB_TO_LINEAR: Float32Array = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const s = i / 255;
    t[i] = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }
  return t;
})();

export interface Lab {
  readonly L: number;
  readonly a: number;
  readonly b: number;
}

const XN = 0.95047;
const ZN = 1.08883;
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

function f(t: number): number {
  return t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116;
}

/**
 * Linear RGB (white = 1, 1, 1) → L*a*b* relative to D65. Values above 1 (highlights) are
 * allowed and give L* > 100.
 */
export function linearToLab(r: number, g: number, b: number): Lab {
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / XN;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / ZN;
  const fx = f(Math.max(0, x));
  const fy = f(Math.max(0, y));
  const fz = f(Math.max(0, z));
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/** Relative luminance of linear RGB. */
export function luminance(r: number, g: number, b: number): number {
  return 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
}
