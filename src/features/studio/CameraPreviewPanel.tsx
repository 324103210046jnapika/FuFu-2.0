import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import type { RefObject } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  Loader2,
  Video,
  VideoOff,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { renderCameraPreviewSkeleton } from '@/features/gestures/skeletonRenderer';
import type {
  DetectedGestureType,
  DualHandSizeSnapshot,
  GestureTrackingSnapshot,
  TrackedHand,
  TrackingPipelineState,
} from '@/features/gestures/types';
import { cn } from '@/utils/cn';
import styles from './CameraPreviewPanel.module.css';

export interface CameraPreviewPanelHandle {
  draw: (
    hands: TrackedHand[],
    primaryGesture: DetectedGestureType,
    showSkeleton?: boolean,
    dualHandSize?: DualHandSizeSnapshot,
  ) => void;
  clear: () => void;
}

interface CameraPreviewPanelProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  handTracking: GestureTrackingSnapshot;
  mirrorPreview: boolean;
  showSkeleton: boolean;
  onStartCamera: () => void;
  onStopCamera: () => void;
  onGrantPalmRefogPermission: () => void;
  onDeclinePalmRefogPermission: () => void;
  onRevokePalmRefogPermission: () => void;
}

const GESTURE_LABELS: Record<TrackingPipelineState, string> = {
  idle: 'Camera Ready',
  searching: 'Searching for Hand',
  'hand-detected': 'Hand Detected',
  wiping: 'Wiping',
  pinch: 'PAUSED · Move to reposition',
  'palm-arming': 'Hold to Refog',
  'palm-refog': 'Refogging',
  'two-hand': 'Paused · 2 Hands',
  'size-control': 'Size Control Active',
  'hand-lost': 'Hand Lost',
};

function getQualityDescriptor(confidencePct: number): string {
  if (confidencePct >= 82) return `${confidencePct}% · Good`;
  if (confidencePct >= 62) return `${confidencePct}% · Fair`;
  return `${confidencePct}% · Low`;
}

export const CameraPreviewPanel = forwardRef<
  CameraPreviewPanelHandle,
  CameraPreviewPanelProps
>(function CameraPreviewPanel(
  {
    videoRef,
    handTracking,
    mirrorPreview,
    showSkeleton,
    onStartCamera,
    onStopCamera,
    onGrantPalmRefogPermission,
    onDeclinePalmRefogPermission,
    onRevokePalmRefogPermission,
  },
  ref,
) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastDrawRef = useRef<{
    hands: TrackedHand[];
    gesture: DetectedGestureType;
    showSkeleton: boolean;
    dualHandSize?: DualHandSizeSnapshot;
  } | null>(null);

  const [isPreviewVisible, setIsPreviewVisible] = useState(true);
  const [videoAspect, setVideoAspect] = useState<number>(4 / 3);

  const isActive = handTracking.status === 'active';
  const isLoading =
    handTracking.status === 'requesting-permission' ||
    handTracking.status === 'loading-model';
  const isError =
    handTracking.status === 'permission-denied' ||
    handTracking.status === 'unavailable' ||
    handTracking.status === 'error';

  const syncCanvasSize = useCallback(() => {
    const viewport = viewportRef.current;
    const canvas = canvasRef.current;
    if (!viewport || !canvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, viewport.clientWidth);
    const height = Math.max(1, viewport.clientHeight);
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    if (lastDrawRef.current) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderCameraPreviewSkeleton(
          ctx,
          width,
          height,
          lastDrawRef.current.hands,
          lastDrawRef.current.gesture,
          lastDrawRef.current.showSkeleton,
          lastDrawRef.current.dualHandSize,
        );
        ctx.restore();
      }
    }
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !isPreviewVisible) return;

    syncCanvasSize();
    const observer = new ResizeObserver(syncCanvasSize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [isPreviewVisible, syncCanvasSize, videoAspect]);

  useImperativeHandle(
    ref,
    () => ({
      draw(
        hands: TrackedHand[],
        primaryGesture: DetectedGestureType,
        drawSkel = showSkeleton,
        dualHandSize?: DualHandSizeSnapshot,
      ) {
        lastDrawRef.current = {
          hands,
          gesture: primaryGesture,
          showSkeleton: drawSkel,
          dualHandSize,
        };

        const canvas = canvasRef.current;
        const viewport = viewportRef.current;
        if (!canvas || !viewport) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.max(1, viewport.clientWidth);
        const height = Math.max(1, viewport.clientHeight);
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderCameraPreviewSkeleton(
          ctx,
          width,
          height,
          hands,
          primaryGesture,
          drawSkel,
          dualHandSize,
        );
        ctx.restore();
      },
      clear() {
        lastDrawRef.current = null;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      },
    }),
    [showSkeleton],
  );

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      setVideoAspect(video.videoWidth / video.videoHeight);
    }
  };

  const confidencePct = Math.round(handTracking.primaryConfidence * 100);
  const palm = handTracking.palmRefog;
  const holdPct = Math.round(palm.countdownProgress * 100);

  const isPromptOpen = palm.state === 'permission-prompt';
  const isAwaitingRelease = palm.state === 'awaiting-release';
  const isPalmDetected = palm.state === 'palm-detected';
  const isPalmConfirming = palm.state === 'confirming';
  const isPalmRefog = palm.state === 'refogging';
  const isPalmCancelled = palm.state === 'cancelled';

  const dual = handTracking.dualHandSize;
  const isDualConfirming = dual?.state === 'confirming';
  const isDualActive = dual?.state === 'active';
  const isDualSizing = Boolean(isDualConfirming || isDualActive);
  const dualConfirmPct = dual ? Math.round(dual.confirmProgress * 100) : 0;
  const dualRangePct =
    dual && dual.maxSizePx > dual.minSizePx
      ? Math.round(
          ((dual.currentSizePx - dual.minSizePx) / (dual.maxSizePx - dual.minSizePx)) *
            100,
        )
      : 0;

  const gestureLabel = isActive
    ? isDualSizing && dual
      ? dual.statusLabel
      : isPromptOpen
        ? 'Palm Detected'
        : isAwaitingRelease || isPalmDetected || isPalmConfirming || isPalmRefog || isPalmCancelled
          ? palm.statusLabel
          : GESTURE_LABELS[handTracking.pipelineState]
    : 'Camera Off';

  const telemetryRightText = !isActive
    ? '—'
    : isDualActive && dual
      ? `${dual.currentSizePx} px`
      : isDualConfirming && dual
        ? `${dualConfirmPct}%`
        : isPalmConfirming
          ? `${(palm.remainingMs / 1000).toFixed(1)}s`
          : isPalmDetected
            ? 'Hold…'
            : isPalmRefog
              ? 'Mist'
              : isPalmCancelled
                ? 'Stopped'
                : handTracking.detectedHandsCount > 0
                  ? getQualityDescriptor(confidencePct)
                  : 'Ready';

  const progressFillWidth = !isActive
    ? 0
    : isDualActive
      ? dualRangePct
      : isDualConfirming
        ? dualConfirmPct
        : isPalmConfirming
          ? holdPct
          : isPalmDetected
            ? 8
            : isPalmRefog
              ? 100
              : isPalmCancelled
                ? 0
                : handTracking.detectedHandsCount > 0
                  ? confidencePct
                  : 0;

  const statusLabel = isActive
    ? handTracking.detectedHandsCount > 0
      ? `${handTracking.detectedHandsCount} Hand${handTracking.detectedHandsCount > 1 ? 's' : ''}`
      : 'Camera Ready'
    : isLoading
      ? 'Starting'
      : isError
        ? handTracking.status === 'permission-denied'
          ? 'Blocked'
          : 'Unavailable'
        : 'Off';

  return (
    <aside
      className={cn(styles.panel, !isPreviewVisible && styles.panelCollapsed)}
      aria-label="Live camera preview and hand tracking"
    >
      <div className={styles.header}>
        <div className={styles.statusGroup}>
          <span
            className={cn(
              styles.dot,
              isActive && styles.dotLive,
              isLoading && styles.dotPending,
              isError && styles.dotError,
            )}
            aria-hidden="true"
          />
          <span className={styles.title}>Camera</span>
          <span className={styles.statusText}>{statusLabel}</span>
        </div>

        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => setIsPreviewVisible((prev) => !prev)}
            aria-label={isPreviewVisible ? 'Hide camera preview' : 'Show camera preview'}
            title={isPreviewVisible ? 'Hide preview' : 'Show preview'}
          >
            {isPreviewVisible ? (
              <EyeOff size={13} strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <Eye size={13} strokeWidth={1.6} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            className={cn(styles.iconBtn, isActive && styles.iconBtnActive)}
            onClick={isActive || isLoading ? onStopCamera : onStartCamera}
            aria-label={isActive ? 'Stop camera' : 'Start camera'}
            title={isActive ? 'Stop camera' : 'Start camera'}
          >
            {isActive ? (
              <VideoOff size={13} strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <Video size={13} strokeWidth={1.6} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Gesture-triggered Session Permission Prompt (appears above footer when first open palm is seen) */}
      {isPromptOpen ? (
        <div
          className={styles.permissionPromptCard}
          role="dialog"
          aria-label="Enable Palm Refog permission"
          aria-modal="false"
        >
          <h3 className={styles.promptTitle}>Enable Palm Refog?</h3>
          <p className={styles.promptBody}>
            Use an open palm to restore the fogged glass.
          </p>
          <div className={styles.promptActions}>
            <Button
              variant="primary"
              size="sm"
              onClick={onGrantPalmRefogPermission}
            >
              Enable Palm Refog
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onDeclinePalmRefogPermission}
            >
              Not now
            </Button>
          </div>
        </div>
      ) : null}

      <div
        ref={viewportRef}
        className={cn(
          styles.viewport,
          !isPreviewVisible && styles.viewportHidden,
          isPreviewVisible && !isActive && styles.viewportPrompt,
        )}
        style={
          isPreviewVisible && isActive ? { aspectRatio: `${videoAspect}` } : undefined
        }
      >
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          onLoadedMetadata={handleLoadedMetadata}
          className={cn(
            isActive && isPreviewVisible ? styles.video : styles.videoOffscreen,
            mirrorPreview && styles.videoMirrored,
          )}
        />

        {isPreviewVisible ? (
          <canvas
            ref={canvasRef}
            className={styles.skeletonCanvas}
            aria-hidden="true"
          />
        ) : null}

        {isPreviewVisible && handTracking.status === 'idle' ? (
          <div className={styles.overlay}>
            <Camera size={17} strokeWidth={1.5} aria-hidden="true" />
            <p className={styles.overlayCopy}>
              Preview &amp; 21-point skeleton appear here when enabled.
            </p>
            <Button variant="secondary" size="sm" onClick={onStartCamera}>
              Start Camera
            </Button>
          </div>
        ) : null}

        {isPreviewVisible && isLoading ? (
          <div className={styles.overlay}>
            <Loader2
              size={17}
              strokeWidth={1.6}
              className={styles.spinner}
              aria-hidden="true"
            />
            <p className={styles.overlayCopy}>
              {handTracking.status === 'requesting-permission'
                ? 'Waiting for camera permission...'
                : 'Loading MediaPipe hand tracker...'}
            </p>
            <Button variant="ghost" size="sm" onClick={onStopCamera}>
              Cancel
            </Button>
          </div>
        ) : null}

        {isPreviewVisible && isError ? (
          <div className={styles.overlay} role="alert">
            <p className={styles.overlayError}>{handTracking.errorMessage}</p>
            <div className={styles.overlayActions}>
              <Button variant="secondary" size="sm" onClick={onStartCamera}>
                Retry
              </Button>
              <Button variant="ghost" size="sm" onClick={onStopCamera}>
                Dismiss
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {isPreviewVisible ? (
        <div className={styles.footer}>
          <div className={styles.telemetryRow}>
            <span
              className={cn(
                styles.gestureLabel,
                isPalmCancelled && styles.gestureLabelCancelled,
                (isPalmDetected || isPalmConfirming || isPromptOpen) &&
                  styles.gestureLabelArming,
              )}
            >
              {gestureLabel}
            </span>
            <span className={styles.confidenceText}>{telemetryRightText}</span>
          </div>

          <div className={styles.confidenceTrack} aria-hidden="true">
            <div
              className={cn(
                styles.confidenceFill,
                isPalmRefog && styles.confidenceFillRefog,
              )}
              style={{ width: `${progressFillWidth}%` }}
            />
          </div>

          <div className={styles.sessionStatusRow}>
            <p
              className={cn(
                styles.sessionDetail,
                isPalmCancelled && styles.sessionDetailCancelled,
              )}
            >
              {isPromptOpen
                ? 'Choose Enable Palm Refog above'
                : isPalmConfirming ||
                    isPalmDetected ||
                    isPalmRefog ||
                    isPalmCancelled ||
                    isAwaitingRelease
                  ? palm.detailLabel
                  : palm.permissionEnabled
                    ? 'Enabled · Hold open palm (~1.6s) to refog'
                    : palm.permissionState === 'declined'
                      ? 'Palm refog off for session'
                      : isActive
                        ? 'Hold open palm steadily to enable refog'
                        : 'Video runs strictly locally'}
            </p>

            {palm.permissionEnabled ? (
              <button
                type="button"
                onClick={onRevokePalmRefogPermission}
                className={styles.revokeLink}
                title="Disable open-palm refog for this session"
              >
                Revoke
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </aside>
  );
});
