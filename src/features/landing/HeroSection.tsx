import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { GlassPreviewCard } from './GlassPreviewCard';
import styles from './HeroSection.module.css';

interface HeroSectionProps {
  onEnterStudio: () => void;
}

export function HeroSection({ onEnterStudio }: HeroSectionProps) {
  return (
    <section id="top" className={styles.hero} aria-labelledby="hero-heading">
      <div className={`container ${styles.grid}`}>
        <div className={styles.copy}>
          <span className={styles.overline}>FuFu 2.0 · Digital Glass Atelier</span>

          <h1 id="hero-heading" className={styles.title}>
            Touch the glass.{' '}
            <span className={styles.titleItalic}>Clear the mist.</span>
          </h1>

          <p className={styles.lead}>
            A quiet, browser-based condensation studio crafted around atmospheric
            depth, tactile pointer trails, and live webcam hand gestures—built
            for calm visual study rather than cluttered controls.
          </p>

          <div className={styles.ctaGroup}>
            <Button variant="primary" size="lg" onClick={onEnterStudio}>
              <span>Enter the Studio</span>
              <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
            </Button>

            <a href="#craft" className={styles.secondaryLink}>
              Explore the studio craft
            </a>
          </div>

          <dl className={styles.metaRow}>
            <div className={styles.metaItem}>
              <dt className={styles.metaLabel}>Experience</dt>
              <dd className={styles.metaValue}>Photo Reveal Glass</dd>
            </div>
            <div className={styles.metaItem}>
              <dt className={styles.metaLabel}>Wipe &amp; Trace</dt>
              <dd className={styles.metaValue}>Mouse · Touch · Hand</dd>
            </div>
            <div className={styles.metaItem}>
              <dt className={styles.metaLabel}>Refog Input</dt>
              <dd className={styles.metaValue}>Open Palm · Manual</dd>
            </div>
          </dl>
        </div>

        <GlassPreviewCard />
      </div>
    </section>
  );
}
