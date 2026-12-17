import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import styles from './StatusPill.module.css';

interface StatusPillProps {
  icon: ReactNode;
  label: string;
  stateText?: string;
  tone?: 'standby' | 'live' | 'error';
  isActive?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
}

export function StatusPill({
  icon,
  label,
  stateText,
  tone = 'standby',
  isActive = false,
  onClick,
  ariaLabel,
}: StatusPillProps) {
  const dotClass = cn(
    styles.dot,
    tone === 'live' && styles.dotLive,
    tone === 'error' && styles.dotError,
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={isActive}
        aria-label={ariaLabel ?? `${label}: ${stateText ?? 'standby'}`}
        className={cn(styles.pill, styles.interactive, isActive && styles.active)}
      >
        <span className={dotClass} aria-hidden="true" />
        {icon}
        <span>{label}</span>
        {stateText ? <span className={styles.stateText}>{stateText}</span> : null}
      </button>
    );
  }

  return (
    <div className={styles.pill} aria-label={ariaLabel ?? label}>
      <span className={dotClass} aria-hidden="true" />
      {icon}
      <span>{label}</span>
      {stateText ? <span className={styles.stateText}>{stateText}</span> : null}
    </div>
  );
}
