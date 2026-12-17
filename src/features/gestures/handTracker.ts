import type { HandLandmarker, HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { GestureRecognizer } from './gestureRecognizer';
import { OneEuroPointFilter } from './oneEuroFilter';
import type {
  DetectedGestureType,
  GestureCalibrationSettings,
  HandLandmarkPoint,
  HandednessLabel,
  Point2D,
  SingleHandPenState,
  TrackedHand,
  TrackingPipelineState,
} from './types';

const WASM_ROOT = '/mediapipe/wasm';
const MODEL_ASSET_PATH = '/mediapipe/models/hand_landmarker.task';

export const MIN_DRAW_CONFIDENCE = 0.48;
const MAX_SINGLE_FRAME_JUMP = 0.28;
const MICRO_OCCLUSION_MS = 240;
const LOST_HAND_TIMEOUT_MS = 380;
const HAND_LOST_REPORT_DELAY_MS = 240;

interface HandSlotMemory {
  slotKey: string;
  tipFilter: OneEuroPointFilter;
  palmFilter: OneEuroPointFilter;
  lastRawWrist: HandLandmarkPoint;
  lastMappedTip: HandLandmarkPoint;
  lastRawSmoothed: HandLandmarkPoint[];
  lastMappedSmoothed: HandLandmarkPoint[];
  lastSeenAt: number;
  lastGesture: DetectedGestureType;
}

export interface HandFrameOutput {
  timestamp: number;
  inferenceMs: number;
  hands: TrackedHand[];
  primaryGesture: DetectedGestureType;
  pipelineState: TrackingPipelineState;
  penState: SingleHandPenState;
  primaryConfidence: number;
  isPinching: boolean;
  isPaused: boolean;
  palmHoldProgress: number;
  isPalmRefogging: boolean;
  strokeBreak: boolean;
  strokeBreakReason: string;
  transitionReason: string;
  rawTip: Point2D | null;
  filteredTip: Point2D | null;
  rawPalm: Point2D | null;
  filteredPalm: Point2D | null;
  detectionFps: number;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function computePalmCentroid(points: HandLandmarkPoint[]): HandLandmarkPoint {
  const indices = [0, 5, 9, 13, 17];
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const idx of indices) {
    sx += points[idx].x;
    sy += points[idx].y;
    sz += points[idx].z;
  }
  const n = indices.length;
  return { x: sx / n, y: sy / n, z: sz / n };
}

function isValidHandGeometry(landmarks: HandLandmarkPoint[]): boolean {
  if (landmarks.length < 21) return false;
  for (let i = 0; i < 21; i += 1) {
    const p = landmarks[i];
    if (
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      p.x < -0.24 ||
      p.x > 1.24 ||
      p.y < -0.24 ||
      p.y > 1.24
    ) {
      return false;
    }
  }
  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const span = Math.hypot(wrist.x - middleMcp.x, wrist.y - middleMcp.y);
  return span >= 0.022 && span <= 0.78;
}

export function mapCalibratedPoint(
  point: HandLandmarkPoint,
  calibration: GestureCalibrationSettings,
): HandLandmarkPoint {
  const mirroredX = calibration.mirrorPreview ? 1 - point.x : point.x;
  const pad = Math.min(0.2, Math.max(0.02, calibration.sensitivityPadding));
  const span = 1 - pad * 2;

  const shiftedX = mirroredX - calibration.centerOffset.x;
  const shiftedY = point.y - calibration.centerOffset.y;

  return {
    x: clamp01((shiftedX - pad) / span),
    y: clamp01((shiftedY - pad) / span),
    z: point.z,
  };
}

export function preloadVisionRuntime(): void {
  void import('@mediapipe/tasks-vision').catch(() => undefined);
}

export class HandTracker {
  private landmarker: HandLandmarker | null = null;
  private initPromise: Promise<void> | null = null;
  private readonly recognizer = new GestureRecognizer();
  private readonly slots: HandSlotMemory[] = [];

  private isInferring = false;
  private lastVideoTime = -1;
  private lastPresentedFrames = -1;
  private lastMediaPipeTimestampMs = 0;
  private lastDetectTime = 0;
  private fpsSamples: number[] = [];
  private hadActiveHand = false;
  private lastHandPresentAt = 0;
  private lastValidHandSeen = false;
  private wasZeroHandsFrame = false;

  public isLoaded(): boolean {
    return this.landmarker !== null;
  }

  public async initialize(): Promise<void> {
    if (this.landmarker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.loadLandmarker();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  public resetTrackingState(): void {
    this.slots.length = 0;
    this.recognizer.reset();
    this.lastVideoTime = -1;
    this.lastPresentedFrames = -1;
    this.lastDetectTime = 0;
    this.hadActiveHand = false;
    this.lastHandPresentAt = 0;
    this.lastValidHandSeen = false;
    this.wasZeroHandsFrame = false;
    this.fpsSamples = [];
  }

  public dispose(): void {
    this.resetTrackingState();
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore cleanup errors on dispose
      }
      this.landmarker = null;
    }
  }

  /**
   * Runs MediaPipe inference for a freshly decoded video frame.
   * Returns null if video is not ready, duplicate frame, or inference is already running.
   */
  public processVideoFrame(
    video: HTMLVideoElement,
    nowMs: number,
    calibration: GestureCalibrationSettings,
    presentedFrames?: number,
  ): HandFrameOutput | null {
    if (!this.landmarker || this.isInferring) return null;
    if (video.readyState < 2 || video.paused || video.ended || video.videoWidth === 0) {
      return null;
    }

    if (
      presentedFrames !== undefined &&
      presentedFrames === this.lastPresentedFrames
    ) {
      return null;
    }
    if (
      presentedFrames === undefined &&
      video.currentTime === this.lastVideoTime
    ) {
      return null;
    }

    const detectDt = this.lastDetectTime > 0 ? nowMs - this.lastDetectTime : 33.3;
    this.lastDetectTime = nowMs;
    this.lastVideoTime = video.currentTime;
    if (presentedFrames !== undefined) {
      this.lastPresentedFrames = presentedFrames;
    }

    if (detectDt > 1 && detectDt < 500) {
      this.fpsSamples.push(1000 / detectDt);
      if (this.fpsSamples.length > 14) this.fpsSamples.shift();
    }

    const avgFps =
      this.fpsSamples.length > 0
        ? Math.round(
            this.fpsSamples.reduce((sum, val) => sum + val, 0) / this.fpsSamples.length,
          )
        : 0;

    // MediaPipe VIDEO mode requires strictly monotonically increasing integer ms timestamps
    const mpTimestamp = Math.max(
      this.lastMediaPipeTimestampMs + 1,
      Math.round(nowMs),
    );
    this.lastMediaPipeTimestampMs = mpTimestamp;

    this.isInferring = true;
    const inferStart = performance.now();
    let result: HandLandmarkerResult;
    try {
      result = this.landmarker.detectForVideo(video, mpTimestamp);
    } catch {
      this.isInferring = false;
      return null;
    }
    const inferenceMs = performance.now() - inferStart;
    this.isInferring = false;

    for (let s = this.slots.length - 1; s >= 0; s -= 1) {
      if (nowMs - this.slots[s].lastSeenAt > LOST_HAND_TIMEOUT_MS) {
        this.recognizer.clearHand(this.slots[s].slotKey);
        this.slots.splice(s, 1);
      }
    }

    const videoAspect =
      video.videoWidth > 0 && video.videoHeight > 0
        ? video.videoWidth / video.videoHeight
        : 4 / 3;

    const rawHands = result.landmarks ?? [];
    const rawHandedness = result.handednesses ?? [];
    const trackedHands: TrackedHand[] = [];
    const usedSlots = new Set<string>();
    let strokeBreak = false;
    let strokeBreakReason = 'none';

    const responsiveness = Math.min(1, Math.max(0, (calibration.smoothing - 0.15) / 0.75));
    const minCutoffHz = 2.0 + responsiveness * 3.0;
    const beta = 22.0 + responsiveness * 52.0;
    const gestureJointAlpha = 0.8 + responsiveness * 0.16;

    for (let i = 0; i < rawHands.length; i += 1) {
      const rawLandmarks = rawHands[i];
      if (!isValidHandGeometry(rawLandmarks)) {
        strokeBreak = true;
        strokeBreakReason = 'invalid-hand-geometry';
        continue;
      }

      const handednessInfo = rawHandedness[i]?.[0];
      const rawScore = handednessInfo?.score ?? 0.68;

      const palmMarginDist = Math.min(
        rawLandmarks[9].x,
        1 - rawLandmarks[9].x,
        rawLandmarks[9].y,
        1 - rawLandmarks[9].y,
      );
      const framingFactor =
        palmMarginDist >= 0.08 ? 1 : Math.max(0.55, 0.7 + palmMarginDist * 3.5);
      const confidence = clamp01(rawScore * 0.85 * framingFactor + 0.14);

      const rawLabel = handednessInfo?.categoryName;
      let handedness: HandednessLabel =
        rawLabel === 'Left' || rawLabel === 'Right' ? rawLabel : 'Unknown';
      if (calibration.mirrorPreview && handedness !== 'Unknown') {
        handedness = handedness === 'Left' ? 'Right' : 'Left';
      }

      const rawMirrored = rawLandmarks.map((pt) => ({
        x: calibration.mirrorPreview ? 1 - pt.x : pt.x,
        y: pt.y,
        z: pt.z,
      }));
      const mapped = rawLandmarks.map((pt) => mapCalibratedPoint(pt, calibration));
      const wrist = mapped[0];

      let matchedSlot: HandSlotMemory | null = null;
      let bestDist = this.slots.length === 1 && rawHands.length === 1 ? 0.54 : 0.36;
      for (const slot of this.slots) {
        if (usedSlots.has(slot.slotKey)) continue;
        const d = Math.hypot(wrist.x - slot.lastRawWrist.x, wrist.y - slot.lastRawWrist.y);
        if (d < bestDist) {
          bestDist = d;
          matchedSlot = slot;
        }
      }

      if (!matchedSlot) {
        const slotKey = `hand-slot-${i}-${Math.round(nowMs)}`;
        matchedSlot = {
          slotKey,
          tipFilter: new OneEuroPointFilter(),
          palmFilter: new OneEuroPointFilter(),
          lastRawWrist: wrist,
          lastMappedTip: mapped[8],
          lastRawSmoothed: rawMirrored,
          lastMappedSmoothed: mapped,
          lastSeenAt: nowMs,
          lastGesture: 'none',
        };
        this.slots.push(matchedSlot);
        strokeBreak = true;
        strokeBreakReason = 'new-hand-acquired';
      } else {
        const jumpDist = Math.hypot(
          mapped[8].x - matchedSlot.lastMappedTip.x,
          mapped[8].y - matchedSlot.lastMappedTip.y,
        );
        const wristJumpDist = Math.hypot(
          wrist.x - matchedSlot.lastRawWrist.x,
          wrist.y - matchedSlot.lastRawWrist.y,
        );
        const gapMs = nowMs - matchedSlot.lastSeenAt;
        const reacquiredAfterLoss = this.wasZeroHandsFrame && (gapMs > 75 || jumpDist > 0.025);

        if (
          jumpDist > MAX_SINGLE_FRAME_JUMP ||
          wristJumpDist > MAX_SINGLE_FRAME_JUMP ||
          gapMs > MICRO_OCCLUSION_MS ||
          reacquiredAfterLoss
        ) {
          matchedSlot.tipFilter.reset();
          matchedSlot.palmFilter.reset();
          matchedSlot.lastRawSmoothed = rawMirrored;
          matchedSlot.lastMappedSmoothed = mapped;
          strokeBreak = true;
          strokeBreakReason =
            jumpDist > MAX_SINGLE_FRAME_JUMP || wristJumpDist > MAX_SINGLE_FRAME_JUMP
              ? 'jump-guard-break'
              : reacquiredAfterLoss
                ? 'reacquired-after-loss'
                : 'occlusion-gap-break';
        }
      }

      usedSlots.add(matchedSlot.slotKey);

      // Uniformly filter all 21 raw mirrored landmarks so GestureRecognizer has zero phase skew
      // between thumb, wrist, and index tip, and zero camera-padding distortion.
      const rawSmoothed = rawMirrored.map((pt, idx) => {
        const prev = matchedSlot.lastRawSmoothed[idx] ?? pt;
        return {
          x: prev.x + (pt.x - prev.x) * gestureJointAlpha,
          y: prev.y + (pt.y - prev.y) * gestureJointAlpha,
          z: prev.z + (pt.z - prev.z) * gestureJointAlpha,
        };
      });

      const smoothed = mapped.map((pt, idx) => {
        const prev = matchedSlot.lastMappedSmoothed[idx] ?? pt;
        return {
          x: prev.x + (pt.x - prev.x) * gestureJointAlpha,
          y: prev.y + (pt.y - prev.y) * gestureJointAlpha,
          z: prev.z + (pt.z - prev.z) * gestureJointAlpha,
        };
      });

      const filteredTip = matchedSlot.tipFilter.filter(mapped[8], nowMs, minCutoffHz, beta);
      smoothed[8] = filteredTip;

      const rawPalmCenter = computePalmCentroid(rawSmoothed);
      const rawMappedPalm = computePalmCentroid(mapped);
      const filteredPalm = matchedSlot.palmFilter.filter(
        rawMappedPalm,
        nowMs,
        Math.max(1.0, minCutoffHz * 0.75),
        beta * 0.65,
      );

      matchedSlot.lastRawWrist = wrist;
      matchedSlot.lastMappedTip = mapped[8];
      matchedSlot.lastRawSmoothed = rawSmoothed;
      matchedSlot.lastMappedSmoothed = smoothed;
      matchedSlot.lastSeenAt = nowMs;

      const classification = this.recognizer.classify(
        rawSmoothed,
        matchedSlot.slotKey,
        calibration.pinchThreshold,
        nowMs,
        videoAspect,
      );

      // Entering or resuming out of pinch / non-wipe state MUST break the stroke cleanly
      // so zero straight line connects old end to new resume coordinates.
      if (
        rawHands.length === 1 &&
        matchedSlot.lastGesture !== 'wipe' &&
        classification.gesture === 'wipe'
      ) {
        strokeBreak = true;
        strokeBreakReason =
          matchedSlot.lastGesture === 'pinch' ? 'pen-resume-break' : 'gesture-resume-break';
      } else if (
        rawHands.length === 1 &&
        matchedSlot.lastGesture === 'wipe' &&
        classification.gesture !== 'wipe'
      ) {
        strokeBreak = true;
        strokeBreakReason =
          classification.gesture === 'pinch'
            ? 'pen-lifted-pinch'
            : classification.transitionReason;
      }
      matchedSlot.lastGesture = classification.gesture;

      trackedHands.push({
        index: i,
        handedness,
        confidence,
        landmarks: smoothed,
        rawLandmarks: rawSmoothed,
        indexTip: {
          x: clamp01(filteredTip.x),
          y: clamp01(filteredTip.y),
          z: filteredTip.z,
        },
        rawTip: {
          x: clamp01(mapped[8].x),
          y: clamp01(mapped[8].y),
          z: mapped[8].z,
        },
        palmCenter: {
          x: clamp01(filteredPalm.x),
          y: clamp01(filteredPalm.y),
          z: filteredPalm.z,
        },
        rawPalmCenter: {
          x: clamp01(rawPalmCenter.x),
          y: clamp01(rawPalmCenter.y),
          z: rawPalmCenter.z,
        },
        videoAspect,
        gesture: classification.gesture,
        transitionReason: classification.transitionReason,
        pinchDistanceNorm: classification.pinchDistanceNorm,
        isPinching: classification.isPinching,
        palmHoldProgress: classification.palmHoldProgress,
        isPalmRefogging: classification.isPalmRefogging,
      });
    }

    if (trackedHands.length === 0) {
      this.wasZeroHandsFrame = true;
      const absentForMs =
        this.lastHandPresentAt > 0 ? nowMs - this.lastHandPresentAt : 9999;

      // Tolerate brief 1-4 frame blur cleanly by pausing active stroke without flashing Hand Lost
      if (this.hadActiveHand && absentForMs <= HAND_LOST_REPORT_DELAY_MS) {
        return {
          timestamp: nowMs,
          inferenceMs,
          hands: [],
          primaryGesture: 'none',
          pipelineState: 'hand-detected',
          penState: 'TRACKING_LOST',
          primaryConfidence: 0,
          isPinching: false,
          isPaused: true,
          palmHoldProgress: 0,
          isPalmRefogging: false,
          strokeBreak: true,
          strokeBreakReason: 'micro-absence-grace',
          transitionReason: 'micro-absence-grace',
          rawTip: null,
          filteredTip: null,
          rawPalm: null,
          filteredPalm: null,
          detectionFps: avgFps,
        };
      }

      if (this.hadActiveHand) {
        this.hadActiveHand = false;
      }

      const showLostStatus = this.lastValidHandSeen && absentForMs < 1300;
      return {
        timestamp: nowMs,
        inferenceMs,
        hands: [],
        primaryGesture: 'none',
        pipelineState: showLostStatus ? 'hand-lost' : 'searching',
        penState: 'TRACKING_LOST',
        primaryConfidence: 0,
        isPinching: false,
        isPaused: false,
        palmHoldProgress: 0,
        isPalmRefogging: false,
        strokeBreak: true,
        strokeBreakReason: showLostStatus ? 'hand-lost' : 'searching',
        transitionReason: showLostStatus ? 'hand-absent-timeout' : 'searching',
        rawTip: null,
        filteredTip: null,
        rawPalm: null,
        filteredPalm: null,
        detectionFps: avgFps,
      };
    }

    this.wasZeroHandsFrame = false;
    this.hadActiveHand = true;
    this.lastValidHandSeen = true;
    this.lastHandPresentAt = nowMs;

    if (trackedHands.length >= 2) {
      return {
        timestamp: nowMs,
        inferenceMs,
        hands: trackedHands,
        primaryGesture: 'two-hand',
        pipelineState: 'two-hand',
        penState: 'PEN_LIFTED',
        primaryConfidence: Math.max(...trackedHands.map((h) => h.confidence)),
        isPinching: false,
        isPaused: true,
        palmHoldProgress: 0,
        isPalmRefogging: false,
        strokeBreak: true,
        strokeBreakReason: 'two-hands-paused',
        transitionReason: 'two-hands',
        rawTip: trackedHands[0].rawTip,
        filteredTip: trackedHands[0].indexTip,
        rawPalm: trackedHands[0].rawPalmCenter,
        filteredPalm: trackedHands[0].palmCenter,
        detectionFps: avgFps,
      };
    }

    const primary = trackedHands[0];
    const hasReliableConfidence = primary.confidence >= MIN_DRAW_CONFIDENCE;
    const isDrawing = primary.gesture === 'wipe' && hasReliableConfidence;
    const isPaused = !isDrawing;

    const penState: SingleHandPenState = !hasReliableConfidence
      ? 'TRACKING_LOST'
      : primary.gesture === 'pinch' ||
          primary.transitionReason === 'pinch-approaching-pause'
        ? 'PEN_LIFTED'
        : isDrawing
          ? 'DRAWING'
          : 'PEN_LIFTED';

    const pipelineState: TrackingPipelineState = !hasReliableConfidence
      ? 'hand-lost'
      : primary.gesture === 'wipe'
        ? 'wiping'
        : primary.gesture === 'pinch'
          ? 'pinch'
          : primary.gesture === 'palm-refog'
            ? 'palm-refog'
            : primary.gesture === 'palm-hold'
              ? 'palm-arming'
              : 'hand-detected';

    const finalStrokeBreak = strokeBreak || isPaused;
    const finalBreakReason = strokeBreak
      ? strokeBreakReason
      : !hasReliableConfidence
        ? 'low-confidence-tracking-lost'
        : isPaused
          ? primary.transitionReason
          : 'active-stroke';

    return {
      timestamp: nowMs,
      inferenceMs,
      hands: trackedHands,
      primaryGesture: primary.gesture,
      pipelineState,
      penState,
      primaryConfidence: primary.confidence,
      isPinching: primary.isPinching,
      isPaused,
      palmHoldProgress: primary.palmHoldProgress,
      isPalmRefogging: primary.isPalmRefogging,
      strokeBreak: finalStrokeBreak,
      strokeBreakReason: finalBreakReason,
      transitionReason: primary.transitionReason,
      rawTip: primary.rawTip,
      filteredTip: primary.indexTip,
      rawPalm: primary.rawPalmCenter,
      filteredPalm: primary.palmCenter,
      detectionFps: avgFps,
    };
  }

  private async loadLandmarker(): Promise<void> {
    const { FilesetResolver, HandLandmarker } = await import(
      '@mediapipe/tasks-vision'
    );
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);

    const baseOptions = {
      modelAssetPath: MODEL_ASSET_PATH,
    };

    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.45,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    } catch {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.45,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    }
  }
}
