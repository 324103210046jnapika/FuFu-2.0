import type { DualHandSizeSnapshot } from '@/features/gestures/types';
import { cn } from '@/utils/cn';
import styles from './SizeControlBadge.module.css';

interface SizeControlBadgeProps {
  dualHandSize?: DualHandSizeSnapshot;
}

export function SizeControlBadge({ dualHandSize }: SizeControlBadgeProps) {
  if (!dualHandSize) return null;

  const isVisible =
    dualHandSize.state === 'confirming' || dualHandSize.state === 'active';
  if (!isVisible) return null;

  const isActive = dualHandSize.state === 'active';
  const targetLabel =
    dualHandSize.target === 'text' ? 'Adjusting Text Size' : 'Adjusting Brush Size';
  const rangeSpan = Math.max(1, dualHandSize.maxSizePx - dualHandSize.minSizePx);
  const fillPct = Math.round(
    ((dualHandSize.currentSizePx - dualHandSize.minSizePx) / rangeSpan) * 100,
  );
  const progressPct = isActive
    ? fillPct
    : Math.round(dualHandSize.confirmProgress * 100);

  return (
    <div
      className={cn(styles.badge, isActive && styles.badgeActive)}
      role="status"
      aria-live="polite"
    >
      <div className={styles.topRow}>
        <span className={styles.eyebrow}>
          {isActive ? 'Size Control Active' : 'Two-Hand Pinch'}
        </span>
        <span className={styles.value}>{dualHandSize.currentSizePx} px</span>
      </div>

      <div className={styles.midRow}>
        <span className={styles.target}>{targetLabel}</span>
        <span className={styles.bounds}>
          {dualHandSize.minSizePx}–{dualHandSize.maxSizePx} px
        </span>
      </div>

      <div className={styles.track} aria-hidden="true">
        <div
          className={cn(styles.fill, isActive ? styles.fillActive : styles.fillConfirming)}
          style={{ width: `${Math.min(100, Math.max(4, progressPct))}%` }}
        />
      </div>

      <p className={styles.hint}>
        {isActive
          ? 'Move hands apart or together · Release pinch to apply'
          : 'Hold both pinches steady briefly…'}
      </p>
    </div>
  );
}
