import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { CameraError, CameraManager } from '@/features/gestures/cameraManager';
import { TrackingDiagnostics } from '@/features/gestures/diagnostics';
import {
  HandTracker,
  MIN_DRAW_CONFIDENCE,
  preloadVisionRuntime,
} from '@/features/gestures/handTracker';
import type { HandSkeletonOverlayHandle } from '@/features/gestures/HandSkeletonOverlay';
import {
  createInitialDualHandSizeSnapshot,
  DualHandSizeController,
} from '@/features/gestures/dualHandSizeController';
import {
  createInitialPalmRefogSnapshot,
  PALM_CANCEL_NOTICE_MS,
  PalmRefogController,
} from '@/features/gestures/palmRefogController';
import {
  BRUSH_SIZE_DEFAULT_PX,
  TEXT_SIZE_DEFAULT_PX,
} from '@/features/studio/textTypes';
import type { CameraPreviewPanelHandle } from '@/features/studio/CameraPreviewPanel';
import type {
  DetectedGestureType,
  DualHandSizeState,
  DualHandSizeTarget,
  GestureCalibrationSettings,
  GestureTrackingSnapshot,
  PalmRefogCancelReason,
  PalmRefogPermissionState,
  TrackedHand,
  TrackingDiagnosticsSnapshot,
  TrackingPipelineState,
} from '@/features/gestures/types';
import type { GlassEngine } from '@/features/glass/GlassEngine';
import type { StudioToolId } from '@/types/studio';

const DEFAULT_CALIBRATION: GestureCalibrationSettings = {
  mirrorPreview: true,
  showSkeleton: true,
  showFingertipGuide: true,
  smoothing: 0.72,
  wipeRadiusScale: 1.0,
  pinchThreshold: 0.32,
  sensitivityPadding: 0.08,
  centerOffset: { x: 0, y: 0 },
};

const INITIAL_SNAPSHOT: GestureTrackingSnapshot = {
  status: 'idle',
  errorMessage: null,
  detectedHandsCount: 0,
  primaryGesture: 'none',
  pipelineState: 'idle',
  primaryConfidence: 0,
  isPinching: false,
  isPaused: false,
  penState: 'TRACKING_LOST',
  palmHoldProgress: 0,
  isPalmRefogging: false,
  palmRefog: createInitialPalmRefogSnapshot('unasked'),
  dualHandSize: createInitialDualHandSizeSnapshot(
    'brush',
    BRUSH_SIZE_DEFAULT_PX,
    TEXT_SIZE_DEFAULT_PX,
  ),
  hands: [],
  detectionFps: 0,
};

interface UseHandTrackingOptions {
  activeTool: StudioToolId;
  brushSizePx?: number;
  selectedTextSizePx?: number | null;
  onBrushSizePreview?: (sizePx: number) => void;
  onBrushSizeCommit?: (sizePx: number) => void;
  onTextSizePreview?: (sizePx: number) => void;
  onTextSizeCommit?: (sizePx: number) => void;
  engineRef: RefObject<GlassEngine | null>;
  skeletonRef: RefObject<HandSkeletonOverlayHandle | null>;
  previewSkeletonRef: RefObject<CameraPreviewPanelHandle | null>;
}

declare global {
  interface Window {
    __FUFU_TRACKING_DIAGNOSTICS__?: () => TrackingDiagnosticsSnapshot | null;
  }
}

export function useHandTracking({
  activeTool,
  brushSizePx = BRUSH_SIZE_DEFAULT_PX,
  selectedTextSizePx = null,
  onBrushSizePreview,
  onBrushSizeCommit,
  onTextSizePreview,
  onTextSizeCommit,
  engineRef,
  skeletonRef,
  previewSkeletonRef,
}: UseHandTrackingOptions) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraManagerRef = useRef<CameraManager | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const diagnosticsRef = useRef<TrackingDiagnostics>(new TrackingDiagnostics());
  const palmRefogControllerRef = useRef<PalmRefogController>(new PalmRefogController());
  const dualHandSizeControllerRef = useRef<DualHandSizeController>(
    new DualHandSizeController(),
  );
  const prevDualStateRef = useRef<DualHandSizeState>('idle');

  const rafRef = useRef<number | null>(null);
  const vfcRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);
  const isRunningLoopRef = useRef(false);

  // Session-only permission ('unasked' | 'granted' | 'declined'), never persisted across reloads
  const [palmRefogPermission, setPalmRefogPermission] =
    useState<PalmRefogPermissionState>('unasked');
  const [snapshot, setSnapshot] = useState<GestureTrackingSnapshot>(INITIAL_SNAPSHOT);
  const [calibration, setCalibration] = useState<GestureCalibrationSettings>(
    DEFAULT_CALIBRATION,
  );
  const [calibrationNotice, setCalibrationNotice] = useState<string | null>(null);

  const calibrationRef = useRef(calibration);
  calibrationRef.current = calibration;

  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;

  const brushSizePxRef = useRef(brushSizePx);
  brushSizePxRef.current = brushSizePx;

  const selectedTextSizePxRef = useRef(selectedTextSizePx);
  selectedTextSizePxRef.current = selectedTextSizePx;

  const onBrushSizePreviewRef = useRef(onBrushSizePreview);
  onBrushSizePreviewRef.current = onBrushSizePreview;

  const onBrushSizeCommitRef = useRef(onBrushSizeCommit);
  onBrushSizeCommitRef.current = onBrushSizeCommit;

  const onTextSizePreviewRef = useRef(onTextSizePreview);
  onTextSizePreviewRef.current = onTextSizePreview;

  const onTextSizeCommitRef = useRef(onTextSizeCommit);
  onTextSizeCommitRef.current = onTextSizeCommit;

  const lastUiSyncRef = useRef(0);
  const lastDiscreteKeyRef = useRef('');
  const latestRawTipRef = useRef<{ x: number; y: number } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const cancelNoticeTimerRef = useRef<number | null>(null);

  const scheduleCancelledReset = useCallback(() => {
    if (cancelNoticeTimerRef.current !== null) {
      window.clearTimeout(cancelNoticeTimerRef.current);
    }
    cancelNoticeTimerRef.current = window.setTimeout(() => {
      cancelNoticeTimerRef.current = null;
      if (!isMountedRef.current) return;
      const latest = palmRefogControllerRef.current.getSnapshot(performance.now());
      if (latest.state !== 'cancelled') {
        lastDiscreteKeyRef.current = '';
        setSnapshot((prev) => ({
          ...prev,
          palmRefog: latest,
        }));
      }
    }, PALM_CANCEL_NOTICE_MS + 40);
  }, []);

  const stopLoop = useCallback(() => {
    isRunningLoopRef.current = false;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const video = videoRef.current;
    if (
      video &&
      vfcRef.current !== null &&
      typeof video.cancelVideoFrameCallback === 'function'
    ) {
      try {
        video.cancelVideoFrameCallback(vfcRef.current);
      } catch {
        // Ignore cancel errors if video already unmounted
      }
    }
    vfcRef.current = null;
  }, []);

  const stopCamera = useCallback(() => {
    stopLoop();
    cameraManagerRef.current?.stop(videoRef.current);
    trackerRef.current?.resetTrackingState();
    diagnosticsRef.current.reset();
    if (cancelNoticeTimerRef.current !== null) {
      window.clearTimeout(cancelNoticeTimerRef.current);
      cancelNoticeTimerRef.current = null;
    }
    const palmRefog = palmRefogControllerRef.current.handleCameraStopped();
    dualHandSizeControllerRef.current.reset();
    const dualHandSize = createInitialDualHandSizeSnapshot(
      selectedTextSizePxRef.current !== null ? 'text' : 'brush',
      brushSizePxRef.current,
      selectedTextSizePxRef.current ?? TEXT_SIZE_DEFAULT_PX,
    );
    prevDualStateRef.current = dualHandSize.state;
    engineRef.current?.endGestureStroke();
    engineRef.current?.setPalmRefogState(false);
    skeletonRef.current?.clear();
    previewSkeletonRef.current?.clear();
    latestRawTipRef.current = null;
    lastDiscreteKeyRef.current = '';

    if (isMountedRef.current) {
      setSnapshot({
        ...INITIAL_SNAPSHOT,
        palmRefog,
        dualHandSize,
      });
    }
  }, [engineRef, previewSkeletonRef, skeletonRef, stopLoop]);

  const applyPalmRefogUpdate = useCallback(
    (palmRefog: GestureTrackingSnapshot['palmRefog'], shouldStopEngine = false) => {
      if (shouldStopEngine) {
        engineRef.current?.setPalmRefogState(false);
      }
      lastDiscreteKeyRef.current = '';

      if (palmRefog.state === 'cancelled') {
        scheduleCancelledReset();
      } else if (cancelNoticeTimerRef.current !== null) {
        window.clearTimeout(cancelNoticeTimerRef.current);
        cancelNoticeTimerRef.current = null;
      }

      if (!isMountedRef.current) return;
      setSnapshot((prev) => {
        const resetPipeline =
          prev.pipelineState === 'palm-arming' || prev.pipelineState === 'palm-refog';
        const nextPipelineState: TrackingPipelineState = resetPipeline
          ? prev.detectedHandsCount > 0
            ? 'hand-detected'
            : prev.status === 'active'
              ? 'searching'
              : 'idle'
          : prev.pipelineState;

        return {
          ...prev,
          pipelineState: nextPipelineState,
          primaryGesture:
            prev.primaryGesture === 'palm-hold' || prev.primaryGesture === 'palm-refog'
              ? 'none'
              : prev.primaryGesture,
          palmHoldProgress: 0,
          isPalmRefogging: false,
          palmRefog,
        };
      });
    },
    [engineRef, scheduleCancelledReset],
  );

  const grantPalmRefogPermission = useCallback(() => {
    const palmRefog = palmRefogControllerRef.current.grantPermission();
    setPalmRefogPermission('granted');
    applyPalmRefogUpdate(palmRefog, true);
  }, [applyPalmRefogUpdate]);

  const declinePalmRefogPermission = useCallback(() => {
    const palmRefog = palmRefogControllerRef.current.declinePermission();
    setPalmRefogPermission('declined');
    applyPalmRefogUpdate(palmRefog, true);
  }, [applyPalmRefogUpdate]);

  const revokePalmRefogPermission = useCallback(() => {
    const palmRefog = palmRefogControllerRef.current.revokePermission();
    setPalmRefogPermission('declined');
    applyPalmRefogUpdate(palmRefog, true);
  }, [applyPalmRefogUpdate]);

  const cancelPalmRefog = useCallback(
    (reason: PalmRefogCancelReason = 'conflicting-action') => {
      const prevState = palmRefogControllerRef.current.getSnapshot().state;
      if (
        prevState !== 'palm-detected' &&
        prevState !== 'confirming' &&
        prevState !== 'refogging' &&
        prevState !== 'permission-prompt'
      ) {
        return;
      }

      const palmRefog = palmRefogControllerRef.current.cancelByConflictingAction(
        performance.now(),
        reason,
      );
      applyPalmRefogUpdate(palmRefog, true);
    },
    [applyPalmRefogUpdate],
  );

  const handleFrame = useCallback(
    (nowMs: number, presentedFrames?: number) => {
      const video = videoRef.current;
      const tracker = trackerRef.current;
      if (!video || !tracker || !cameraManagerRef.current?.isActive()) return;

      if (document.visibilityState !== 'visible') {
        engineRef.current?.endGestureStroke();
        engineRef.current?.setPalmRefogState(false);
        palmRefogControllerRef.current.handleCameraStopped();
        diagnosticsRef.current.recordSkippedFrame();
        return;
      }

      const frameStart = performance.now();
      diagnosticsRef.current.recordCameraFrame(frameStart);

      const output = tracker.processVideoFrame(
        video,
        nowMs,
        calibrationRef.current,
        presentedFrames,
      );
      if (!output) {
        diagnosticsRef.current.recordSkippedFrame();
        return;
      }

      if (output.hands.length > 0) {
        const tip = output.hands[0].indexTip;
        latestRawTipRef.current = { x: tip.x, y: tip.y };
      } else {
        latestRawTipRef.current = null;
      }

      // Evaluate Dual-Hand Size Control FIRST so both-hand pinches own interaction cleanly
      // without triggering Palm Refog or one-hand wiping.
      const dualTarget: DualHandSizeTarget =
        selectedTextSizePxRef.current !== null ? 'text' : 'brush';
      const dualResult = dualHandSizeControllerRef.current.evaluate({
        nowMs,
        cameraActive: true,
        hands: output.hands,
        pinchThreshold: calibrationRef.current.pinchThreshold,
        target: dualTarget,
        currentBrushSizePx: brushSizePxRef.current,
        currentTextSizePx: selectedTextSizePxRef.current,
      });
      const dualSnap = dualResult.snapshot;

      if (dualResult.committedSizePx !== null) {
        if (dualResult.committedTarget === 'text') {
          onTextSizeCommitRef.current?.(dualResult.committedSizePx);
        } else {
          onBrushSizeCommitRef.current?.(dualResult.committedSizePx);
        }
      } else if (dualResult.previewSizePx !== null && dualResult.isOwningInteraction) {
        if (dualSnap.target === 'text') {
          onTextSizePreviewRef.current?.(dualResult.previewSizePx);
        } else {
          onBrushSizePreviewRef.current?.(dualResult.previewSizePx);
        }
      } else if (
        prevDualStateRef.current !== 'cancelled' &&
        dualSnap.state === 'cancelled'
      ) {
        if (dualSnap.target === 'text') {
          onTextSizePreviewRef.current?.(dualSnap.baselineSizePx);
        } else {
          onBrushSizePreviewRef.current?.(dualSnap.baselineSizePx);
        }
      }
      prevDualStateRef.current = dualSnap.state;

      const isDualBlocking =
        dualResult.isOwningInteraction ||
        dualHandSizeControllerRef.current.isPostReleaseSettling(nowMs);

      if (dualResult.isOwningInteraction) {
        const curPalmState = palmRefogControllerRef.current.getSnapshot(nowMs).state;
        if (
          curPalmState === 'palm-detected' ||
          curPalmState === 'confirming' ||
          curPalmState === 'refogging'
        ) {
          palmRefogControllerRef.current.cancelByConflictingAction(
            nowMs,
            'conflicting-action',
          );
        }
      }

      // Evaluate session-permissioned palm refogging (blocked while dual-hand size owns interaction)
      const palmResult = palmRefogControllerRef.current.evaluate({
        nowMs,
        cameraActive: true,
        handsCount: isDualBlocking ? 2 : output.hands.length,
        primaryHand: isDualBlocking ? null : output.hands[0] ?? null,
      });
      const palmSnap = palmResult.snapshot;

      const effectivePrimaryGesture: DetectedGestureType = dualResult.isOwningInteraction
        ? 'two-hand'
        : palmSnap.state === 'refogging'
          ? 'palm-refog'
          : palmSnap.state === 'confirming'
            ? 'palm-hold'
            : output.primaryGesture === 'palm-hold' ||
                output.primaryGesture === 'palm-refog'
              ? 'none'
              : output.primaryGesture;

      const effectivePipelineState: TrackingPipelineState =
        dualResult.isOwningInteraction
          ? 'size-control'
          : palmSnap.state === 'refogging'
            ? 'palm-refog'
            : palmSnap.state === 'confirming'
              ? 'palm-arming'
              : output.pipelineState === 'palm-arming' ||
                  output.pipelineState === 'palm-refog'
                ? output.hands.length > 0
                  ? 'hand-detected'
                  : 'searching'
                : output.pipelineState;

      const overlayHands: TrackedHand[] =
        output.hands.length === 0
          ? output.hands
          : output.hands.map((hand, idx) =>
              idx === 0
                ? {
                    ...hand,
                    gesture:
                      effectivePrimaryGesture === 'two-hand'
                        ? 'none'
                        : effectivePrimaryGesture,
                    palmHoldProgress: palmSnap.countdownProgress,
                    isPalmRefogging: palmResult.shouldRefog,
                  }
                : hand,
            );

      // 1. Draw subtle fingertip / two-hand size span / palm countdown ring & camera preview skeleton
      skeletonRef.current?.draw(
        overlayHands,
        effectivePrimaryGesture,
        calibrationRef.current.showFingertipGuide,
        dualSnap,
      );
      previewSkeletonRef.current?.draw(
        overlayHands,
        effectivePrimaryGesture,
        calibrationRef.current.showSkeleton,
        dualSnap,
      );

      if (palmSnap.state === 'cancelled') {
        scheduleCancelledReset();
      } else if (cancelNoticeTimerRef.current !== null) {
        window.clearTimeout(cancelNoticeTimerRef.current);
        cancelNoticeTimerRef.current = null;
      }

      // 2. Push gesture stroke OR confirmed palm-origin refog to GlassEngine with strict mutual exclusion
      const engine = engineRef.current;
      let canvasCoords: { x: number; y: number } | null = null;
      let strokeActive = false;

      if (engine) {
        if (output.strokeBreak || output.hands.length !== 1 || isDualBlocking) {
          engine.endGestureStroke();
        }

        if (isDualBlocking) {
          engine.setPalmRefogState(false);
        } else if (palmResult.shouldRefog) {
          engine.endGestureStroke();
          engine.setPalmRefogState(
            true,
            palmResult.palmOrigin.x,
            palmResult.palmOrigin.y,
          );
        } else {
          engine.setPalmRefogState(false);

          if (
            output.hands.length === 1 &&
            palmSnap.state !== 'confirming' &&
            output.hands[0].gesture === 'wipe' &&
            output.hands[0].confidence >= MIN_DRAW_CONFIDENCE
          ) {
            const hand = output.hands[0];
            const targetTool: StudioToolId =
              activeToolRef.current === 'draw' ? 'draw' : 'wipe';
            const res = engine.pushGestureSample(
              hand.indexTip.x,
              hand.indexTip.y,
              targetTool,
              1,
              nowMs,
            );
            canvasCoords = { x: res.x, y: res.y };
            strokeActive = true;
          } else {
            // Keep pen lifted cleanly on single-hand pinch ('pinch'), neutral hover, or low confidence
            engine.endGestureStroke();
          }
        }
      }

      const pipelineLatencyMs = performance.now() - frameStart;
      const playbackQuality =
        typeof video.getVideoPlaybackQuality === 'function'
          ? video.getVideoPlaybackQuality()
          : null;
      const droppedCameraFrames =
        playbackQuality && typeof playbackQuality.droppedVideoFrames === 'number'
          ? playbackQuality.droppedVideoFrames
          : null;

      diagnosticsRef.current.recordProcessedFrame({
        nowMs,
        inferenceMs: output.inferenceMs,
        pipelineLatencyMs,
        confidence: output.primaryConfidence,
        droppedCameraFrames,
        rawTip: output.rawTip,
        filteredTip: output.filteredTip,
        rawPalm: output.rawPalm,
        filteredPalm: output.filteredPalm,
        canvasCoords,
        gestureState: effectivePipelineState,
        transitionReason: output.transitionReason,
        strokeActive,
        strokeBreakReason: output.strokeBreakReason,
      });

      const effectivePenState =
        dualResult.isOwningInteraction || isDualBlocking
          ? 'PEN_LIFTED'
          : palmSnap.state === 'confirming' || palmSnap.state === 'refogging'
            ? 'PEN_LIFTED'
            : output.penState;

      // 3. Refresh UI immediately on state changes & at ~16Hz during countdown or dual-hand sizing
      const syncIntervalMs =
        dualResult.isOwningInteraction ||
        palmSnap.state === 'confirming' ||
        palmSnap.state === 'palm-detected'
          ? 60
          : 240;
      const discreteKey = `${output.hands.length}:${effectivePipelineState}:${effectivePenState}:${dualSnap.state}:${dualSnap.target}:${dualSnap.currentSizePx}:${palmSnap.state}:${palmSnap.lastCancelReason}:${palmSnap.awaitingPalmRelease}:${output.isPinching}:${output.isPaused}`;
      const discreteChanged = discreteKey !== lastDiscreteKeyRef.current;
      if (discreteChanged || nowMs - lastUiSyncRef.current >= syncIntervalMs) {
        lastDiscreteKeyRef.current = discreteKey;
        lastUiSyncRef.current = nowMs;
        setSnapshot({
          status: 'active',
          errorMessage: null,
          detectedHandsCount: output.hands.length,
          primaryGesture: effectivePrimaryGesture,
          pipelineState: effectivePipelineState,
          primaryConfidence: output.primaryConfidence,
          isPinching: output.isPinching,
          isPaused: output.isPaused || effectivePenState !== 'DRAWING',
          penState: effectivePenState,
          palmHoldProgress: palmSnap.countdownProgress,
          isPalmRefogging: palmResult.shouldRefog,
          palmRefog: palmSnap,
          dualHandSize: dualSnap,
          hands: overlayHands,
          detectionFps: output.detectionFps,
          diagnostics: diagnosticsRef.current.getSnapshot(),
        });
      }
    },
    [engineRef, previewSkeletonRef, skeletonRef],
  );

  const startLoop = useCallback(() => {
    stopLoop();
    const video = videoRef.current;
    if (!video) return;

    isRunningLoopRef.current = true;

    // Prefer requestVideoFrameCallback so each freshly decoded webcam frame
    // triggers inference immediately without stale queues or wasted 60Hz polls.
    if (typeof video.requestVideoFrameCallback === 'function') {
      const onVideoFrame = (
        now: number,
        metadata: { presentedFrames?: number },
      ) => {
        if (!isRunningLoopRef.current || !cameraManagerRef.current?.isActive()) return;
        handleFrame(now, metadata?.presentedFrames);
        if (isRunningLoopRef.current && videoRef.current) {
          vfcRef.current = videoRef.current.requestVideoFrameCallback(onVideoFrame);
        }
      };
      vfcRef.current = video.requestVideoFrameCallback(onVideoFrame);
      return;
    }

    const tick = (now: number) => {
      if (!isRunningLoopRef.current || !cameraManagerRef.current?.isActive()) return;
      handleFrame(now);
      if (isRunningLoopRef.current) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [handleFrame, stopLoop]);

  const startCamera = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;

    if (!cameraManagerRef.current) {
      cameraManagerRef.current = new CameraManager();
    }
    if (!trackerRef.current) {
      trackerRef.current = new HandTracker();
    }

    diagnosticsRef.current.reset();
    const currentPalmRefog = palmRefogControllerRef.current.handleCameraStopped();
    dualHandSizeControllerRef.current.reset();
    const resetDual = createInitialDualHandSizeSnapshot(
      selectedTextSizePxRef.current !== null ? 'text' : 'brush',
      brushSizePxRef.current,
      selectedTextSizePxRef.current ?? TEXT_SIZE_DEFAULT_PX,
    );
    prevDualStateRef.current = resetDual.state;
    setSnapshot({
      ...INITIAL_SNAPSHOT,
      palmRefog: currentPalmRefog,
      dualHandSize: resetDual,
      status: 'requesting-permission',
      errorMessage: null,
    });

    // Preload MediaPipe JS chunk in parallel while the user responds to camera prompt
    preloadVisionRuntime();

    try {
      await cameraManagerRef.current.start(video);
      if (!isMountedRef.current) {
        cameraManagerRef.current.stop(video);
        return;
      }

      setSnapshot((prev) => ({
        ...prev,
        status: 'loading-model',
        errorMessage: null,
      }));

      await trackerRef.current.initialize();
      if (!isMountedRef.current || !cameraManagerRef.current.isActive()) {
        return;
      }

      lastDiscreteKeyRef.current = '';
      setSnapshot((prev) => ({
        ...prev,
        status: 'active',
        pipelineState: 'searching',
        errorMessage: null,
      }));

      startLoop();
    } catch (error) {
      cameraManagerRef.current.stop(video);
      stopLoop();
      if (!isMountedRef.current) return;

      const safePalmRefog = palmRefogControllerRef.current.handleCameraStopped();
      if (error instanceof CameraError) {
        setSnapshot({
          ...INITIAL_SNAPSHOT,
          palmRefog: safePalmRefog,
          status: error.status,
          errorMessage: error.message,
        });
      } else {
        setSnapshot({
          ...INITIAL_SNAPSHOT,
          palmRefog: safePalmRefog,
          status: 'error',
          errorMessage:
            'Hand-tracking model failed to initialize. Verify local MediaPipe assets and try again.',
        });
      }
    }
  }, [startLoop, stopLoop]);

  const toggleCamera = useCallback(() => {
    if (
      snapshot.status === 'active' ||
      snapshot.status === 'requesting-permission' ||
      snapshot.status === 'loading-model'
    ) {
      stopCamera();
    } else {
      void startCamera();
    }
  }, [snapshot.status, startCamera, stopCamera]);

  const updateCalibration = useCallback(
    <K extends keyof GestureCalibrationSettings>(
      key: K,
      value: GestureCalibrationSettings[K],
    ) => {
      setCalibration((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const showNotice = useCallback((message: string, durationMs = 2400) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setCalibrationNotice(message);
    noticeTimerRef.current = window.setTimeout(() => {
      setCalibrationNotice(null);
      noticeTimerRef.current = null;
    }, durationMs);
  }, []);

  const calibrateCenter = useCallback(() => {
    const tip = latestRawTipRef.current;
    if (!tip) {
      setCalibration((prev) => ({ ...prev, centerOffset: { x: 0, y: 0 } }));
      showNotice('Center reset — hold one hand in view to calibrate offset.', 2600);
      return;
    }

    setCalibration((prev) => {
      const span = 1 - prev.sensitivityPadding * 2;
      const unmappedX = tip.x * span + prev.sensitivityPadding + prev.centerOffset.x;
      const unmappedY = tip.y * span + prev.sensitivityPadding + prev.centerOffset.y;

      return {
        ...prev,
        centerOffset: {
          x: Math.min(0.22, Math.max(-0.22, unmappedX - 0.5)),
          y: Math.min(0.22, Math.max(-0.22, unmappedY - 0.5)),
        },
      };
    });

    showNotice('Neutral hand center calibrated.');
  }, [showNotice]);

  const resetCalibration = useCallback(() => {
    setCalibration(DEFAULT_CALIBRATION);
    showNotice('Calibration defaults restored.');
  }, [showNotice]);

  useEffect(() => {
    isMountedRef.current = true;
    window.__FUFU_TRACKING_DIAGNOSTICS__ = () => diagnosticsRef.current.getSnapshot();

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        engineRef.current?.endGestureStroke();
        engineRef.current?.setPalmRefogState(false);
        trackerRef.current?.resetTrackingState();
        palmRefogControllerRef.current.handleCameraStopped();
        dualHandSizeControllerRef.current.reset();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isMountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (cancelNoticeTimerRef.current !== null) {
        window.clearTimeout(cancelNoticeTimerRef.current);
      }
      delete window.__FUFU_TRACKING_DIAGNOSTICS__;
      stopLoop();
      cameraManagerRef.current?.stop(videoRef.current);
      trackerRef.current?.dispose();
    };
  }, [engineRef, stopLoop]);

  return {
    videoRef,
    snapshot,
    calibration,
    calibrationNotice,
    palmRefogPermission,
    grantPalmRefogPermission,
    declinePalmRefogPermission,
    revokePalmRefogPermission,
    cancelPalmRefog,
    startCamera,
    stopCamera,
    toggleCamera,
    updateCalibration,
    calibrateCenter,
    resetCalibration,
  };
}
