import { useRegisterSW } from 'virtual:pwa-register/react';
import styles from './UpdateToast.module.css';

/** Prompt-style SW updates: never swap code under a running session without asking. */
export function UpdateToast() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div className={styles.toast} role="status">
      <span>Update available</span>
      <button
        type="button"
        className={styles.primary}
        onClick={() => {
          void updateServiceWorker(true);
        }}
      >
        Reload
      </button>
      <button
        type="button"
        className={styles.ghost}
        onClick={() => {
          setNeedRefresh(false);
        }}
      >
        Later
      </button>
    </div>
  );
}
