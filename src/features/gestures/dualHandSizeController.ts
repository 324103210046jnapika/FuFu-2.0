import {
  BRUSH_SIZE_DEFAULT_PX,
  BRUSH_SIZE_MAX_PX,
  BRUSH_SIZE_MIN_PX,
  TEXT_SIZE_DEFAULT_PX,
  TEXT_SIZE_MAX_PX,
  TEXT_SIZE_MIN_PX,
} from '@/features/studio/textTypes';
import type {
  DualHandSizeCancelReason,
  DualHandSizeSnapshot,
  DualHandSizeState,
  DualHandSizeTarget,
  HandLandmarkPoint,
  Point2D,
  TrackedHand,
} from './types';

export const DUAL_HAND_CONFIRM_MS = 400; // Deliberate 350–500ms confirmation gate
export const DUAL_HAND_RELEASE_SETTLE_MS = 220;
const DUAL_HAND_MIN_CONFIDENCE = 0.5;
const DUAL_HAND_MIN_NEUTRAL_SPAN = 0.05;
const DUAL_HAND_CANCEL_NOTICE_MS = 950;
const DUAL_HAND_DISTANCE_DEADBAND = 0.008;
const DUAL_HAND_DISTANCE_SMOOTH_ALPHA = 0.36;

export interface DualHandSizeEvaluationInput {
  nowMs: number;
  cameraActive: boolean;
  hands: TrackedHand[];
  pinchThreshold: number;
  target: DualHandSizeTarget;
  currentBrushSizePx: number;
  currentTextSizePx: number | null;
}

export interface DualHandSizeEvaluationResult {
  snapshot: DualHandSizeSnapshot;
  isOwningInteraction: boolean;
  previewSizePx: number | null;
  committedSizePx: number | null;
  committedTarget: DualHandSizeTarget | null;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function getPinchMidpoint(hand: TrackedHand): Point2D | null {
  const pts: HandLandmarkPoint[] =
    hand.rawLandmarks.length >= 21 ? hand.rawLandmarks : hand.landmarks;
  if (pts.length < 9) return null;
  const thumb = pts[4];
  const index = pts[8];
  if (
    !Number.isFinite(thumb.x) ||
    !Number.isFinite(thumb.y) ||
    !Number.isFinite(index.x) ||
    !Number.isFinite(index.y)
  ) {
    return null;
  }
  return {
    x: (thumb.x + index.x) * 0.5,
    y: (thumb.y + index.y) * 0.5,
  };
}

function isHandPinching(
  hand: TrackedHand,
  pinchThreshold: number,
  wasPinchActive: boolean,
): boolean {
  if (hand.isPinching || hand.gesture === 'pinch') return true;
  // Slightly wider hysteresis while already inside dual-hand control so subtle tremor doesn't drop mid-drag
  const gate = wasPinchActive ? pinchThreshold + 0.14 : pinchThreshold + 0.05;
  return hand.pinchDistanceNorm <= gate;
}

export function createInitialDualHandSizeSnapshot(
  target: DualHandSizeTarget = 'brush',
  currentBrushSizePx = BRUSH_SIZE_DEFAULT_PX,
  currentTextSizePx = TEXT_SIZE_DEFAULT_PX,
): DualHandSizeSnapshot {
  const minSizePx = target === 'text' ? TEXT_SIZE_MIN_PX : BRUSH_SIZE_MIN_PX;
  const maxSizePx = target === 'text' ? TEXT_SIZE_MAX_PX : BRUSH_SIZE_MAX_PX;
  const currentSizePx =
    target === 'text' ? currentTextSizePx : currentBrushSizePx;
  return {
    state: 'idle',
    target,
    statusLabel: 'Size Control Idle',
    hintLabel: 'Pinch both hands briefly to adjust size',
    confirmProgress: 0,
    currentSizePx,
    baselineSizePx: currentSizePx,
    minSizePx,
    maxSizePx,
    unit: 'px',
    pinchPointA: null,
    pinchPointB: null,
    lastCancelReason: 'none',
  };
}

/**
 * Coordinates deliberate two-hand pinch-to-resize control for either
 * handwriting thickness (3–36 px) or selected text font size (12–120 px).
 */
export class DualHandSizeController {
  private state: DualHandSizeState = 'idle';
  private activeTarget: DualHandSizeTarget = 'brush';
  private confirmStartMs: number | null = null;
  private cancelNoticeUntilMs = 0;
  private settleUntilMs = 0;

  private neutralDistance = 0.2;
  private smoothedDistance = 0.2;
  private lastAppliedDistance = 0.2;
  private baselineSizePx = BRUSH_SIZE_DEFAULT_PX;
  private currentSizePx = BRUSH_SIZE_DEFAULT_PX;

  private lastPinchA: Point2D | null = null;
  private lastPinchB: Point2D | null = null;
  private lastCancelReason: DualHandSizeCancelReason = 'none';

  public isPostReleaseSettling(nowMs: number): boolean {
    return nowMs < this.settleUntilMs;
  }

  public isOwning(): boolean {
    return this.state === 'confirming' || this.state === 'active';
  }

  public reset(): void {
    this.state = 'idle';
    this.confirmStartMs = null;
    this.cancelNoticeUntilMs = 0;
    this.settleUntilMs = 0;
    this.lastPinchA = null;
    this.lastPinchB = null;
    this.lastCancelReason = 'none';
  }

  public evaluate(input: DualHandSizeEvaluationInput): DualHandSizeEvaluationResult {
    const {
      nowMs,
      cameraActive,
      hands,
      pinchThreshold,
      target,
      currentBrushSizePx,
      currentTextSizePx,
    } = input;

    const idleBaseline =
      target === 'text' && currentTextSizePx !== null
        ? clamp(currentTextSizePx, TEXT_SIZE_MIN_PX, TEXT_SIZE_MAX_PX)
        : clamp(currentBrushSizePx, BRUSH_SIZE_MIN_PX, BRUSH_SIZE_MAX_PX);

    if (!cameraActive) {
      this.reset();
      this.activeTarget = target;
      this.baselineSizePx = idleBaseline;
      this.currentSizePx = idleBaseline;
      return {
        snapshot: this.buildSnapshot(target, nowMs),
        isOwningInteraction: false,
        previewSizePx: null,
        committedSizePx: null,
        committedTarget: null,
      };
    }

    if (this.state === 'cancelled' && nowMs >= this.cancelNoticeUntilMs) {
      this.state = 'idle';
      this.lastCancelReason = 'none';
    }

    const wasControlling = this.state === 'confirming' || this.state === 'active';

    // Tracking loss or dropping below 2 hands cancels safely without committing unstable sizes or strokes
    if (hands.length !== 2) {
      if (wasControlling) {
        this.currentSizePx = this.baselineSizePx;
        this.enterCancelled(
          nowMs,
          hands.length === 0 ? 'tracking-lost' : 'one-hand-only',
          true,
        );
        return {
          snapshot: this.buildSnapshot(target, nowMs),
          isOwningInteraction: false,
          previewSizePx: null,
          committedSizePx: null,
          committedTarget: null,
        };
      }
      if (this.state !== 'cancelled') {
        this.activeTarget = target;
        this.baselineSizePx = idleBaseline;
        this.currentSizePx = idleBaseline;
      }
      this.lastPinchA = null;
      this.lastPinchB = null;
      return {
        snapshot: this.buildSnapshot(target, nowMs),
        isOwningInteraction: false,
        previewSizePx: null,
        committedSizePx: null,
        committedTarget: null,
      };
    }

    const [handA, handB] = hands;
    if (
      handA.confidence < DUAL_HAND_MIN_CONFIDENCE ||
      handB.confidence < DUAL_HAND_MIN_CONFIDENCE
    ) {
      if (wasControlling) {
        this.currentSizePx = this.baselineSizePx;
        this.enterCancelled(nowMs, 'low-confidence', true);
        return {
          snapshot: this.buildSnapshot(target, nowMs),
          isOwningInteraction: false,
          previewSizePx: null,
          committedSizePx: null,
          committedTarget: null,
        };
      }
      this.activeTarget = target;
      this.baselineSizePx = idleBaseline;
      this.currentSizePx = idleBaseline;
      return {
        snapshot: this.buildSnapshot(target, nowMs),
        isOwningInteraction: false,
        previewSizePx: null,
        committedSizePx: null,
        committedTarget: null,
      };
    }

    const pinchA = getPinchMidpoint(handA);
    const pinchB = getPinchMidpoint(handB);
    if (!pinchA || !pinchB) {
      if (wasControlling) {
        this.currentSizePx = this.baselineSizePx;
        this.enterCancelled(nowMs, 'invalid-geometry', true);
      }
      return {
        snapshot: this.buildSnapshot(target, nowMs),
        isOwningInteraction: false,
        previewSizePx: null,
        committedSizePx: null,
        committedTarget: null,
      };
    }

    const aspect = (handA.videoAspect + handB.videoAspect) * 0.5 || 4 / 3;
    const rawDist = Math.hypot((pinchA.x - pinchB.x) * aspect, pinchA.y - pinchB.y);
    const bothPinching =
      isHandPinching(handA, pinchThreshold, wasControlling) &&
      isHandPinching(handB, pinchThreshold, wasControlling);

    // 1. Active resizing state -> releasing either pinch while tracked commits the new size
    if (this.state === 'active') {
      if (!bothPinching) {
        const committed = Math.round(this.currentSizePx);
        const committedTarget = this.activeTarget;
        this.state = 'idle';
        this.confirmStartMs = null;
        this.lastCancelReason = 'released';
        this.settleUntilMs = nowMs + DUAL_HAND_RELEASE_SETTLE_MS;
        this.lastPinchA = null;
        this.lastPinchB = null;
        return {
          snapshot: this.buildSnapshot(committedTarget, nowMs),
          isOwningInteraction: false,
          previewSizePx: null,
          committedSizePx: committed,
          committedTarget,
        };
      }

      this.lastPinchA = pinchA;
      this.lastPinchB = pinchB;
      this.smoothedDistance +=
        (rawDist - this.smoothedDistance) * DUAL_HAND_DISTANCE_SMOOTH_ALPHA;

      const minPx = this.activeTarget === 'text' ? TEXT_SIZE_MIN_PX : BRUSH_SIZE_MIN_PX;
      const maxPx = this.activeTarget === 'text' ? TEXT_SIZE_MAX_PX : BRUSH_SIZE_MAX_PX;

      if (Math.abs(this.smoothedDistance - this.lastAppliedDistance) >= DUAL_HAND_DISTANCE_DEADBAND) {
        this.lastAppliedDistance = this.smoothedDistance;
        const rel = this.smoothedDistance / Math.max(DUAL_HAND_MIN_NEUTRAL_SPAN, this.neutralDistance);
        const ratioDelta = rel - 1;
        const nextPx =
          ratioDelta >= 0
            ? this.baselineSizePx + (maxPx - this.baselineSizePx) * clamp(ratioDelta / 0.95, 0, 1)
            : this.baselineSizePx + (this.baselineSizePx - minPx) * clamp(ratioDelta / 0.65, -1, 0);
        this.currentSizePx = Math.round(clamp(nextPx, minPx, maxPx));
      }

      return {
        snapshot: this.buildSnapshot(this.activeTarget, nowMs),
        isOwningInteraction: true,
        previewSizePx: Math.round(this.currentSizePx),
        committedSizePx: null,
        committedTarget: null,
      };
    }

    // 2. Confirming dual-hand pinch (requires >= DUAL_HAND_CONFIRM_MS)
    if (this.state === 'confirming') {
      if (!bothPinching) {
        this.enterCancelled(nowMs, 'released', false);
        this.activeTarget = target;
        this.baselineSizePx = idleBaseline;
        this.currentSizePx = idleBaseline;
        return {
          snapshot: this.buildSnapshot(target, nowMs),
          isOwningInteraction: false,
          previewSizePx: null,
          committedSizePx: null,
          committedTarget: null,
        };
      }

      this.lastPinchA = pinchA;
      this.lastPinchB = pinchB;
      this.smoothedDistance += (rawDist - this.smoothedDistance) * 0.45;
      const elapsed = Math.max(0, nowMs - (this.confirmStartMs ?? nowMs));

      if (elapsed >= DUAL_HAND_CONFIRM_MS) {
        this.state = 'active';
        this.confirmStartMs = null;
        this.neutralDistance = Math.max(DUAL_HAND_MIN_NEUTRAL_SPAN, this.smoothedDistance);
        this.lastAppliedDistance = this.neutralDistance;
        this.baselineSizePx = idleBaseline;
        this.currentSizePx = idleBaseline;
        return {
          snapshot: this.buildSnapshot(this.activeTarget, nowMs),
          isOwningInteraction: true,
          previewSizePx: Math.round(this.currentSizePx),
          committedSizePx: null,
          committedTarget: null,
        };
      }

      return {
        snapshot: this.buildSnapshot(this.activeTarget, nowMs),
        isOwningInteraction: true,
        previewSizePx: null,
        committedSizePx: null,
        committedTarget: null,
      };
    }

    // 3. Idle -> check for fresh dual-hand pinch entry
    this.activeTarget = target;
    this.baselineSizePx = idleBaseline;
    this.currentSizePx = idleBaseline;

    if (bothPinching && rawDist >= DUAL_HAND_MIN_NEUTRAL_SPAN) {
      this.state = 'confirming';
      this.confirmStartMs = nowMs;
      this.cancelNoticeUntilMs = 0;
      this.lastCancelReason = 'none';
      this.smoothedDistance = rawDist;
      this.neutralDistance = rawDist;
      this.lastAppliedDistance = rawDist;
      this.lastPinchA = pinchA;
      this.lastPinchB = pinchB;
      return {
        snapshot: this.buildSnapshot(target, nowMs),
        isOwningInteraction: true,
        previewSizePx: null,
        committedSizePx: null,
        committedTarget: null,
      };
    }

    this.lastPinchA = null;
    this.lastPinchB = null;
    return {
      snapshot: this.buildSnapshot(target, nowMs),
      isOwningInteraction: false,
      previewSizePx: null,
      committedSizePx: null,
      committedTarget: null,
    };
  }

  private enterCancelled(
    nowMs: number,
    reason: DualHandSizeCancelReason,
    triggerSettle: boolean,
  ): void {
    this.state = 'cancelled';
    this.confirmStartMs = null;
    this.lastCancelReason = reason;
    this.cancelNoticeUntilMs = nowMs + DUAL_HAND_CANCEL_NOTICE_MS;
    if (triggerSettle) {
      this.settleUntilMs = nowMs + DUAL_HAND_RELEASE_SETTLE_MS;
    }
    this.lastPinchA = null;
    this.lastPinchB = null;
  }

  private buildSnapshot(
    target: DualHandSizeTarget,
    nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now(),
  ): DualHandSizeSnapshot {
    const activeT = this.state === 'active' || this.state === 'confirming' ? this.activeTarget : target;
    const minSizePx = activeT === 'text' ? TEXT_SIZE_MIN_PX : BRUSH_SIZE_MIN_PX;
    const maxSizePx = activeT === 'text' ? TEXT_SIZE_MAX_PX : BRUSH_SIZE_MAX_PX;
    const targetVerb = activeT === 'text' ? 'Adjusting Text Size' : 'Adjusting Brush Size';

    if (this.state === 'confirming') {
      const progress = clamp(
        (nowMs - (this.confirmStartMs ?? nowMs)) / DUAL_HAND_CONFIRM_MS,
        0,
        1,
      );
      return {
        state: 'confirming',
        target: activeT,
        statusLabel: 'Hold Both Pinches…',
        hintLabel: `Confirming dual-hand size control (${Math.round(this.currentSizePx)} px)`,
        confirmProgress: progress,
        currentSizePx: Math.round(this.currentSizePx),
        baselineSizePx: Math.round(this.baselineSizePx),
        minSizePx,
        maxSizePx,
        unit: 'px',
        pinchPointA: this.lastPinchA,
        pinchPointB: this.lastPinchB,
        lastCancelReason: 'none',
      };
    }

    if (this.state === 'active') {
      return {
        state: 'active',
        target: activeT,
        statusLabel: `Size Control Active · ${targetVerb}`,
        hintLabel: 'Move hands apart/together · Release either pinch to apply',
        confirmProgress: 1,
        currentSizePx: Math.round(this.currentSizePx),
        baselineSizePx: Math.round(this.baselineSizePx),
        minSizePx,
        maxSizePx,
        unit: 'px',
        pinchPointA: this.lastPinchA,
        pinchPointB: this.lastPinchB,
        lastCancelReason: 'none',
      };
    }

    if (this.state === 'cancelled') {
      return {
        state: 'cancelled',
        target: activeT,
        statusLabel: 'Size Control Cancelled',
        hintLabel: 'Returned cleanly to one-hand interaction',
        confirmProgress: 0,
        currentSizePx: Math.round(this.currentSizePx),
        baselineSizePx: Math.round(this.baselineSizePx),
        minSizePx,
        maxSizePx,
        unit: 'px',
        pinchPointA: null,
        pinchPointB: null,
        lastCancelReason: this.lastCancelReason,
      };
    }

    return {
      state: 'idle',
      target: activeT,
      statusLabel: 'Size Control Idle',
      hintLabel: 'Pinch both hands briefly to adjust size',
      confirmProgress: 0,
      currentSizePx: Math.round(this.currentSizePx),
      baselineSizePx: Math.round(this.baselineSizePx),
      minSizePx,
      maxSizePx,
      unit: 'px',
      pinchPointA: null,
      pinchPointB: null,
      lastCancelReason: this.lastCancelReason,
    };
  }
}
