import { useState } from 'react';
import type { RefObject } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  EyeOff,
  Loader2,
  VideoOff,
} from 'lucide-react';
import type {
  DetectedGestureType,
  GestureCalibrationSettings,
  GestureTrackingSnapshot,
} from '@/features/gestures/types';
import { cn } from '@/utils/cn';
import styles from './CameraPreviewCard.module.css';

interface CameraPreviewCardProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  snapshot: GestureTrackingSnapshot;
  calibration: GestureCalibrationSettings;
  calibrationNotice: string | null;
  onStopCamera: () => void;
  onRetryCamera: () => void;
  onToggleSkeleton: () => void;
  onCalibrateCenter: () => void;
}

const GESTURE_LABELS: Record<DetectedGestureType, string> = {
  none: 'Hand Ready · Curl fingers',
  wipe: 'Index · Wiping',
  pinch: 'Pinch · Precision',
  'palm-hold': 'Hold Open Palm to Refog',
  'palm-refog': 'Open Palm · Refogging',
  'two-hand': 'Two Hands · Paused',
};

export function CameraPreviewCard({
  videoRef,
  snapshot,
  calibration,
  calibrationNotice,
  onStopCamera,
  onRetryCamera,
  onToggleSkeleton,
  onCalibrateCenter,
}: CameraPreviewCardProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);

  const isIdle = snapshot.status === 'idle';
  const isLoading =
    snapshot.status === 'requesting-permission' ||
    snapshot.status === 'loading-model';
  const isError =
    snapshot.status === 'permission-denied' ||
    snapshot.status === 'unavailable' ||
    snapshot.status === 'error';
  const isActive = snapshot.status === 'active';

  const headerStatus = isLoading
    ? snapshot.status === 'requesting-permission'
      ? 'Permission...'
      : 'Loading Model...'
    : isError
      ? 'Camera Issue'
      : snapshot.detectedHandsCount > 0
        ? `${snapshot.detectedHandsCount} Hand${snapshot.detectedHandsCount > 1 ? 's' : ''}`
        : 'Searching...';

  const gestureLabel =
    snapshot.detectedHandsCount === 0
      ? 'Show hand in frame'
      : GESTURE_LABELS[snapshot.primaryGesture];

  return (
    <aside
      className={cn(
        isIdle ? styles.hidden : styles.card,
        !isIdle && isCollapsed && styles.cardCollapsed,
      )}
      aria-label="Live camera preview and hand tracking controls"
    >
      {!isIdle ? (
        <div className={styles.header}>
          <div className={styles.statusCluster}>
            <span
              className={cn(
                styles.liveDot,
                isActive && styles.liveDotActive,
                isError && styles.liveDotError,
              )}
              aria-hidden="true"
            />
            <span className={styles.statusText}>{headerStatus}</span>
          </div>

          <div className={styles.headerActions}>
            {isActive ? (
              <>
                <button
                  type="button"
                  onClick={onToggleSkeleton}
                  className={cn(
                    styles.miniBtn,
                    calibration.showSkeleton && styles.miniBtnActive,
                  )}
                  aria-pressed={calibration.showSkeleton}
                  aria-label={
                    calibration.showSkeleton
                      ? 'Hide hand skeleton'
                      : 'Show hand skeleton'
                  }
                  title={
                    calibration.showSkeleton ? 'Hide skeleton' : 'Show skeleton'
                  }
                >
                  {calibration.showSkeleton ? (
                    <Eye size={13} strokeWidth={1.6} aria-hidden="true" />
                  ) : (
                    <EyeOff size={13} strokeWidth={1.6} aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onCalibrateCenter}
                  className={styles.miniBtn}
                  aria-label="Calibrate hand center"
                  title="Calibrate neutral center"
                >
                  <Crosshair size={13} strokeWidth={1.6} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => setIsCollapsed((prev) => !prev)}
                  className={styles.miniBtn}
                  aria-label={isCollapsed ? 'Expand preview' : 'Minimize preview'}
                  title={isCollapsed ? 'Expand preview' : 'Minimize preview'}
                >
                  {isCollapsed ? (
                    <ChevronDown size={13} strokeWidth={1.6} aria-hidden="true" />
                  ) : (
                    <ChevronUp size={13} strokeWidth={1.6} aria-hidden="true" />
                  )}
                </button>
              </>
            ) : null}

            <button
              type="button"
              onClick={onStopCamera}
              className={styles.miniBtn}
              aria-label="Disable camera"
              title="Disable camera (privacy stop)"
            >
              <VideoOff size={13} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Keep the video mounted cleanly so CameraManager attaches reliably */}
      <div
        className={cn(
          styles.viewport,
          (isIdle || isError || isCollapsed) && styles.viewportHidden,
        )}
      >
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          className={cn(
            styles.video,
            calibration.mirrorPreview && styles.videoMirrored,
          )}
        />

        {isLoading ? (
          <div className={styles.stateOverlay}>
            <Loader2 size={16} strokeWidth={1.6} className={styles.spinner} aria-hidden="true" />
            <span className={styles.stateLabel}>
              {snapshot.status === 'requesting-permission'
                ? 'Awaiting camera access...'
                : 'Loading MediaPipe model...'}
            </span>
          </div>
        ) : null}
      </div>

      {!isIdle && isError ? (
        <div className={styles.errorBox} role="alert">
          <p className={styles.errorText}>{snapshot.errorMessage}</p>
          <div className={styles.errorActions}>
            <button
              type="button"
              onClick={onRetryCamera}
              className={styles.actionPill}
            >
              Retry
            </button>
            <button
              type="button"
              onClick={onStopCamera}
              className={styles.actionPill}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {!isIdle && isActive ? (
        <div className={styles.footer}>
          <span className={styles.gesturePill}>{gestureLabel}</span>
          {snapshot.detectionFps > 0 ? (
            <span className={styles.fpsTag}>{snapshot.detectionFps} fps</span>
          ) : null}
        </div>
      ) : null}

      {!isIdle && calibrationNotice ? (
        <div className={styles.noticeBar}>{calibrationNotice}</div>
      ) : null}
    </aside>
  );
}
