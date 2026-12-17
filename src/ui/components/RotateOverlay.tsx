import styles from './RotateOverlay.module.css';

/** iOS cannot lock orientation, so portrait gets a full-screen prompt instead. */
export function RotateOverlay() {
  return (
    <div className={styles.overlay} role="alert">
      <svg viewBox="0 0 64 64" width="72" height="72" aria-hidden>
        <rect
          x="18"
          y="6"
          width="28"
          height="52"
          rx="5"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
        />
        <path
          d="M10 40 a24 24 0 0 0 20 18"
          fill="none"
          stroke="var(--cyan)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M26 54 l4 4 -5 3"
          fill="none"
          stroke="var(--cyan)"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <p>Rotate your phone to landscape</p>
    </div>
  );
}
