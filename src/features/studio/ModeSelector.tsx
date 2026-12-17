import { CREATIVE_MODES } from '@/features/creative/modes';
import type { CreativeModeId } from '@/types/studio';
import { cn } from '@/utils/cn';
import styles from './ModeSelector.module.css';

interface ModeSelectorProps {
  activeMode: CreativeModeId;
  onSelectMode: (mode: CreativeModeId) => void;
}

export function ModeSelector({ activeMode, onSelectMode }: ModeSelectorProps) {
  return (
    <div
      className={styles.selector}
      role="radiogroup"
      aria-label="Creative atmosphere mode"
    >
      {CREATIVE_MODES.map((mode) => {
        const isActive = mode.id === activeMode;
        return (
          <button
            key={mode.id}
            type="button"
            role="radio"
            aria-checked={isActive}
            onClick={() => onSelectMode(mode.id)}
            className={cn(styles.option, isActive && styles.optionActive)}
            title={`${mode.name} — ${mode.description}`}
          >
            <span
              className={styles.swatch}
              style={{ backgroundColor: mode.frostTint }}
              aria-hidden="true"
            />
            <span>
              <span className={styles.fullName}>{mode.name}</span>
              <span className={styles.shortName}>{mode.shortName}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
