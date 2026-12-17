import type { TableSpec } from '../table/spec.ts';
import { GRAVITY_MM_S2, MAX_TIP_OFFSET, NATURAL_ROLL_TIP, type ShotOption } from './constants.ts';

/**
 * Straight-line (1D) ball motion of SPEC §7.3, used for the cue ball's travel to contact and
 * the object ball's travel to the pocket. Spin is the rolling-equivalent velocity w (w = v is
 * natural roll). Speeds in mm/s, distances in mm.
 */

interface SlidePhase {
  /** +1: v > w (ball decelerates), −1: v < w (overspin accelerates it), 0: already rolling. */
  readonly sgn: 1 | -1 | 0;
  /** Distance covered while sliding. */
  readonly distance: number;
  /** Speed when rolling starts, (5v + 2w)/7. */
  readonly rollSpeed: number;
}

function slidePhase(v: number, w: number, muSlideG: number): SlidePhase {
  const u = v - w;
  if (Math.abs(u) <= 1e-9 * Math.abs(v)) return { sgn: 0, distance: 0, rollSpeed: v };
  const sgn = u > 0 ? 1 : -1;
  const tr = (2 * Math.abs(u)) / (7 * muSlideG);
  return {
    sgn,
    distance: v * tr - 0.5 * sgn * muSlideG * tr * tr,
    rollSpeed: (5 * v + 2 * w) / 7,
  };
}

const slideDecel = (table: TableSpec): number => table.cloth.muSlide * GRAVITY_MM_S2;
const rollDecel = (table: TableSpec): number => table.cloth.muRoll * GRAVITY_MM_S2;

/** Initial rolling-equivalent spin for a strike at speed V with tip offset b: w₀ = (5/2)·b·V. */
export const strikeSpin = (strikeSpeed: number, tipOffset: number): number =>
  2.5 * tipOffset * strikeSpeed;

export interface ContactState {
  /** Speed at contact, mm/s. */
  readonly speed: number;
  /** Rolling-equivalent spin at contact, mm/s (negative = backspin). */
  readonly spin: number;
}

/** Speed and spin after travelling `distance` from a strike (V, b); null if the ball stops first. */
export function contactState(
  strikeSpeed: number,
  tipOffset: number,
  distance: number,
  table: TableSpec,
): ContactState | null {
  const a = slideDecel(table);
  const w0 = strikeSpin(strikeSpeed, tipOffset);
  const ph = slidePhase(strikeSpeed, w0, a);
  if (distance <= ph.distance) {
    const disc = Math.max(0, strikeSpeed * strikeSpeed - 2 * ph.sgn * a * distance);
    const t = (2 * distance) / (strikeSpeed + Math.sqrt(disc));
    return { speed: strikeSpeed - ph.sgn * a * t, spin: w0 + ph.sgn * 2.5 * a * t };
  }
  const v2 = ph.rollSpeed * ph.rollSpeed - 2 * rollDecel(table) * (distance - ph.distance);
  if (v2 <= 0) return null;
  const v = Math.sqrt(v2);
  return { speed: v, spin: v };
}

/** Total straight-line distance a struck ball covers before stopping. */
export function straightTravel(strikeSpeed: number, tipOffset: number, table: TableSpec): number {
  const ph = slidePhase(strikeSpeed, strikeSpin(strikeSpeed, tipOffset), slideDecel(table));
  return ph.distance + (ph.rollSpeed * ph.rollSpeed) / (2 * rollDecel(table));
}

/**
 * Strike speed V that delivers `contactSpeed` after `distance` with tip offset b ≤ 0.4
 * (closed form: contact while still sliding, else after rolling has begun).
 */
export function strikeSpeedFor(
  tipOffset: number,
  contactSpeed: number,
  distance: number,
  table: TableSpec,
): number {
  if (tipOffset > NATURAL_ROLL_TIP + 1e-12) {
    throw new RangeError('strikeSpeedFor supports tip offsets up to natural roll (0.4)');
  }
  const a = slideDecel(table);
  const r = rollDecel(table);
  const vc2 = contactSpeed * contactSpeed;
  const c = 1 - 2.5 * tipOffset;
  const vSlide = Math.sqrt(vc2 + 2 * a * distance);
  if (c > 1e-12 && (vSlide - contactSpeed) / a <= (2 * c * vSlide) / (7 * a)) return vSlide;
  const k = ((2 * c) / (7 * a)) * (1 - c / 7);
  const rollFactor = (25 / 49) * (1 + tipOffset) * (1 + tipOffset);
  return Math.sqrt((vc2 + 2 * r * distance) / (rollFactor + 2 * r * k));
}

export interface StrikePlan {
  readonly option: ShotOption;
  /** Vertical tip offset b as a fraction of R, in [−0.6, 0.6]. */
  readonly tipOffset: number;
  /** Cue ball speed off the tip, mm/s. */
  readonly strikeSpeed: number;
  /** Speed at contact, mm/s. */
  readonly contactSpeed: number;
  /** Rolling-equivalent spin at contact, mm/s. */
  readonly contactSpin: number;
}

/**
 * Tip solver (SPEC §7.3): stun targets w_c = 0, follow w_c = v_c, draw the most backspin
 * achievable with b ≥ −0.6. Stun on a long shot may need more than −0.6, in which case the
 * ball arrives with a little forward roll.
 */
export function planStrike(
  option: ShotOption,
  contactSpeed: number,
  cueDistance: number,
  table: TableSpec,
): StrikePlan {
  let tip: number;
  if (option === 'follow') tip = NATURAL_ROLL_TIP;
  else if (option === 'draw') tip = -MAX_TIP_OFFSET;
  else {
    const vSlide = Math.sqrt(contactSpeed * contactSpeed + 2 * slideDecel(table) * cueDistance);
    tip = Math.max(-MAX_TIP_OFFSET, -(vSlide - contactSpeed) / vSlide);
  }
  const strikeSpeed = strikeSpeedFor(tip, contactSpeed, cueDistance, table);
  const contact = contactState(strikeSpeed, tip, cueDistance, table);
  /* v8 ignore next */
  if (contact === null) throw new Error('strike solver failed to reach contact');
  return {
    option,
    tipOffset: tip,
    strikeSpeed,
    contactSpeed: contact.speed,
    contactSpin: contact.spin,
  };
}

/** Distance a spin-free ball leaving at speed v covers (slides into roll, then rolls out). */
export function objectBallTravel(speed: number, table: TableSpec): number {
  return straightTravel(speed, 0, table);
}

/** Does an object ball leaving at `speed` (mm/s) cover `distance` (mm)? */
export function objectBallReach(speed: number, distance: number, table: TableSpec): boolean {
  return objectBallTravel(speed, table) >= distance;
}
