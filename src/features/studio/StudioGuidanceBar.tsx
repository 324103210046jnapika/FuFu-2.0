import type { BreathTrackingSnapshot } from '@/features/audio/types';
import { getStudioTool } from '@/features/creative/modes';
import type {
  DualHandSizeSnapshot,
  PalmRefogSnapshot,
  SingleHandPenState,
} from '@/features/gestures/types';
import type { StudioToolId } from '@/types/studio';
import { cn } from '@/utils/cn';
import styles from './StudioGuidanceBar.module.css';

interface StudioGuidanceBarProps {
  activeTool: StudioToolId;
  revealPercent: number;
  isCleared: boolean;
  isCompareActive?: boolean;
  brushSizePx?: number;
  isCameraActive?: boolean;
  penState?: SingleHandPenState;
  isSingleHandPinchLift?: boolean;
  palmRefog: PalmRefogSnapshot;
  dualHandSize?: DualHandSizeSnapshot;
  breathTracking?: BreathTrackingSnapshot;
  onClearSurface: () => void;
  onResetSurface: () => void;
  onRefillFog: () => void;
}

export function StudioGuidanceBar({
  activeTool,
  revealPercent,
  isCleared,
  isCompareActive = false,
  brushSizePx = 11,
  isCameraActive = false,
  penState,
  isSingleHandPinchLift = false,
  palmRefog,
  dualHandSize,
  breathTracking,
  onClearSurface,
  onResetSurface,
  onRefillFog,
}: StudioGuidanceBarProps) {
  const tool = getStudioTool(activeTool);

  const isDualSizing =
    dualHandSize?.state === 'confirming' || dualHandSize?.state === 'active';

  const showPenLiftHint =
    !isDualSizing &&
    isCameraActive &&
    penState === 'PEN_LIFTED' &&
    isSingleHandPinchLift;

  const showPalmStatus =
    !isDualSizing &&
    (palmRefog.state === 'permission-prompt' ||
      palmRefog.state === 'awaiting-release' ||
      palmRefog.state === 'palm-detected' ||
      palmRefog.state === 'confirming' ||
      palmRefog.state === 'refogging' ||
      palmRefog.state === 'cancelled');

  const palmBadgeLabel =
    palmRefog.state === 'confirming'
      ? `Hold to restore the mist · ${(palmRefog.remainingMs / 1000).toFixed(1)}s`
      : palmRefog.state === 'permission-prompt'
        ? 'Enable Palm Refog?'
        : palmRefog.statusLabel;

  return (
    <div className={styles.guidanceBar} role="status" aria-live="polite">
      <div className={styles.hintGroup}>
        <span className={styles.toolName}>
          {isCompareActive ? 'Before / After' : tool.label}
        </span>
        <span className={styles.separator} aria-hidden="true" />
        <p className={styles.hintText}>
          {isCompareActive
            ? 'Drag the split divider to compare original photograph and condensed glass.'
            : tool.guidanceHint}
        </p>
      </div>

      <div className={styles.actions}>
        {breathTracking && breathTracking.status === 'active' ? (
          <span
            className={cn(
              styles.breathBadge,
              (breathTracking.isBlowing || breathTracking.condensationActive) &&
                styles.armingBadge,
            )}
          >
            {breathTracking.isCalibrating
              ? 'Mic · Calibrating'
              : breathTracking.isBlowing
                ? `Blowing · Mist ${Math.round(breathTracking.breathIntensity * 100)}%`
                : breathTracking.condensationActive
                  ? 'Mist Settling…'
                  : breathTracking.isBreathCandidate
                    ? 'Mic · Candidate…'
                    : `Mic · Ready (${Math.round(breathTracking.airflowLevel * 100)}%)`}
          </span>
        ) : null}

        {isDualSizing && dualHandSize ? (
          <span className={cn(styles.breathBadge, styles.armingBadge)}>
            {dualHandSize.state === 'active'
              ? `${dualHandSize.target === 'text' ? 'Text Size' : 'Brush Size'} · ${dualHandSize.currentSizePx} px`
              : 'Dual Pinch · Confirming…'}
          </span>
        ) : showPenLiftHint ? (
          <span className={styles.breathBadge}>PAUSED · Move to reposition</span>
        ) : showPalmStatus ? (
          <span
            className={cn(
              styles.breathBadge,
              palmRefog.state === 'cancelled' && styles.cancelledBadge,
              (palmRefog.state === 'palm-detected' ||
                palmRefog.state === 'confirming') &&
                styles.armingBadge,
            )}
          >
            {palmBadgeLabel}
          </span>
        ) : null}

        <span className={styles.metric}>
          {activeTool === 'wipe' || activeTool === 'draw'
            ? `Stroke ${brushSizePx} px · `
            : ''}
          Revealed {revealPercent}%
        </span>

        <button
          type="button"
          onClick={onClearSurface}
          className={cn(styles.quickAction, isCleared && styles.quickActionActive)}
        >
          Clear Glass
        </button>

        <button type="button" onClick={onRefillFog} className={styles.quickAction}>
          Refog Glass
        </button>

        <button type="button" onClick={onResetSurface} className={styles.quickAction}>
          Reset Glass
        </button>
      </div>
    </div>
  );
}
