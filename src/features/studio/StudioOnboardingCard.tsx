import { X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import styles from './StudioOnboardingCard.module.css';

interface StudioOnboardingCardProps {
  onDismiss: () => void;
  onOpenBackgrounds: () => void;
  onStartCamera: () => void;
}

const GUIDE_ITEMS = [
  {
    num: '01',
    title: 'Load a photograph',
    detail: 'Use Photo to pick a studio scene or upload a local JPG, PNG, or WebP (kept privately in browser).',
  },
  {
    num: '02',
    title: 'Wipe with mouse, touch, or index finger',
    detail: 'Drag smoothly across Morning Mist, Winter Frost, Rainy Window, or Heavy Fog; pinch to trace fine detail.',
  },
  {
    num: '03',
    title: 'Enable session Palm Refog on gesture',
    detail: 'With Camera live, show an open palm to authorize session refogging—then close and hold palm (~1.6 s) to mist.',
  },
  {
    num: '04',
    title: 'Compare Before / After & step history',
    detail: 'Press B (or use the toolbar) to drag-compare against the original photo, and Ctrl+Z / Ctrl+Shift+Z to undo or redo.',
  },
  {
    num: '05',
    title: 'Tune Atmosphere Lab & export PNG',
    detail: 'Open Studio to save custom atmosphere presets and export full-resolution PNG compositions locally.',
  },
];

export function StudioOnboardingCard({
  onDismiss,
  onOpenBackgrounds,
  onStartCamera,
}: StudioOnboardingCardProps) {
  return (
    <aside
      className={styles.card}
      aria-label="Studio interaction guide"
      role="dialog"
      aria-modal="false"
    >
      <div className={styles.header}>
        <div>
          <span className={styles.kicker}>Atelier Quick Guide</span>
          <h2 className={styles.title}>Working with condensed glass</h2>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onDismiss}
          aria-label="Dismiss guide"
          title="Dismiss guide"
        >
          <X size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      <ol className={styles.list}>
        {GUIDE_ITEMS.map((item) => (
          <li key={item.num} className={styles.row}>
            <span className={styles.num}>{item.num}</span>
            <div className={styles.copy}>
              <span className={styles.itemTitle}>{item.title}</span>
              <span className={styles.itemDetail}>{item.detail}</span>
            </div>
          </li>
        ))}
      </ol>

      <div className={styles.footer}>
        <Button variant="ghost" size="sm" onClick={onOpenBackgrounds}>
          Choose Photo
        </Button>
        <Button variant="ghost" size="sm" onClick={onStartCamera}>
          Enable Camera
        </Button>
        <Button variant="primary" size="sm" onClick={onDismiss}>
          Got It
        </Button>
      </div>
    </aside>
  );
}
