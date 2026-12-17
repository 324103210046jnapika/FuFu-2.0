import type {
  PalmRefogCancelReason,
  PalmRefogPermissionState,
  PalmRefogSnapshot,
  PalmRefogState,
  Point2D,
  TrackedHand,
} from './types';

export const PALM_DETECT_STABILIZE_MS = 240;
export const PALM_HOLD_CONFIRM_TOTAL_MS = 1650; // ~1.65s deliberate hold
export const PALM_REFOG_ACTION_MS = 2100;       // single bounded vapor wave reaching full glass
export const PALM_CANCEL_NOTICE_MS = 1200;
export const PALM_POST_WIPE_COOLDOWN_MS = 320;
const PALM_DETECT_STABILIZE_MAX_DRIFT = 0.045;
const PALM_COUNTDOWN_MAX_PALM_MOVE = 0.055;
const PALM_COUNTDOWN_MAX_TIP_MOVE = 0.075;

export interface PalmRefogEvaluationInput {
  nowMs: number;
  cameraActive: boolean;
  handsCount: number;
  primaryHand: TrackedHand | null;
}

export interface PalmRefogEvaluationResult {
  snapshot: PalmRefogSnapshot;
  shouldRefog: boolean;
  palmOrigin: Point2D;
}

export function isOpenPalmCandidate(
  hand: TrackedHand | null,
  handsCount: number,
): boolean {
  if (!hand || handsCount !== 1) return false;
  return (
    hand.gesture === 'palm-hold' ||
    hand.gesture === 'palm-refog' ||
    hand.transitionReason === 'palm-initial-delay' ||
    hand.transitionReason === 'palm-drift-reset'
  );
}

const CANCEL_DETAILS: Record<PalmRefogCancelReason, string> = {
  none: 'Hold an open palm (~1.6 s) to restore mist',
  'palm-closed': 'Palm closed before confirmation',
  'gesture-changed': 'Switched to wiping or another gesture',
  'hand-lost': 'Tracking interrupted during countdown',
  'permission-disabled': 'Palm Refog permission disabled',
  'permission-declined': 'Not enabled for this session',
  'conflicting-action': 'Interrupted by manual canvas action',
};

export function createInitialPalmRefogSnapshot(
  permissionState: PalmRefogPermissionState = 'unasked',
): PalmRefogSnapshot {
  if (permissionState === 'granted') {
    return {
      permissionState: 'granted',
      permissionEnabled: true,
      state: 'ready',
      statusLabel: 'Palm Refog Ready',
      detailLabel: 'Hold an open palm (~1.6 s) to restore mist',
      countdownProgress: 0,
      remainingMs: 0,
      awaitingPalmRelease: false,
      completedRefogCount: 0,
      lastCancelReason: 'none',
    };
  }

  return {
    permissionState,
    permissionEnabled: false,
    state: 'permission-disabled',
    statusLabel: permissionState === 'declined' ? 'Palm Refog Off' : 'Open Palm Locked',
    detailLabel:
      permissionState === 'declined'
        ? 'Session permission disabled'
        : 'Show an open palm to request session permission',
    countdownProgress: 0,
    remainingMs: 0,
    awaitingPalmRelease: false,
    completedRefogCount: 0,
    lastCancelReason: 'none',
  };
}

/**
 * Coordinates the gesture-triggered session permission flow and individual
 * open-palm confirmation countdowns for FuFu 2.0.
 *
 * Rules enforced:
 * 1. Permission starts 'unasked' (disabled, never persisted across reloads).
 * 2. First open palm opens the inline permission prompt — zero refog occurs.
 * 3. Granting permission requires closing/releasing the prompt palm before starting a countdown.
 * 4. Every individual refog requires a fresh ~1.65s countdown and triggers once per cycle.
 * 5. Any interruption (palm closed, tracking lost, gesture switch, manual action, revoke) cancels immediately.
 */
export class PalmRefogController {
  private permissionState: PalmRefogPermissionState = 'unasked';
  private state: PalmRefogState = 'permission-disabled';
  private armingStartMs: number | null = null;
  private refogStartMs: number | null = null;
  private cancelNoticeUntilMs = 0;
  private awaitingPalmRelease = false;
  private lastOpenPalmSeen = false;
  private completedRefogCount = 0;
  private lastCancelReason: PalmRefogCancelReason = 'none';
  private lastOrigin: Point2D = { x: 0.5, y: 0.5 };
  private countdownPalmAnchor: Point2D | null = null;
  private countdownTipAnchor: Point2D | null = null;
  private hasWiped = false;
  private lastWipeAtMs = -9999;
  private currentProgress = 0;
  private currentRemainingMs = 0;

  public getPermissionState(): PalmRefogPermissionState {
    return this.permissionState;
  }

  public isPermissionEnabled(): boolean {
    return this.permissionState === 'granted';
  }

  public getSnapshot(nowMs = performance.now()): PalmRefogSnapshot {
    if (this.state === 'cancelled' && nowMs >= this.cancelNoticeUntilMs) {
      this.state =
        this.permissionState === 'granted'
          ? this.awaitingPalmRelease
            ? 'awaiting-release'
            : 'ready'
          : 'permission-disabled';
    }
    return this.buildSnapshot();
  }

  /**
   * Grants permission for the current studio session only.
   * Always requires the user to close/lower any open palm before the first countdown begins.
   */
  public grantPermission(nowMs = performance.now()): PalmRefogSnapshot {
    this.permissionState = 'granted';
    this.armingStartMs = null;
    this.refogStartMs = null;
    this.cancelNoticeUntilMs = 0;
    this.currentProgress = 0;
    this.currentRemainingMs = 0;
    this.lastCancelReason = 'none';

    // CRITICAL: If user was already holding an open palm when granting permission
    // (or clicked Enable right after the prompt), require a fresh release + re-open cycle.
    this.awaitingPalmRelease = this.lastOpenPalmSeen;
    this.state = this.awaitingPalmRelease ? 'awaiting-release' : 'ready';
    void nowMs;
    return this.buildSnapshot();
  }

  public declinePermission(): PalmRefogSnapshot {
    this.permissionState = 'declined';
    this.armingStartMs = null;
    this.refogStartMs = null;
    this.cancelNoticeUntilMs = 0;
    this.currentProgress = 0;
    this.currentRemainingMs = 0;
    this.awaitingPalmRelease = false;
    this.lastCancelReason = 'permission-declined';
    this.state = 'permission-disabled';
    return this.buildSnapshot();
  }

  public revokePermission(): PalmRefogSnapshot {
    const wasMidFlow =
      this.state === 'palm-detected' ||
      this.state === 'confirming' ||
      this.state === 'refogging';

    this.permissionState = 'declined';
    this.armingStartMs = null;
    this.refogStartMs = null;
    this.cancelNoticeUntilMs = 0;
    this.currentProgress = 0;
    this.currentRemainingMs = 0;
    this.awaitingPalmRelease = false;
    this.lastCancelReason = wasMidFlow ? 'permission-disabled' : 'none';
    this.state = 'permission-disabled';
    return this.buildSnapshot();
  }

  public handleCameraStopped(): PalmRefogSnapshot {
    this.armingStartMs = null;
    this.refogStartMs = null;
    this.cancelNoticeUntilMs = 0;
    this.awaitingPalmRelease = false;
    this.lastOpenPalmSeen = false;
    this.currentProgress = 0;
    this.currentRemainingMs = 0;
    this.lastCancelReason = 'none';
    this.state = this.permissionState === 'granted' ? 'ready' : 'permission-disabled';
    return this.buildSnapshot();
  }

  public cancelByConflictingAction(
    nowMs = performance.now(),
    reason: PalmRefogCancelReason = 'conflicting-action',
  ): PalmRefogSnapshot {
    if (this.permissionState !== 'granted') {
      if (this.state === 'permission-prompt') {
        this.state = 'permission-disabled';
      }
      return this.getSnapshot(nowMs);
    }

    const isActiveSequence =
      this.state === 'palm-detected' ||
      this.state === 'confirming' ||
      this.state === 'refogging';

    if (!isActiveSequence) {
      return this.getSnapshot(nowMs);
    }

    this.armingStartMs = null;
    this.refogStartMs = null;
    this.currentProgress = 0;
    this.currentRemainingMs = 0;
    this.state = 'cancelled';
    this.lastCancelReason = reason;
    this.cancelNoticeUntilMs = nowMs + PALM_CANCEL_NOTICE_MS;
    this.awaitingPalmRelease = this.lastOpenPalmSeen;

    return this.buildSnapshot();
  }

  public evaluate(input: PalmRefogEvaluationInput): PalmRefogEvaluationResult {
    const { nowMs, cameraActive, handsCount, primaryHand } = input;
    const isWipingOrPinching =
      primaryHand?.gesture === 'wipe' || primaryHand?.gesture === 'pinch';
    if (isWipingOrPinching) {
      this.hasWiped = true;
      this.lastWipeAtMs = nowMs;
    }

    const inPostWipeCooldown =
      this.hasWiped && nowMs - this.lastWipeAtMs < PALM_POST_WIPE_COOLDOWN_MS;
    const isOpenPalm =
      !isWipingOrPinching &&
      !inPostWipeCooldown &&
      isOpenPalmCandidate(primaryHand, handsCount);
    this.lastOpenPalmSeen = isOpenPalm;

    if (!cameraActive) {
      this.hasWiped = false;
      this.lastWipeAtMs = -9999;
      this.countdownPalmAnchor = null;
      this.countdownTipAnchor = null;
      return {
        snapshot: this.handleCameraStopped(),
        shouldRefog: false,
        palmOrigin: this.lastOrigin,
      };
    }

    // 1. Permission Not Granted Yet
    if (this.permissionState === 'declined') {
      this.armingStartMs = null;
      this.refogStartMs = null;
      this.countdownPalmAnchor = null;
      this.countdownTipAnchor = null;
      this.currentProgress = 0;
      this.currentRemainingMs = 0;
      this.state = 'permission-disabled';
      return {
        snapshot: this.buildSnapshot(),
        shouldRefog: false,
        palmOrigin: this.lastOrigin,
      };
    }

    if (this.permissionState === 'unasked') {
      this.armingStartMs = null;
      this.refogStartMs = null;
      this.countdownPalmAnchor = null;
      this.countdownTipAnchor = null;
      this.currentProgress = 0;
      this.currentRemainingMs = 0;

      if (isOpenPalm) {
        this.state = 'permission-prompt';
      }
      // Keep prompt visible until user clicks "Enable Palm Refog" or "Not now"
      return {
        snapshot: this.buildSnapshot(),
        shouldRefog: false,
        palmOrigin: this.lastOrigin,
      };
    }

    // 2. Permission Granted — Clear awaiting-release latch ONLY once open palm genuinely stops
    if (this.awaitingPalmRelease && !isOpenPalmCandidate(primaryHand, handsCount)) {
      this.awaitingPalmRelease = false;
      if (this.state === 'awaiting-release') {
        this.state = 'ready';
      }
    }

    // 3. Active bounded refogging phase
    if (this.state === 'refogging') {
      if (!isOpenPalm || !primaryHand || this.refogStartMs === null) {
        this.refogStartMs = null;
        this.currentProgress = 0;
        this.currentRemainingMs = 0;
        this.completedRefogCount += 1;
        this.awaitingPalmRelease = isOpenPalmCandidate(primaryHand, handsCount);
        this.state = this.awaitingPalmRelease ? 'awaiting-release' : 'ready';
        return {
          snapshot: this.buildSnapshot(),
          shouldRefog: false,
          palmOrigin: this.lastOrigin,
        };
      }

      this.lastOrigin = {
        x: primaryHand.palmCenter.x,
        y: primaryHand.palmCenter.y,
      };

      const refogElapsed = Math.max(0, nowMs - this.refogStartMs);
      if (refogElapsed < PALM_REFOG_ACTION_MS) {
        this.currentProgress = 1;
        this.currentRemainingMs = 0;
        return {
          snapshot: this.buildSnapshot(),
          shouldRefog: true,
          palmOrigin: this.lastOrigin,
        };
      }

      // Single refog wave finished cleanly; hold palm open -> awaiting-release (never loops!)
      this.refogStartMs = null;
      this.currentProgress = 0;
      this.currentRemainingMs = 0;
      this.completedRefogCount += 1;
      this.awaitingPalmRelease = true;
      this.state = 'awaiting-release';
      return {
        snapshot: this.buildSnapshot(),
        shouldRefog: false,
        palmOrigin: this.lastOrigin,
      };
    }

    // 4. Active confirmation countdown phase
    if (this.state === 'palm-detected' || this.state === 'confirming') {
      if (handsCount !== 1 || !primaryHand) {
        return this.enterCancelled(nowMs, 'hand-lost');
      }

      if (!isOpenPalm) {
        const reason: PalmRefogCancelReason = isWipingOrPinching
          ? 'gesture-changed'
          : 'palm-closed';
        return this.enterCancelled(nowMs, reason);
      }

      if (!this.countdownPalmAnchor) {
        this.countdownPalmAnchor = {
          x: primaryHand.palmCenter.x,
          y: primaryHand.palmCenter.y,
        };
      }
      if (!this.countdownTipAnchor) {
        this.countdownTipAnchor = {
          x: primaryHand.indexTip.x,
          y: primaryHand.indexTip.y,
        };
      }

      const palmDisplacement = Math.hypot(
        primaryHand.palmCenter.x - this.countdownPalmAnchor.x,
        primaryHand.palmCenter.y - this.countdownPalmAnchor.y,
      );
      const tipDisplacement = Math.hypot(
        primaryHand.indexTip.x - this.countdownTipAnchor.x,
        primaryHand.indexTip.y - this.countdownTipAnchor.y,
      );

      if (this.state === 'confirming') {
        if (
          primaryHand.transitionReason === 'palm-drift-reset' ||
          palmDisplacement > PALM_COUNTDOWN_MAX_PALM_MOVE ||
          tipDisplacement > PALM_COUNTDOWN_MAX_TIP_MOVE
        ) {
          return this.enterCancelled(nowMs, 'gesture-changed');
        }
      } else if (
        primaryHand.transitionReason === 'palm-drift-reset' ||
        palmDisplacement > PALM_DETECT_STABILIZE_MAX_DRIFT ||
        this.armingStartMs === null
      ) {
        this.armingStartMs = nowMs;
        this.countdownPalmAnchor = {
          x: primaryHand.palmCenter.x,
          y: primaryHand.palmCenter.y,
        };
        this.countdownTipAnchor = {
          x: primaryHand.indexTip.x,
          y: primaryHand.indexTip.y,
        };
      }

      this.lastOrigin = {
        x: primaryHand.palmCenter.x,
        y: primaryHand.palmCenter.y,
      };

      const elapsed = Math.max(0, nowMs - (this.armingStartMs ?? nowMs));
      if (elapsed >= PALM_HOLD_CONFIRM_TOTAL_MS) {
        this.armingStartMs = null;
        this.countdownPalmAnchor = null;
        this.countdownTipAnchor = null;
        this.refogStartMs = nowMs;
        this.awaitingPalmRelease = true;
        this.state = 'refogging';
        this.currentProgress = 1;
        this.currentRemainingMs = 0;
        this.lastCancelReason = 'none';
        return {
          snapshot: this.buildSnapshot(),
          shouldRefog: true,
          palmOrigin: this.lastOrigin,
        };
      }

      if (elapsed < PALM_DETECT_STABILIZE_MS) {
        this.state = 'palm-detected';
        this.currentProgress = 0;
        this.currentRemainingMs = Math.max(
          0,
          Math.ceil(PALM_HOLD_CONFIRM_TOTAL_MS - elapsed),
        );
      } else {
        this.state = 'confirming';
        this.currentProgress = Math.min(
          0.99,
          (elapsed - PALM_DETECT_STABILIZE_MS) /
            (PALM_HOLD_CONFIRM_TOTAL_MS - PALM_DETECT_STABILIZE_MS),
        );
        this.currentRemainingMs = Math.max(
          0,
          Math.ceil(PALM_HOLD_CONFIRM_TOTAL_MS - elapsed),
        );
      }

      return {
        snapshot: this.buildSnapshot(),
        shouldRefog: false,
        palmOrigin: this.lastOrigin,
      };
    }

    // 5. Return from temporary Cancelled notice (or immediately if user wipes normally)
    const activeWipeOrNormalReturn = isWipingOrPinching;
    if (
      this.state === 'cancelled' &&
      (nowMs >= this.cancelNoticeUntilMs || activeWipeOrNormalReturn)
    ) {
      this.state = this.awaitingPalmRelease ? 'awaiting-release' : 'ready';
    }

    if (this.awaitingPalmRelease) {
      this.state = 'awaiting-release';
      this.currentProgress = 0;
      this.currentRemainingMs = 0;
      return {
        snapshot: this.buildSnapshot(),
        shouldRefog: false,
        palmOrigin: this.lastOrigin,
      };
    }

    // 6. Fresh deliberate open palm starts stabilization -> countdown
    if (isOpenPalm && primaryHand) {
      this.cancelNoticeUntilMs = 0;
      this.lastCancelReason = 'none';
      this.armingStartMs = nowMs;
      this.state = 'palm-detected';
      this.currentProgress = 0;
      this.currentRemainingMs = PALM_HOLD_CONFIRM_TOTAL_MS;
      this.countdownPalmAnchor = {
        x: primaryHand.palmCenter.x,
        y: primaryHand.palmCenter.y,
      };
      this.countdownTipAnchor = {
        x: primaryHand.indexTip.x,
        y: primaryHand.indexTip.y,
      };
      this.lastOrigin = {
        x: primaryHand.palmCenter.x,
        y: primaryHand.palmCenter.y,
      };
      return {
        snapshot: this.buildSnapshot(),
        shouldRefog: false,
        palmOrigin: this.lastOrigin,
      };
    }

    if (this.state !== 'cancelled') {
      this.state = 'ready';
    }
    this.countdownPalmAnchor = null;
    this.countdownTipAnchor = null;
    this.currentProgress = 0;
    this.currentRemainingMs = 0;
    return {
      snapshot: this.buildSnapshot(),
      shouldRefog: false,
      palmOrigin: this.lastOrigin,
    };
  }

  private enterCancelled(
    nowMs: number,
    reason: PalmRefogCancelReason,
  ): PalmRefogEvaluationResult {
    this.armingStartMs = null;
    this.refogStartMs = null;
    this.countdownPalmAnchor = null;
    this.countdownTipAnchor = null;
    this.currentProgress = 0;
    this.currentRemainingMs = 0;
    this.state = 'cancelled';
    this.lastCancelReason = reason;
    this.cancelNoticeUntilMs = nowMs + PALM_CANCEL_NOTICE_MS;
    this.awaitingPalmRelease = false;

    return {
      snapshot: this.buildSnapshot(),
      shouldRefog: false,
      palmOrigin: this.lastOrigin,
    };
  }

  private buildSnapshot(): PalmRefogSnapshot {
    const enabled = this.permissionState === 'granted';
    switch (this.state) {
      case 'permission-prompt':
        return {
          permissionState: this.permissionState,
          permissionEnabled: false,
          state: 'permission-prompt',
          statusLabel: 'Palm Detected',
          detailLabel: 'Choose whether to allow open-palm refogging',
          countdownProgress: 0,
          remainingMs: 0,
          awaitingPalmRelease: false,
          completedRefogCount: this.completedRefogCount,
          lastCancelReason: this.lastCancelReason,
        };
      case 'permission-disabled':
        return {
          permissionState: this.permissionState,
          permissionEnabled: false,
          state: 'permission-disabled',
          statusLabel: this.permissionState === 'declined' ? 'Palm Refog Off' : 'Open Palm Locked',
          detailLabel:
            this.permissionState === 'declined'
              ? 'Not enabled for this session'
              : 'Show an open palm to enable for this session',
          countdownProgress: 0,
          remainingMs: 0,
          awaitingPalmRelease: false,
          completedRefogCount: this.completedRefogCount,
          lastCancelReason: this.lastCancelReason,
        };
      case 'awaiting-release':
        return {
          permissionState: this.permissionState,
          permissionEnabled: true,
          state: 'awaiting-release',
          statusLabel: 'Close Palm to Continue',
          detailLabel: 'Release your open palm before starting a new countdown',
          countdownProgress: 0,
          remainingMs: 0,
          awaitingPalmRelease: true,
          completedRefogCount: this.completedRefogCount,
          lastCancelReason: 'none',
        };
      case 'palm-detected':
        return {
          permissionState: this.permissionState,
          permissionEnabled: true,
          state: 'palm-detected',
          statusLabel: 'Palm Detected',
          detailLabel: 'Hold steady to begin countdown…',
          countdownProgress: 0,
          remainingMs: this.currentRemainingMs,
          awaitingPalmRelease: false,
          completedRefogCount: this.completedRefogCount,
          lastCancelReason: 'none',
        };
      case 'confirming': {
        const secs = (this.currentRemainingMs / 1000).toFixed(1);
        return {
          permissionState: this.permissionState,
          permissionEnabled: true,
          state: 'confirming',
          statusLabel: 'Hold to Refog',
          detailLabel: `Hold to restore the mist · ${secs} s`,
          countdownProgress: this.currentProgress,
          remainingMs: this.currentRemainingMs,
          awaitingPalmRelease: false,
          completedRefogCount: this.completedRefogCount,
          lastCancelReason: 'none',
        };
      }
      case 'refogging':
        return {
          permissionState: this.permissionState,
          permissionEnabled: true,
          state: 'refogging',
          statusLabel: 'Refogging',
          detailLabel: 'Restoring mist from your palm…',
          countdownProgress: 1,
          remainingMs: 0,
          awaitingPalmRelease: true,
          completedRefogCount: this.completedRefogCount,
          lastCancelReason: 'none',
        };
      case 'cancelled':
        return {
          permissionState: this.permissionState,
          permissionEnabled: enabled,
          state: 'cancelled',
          statusLabel: 'Refog Cancelled',
          detailLabel: CANCEL_DETAILS[this.lastCancelReason],
          countdownProgress: 0,
          remainingMs: 0,
          awaitingPalmRelease: this.awaitingPalmRelease,
          completedRefogCount: this.completedRefogCount,
          lastCancelReason: this.lastCancelReason,
        };
      case 'ready':
      default:
        return {
          permissionState: this.permissionState,
          permissionEnabled: enabled,
          state: 'ready',
          statusLabel: 'Palm Refog Ready',
          detailLabel: 'Hold an open palm (~1.6 s) to restore mist',
          countdownProgress: 0,
          remainingMs: 0,
          awaitingPalmRelease: false,
          completedRefogCount: this.completedRefogCount,
          lastCancelReason: this.lastCancelReason,
        };
    }
  }
}
