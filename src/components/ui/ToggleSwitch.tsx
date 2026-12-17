import { useId } from 'react';
import { cn } from '@/utils/cn';
import styles from './ToggleSwitch.module.css';

interface ToggleSwitchProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function ToggleSwitch({
  label,
  description,
  checked,
  onChange,
}: ToggleSwitchProps) {
  const id = useId();

  return (
    <div className={styles.row}>
      <div className={styles.meta}>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        {description ? <span className={styles.description}>{description}</span> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(styles.switch, checked && styles.switchChecked)}
      >
        <span className={styles.thumb} aria-hidden="true" />
      </button>
    </div>
  );
}
