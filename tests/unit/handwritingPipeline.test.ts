import { describe, expect, it } from 'vitest';
import { GestureRecognizer, PALM_HOLD_CONFIRM_MS } from '@/features/gestures/gestureRecognizer';
import { HandTracker } from '@/features/gestures/handTracker';
import { OneEuroPointFilter } from '@/features/gestures/oneEuroFilter';
import type { GestureCalibrationSettings, HandLandmarkPoint } from '@/features/gestures/types';

function makeOpenPalmHand(cx = 0.5, cy = 0.55): HandLandmarkPoint[] {
  const pt = (x: number, y: number, z = 0): HandLandmarkPoint => ({ x, y, z });
  return [
    pt(cx, cy + 0.18),              // 0 wrist
    pt(cx - 0.06, cy + 0.13),       // 1
    pt(cx - 0.10, cy + 0.08),       // 2
    pt(cx - 0.12, cy + 0.03),       // 3
    pt(cx - 0.14, cy - 0.02),       // 4 thumbTip (relaxed natural open thumb)
    pt(cx - 0.05, cy + 0.02),       // 5 indexMcp
    pt(cx - 0.052, cy - 0.07),      // 6 indexPip
    pt(cx - 0.055, cy - 0.13),      // 7 indexDip
    pt(cx - 0.056, cy - 0.19),      // 8 indexTip
    pt(cx - 0.01, cy + 0.01),       // 9 middleMcp
    pt(cx - 0.01, cy - 0.09),       // 10 middlePip
    pt(cx - 0.01, cy - 0.16),       // 11 middleDip
    pt(cx - 0.01, cy - 0.22),       // 12 middleTip
    pt(cx + 0.03, cy + 0.02),       // 13 ringMcp
    pt(cx + 0.033, cy - 0.08),      // 14 ringPip
    pt(cx + 0.035, cy - 0.14),      // 15 ringDip
    pt(cx + 0.036, cy - 0.20),      // 16 ringTip
    pt(cx + 0.065, cy + 0.04),      // 17 pinkyMcp
    pt(cx + 0.072, cy - 0.03),      // 18 pinkyPip
    pt(cx + 0.076, cy - 0.07),      // 19 pinkyDip
    pt(cx + 0.080, cy - 0.11),      // 20 pinkyTip (shorter anatomically curved real pinky!)
  ];
}

function makeWritingHand(
  tipX: number,
  tipY: number,
  options: { relaxMiddleFinger?: boolean; tiltZ?: number } = {},
): HandLandmarkPoint[] {
  const { relaxMiddleFinger = false, tiltZ = 0 } = options;
  const pt = (x: number, y: number, z = 0): HandLandmarkPoint => ({ x, y, z });
  const wrist = pt(tipX + 0.04, tipY + 0.24, 0.02);
  const indexMcp = pt(tipX + 0.01, tipY + 0.13, 0);
  const indexPip = pt(tipX + 0.004, tipY + 0.06, -0.02 + tiltZ * 0.5);
  const indexTip = pt(tipX, tipY, -0.04 + tiltZ);

  // Relaxed middle finger slightly extends during fast cursive turns, but shouldn't drop wipe!
  const middleTip = relaxMiddleFinger
    ? pt(tipX + 0.04, tipY + 0.05, 0)
    : pt(tipX + 0.04, tipY + 0.19, 0.01);

  return [
    wrist,
    pt(tipX - 0.02, tipY + 0.2, 0),
    pt(tipX - 0.03, tipY + 0.16, 0),
    pt(tipX - 0.02, tipY + 0.13, 0),
    pt(tipX + 0.01, tipY + 0.15, 0),
    indexMcp,
    indexPip,
    pt(tipX + 0.002, tipY + 0.03, -0.03 + tiltZ),
    indexTip,
    pt(tipX + 0.04, tipY + 0.13, 0),
    pt(tipX + 0.04, tipY + 0.17, 0),
    pt(tipX + 0.04, tipY + 0.18, 0),
    middleTip,
    pt(tipX + 0.07, tipY + 0.14, 0),
    pt(tipX + 0.07, tipY + 0.18, 0),
    pt(tipX + 0.07, tipY + 0.19, 0),
    pt(tipX + 0.07, tipY + 0.20, 0),
    pt(tipX + 0.10, tipY + 0.15, 0),
    pt(tipX + 0.10, tipY + 0.19, 0),
    pt(tipX + 0.10, tipY + 0.20, 0),
    pt(tipX + 0.10, tipY + 0.21, 0),
  ];
}

describe('OneEuroPointFilter responsiveness & jitter suppression', () => {
  it('suppresses stationary landmark jitter while maintaining low lag during fast direction reversals', () => {
    const filter = new OneEuroPointFilter();
    const minCutoffHz = 4.28;
    const beta = 61.5;

    // 1. Stationary phase with +/-0.008 jitter (~10 px tremor on 1280px screen)
    const stationaryOut: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const jitter = (i % 2 === 0 ? 1 : -1) * 0.008;
      const out = filter.filter({ x: 0.5 + jitter, y: 0.5, z: 0 }, i * 33.3, minCutoffHz, beta);
      if (i > 4) stationaryOut.push(out.x - 0.5);
    }
    const maxFilteredJitter = Math.max(...stationaryOut.map((v) => Math.abs(v)));
    const rawRms = 0.008;
    const filteredRms = Math.sqrt(
      stationaryOut.reduce((sum, v) => sum + v * v, 0) / stationaryOut.length,
    );
    expect(maxFilteredJitter).toBeLessThan(0.0058);
    expect(filteredRms).toBeLessThan(rawRms * 0.72);

    // 2. Fast diagonal reversal sweep (zigzag) at 30 Hz
    const fastOut: number[] = [];
    const targetOut: number[] = [];
    let t = 1000;
    for (let step = 0; step < 20; step += 1) {
      const phase = step < 10 ? step / 10 : (20 - step) / 10;
      const targetX = 0.2 + phase * 0.6;
      const res = filter.filter({ x: targetX, y: 0.3 + step * 0.02, z: 0 }, t, minCutoffHz, beta);
      fastOut.push(res.x);
      targetOut.push(targetX);
      t += 33.3;
    }

    // Reversal lag check (3 frames after apex reversal, filtered x tracks cleanly close to target)
    const errors = fastOut.map((fx, idx) => Math.abs(fx - targetOut[idx]));
    const avgErr = errors.reduce((a, b) => a + b, 0) / errors.length;
    expect(avgErr).toBeLessThan(0.022); // < 2.2% of canvas width (~28px at full fast whip)
    expect(errors[13]).toBeLessThan(0.015);
  });
});

describe('GestureRecognizer natural writing & cursive tolerance', () => {
  it('enters wipe immediately on frame 1 and sustains wipe even with relaxed middle finger movement', () => {
    const rec = new GestureRecognizer();

    // Frame 1 immediate entry (no lag frame missed at letter start)
    const g0 = rec.classify(makeWritingHand(0.3, 0.4), 'h0', 0.32, 0, 4 / 3);
    expect(g0.gesture).toBe('wipe');

    // Continuous sequence with alternating relaxed middle finger + forward tilt during cursive path
    for (let i = 1; i <= 25; i += 1) {
      const relax = i % 3 === 0;
      const tilt = (i % 5 === 0) ? 0.015 : 0;
      const g = rec.classify(
        makeWritingHand(0.3 + i * 0.015, 0.4 + Math.sin(i * 0.5) * 0.08, {
          relaxMiddleFinger: relax,
          tiltZ: tilt,
        }),
        'h0',
        0.32,
        i * 33.3,
        4 / 3,
      );
      expect(g.gesture).toBe('wipe');
    }
  });

  it('gives active wiping strict priority when fingers temporarily appear open during drawing', () => {
    const rec = new GestureRecognizer();
    let t = 0;

    // Begin circle/cursive drawing cleanly
    for (let i = 0; i < 6; i += 1) {
      const th = (i / 24) * Math.PI * 2;
      const g = rec.classify(
        makeWritingHand(0.5 + Math.cos(th) * 0.2, 0.5 + Math.sin(th) * 0.2),
        'h0',
        0.32,
        t,
        4 / 3,
      );
      expect(g.gesture).toBe('wipe');
      t += 33.3;
    }

    // Even if all 4 fingers temporarily uncurl for 5 frames while the hand keeps sweeping,
    // active wiping must retain ownership and never trigger palm-hold or palm-refog.
    for (let i = 6; i < 11; i += 1) {
      const th = (i / 24) * Math.PI * 2;
      const openSweep = makeOpenPalmHand(0.5 + Math.cos(th) * 0.22, 0.5 + Math.sin(th) * 0.22);
      const g = rec.classify(openSweep, 'h0', 0.32, t, 4 / 3);
      expect(g.gesture).toBe('wipe');
      expect(g.isPalmRefogging).toBe(false);
      expect(g.palmHoldProgress).toBe(0);
      t += 33.3;
    }

    // Continue drawing circle/zigzag smoothly without stroke drop
    for (let i = 11; i < 20; i += 1) {
      const th = (i / 24) * Math.PI * 2;
      const g = rec.classify(
        makeWritingHand(0.5 + Math.cos(th) * 0.2, 0.5 + Math.sin(th) * 0.2),
        'h0',
        0.32,
        t,
        4 / 3,
      );
      expect(g.gesture).toBe('wipe');
      t += 33.3;
    }
  });

  it('arms deliberate stationary open palm cleanly and cancels immediately if hand drifts during hold', () => {
    const rec = new GestureRecognizer();
    const stationaryPalm = makeOpenPalmHand(0.5, 0.55);

    // Hold crisp stationary open palm from rest -> reaches palm-hold then palm-refog
    let sawPalmHold = false;
    let sawPalmRefog = false;
    for (let i = 0; i < 36; i += 1) {
      const g = rec.classify(stationaryPalm, 'h0', 0.32, i * 33.3, 4 / 3);
      expect(g.gesture).not.toBe('wipe');
      if (g.gesture === 'palm-hold') sawPalmHold = true;
      if (g.gesture === 'palm-refog' && g.isPalmRefogging) sawPalmRefog = true;
    }
    expect(sawPalmHold).toBe(true);
    expect(sawPalmRefog).toBe(true);

    // Fresh recognizer: move hand sharply mid-countdown -> cancels palm-hold cleanly
    const recCancel = new GestureRecognizer();
    for (let i = 0; i < 12; i += 1) {
      recCancel.classify(makeOpenPalmHand(0.5, 0.55), 'h0', 0.32, i * 33.3, 4 / 3);
    }
    const midHold = recCancel.classify(
      makeOpenPalmHand(0.5, 0.55),
      'h0',
      0.32,
      12 * 33.3,
      4 / 3,
    );
    expect(midHold.gesture).toBe('palm-hold');

    const moved = recCancel.classify(
      makeOpenPalmHand(0.62, 0.55),
      'h0',
      0.32,
      13 * 33.3,
      4 / 3,
    );
    expect(moved.gesture).toBe('none');
    expect(moved.palmHoldProgress).toBe(0);
    expect(moved.isPalmRefogging).toBe(false);
    expect(moved.transitionReason).toBe('palm-drift-reset');
    expect(PALM_HOLD_CONFIRM_MS).toBeGreaterThan(500);
  });
});

describe('HandTracker recovery & jump guards prevent stale bridges and sudden jumps', () => {
  it('breaks stroke cleanly on zero-hand occlusion recovery and rejects teleport jumps without connecting endpoints', () => {
    const calibration: GestureCalibrationSettings = {
      mirrorPreview: false,
      showSkeleton: false,
      showFingertipGuide: true,
      smoothing: 0.72,
      wipeRadiusScale: 1,
      pinchThreshold: 0.32,
      sensitivityPadding: 0.08,
      centerOffset: { x: 0, y: 0 },
    };

    const tracker = new HandTracker();
    let currentFrameLandmarks: HandLandmarkPoint[][] = [];
    // Inject synthetic MediaPipe landmarker + fake video state for unit verification
    (tracker as unknown as { landmarker: unknown }).landmarker = {
      detectForVideo: () => ({
        landmarks: currentFrameLandmarks,
        handednesses: currentFrameLandmarks.map(() => [{ score: 0.94, categoryName: 'Right' }]),
      }),
      close: () => undefined,
    };

    const fakeVideo = {
      readyState: 4,
      paused: false,
      ended: false,
      videoWidth: 640,
      videoHeight: 480,
      currentTime: 0.1,
    } as unknown as HTMLVideoElement;

    // 1. Acquire and draw at x=0.22, y=0.35
    currentFrameLandmarks = [makeWritingHand(0.22, 0.35)];
    const f1 = tracker.processVideoFrame(fakeVideo, 100, calibration, 1);
    expect(f1?.primaryGesture).toBe('wipe');
    expect(f1?.strokeBreak).toBe(true); // Initial acquisition breaks stroke cleanly

    currentFrameLandmarks = [makeWritingHand(0.25, 0.35)];
    const f2 = tracker.processVideoFrame(fakeVideo, 133, calibration, 2);
    expect(f2?.primaryGesture).toBe('wipe');
    expect(f2?.strokeBreak).toBe(false);

    // 2. Tracking disappears cleanly for 80ms (< MICRO_OCCLUSION_MS, testing micro-loss reset)
    currentFrameLandmarks = [];
    const lost = tracker.processVideoFrame(fakeVideo, 166, calibration, 3);
    expect(lost?.hands.length).toBe(0);
    expect(lost?.strokeBreak).toBe(true);

    // 3a. Reappear moderately shifted (within same hand slot matching radius) -> must still reset filter & break stroke!
    currentFrameLandmarks = [makeWritingHand(0.42, 0.45)];
    const recoveredNear = tracker.processVideoFrame(fakeVideo, 246, calibration, 4);
    expect(recoveredNear?.strokeBreak).toBe(true);
    expect(recoveredNear?.strokeBreakReason).toBe('reacquired-after-loss');
    // Normalized tip after 0.08 padding map for x=0.42 is (0.42-0.08)/0.84 ≈ 0.405 (zero backward drag to 0.25!)
    expect(recoveredNear?.filteredTip?.x).toBeGreaterThan(0.39);

    // 3b. Reappear far away after second loss -> acquires clean new slot with break
    currentFrameLandmarks = [];
    tracker.processVideoFrame(fakeVideo, 279, calibration, 5);
    currentFrameLandmarks = [makeWritingHand(0.78, 0.72)];
    const recoveredFar = tracker.processVideoFrame(fakeVideo, 312, calibration, 6);
    expect(recoveredFar?.strokeBreak).toBe(true);
    expect(['reacquired-after-loss', 'new-hand-acquired', 'jump-guard-break']).toContain(
      recoveredFar?.strokeBreakReason,
    );
    expect(recoveredFar?.filteredTip?.x).toBeGreaterThan(0.78);

    // 4. Single-frame >28% teleport jump breaks cleanly too (within slot match or new slot)
    currentFrameLandmarks = [makeWritingHand(0.50, 0.48)];
    const jumped = tracker.processVideoFrame(fakeVideo, 345, calibration, 7);
    expect(jumped?.strokeBreak).toBe(true);
    expect(['jump-guard-break', 'new-hand-acquired']).toContain(jumped?.strokeBreakReason);
    expect(jumped?.filteredTip?.x).toBeCloseTo((0.50 - 0.08) / 0.84, 2);
  });
});
