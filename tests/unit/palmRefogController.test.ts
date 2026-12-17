import { describe, expect, it } from 'vitest';
import {
  PALM_DETECT_STABILIZE_MS,
  PALM_HOLD_CONFIRM_TOTAL_MS,
  PALM_REFOG_ACTION_MS,
  PalmRefogController,
} from '@/features/gestures/palmRefogController';
import type { DetectedGestureType, TrackedHand } from '@/features/gestures/types';

function makeHand(
  gesture: Exclude<DetectedGestureType, 'two-hand'>,
  transitionReason = 'test',
  cx = 0.5,
  cy = 0.5,
): TrackedHand {
  const pt = { x: cx, y: cy, z: 0 };
  return {
    index: 0,
    handedness: 'Right',
    confidence: 0.92,
    landmarks: new Array(21).fill(pt),
    rawLandmarks: new Array(21).fill(pt),
    indexTip: pt,
    rawTip: pt,
    palmCenter: pt,
    rawPalmCenter: pt,
    videoAspect: 4 / 3,
    gesture,
    transitionReason,
    pinchDistanceNorm: 0.9,
    isPinching: gesture === 'pinch',
    palmHoldProgress: 0,
    isPalmRefogging: false,
  };
}

describe('PalmRefogController state machine & session permission', () => {
  it('starts unasked/disabled and opens prompt on first open palm without triggering refog', () => {
    const ctrl = new PalmRefogController();
    expect(ctrl.getPermissionState()).toBe('unasked');
    expect(ctrl.isPermissionEnabled()).toBe(false);

    const res = ctrl.evaluate({
      nowMs: 1000,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold'),
    });

    expect(res.shouldRefog).toBe(false);
    expect(res.snapshot.state).toBe('permission-prompt');
    expect(res.snapshot.permissionEnabled).toBe(false);
  });

  it('requires closing the prompt palm before starting the first hold countdown, then fires a single bounded refog', () => {
    const ctrl = new PalmRefogController();
    ctrl.evaluate({
      nowMs: 1000,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold'),
    });

    const granted = ctrl.grantPermission(1100);
    expect(granted.permissionState).toBe('granted');
    expect(granted.state).toBe('awaiting-release');

    // Keeping palm open immediately after clicking Enable must NOT start countdown
    const stillOpen = ctrl.evaluate({
      nowMs: 1400,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold'),
    });
    expect(stillOpen.shouldRefog).toBe(false);
    expect(stillOpen.snapshot.state).toBe('awaiting-release');

    // Close / switch hand -> returns to ready
    const released = ctrl.evaluate({
      nowMs: 1600,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('wipe'),
    });
    expect(released.snapshot.state).toBe('ready');

    // Fresh open palm -> palm-detected -> confirming -> single bounded refog
    const det = ctrl.evaluate({
      nowMs: 2000,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold', 'palm', 0.35, 0.42),
    });
    expect(det.snapshot.state).toBe('palm-detected');
    expect(det.shouldRefog).toBe(false);

    const confirming = ctrl.evaluate({
      nowMs: 2000 + PALM_DETECT_STABILIZE_MS + 100,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold', 'palm', 0.35, 0.42),
    });
    expect(confirming.snapshot.state).toBe('confirming');
    expect(confirming.shouldRefog).toBe(false);

    const activeRefog = ctrl.evaluate({
      nowMs: 2000 + PALM_HOLD_CONFIRM_TOTAL_MS + 50,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-refog', 'palm', 0.36, 0.43),
    });
    expect(activeRefog.snapshot.state).toBe('refogging');
    expect(activeRefog.shouldRefog).toBe(true);
    expect(activeRefog.palmOrigin.x).toBeCloseTo(0.36);

    // Past PALM_REFOG_ACTION_MS, refogging stops and latches awaiting-release (never loops!)
    const done = ctrl.evaluate({
      nowMs: 2000 + PALM_HOLD_CONFIRM_TOTAL_MS + 50 + PALM_REFOG_ACTION_MS + 20,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-refog', 'palm', 0.36, 0.43),
    });
    expect(done.shouldRefog).toBe(false);
    expect(done.snapshot.state).toBe('awaiting-release');
    expect(done.snapshot.completedRefogCount).toBe(1);
  });

  it('immediately cancels confirmation countdown when palm closes, tracking drops, or manual conflict fires', () => {
    const ctrl = new PalmRefogController();
    ctrl.grantPermission(100);

    ctrl.evaluate({
      nowMs: 500,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold'),
    });
    ctrl.evaluate({
      nowMs: 900,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold'),
    });

    // Interrupted by wiping
    const wipedCancel = ctrl.evaluate({
      nowMs: 1100,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('wipe'),
    });
    expect(wipedCancel.shouldRefog).toBe(false);
    expect(wipedCancel.snapshot.state).toBe('cancelled');
    expect(wipedCancel.snapshot.lastCancelReason).toBe('gesture-changed');

    // Wait notice out -> re-arm -> lose hand
    ctrl.evaluate({
      nowMs: 2600,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold'),
    });
    const lost = ctrl.evaluate({
      nowMs: 2900,
      cameraActive: true,
      handsCount: 0,
      primaryHand: null,
    });
    expect(lost.shouldRefog).toBe(false);
    expect(lost.snapshot.state).toBe('cancelled');
    expect(lost.snapshot.lastCancelReason).toBe('hand-lost');

    // Revoking permission during/after cancels cleanly
    const revoked = ctrl.revokePermission();
    expect(revoked.permissionState).toBe('declined');
    expect(revoked.permissionEnabled).toBe(false);
  });

  it('cancels active countdown immediately when hand or finger moves and never overlaps wiping or refogging', () => {
    const ctrl = new PalmRefogController();
    ctrl.grantPermission(100);

    // Wiping followed immediately (<320ms cooldown) by transient open palm must NOT arm Refog
    const duringWipe = ctrl.evaluate({
      nowMs: 500,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('wipe', 'wipe-confirmed', 0.25, 0.4),
    });
    expect(duringWipe.shouldRefog).toBe(false);
    expect(duringWipe.snapshot.state).toBe('ready');

    const immediateTransientPalm = ctrl.evaluate({
      nowMs: 620,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold', 'palm-initial-delay', 0.3, 0.4),
    });
    expect(immediateTransientPalm.shouldRefog).toBe(false);
    expect(immediateTransientPalm.snapshot.state).toBe('ready');

    // After settle cooldown, stationary open palm enters confirming countdown
    const det = ctrl.evaluate({
      nowMs: 1000,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold', 'palm-arming', 0.5, 0.5),
    });
    expect(det.snapshot.state).toBe('palm-detected');

    const confirming = ctrl.evaluate({
      nowMs: 1000 + PALM_DETECT_STABILIZE_MS + 150,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold', 'palm-arming', 0.5, 0.5),
    });
    expect(confirming.snapshot.state).toBe('confirming');
    expect(confirming.snapshot.countdownProgress).toBeGreaterThan(0);

    // Moving hand during countdown cancels immediately and resets progress to 0
    const movedDuringCountdown = ctrl.evaluate({
      nowMs: 1000 + PALM_DETECT_STABILIZE_MS + 350,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-hold', 'palm-arming', 0.62, 0.58),
    });
    expect(movedDuringCountdown.shouldRefog).toBe(false);
    expect(movedDuringCountdown.snapshot.state).toBe('cancelled');
    expect(movedDuringCountdown.snapshot.countdownProgress).toBe(0);
    expect(movedDuringCountdown.snapshot.lastCancelReason).toBe('gesture-changed');

    // Tracking loss while actively refogging stops refogging immediately (never lingers)
    ctrl.evaluate({ nowMs: 4000, cameraActive: true, handsCount: 1, primaryHand: makeHand('wipe') });
    ctrl.evaluate({ nowMs: 4500, cameraActive: true, handsCount: 1, primaryHand: makeHand('palm-hold', 'palm-arming', 0.4, 0.4) });
    const startedRefog = ctrl.evaluate({
      nowMs: 4500 + PALM_HOLD_CONFIRM_TOTAL_MS + 40,
      cameraActive: true,
      handsCount: 1,
      primaryHand: makeHand('palm-refog', 'palm-refog-active', 0.4, 0.4),
    });
    expect(startedRefog.shouldRefog).toBe(true);
    expect(startedRefog.snapshot.state).toBe('refogging');

    const lostDuringRefog = ctrl.evaluate({
      nowMs: 4500 + PALM_HOLD_CONFIRM_TOTAL_MS + 120,
      cameraActive: true,
      handsCount: 0,
      primaryHand: null,
    });
    expect(lostDuringRefog.shouldRefog).toBe(false);
    expect(lostDuringRefog.snapshot.state).not.toBe('refogging');
  });
});
