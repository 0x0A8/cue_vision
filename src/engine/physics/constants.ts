/** Gravity in mm/s². */
export const GRAVITY_MM_S2 = 9810;

export type SpeedClass = 'soft' | 'medium' | 'firm';
export const SPEED_CLASSES: readonly SpeedClass[] = ['soft', 'medium', 'firm'];

/** Cue ball speed at contact per class, m/s (SPEC §7.3). */
export const DEFAULT_CONTACT_SPEEDS_MPS: Readonly<Record<SpeedClass, number>> = {
  soft: 1.2,
  medium: 2.2,
  firm: 3.6,
};

export type ShotOption = 'stun' | 'follow' | 'draw';
export const SHOT_OPTIONS: readonly ShotOption[] = ['stun', 'follow', 'draw'];

/** Largest usable tip offset, as a fraction of R (miscue limit). */
export const MAX_TIP_OFFSET = 0.6;
/** Striking at b = 0.4 R above centre gives natural roll straight away (w₀ = (5/2)·b·V = V). */
export const NATURAL_ROLL_TIP = 0.4;
/** The cue ball simulation stops after this many cushion contacts. */
export const MAX_CUSHIONS = 8;
