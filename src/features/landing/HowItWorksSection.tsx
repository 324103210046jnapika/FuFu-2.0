import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import styles from './HowItWorksSection.module.css';

interface HowItWorksSectionProps {
  onEnterStudio: () => void;
}

const STEPS = [
  {
    index: 'I.',
    title: 'Choose a photograph & glass mood',
    body: 'Load a local photograph or pick a studio scene, then select Morning Mist, Winter Frost, Rainy Window, Heavy Fog, or Clear Glass.',
  },
  {
    index: 'II.',
    title: 'Wipe with mouse, touch, or hand tracking',
    body: 'Drag naturally across the pane or enable local camera hand tracking for contactless index-finger wiping and thumb-index fine tracing.',
  },
  {
    index: 'III.',
    title: 'Restore, compare, and export locally',
    body: 'Hold a permitted open palm (or click Refog Glass) to restore condensation cleanly, compare Before/After, and export a crisp PNG—all inside your browser.',
  },
];

export function HowItWorksSection({ onEnterStudio }: HowItWorksSectionProps) {
  return (
    <section
      id="craft"
      className={styles.section}
      aria-labelledby="craft-heading"
    >
      <div className={`container ${styles.layout}`}>
        <div className={styles.intro}>
          <span className={styles.kicker}>Studio Craft</span>
          <h2 id="craft-heading" className={styles.heading}>
            An instrument for light, moisture, and gesture.
          </h2>
          <p className={styles.lead}>
            Designed around a quiet vertical tool rail, unobstructed dark glass,
            and a collapsible right inspector.
          </p>
          <div className={styles.ctaWrap}>
            <Button variant="primary" size="md" onClick={onEnterStudio}>
              <span>Enter the Studio</span>
              <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <ol className={styles.steps}>
          {STEPS.map((step) => (
            <li key={step.index} className={styles.stepRow}>
              <span className={styles.stepIndex}>{step.index}</span>
              <div>
                <h3 className={styles.stepTitle}>{step.title}</h3>
                <p className={styles.stepBody}>{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
