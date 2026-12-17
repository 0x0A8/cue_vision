/** Shared SVG defs: cloth texture, vignette, ball shading, glows. Units are table mm. */
export function TableDefs() {
  return (
    <defs>
      <radialGradient id="cv-ball-shade" cx="0.38" cy="0.32" r="0.75">
        <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
        <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
        <stop offset="0.85" stopColor="#000" stopOpacity="0.28" />
        <stop offset="1" stopColor="#000" stopOpacity="0.55" />
      </radialGradient>

      <radialGradient id="cv-felt-vignette" cx="0.5" cy="0.5" r="0.72">
        <stop offset="0.55" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity="0.42" />
      </radialGradient>

      <radialGradient id="cv-felt-light" cx="0.5" cy="0.45" r="0.6">
        <stop offset="0" stopColor="#fff" stopOpacity="0.07" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </radialGradient>

      <linearGradient id="cv-wood" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="var(--wood-light)" />
        <stop offset="0.5" stopColor="#4a2814" />
        <stop offset="1" stopColor="var(--wood-dark)" />
      </linearGradient>

      <linearGradient id="cv-wood-grain" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#fff" stopOpacity="0.05" />
        <stop offset="0.3" stopColor="#000" stopOpacity="0.08" />
        <stop offset="0.6" stopColor="#fff" stopOpacity="0.04" />
        <stop offset="1" stopColor="#000" stopOpacity="0.08" />
      </linearGradient>

      <radialGradient id="cv-pocket" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#000" />
        <stop offset="0.75" stopColor="#050607" />
        <stop offset="1" stopColor="#1a1d20" />
      </radialGradient>

      <filter id="cv-cloth" x="0" y="0" width="1" height="1">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n" />
        <feColorMatrix
          in="n"
          type="matrix"
          values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.09 0"
        />
        <feComposite in2="SourceGraphic" operator="in" />
      </filter>

      <filter id="cv-soft-shadow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="4" />
      </filter>

      <filter id="cv-glow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="6" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      <filter id="cv-pocket-glow" x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation="14" />
      </filter>
    </defs>
  );
}
