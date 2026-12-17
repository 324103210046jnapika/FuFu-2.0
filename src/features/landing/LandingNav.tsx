import { ArrowUpRight } from 'lucide-react';
import { FuFuMark } from '@/assets/icons/FuFuMark';
import { Button } from '@/components/ui/Button';
import styles from './LandingNav.module.css';

interface LandingNavProps {
  onEnterStudio: () => void;
}

export function LandingNav({ onEnterStudio }: LandingNavProps) {
  return (
    <header className={styles.header}>
      <div className={`container ${styles.inner}`}>
        <a href="#top" className={styles.brand} aria-label="FuFu 2.0 Home">
          <FuFuMark size={22} />
          <span className={styles.brandText}>
            <span className={styles.brandName}>FuFu</span>
            <span className={styles.brandVersion}>2.0</span>
          </span>
        </a>

        <nav className={styles.navLinks} aria-label="Primary">
          <a href="#medium" className={styles.link}>
            Medium
          </a>
          <a href="#craft" className={styles.link}>
            Studio Craft
          </a>
        </nav>

        <div className={styles.actions}>
          <Button variant="secondary" size="sm" onClick={onEnterStudio}>
            <span>Enter Studio</span>
            <ArrowUpRight size={14} strokeWidth={1.6} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </header>
  );
}
