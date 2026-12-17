import type { HandLandmarkPoint } from './types';

export interface GestureClassification {
  gesture: 'none' | 'wipe' | 'pinch' | 'palm-hold' | 'palm-refog';
  isPinching: boolean;
  pinchDistanceNorm: number;
  palmHoldProgress: number;
  isPalmRefogging: boolean;
  transitionReason: string;
}

interface HandGestureState {
  isPinching: boolean;
  pinchConfirmFrames: number;
  pinchReleaseFrames: number;
  wipeConfirmFrames: number;
  wipeLostFrames: number;
  openPalmConfirmFrames: number;
  palmHoldStartMs: number | null;
  palmLastSeenAtMs: number;
  palmAnchor: HandLandmarkPoint | null;
  palmCooldownUntilMs: number;
  lastWipeActiveAtMs: number;
  lastWipeMotionAtMs: number;
  prevPalmPoint: HandLandmarkPoint | null;
  prevIndexTip: HandLandmarkPoint | null;
  prevSampleMs: number;
  lastStableGesture: 'none' | 'wipe' | 'pinch' | 'palm-hold' | 'palm-refog';
}

export const PALM_HOLD_CONFIRM_MS = 900;
export const PALM_ARM_DELAY_MS = 200;
export const PALM_COOLDOWN_MS = 700;
export const PINCH_ENTER_CONFIRM_FRAMES = 2;
export const PINCH_EXIT_CONFIRM_FRAMES = 2;
export const PINCH_EXIT_HYSTERESIS_DELTA = 0.14;
export const PINCH_APPROACH_PAD = 0.04;
const PALM_HOLD_GRACE_MS = 280;
const PALM_MAX_ARM_DRIFT = 0.05;
const WIPE_EXIT_GRACE_FRAMES = 5;
const WIPE_TO_PALM_SETTLE_MS = 340;
const PALM_MAX_STEADY_SPEED = 0.45;
const PALM_MAX_STEADY_FRAME_STEP = 0.028;

function toIsotropic(p: HandLandmarkPoint, aspect: number): HandLandmarkPoint {
  return { x: p.x * aspect, y: p.y, z: p.z * aspect };
}

function distanceIso(a: HandLandmarkPoint, b: HandLandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Evaluates whether a finger is extended for general pointing/wiping,
 * tolerating moderate 3D foreshortening during fast sweeps.
 */
function isFingerStraight(
  wrist: HandLandmarkPoint,
  mcp: HandLandmarkPoint,
  pip: HandLandmarkPoint,
  tip: HandLandmarkPoint,
): boolean {
  const wristToTip = distanceIso(wrist, tip);
  const wristToPip = distanceIso(wrist, pip);
  const mcpToTip = distanceIso(mcp, tip);
  const mcpToPip = distanceIso(mcp, pip);

  const v1x = pip.x - mcp.x;
  const v1y = pip.y - mcp.y;
  const v2x = tip.x - pip.x;
  const v2y = tip.y - pip.y;
  const mag1 = Math.hypot(v1x, v1y);
  const mag2 = Math.hypot(v2x, v2y);
  const cosAngle = mag1 > 1e-4 && mag2 > 1e-4 ? (v1x * v2x + v1y * v2y) / (mag1 * mag2) : 0;

  return (
    (wristToTip > wristToPip * 1.02 && mcpToTip > mcpToPip * 1.01 && cosAngle > 0.08) ||
    (wristToTip > wristToPip * 1.08 && mcpToTip > mcpToPip * 1.05)
  );
}

/**
 * Stricter straightness check for deliberate open-palm recognition so
 * casually relaxed or partially uncurled fingers while drawing never count as an open palm.
 */
function isFingerCrisplyOpen(
  wrist: HandLandmarkPoint,
  mcp: HandLandmarkPoint,
  pip: HandLandmarkPoint,
  tip: HandLandmarkPoint,
): boolean {
  const wristToTip = distanceIso(wrist, tip);
  const wristToPip = distanceIso(wrist, pip);
  const mcpToTip = distanceIso(mcp, tip);
  const mcpToPip = distanceIso(mcp, pip);

  const v1x = pip.x - mcp.x;
  const v1y = pip.y - mcp.y;
  const v2x = tip.x - pip.x;
  const v2y = tip.y - pip.y;
  const mag1 = Math.hypot(v1x, v1y);
  const mag2 = Math.hypot(v2x, v2y);
  const cosAngle = mag1 > 1e-4 && mag2 > 1e-4 ? (v1x * v2x + v1y * v2y) / (mag1 * mag2) : 0;

  return (
    wristToTip > wristToPip * 1.07 &&
    mcpToTip > mcpToPip * 1.04 &&
    cosAngle > 0.24
  );
}

function isFingerStrictlyCurled(
  wrist: HandLandmarkPoint,
  pip: HandLandmarkPoint,
  tip: HandLandmarkPoint,
): boolean {
  return distanceIso(wrist, tip) <= distanceIso(wrist, pip) * 1.03;
}

export class GestureRecognizer {
  private readonly handStates = new Map<string, HandGestureState>();

  public reset(): void {
    this.handStates.clear();
  }

  public clearHand(handKey: string): void {
    this.handStates.delete(handKey);
  }

  public classify(
    landmarks: HandLandmarkPoint[],
    handKey: string,
    pinchEnterThreshold: number,
    nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now(),
    videoAspect = 4 / 3,
  ): GestureClassification {
    if (landmarks.length < 21) {
      return {
        gesture: 'none',
        isPinching: false,
        pinchDistanceNorm: 1,
        palmHoldProgress: 0,
        isPalmRefogging: false,
        transitionReason: 'insufficient-landmarks',
      };
    }

    const state: HandGestureState = this.handStates.get(handKey) ?? {
      isPinching: false,
      pinchConfirmFrames: 0,
      pinchReleaseFrames: 0,
      wipeConfirmFrames: 0,
      wipeLostFrames: 0,
      openPalmConfirmFrames: 0,
      palmHoldStartMs: null,
      palmLastSeenAtMs: 0,
      palmAnchor: null,
      palmCooldownUntilMs: 0,
      lastWipeActiveAtMs: -9999,
      lastWipeMotionAtMs: -9999,
      prevPalmPoint: null,
      prevIndexTip: null,
      prevSampleMs: nowMs,
      lastStableGesture: 'none',
    };

    const wrist = toIsotropic(landmarks[0], videoAspect);
    const thumbTip = toIsotropic(landmarks[4], videoAspect);
    const indexMcp = toIsotropic(landmarks[5], videoAspect);
    const indexPip = toIsotropic(landmarks[6], videoAspect);
    const indexTip = toIsotropic(landmarks[8], videoAspect);
    const middleMcp = toIsotropic(landmarks[9], videoAspect);
    const middlePip = toIsotropic(landmarks[10], videoAspect);
    const middleTip = toIsotropic(landmarks[12], videoAspect);
    const ringMcp = toIsotropic(landmarks[13], videoAspect);
    const ringPip = toIsotropic(landmarks[14], videoAspect);
    const ringTip = toIsotropic(landmarks[16], videoAspect);
    const pinkyMcp = toIsotropic(landmarks[17], videoAspect);
    const pinkyPip = toIsotropic(landmarks[18], videoAspect);
    const pinkyTip = toIsotropic(landmarks[20], videoAspect);

    const palmPoint = middleMcp;
    const dtSec =
      state.prevPalmPoint && nowMs > state.prevSampleMs
        ? Math.max(0.008, (nowMs - state.prevSampleMs) / 1000)
        : 0.033;
    const palmDisp = state.prevPalmPoint ? distanceIso(palmPoint, state.prevPalmPoint) : 0;
    const tipDisp = state.prevIndexTip ? distanceIso(indexTip, state.prevIndexTip) : 0;
    const palmSpeed = palmDisp / dtSec;
    const tipSpeed = tipDisp / dtSec;

    state.prevPalmPoint = { ...palmPoint };
    state.prevIndexTip = { ...indexTip };
    state.prevSampleMs = nowMs;

    const handScale = Math.max(0.055, distanceIso(wrist, middleMcp));
    const pinchDistanceNorm = distanceIso(thumbTip, indexTip) / handScale;

    const indexExtended = isFingerStraight(wrist, indexMcp, indexPip, indexTip);
    const middleExtended = isFingerStraight(wrist, middleMcp, middlePip, middleTip);
    const ringExtended = isFingerStraight(wrist, ringMcp, ringPip, ringTip);
    const pinkyExtended = isFingerStraight(wrist, pinkyMcp, pinkyPip, pinkyTip);

    const palmSpanNorm = distanceIso(indexMcp, pinkyMcp) / handScale;
    const thumbSpread =
      distanceIso(thumbTip, indexMcp) > handScale * 0.42 ||
      distanceIso(thumbTip, pinkyMcp) > handScale * 0.85;
    const fingerTipSpread = distanceIso(indexTip, pinkyTip) > handScale * 0.44;

    // Deliberate open palm: index/middle/ring crisply extended, pinky uncurled (anatomically shorter),
    // reasonable palm span & finger spread so normal real-webcam open hands reliably activate.
    const isDeliberateOpenPalm =
      isFingerCrisplyOpen(wrist, indexMcp, indexPip, indexTip) &&
      isFingerCrisplyOpen(wrist, middleMcp, middlePip, middleTip) &&
      isFingerCrisplyOpen(wrist, ringMcp, ringPip, ringTip) &&
      pinkyExtended &&
      (thumbSpread || palmSpanNorm >= 0.44) &&
      fingerTipSpread;

    // Gate steadiness primarily on palm centroid (invariant to webcam fingertip jitter) + non-sweeping tip
    const handIsSteadyForPalm =
      palmDisp <= PALM_MAX_STEADY_FRAME_STEP &&
      palmSpeed <= PALM_MAX_STEADY_SPEED &&
      tipDisp <= PALM_MAX_STEADY_FRAME_STEP * 1.45;

    const withinPostWipeSettleWindow =
      nowMs - state.lastWipeMotionAtMs < WIPE_TO_PALM_SETTLE_MS ||
      (state.lastStableGesture !== 'wipe' &&
        nowMs - state.lastWipeActiveAtMs < WIPE_TO_PALM_SETTLE_MS * 0.8);

    // Moving or recently wiping suppresses open-palm accumulation so ordinary drawing never activates Refog
    const palmPoseEligible =
      isDeliberateOpenPalm && handIsSteadyForPalm && !withinPostWipeSettleWindow;

    if (palmPoseEligible) {
      state.openPalmConfirmFrames = Math.min(10, state.openPalmConfirmFrames + 1);
    } else {
      state.openPalmConfirmFrames = 0;
    }

    const endActiveRefogIfNeeded = () => {
      if (state.lastStableGesture === 'palm-refog') {
        state.palmCooldownUntilMs = nowMs + PALM_COOLDOWN_MS;
      }
      state.palmHoldStartMs = null;
      state.palmAnchor = null;
    };

    const wasPalmArming = state.lastStableGesture === 'palm-hold';

    // 1. Intentional Open-Palm Hold -> Spreading Refog
    //    Active wiping gets priority: if wiping, require 8 stationary steady open-palm frames
    //    after motion settles; from neutral/rest, require 4 steady frames.
    const requiredPalmConfirmFrames = state.lastStableGesture === 'wipe' ? 8 : 4;
    if (palmPoseEligible && state.openPalmConfirmFrames >= requiredPalmConfirmFrames) {
      state.isPinching = false;
      state.pinchConfirmFrames = 0;
      state.pinchReleaseFrames = 0;
      state.wipeConfirmFrames = 0;
      state.wipeLostFrames = 0;

      if (nowMs < state.palmCooldownUntilMs) {
        state.lastStableGesture = 'none';
        this.handStates.set(handKey, state);
        return {
          gesture: 'none',
          isPinching: false,
          pinchDistanceNorm,
          palmHoldProgress: 0,
          isPalmRefogging: false,
          transitionReason: 'palm-cooldown',
        };
      }

      const withinGrace =
        state.palmHoldStartMs !== null &&
        nowMs - state.palmLastSeenAtMs <= PALM_HOLD_GRACE_MS;

      let driftReset = false;
      if (!withinGrace || !state.palmAnchor) {
        state.palmHoldStartMs = nowMs;
        state.palmAnchor = { ...palmPoint };
      } else if (state.lastStableGesture !== 'palm-refog') {
        const drift = distanceIso(palmPoint, state.palmAnchor);
        if (drift > PALM_MAX_ARM_DRIFT) {
          state.palmHoldStartMs = nowMs;
          state.palmAnchor = { ...palmPoint };
          driftReset = true;
        }
      }

      state.palmLastSeenAtMs = nowMs;
      const elapsedMs = Math.max(0, nowMs - (state.palmHoldStartMs ?? nowMs));

      if (elapsedMs >= PALM_HOLD_CONFIRM_MS) {
        state.lastStableGesture = 'palm-refog';
        this.handStates.set(handKey, state);
        return {
          gesture: 'palm-refog',
          isPinching: false,
          pinchDistanceNorm,
          palmHoldProgress: 1,
          isPalmRefogging: true,
          transitionReason: 'palm-refog-active',
        };
      }

      const effectiveProgress =
        elapsedMs <= PALM_ARM_DELAY_MS
          ? 0
          : Math.min(
              1,
              (elapsedMs - PALM_ARM_DELAY_MS) /
                (PALM_HOLD_CONFIRM_MS - PALM_ARM_DELAY_MS),
            );

      state.lastStableGesture = effectiveProgress > 0 ? 'palm-hold' : 'none';
      this.handStates.set(handKey, state);
      return {
        gesture: effectiveProgress > 0 ? 'palm-hold' : 'none',
        isPinching: false,
        pinchDistanceNorm,
        palmHoldProgress: effectiveProgress,
        isPalmRefogging: false,
        transitionReason: driftReset
          ? 'palm-drift-reset'
          : effectiveProgress > 0
            ? 'palm-arming'
            : 'palm-initial-delay',
      };
    }

    // If hand started moving significantly while palm countdown was arming, signal immediate cancellation
    const movedDuringPalmArming =
      wasPalmArming &&
      isDeliberateOpenPalm &&
      (!handIsSteadyForPalm ||
        (state.palmAnchor !== null && distanceIso(palmPoint, state.palmAnchor) > PALM_MAX_ARM_DRIFT));

    endActiveRefogIfNeeded();

    if (movedDuringPalmArming) {
      state.openPalmConfirmFrames = 0;
      state.lastStableGesture = 'none';
      this.handStates.set(handKey, state);
      return {
        gesture: 'none',
        isPinching: false,
        pinchDistanceNorm,
        palmHoldProgress: 0,
        isPalmRefogging: false,
        transitionReason: 'palm-drift-reset',
      };
    }

    // 2. Single-Hand Pinch-to-Lift (Pen Up / Reposition):
    //    Uses normalized thumb-tip to index-tip distance (relative to hand scale),
    //    consecutive-frame confirmation, and entry/exit hysteresis so natural webcam
    //    angles stay responsive without accidental dots or flicker during fast movement.
    const pinchExitThreshold = pinchEnterThreshold + PINCH_EXIT_HYSTERESIS_DELTA;
    const thumbReachedForward =
      distanceIso(thumbTip, wrist) > handScale * 0.52 ||
      distanceIso(thumbTip, indexMcp) > handScale * 0.24;

    if (state.isPinching) {
      const stillInsideHysteresis = pinchDistanceNorm <= pinchExitThreshold;
      if (stillInsideHysteresis || isDeliberateOpenPalm) {
        state.pinchReleaseFrames = 0;
      } else {
        state.pinchReleaseFrames = Math.min(8, state.pinchReleaseFrames + 1);
      }

      if (state.pinchReleaseFrames < PINCH_EXIT_CONFIRM_FRAMES) {
        // Hold PEN_LIFTED cleanly through hysteresis band and 1-frame release flicker
        state.openPalmConfirmFrames = 0;
        state.wipeConfirmFrames = 0;
        state.wipeLostFrames = 0;
        state.lastWipeActiveAtMs = nowMs;
        if (tipSpeed > 0.14) {
          state.lastWipeMotionAtMs = nowMs;
        }
        state.lastStableGesture = 'pinch';
        this.handStates.set(handKey, state);
        return {
          gesture: 'pinch',
          isPinching: true,
          pinchDistanceNorm,
          palmHoldProgress: 0,
          isPalmRefogging: false,
          transitionReason:
            state.pinchReleaseFrames > 0 ? 'pinch-release-hysteresis' : 'pinch-lifted',
        };
      }

      // Confirmed clean pinch release -> exit PEN_LIFTED without leaving openPalm stale
      state.isPinching = false;
      state.pinchConfirmFrames = 0;
      state.pinchReleaseFrames = 0;
      state.openPalmConfirmFrames = 0;
      state.lastWipeActiveAtMs = nowMs;
    } else {
      const pinchPoseCandidate =
        !isDeliberateOpenPalm &&
        thumbReachedForward &&
        pinchDistanceNorm <= pinchEnterThreshold;

      if (pinchPoseCandidate) {
        state.pinchConfirmFrames = Math.min(8, state.pinchConfirmFrames + 1);
      } else {
        state.pinchConfirmFrames = 0;
      }

      if (pinchPoseCandidate && state.pinchConfirmFrames >= PINCH_ENTER_CONFIRM_FRAMES) {
        state.isPinching = true;
        state.pinchReleaseFrames = 0;
        state.openPalmConfirmFrames = 0;
        state.wipeConfirmFrames = 0;
        state.wipeLostFrames = 0;
        state.lastWipeActiveAtMs = nowMs;
        state.lastStableGesture = 'pinch';
        this.handStates.set(handKey, state);
        return {
          gesture: 'pinch',
          isPinching: true,
          pinchDistanceNorm,
          palmHoldProgress: 0,
          isPalmRefogging: false,
          transitionReason: 'pinch-lifted',
        };
      }

      // Frame-1 closing or uncertain near-pinch gap while wiping: freeze brush immediately
      // so closing the fingers into a pinch never stamps a tail mark or accidental dot.
      if (
        pinchPoseCandidate ||
        (state.lastStableGesture === 'wipe' &&
          thumbReachedForward &&
          pinchDistanceNorm <= pinchEnterThreshold + PINCH_APPROACH_PAD)
      ) {
        state.wipeConfirmFrames = 0;
        state.wipeLostFrames = 0;
        state.openPalmConfirmFrames = 0;
        state.lastStableGesture = 'none';
        this.handStates.set(handKey, state);
        return {
          gesture: 'none',
          isPinching: false,
          pinchDistanceNorm,
          palmHoldProgress: 0,
          isPalmRefogging: false,
          transitionReason: 'pinch-approaching-pause',
        };
      }
    }

    // 3. Primary Index-Finger Wipe (Wiping owns the glass whenever index reaches forward
    //    unless user holds a settled deliberate stationary Open Palm).
    const indexForeshortenedReach =
      indexTip.z < indexPip.z - 0.014 && distanceIso(wrist, indexTip) > handScale * 0.72;
    const indexReachOk =
      indexExtended ||
      indexForeshortenedReach ||
      (state.lastStableGesture === 'wipe' &&
        distanceIso(wrist, indexTip) > distanceIso(wrist, indexPip) * 0.98 &&
        distanceIso(indexMcp, indexTip) > distanceIso(indexMcp, indexPip) * 0.96);
    const otherExtendedCount =
      (middleExtended && !isFingerStrictlyCurled(wrist, middlePip, middleTip) ? 1 : 0) +
      (ringExtended && !isFingerStrictlyCurled(wrist, ringPip, ringTip) ? 1 : 0) +
      (pinkyExtended && !isFingerStrictlyCurled(wrist, pinkyPip, pinkyTip) ? 1 : 0);

    const isActivelyMovingSweep = tipSpeed > 0.16 || palmSpeed > 0.14;
    const isIndexWipePose =
      indexReachOk &&
      (state.lastStableGesture === 'wipe'
        ? true
        : (!isDeliberateOpenPalm || isActivelyMovingSweep) &&
          (otherExtendedCount <= 2 || isActivelyMovingSweep));

    if (isIndexWipePose) {
      state.wipeLostFrames = 0;
      state.wipeConfirmFrames = Math.min(6, state.wipeConfirmFrames + 1);
      state.lastWipeActiveAtMs = nowMs;
      if (tipSpeed > 0.14 || state.wipeConfirmFrames === 1) {
        state.lastWipeMotionAtMs = nowMs;
      }
      // Enter wipe immediately on frame 1 for zero startup lag when beginning letters
      state.lastStableGesture = 'wipe';
      this.handStates.set(handKey, state);
      return {
        gesture: 'wipe',
        isPinching: false,
        pinchDistanceNorm,
        palmHoldProgress: 0,
        isPalmRefogging: false,
        transitionReason: state.wipeConfirmFrames === 1 ? 'wipe-immediate' : 'wipe-confirmed',
      };
    }

    // Sticky wipe hysteresis tolerates brief blurred/foreshortened frames without dropping stroke
    if (state.lastStableGesture === 'wipe' && state.wipeLostFrames < WIPE_EXIT_GRACE_FRAMES) {
      state.wipeLostFrames += 1;
      state.lastWipeActiveAtMs = nowMs;
      this.handStates.set(handKey, state);
      return {
        gesture: 'wipe',
        isPinching: false,
        pinchDistanceNorm,
        palmHoldProgress: 0,
        isPalmRefogging: false,
        transitionReason: 'wipe-exit-hysteresis',
      };
    }

    state.wipeConfirmFrames = 0;
    state.wipeLostFrames = 0;
    state.lastStableGesture = 'none';
    this.handStates.set(handKey, state);
    return {
      gesture: 'none',
      isPinching: false,
      pinchDistanceNorm,
      palmHoldProgress: 0,
      isPalmRefogging: false,
      transitionReason: 'neutral-hover',
    };
  }
}
