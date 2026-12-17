import { FuFuMark } from '@/assets/icons/FuFuMark';
import styles from './LandingFooter.module.css';

interface LandingFooterProps {
  onEnterStudio: () => void;
}

export function LandingFooter({ onEnterStudio }: LandingFooterProps) {
  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.inner}`}>
        <div className={styles.brandGroup}>
          <FuFuMark size={18} />
          <span className={styles.brandTitle}>FuFu 2.0</span>
          <span className={styles.note}>· Interactive Digital Glass Studio</span>
        </div>

        <button
          type="button"
          onClick={onEnterStudio}
          className={styles.linkButton}
        >
          Enter the Studio
        </button>
      </div>
    </footer>
  );
}
