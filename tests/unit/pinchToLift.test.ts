import { describe, expect, it } from 'vitest';
import { DualHandSizeController } from '@/features/gestures/dualHandSizeController';
import {
  GestureRecognizer,
  PINCH_ENTER_CONFIRM_FRAMES,
  PINCH_EXIT_CONFIRM_FRAMES,
  PINCH_EXIT_HYSTERESIS_DELTA,
} from '@/features/gestures/gestureRecognizer';
import { HandTracker, MIN_DRAW_CONFIDENCE } from '@/features/gestures/handTracker';
import { PalmRefogController } from '@/features/gestures/palmRefogController';
import type { GestureCalibrationSettings, HandLandmarkPoint } from '@/features/gestures/types';

function makePointingHand(
  tipX: number,
  tipY: number,
  scale = 1,
): HandLandmarkPoint[] {
  const s = scale;
  const pt = (dx: number, dy: number, dz = 0): HandLandmarkPoint => ({
    x: tipX + dx * s,
    y: tipY + dy * s,
    z: dz * s,
  });

  return [
    pt(0.04, 0.24, 0.02),   // 0 wrist
    pt(-0.02, 0.20, 0),     // 1
    pt(-0.03, 0.16, 0),     // 2
    pt(-0.02, 0.13, 0),     // 3
    pt(-0.05, 0.11, 0),     // 4 thumbTip spread comfortably apart (~0.12 distance, > 1.0x handScale)
    pt(0.01, 0.13, 0),      // 5 indexMcp
    pt(0.004, 0.06, -0.02), // 6 indexPip
    pt(0.002, 0.03, -0.03), // 7 indexDip
    pt(0, 0, -0.04),        // 8 indexTip extended
    pt(0.04, 0.13, 0),      // 9 middleMcp (handScale ≈ 0.11 * scale)
    pt(0.04, 0.17, 0),      // 10
    pt(0.04, 0.18, 0),      // 11
    pt(0.04, 0.19, 0.01),   // 12 middleTip curled
    pt(0.07, 0.14, 0),      // 13
    pt(0.07, 0.18, 0),      // 14
    pt(0.07, 0.19, 0),      // 15
    pt(0.07, 0.20, 0),      // 16 ringTip curled
    pt(0.10, 0.15, 0),      // 17
    pt(0.10, 0.19, 0),      // 18
    pt(0.10, 0.20, 0),      // 19
    pt(0.10, 0.21, 0),      // 20 pinkyTip curled
  ];
}

function makePinchedHand(
  tipX: number,
  tipY: number,
  pinchGapScale = 0.01,
  scale = 1,
): HandLandmarkPoint[] {
  const pts = makePointingHand(tipX, tipY, scale);
  // Bring indexTip slightly curved & thumbTip within normalized gap of indexTip
  const px = tipX;
  const py = tipY + 0.02 * scale;
  pts[8] = { x: px, y: py, z: -0.03 * scale };
  pts[4] = { x: px - pinchGapScale * scale, y: py, z: -0.03 * scale };
  return pts;
}

const TEST_CALIBRATION: GestureCalibrationSettings = {
  mirrorPreview: false,
  showSkeleton: false,
  showFingertipGuide: true,
  smoothing: 0.72,
  wipeRadiusScale: 1,
  pinchThreshold: 0.32,
  sensitivityPadding: 0.08,
  centerOffset: { x: 0, y: 0 },
};

function createSyntheticTracker(initialHands: HandLandmarkPoint[][], score = 0.94) {
  let hands = initialHands;
  let handScore = score;
  const tracker = new HandTracker();
  (tracker as unknown as { landmarker: unknown }).landmarker = {
    detectForVideo: () => ({
      landmarks: hands,
      handednesses: hands.map(() => [{ score: handScore, categoryName: 'Right' }]),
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

  return {
    tracker,
    video: fakeVideo,
    setHands(next: HandLandmarkPoint[][], nextScore = 0.94) {
      hands = next;
      handScore = nextScore;
    },
  };
}

describe('Single-Hand Pinch-to-Lift (Pen Up / Resume)', () => {
  it('1 & 2. Index pointing draws normally and pinch immediately pauses/ends active stroke after consecutive-frame confirm', () => {
    const rec = new GestureRecognizer();
    const t0 = 0;

    // 1. Index pointing enters DRAWING ('wipe') on frame 1
    const gDraw1 = rec.classify(makePointingHand(0.3, 0.5), 'h0', 0.32, t0, 4 / 3);
    const gDraw2 = rec.classify(makePointingHand(0.34, 0.5), 'h0', 0.32, t0 + 33, 4 / 3);
    expect(gDraw1.gesture).toBe('wipe');
    expect(gDraw2.gesture).toBe('wipe');

    // 2. Thumb & index pinch frame 1: immediately pauses stroke (NOT 'wipe' -> no accidental tail dot!)
    const gPinchApproach = rec.classify(
      makePinchedHand(0.36, 0.5, 0.015),
      'h0',
      0.32,
      t0 + 66,
      4 / 3,
    );
    expect(gPinchApproach.gesture).toBe('none');
    expect(gPinchApproach.transitionReason).toBe('pinch-approaching-pause');

    // Frame 2 confirms PEN_LIFTED ('pinch') cleanly
    const gPinchConfirm = rec.classify(
      makePinchedHand(0.36, 0.5, 0.015),
      'h0',
      0.32,
      t0 + 99,
      4 / 3,
    );
    expect(PINCH_ENTER_CONFIRM_FRAMES).toBe(2);
    expect(gPinchConfirm.gesture).toBe('pinch');
    expect(gPinchConfirm.isPinching).toBe(true);
    expect(gPinchConfirm.transitionReason).toBe('pinch-lifted');
  });

  it('3 & 4 & 5. Moving while pinched produces zero drawing frames and releasing pinch breaks stroke before starting anew', () => {
    const { tracker, video, setHands } = createSyntheticTracker([
      makePointingHand(0.22, 0.4),
    ]);

    // Stroke 1 on left side (x = 0.22 -> 0.26)
    const s1a = tracker.processVideoFrame(video, 100, TEST_CALIBRATION, 1)!;
    const s1b = tracker.processVideoFrame(video, 133, TEST_CALIBRATION, 2)!;
    expect(s1a.penState).toBe('DRAWING');
    expect(s1b.penState).toBe('DRAWING');
    expect(s1b.isPaused).toBe(false);

    // Begin pinch & move smoothly across canvas from x=0.26 to x=0.72 while pinched
    setHands([makePinchedHand(0.27, 0.4, 0.015)]);
    const lift1 = tracker.processVideoFrame(video, 166, TEST_CALIBRATION, 3)!;
    expect(lift1.penState).toBe('PEN_LIFTED');
    expect(lift1.isPaused).toBe(true);
    expect(lift1.strokeBreak).toBe(true);

    for (let step = 0; step < 12; step += 1) {
      const nextX = 0.28 + step * 0.04;
      setHands([makePinchedHand(nextX, 0.4, 0.015)]);
      const f = tracker.processVideoFrame(video, 200 + step * 33, TEST_CALIBRATION, 4 + step)!;
      expect(f.penState).toBe('PEN_LIFTED');
      expect(f.isPaused).toBe(true);
      expect(f.primaryGesture).toBe('pinch');
    }

    // Release pinch cleanly at x=0.76 (2 frames outside hysteresis) -> must set strokeBreak: true on resume!
    setHands([makePointingHand(0.76, 0.4)]);
    const rel1 = tracker.processVideoFrame(video, 640, TEST_CALIBRATION, 20)!;
    // Frame 1 stays lifted (release hysteresis avoids 1-frame flicker stray dots)
    expect(rel1.penState).toBe('PEN_LIFTED');
    expect(rel1.isPaused).toBe(true);

    setHands([makePointingHand(0.765, 0.4)]);
    const rel2 = tracker.processVideoFrame(video, 673, TEST_CALIBRATION, 21)!;
    expect(PINCH_EXIT_CONFIRM_FRAMES).toBe(2);
    expect(rel2.penState).toBe('DRAWING');
    expect(rel2.primaryGesture).toBe('wipe');
    expect(rel2.isPaused).toBe(false);
    expect(rel2.strokeBreak).toBe(true);
    expect(rel2.strokeBreakReason).toBe('pen-resume-break');
    // Filtered coordinate tracks seamlessly right at the new x=0.765 location without snapping back to 0.26
    expect(rel2.filteredTip?.x).toBeGreaterThan(0.76);
  });

  it('6. Fast pinch-release jitter and normalized distance work across close/far camera scales without stray dots', () => {
    const rec = new GestureRecognizer();

    // Scale 0.5 (farther from webcam) and scale 1.7 (closer to webcam) use normalized handScale
    for (const camScale of [0.55, 1.0, 1.65]) {
      const localRec = new GestureRecognizer();
      localRec.classify(makePointingHand(0.5, 0.5, camScale), 'h', 0.32, 0, 4 / 3);
      localRec.classify(makePinchedHand(0.5, 0.5, 0.015, camScale), 'h', 0.32, 33, 4 / 3);
      const pinched = localRec.classify(
        makePinchedHand(0.5, 0.5, 0.015, camScale),
        'h',
        0.32,
        66,
        4 / 3,
      );
      expect(pinched.gesture).toBe('pinch');
      expect(pinched.isPinching).toBe(true);
    }

    // Enter pinch cleanly
    rec.classify(makePinchedHand(0.5, 0.5, 0.015), 'h0', 0.32, 0, 4 / 3);
    const inPinch = rec.classify(makePinchedHand(0.5, 0.5, 0.015), 'h0', 0.32, 33, 4 / 3);
    expect(inPinch.gesture).toBe('pinch');

    // Jitter inside exit hysteresis band (norm ~ 0.38 < 0.32 + 0.14 = 0.46) must stay PEN_LIFTED
    expect(PINCH_EXIT_HYSTERESIS_DELTA).toBeGreaterThanOrEqual(0.14);
    const jitterInBand = rec.classify(
      makePinchedHand(0.51, 0.5, 0.032), // dist ≈ 0.032 * 4/3 ≈ 0.0426; handScale ≈ 0.11 -> norm ≈ 0.39
      'h0',
      0.32,
      66,
      4 / 3,
    );
    expect(jitterInBand.gesture).toBe('pinch');

    // 1-frame noisy spike well outside exit, followed immediately by pinch again -> NEVER emits 'wipe' stray dot!
    const glitchFrame = rec.classify(makePointingHand(0.52, 0.5), 'h0', 0.32, 99, 4 / 3);
    expect(glitchFrame.gesture).toBe('pinch'); // Still held by 2-frame exit confirmation
    const backPinch = rec.classify(makePinchedHand(0.52, 0.5, 0.015), 'h0', 0.32, 132, 4 / 3);
    expect(backPinch.gesture).toBe('pinch');
  });

  it('7. Low confidence or hand loss immediately enters TRACKING_LOST and ends stroke cleanly', () => {
    const { tracker, video, setHands } = createSyntheticTracker([
      makePointingHand(0.4, 0.5),
    ]);

    const d = tracker.processVideoFrame(video, 100, TEST_CALIBRATION, 1)!;
    expect(d.penState).toBe('DRAWING');

    // Confidence below MIN_DRAW_CONFIDENCE
    setHands([makePointingHand(0.42, 0.5)], 0.2);
    const lowConf = tracker.processVideoFrame(video, 133, TEST_CALIBRATION, 2)!;
    expect(lowConf.hands[0].confidence).toBeLessThan(MIN_DRAW_CONFIDENCE);
    expect(lowConf.penState).toBe('TRACKING_LOST');
    expect(lowConf.isPaused).toBe(true);
    expect(lowConf.strokeBreak).toBe(true);

    // Zero hands (unavailable)
    setHands([]);
    const lost = tracker.processVideoFrame(video, 166, TEST_CALIBRATION, 3)!;
    expect(lost.penState).toBe('TRACKING_LOST');
    expect(lost.isPaused).toBe(true);
    expect(lost.strokeBreak).toBe(true);
  });

  it('8, 9 & 10. Single-hand pinch never triggers DualHandSize or PalmRefog; Dual-hand size & Palm Refog remain intact', () => {
    const dual = new DualHandSizeController();
    const palm = new PalmRefogController();
    palm.grantPermission(10);

    const { tracker, video, setHands } = createSyntheticTracker([
      makePinchedHand(0.5, 0.5, 0.015),
    ]);

    for (let i = 0; i < 45; i += 1) {
      const t = 100 + i * 33;
      setHands([makePinchedHand(0.45 + (i % 6) * 0.01, 0.5, 0.015)]);
      const out = tracker.processVideoFrame(video, t, TEST_CALIBRATION, i + 1)!;

      const dRes = dual.evaluate({
        nowMs: t,
        cameraActive: true,
        hands: out.hands,
        pinchThreshold: 0.32,
        target: 'brush',
        currentBrushSizePx: 11,
        currentTextSizePx: null,
      });
      const pRes = palm.evaluate({
        nowMs: t,
        cameraActive: true,
        handsCount: out.hands.length,
        primaryHand: out.hands[0] ?? null,
      });

      expect(dRes.isOwningInteraction).toBe(false);
      expect(dRes.snapshot.state).toBe('idle');
      expect(pRes.shouldRefog).toBe(false);
      expect(pRes.snapshot.state).not.toBe('confirming');
      expect(pRes.snapshot.state).not.toBe('refogging');
    }

    // Two hands pinching -> DualHandSizeController still activates cleanly
    setHands([
      makePinchedHand(0.32, 0.5, 0.015),
      makePinchedHand(0.68, 0.5, 0.015),
    ]);
    const twoOut0 = tracker.processVideoFrame(video, 2000, TEST_CALIBRATION, 60)!;
    dual.evaluate({
      nowMs: 2000,
      cameraActive: true,
      hands: twoOut0.hands,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 11,
      currentTextSizePx: null,
    });
    const twoOut1 = tracker.processVideoFrame(video, 2450, TEST_CALIBRATION, 61)!;
    const twoActive = dual.evaluate({
      nowMs: 2450,
      cameraActive: true,
      hands: twoOut1.hands,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 11,
      currentTextSizePx: null,
    });
    expect(twoActive.snapshot.state).toBe('active');
    expect(twoActive.isOwningInteraction).toBe(true);
  });
});
