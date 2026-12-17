/** Cue-ball face with the tip contact point (b = vertical offset as a fraction of R). */
export function TipIcon({ offset, size = 44 }: { offset: number; size?: number }) {
  const cy = 50 - Math.max(-0.6, Math.min(0.6, offset)) * 60;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-label={`tip ${offset > 0.1 ? 'top' : offset < -0.1 ? 'bottom' : 'centre'}`}
    >
      <defs>
        <radialGradient id="tip-ball" cx="0.4" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#bfc4c8" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="46" fill="url(#tip-ball)" />
      <line x1="50" y1="8" x2="50" y2="92" stroke="#000" strokeOpacity="0.15" />
      <line x1="8" y1="50" x2="92" y2="50" stroke="#000" strokeOpacity="0.15" />
      <circle cx="50" cy={cy} r="9" fill="var(--magenta)" stroke="#fff" strokeWidth="3" />
    </svg>
  );
}
