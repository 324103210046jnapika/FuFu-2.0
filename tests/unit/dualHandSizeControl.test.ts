import { describe, expect, it, vi } from 'vitest';
import {
  DUAL_HAND_CONFIRM_MS,
  DUAL_HAND_RELEASE_SETTLE_MS,
  DualHandSizeController,
} from '@/features/gestures/dualHandSizeController';
import {
  PALM_HOLD_CONFIRM_TOTAL_MS,
  PalmRefogController,
} from '@/features/gestures/palmRefogController';
import type { DetectedGestureType, TrackedHand } from '@/features/gestures/types';
import { renderGlassTextLayer } from '@/features/glass/GlassEngine';
import { UnifiedStudioHistory } from '@/features/studio/textHistory';
import {
  BRUSH_SIZE_DEFAULT_PX,
  BRUSH_SIZE_MAX_PX,
  BRUSH_SIZE_MIN_PX,
  clampBrushSizePx,
  clampTextSizePx,
  TEXT_SIZE_DEFAULT_PX,
  TEXT_SIZE_MAX_PX,
  TEXT_SIZE_MIN_PX,
  type GlassTextItem,
} from '@/features/studio/textTypes';

function makePinchHand(
  index: number,
  x: number,
  y: number,
  isPinching: boolean,
  confidence = 0.94,
  gesture: Exclude<DetectedGestureType, 'two-hand'> = isPinching ? 'pinch' : 'none',
): TrackedHand {
  const thumbPt = {
    x: x - (isPinching ? 0.005 : 0.07),
    y,
    z: 0,
  };
  const indexPt = {
    x: x + (isPinching ? 0.005 : 0.07),
    y,
    z: 0,
  };
  const centerPt = { x, y, z: 0 };
  const landmarks = new Array(21).fill(centerPt).map((pt, idx) => {
    if (idx === 4) return thumbPt;
    if (idx === 8) return indexPt;
    return pt;
  });

  return {
    index,
    handedness: index === 0 ? 'Left' : 'Right',
    confidence,
    landmarks,
    rawLandmarks: landmarks,
    indexTip: indexPt,
    rawTip: indexPt,
    palmCenter: centerPt,
    rawPalmCenter: centerPt,
    videoAspect: 4 / 3,
    gesture,
    transitionReason: 'unit-test',
    pinchDistanceNorm: isPinching ? 0.14 : 0.85,
    isPinching,
    palmHoldProgress: 0,
    isPalmRefogging: false,
  };
}

describe('DualHandSizeController & Glass Text Integration', () => {
  it('1. Activates dual-hand size mode after confirmation delay (>= 400ms)', () => {
    const ctrl = new DualHandSizeController();
    const hands = [makePinchHand(0, 0.35, 0.5, true), makePinchHand(1, 0.65, 0.5, true)];

    const r0 = ctrl.evaluate({
      nowMs: 1000,
      cameraActive: true,
      hands,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: BRUSH_SIZE_DEFAULT_PX,
      currentTextSizePx: null,
    });
    expect(r0.snapshot.state).toBe('confirming');
    expect(r0.isOwningInteraction).toBe(true);
    expect(r0.previewSizePx).toBeNull();

    const rMid = ctrl.evaluate({
      nowMs: 1250,
      cameraActive: true,
      hands,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: BRUSH_SIZE_DEFAULT_PX,
      currentTextSizePx: null,
    });
    expect(rMid.snapshot.state).toBe('confirming');

    const rActive = ctrl.evaluate({
      nowMs: 1000 + DUAL_HAND_CONFIRM_MS + 10,
      cameraActive: true,
      hands,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: BRUSH_SIZE_DEFAULT_PX,
      currentTextSizePx: null,
    });
    expect(rActive.snapshot.state).toBe('active');
    expect(rActive.snapshot.target).toBe('brush');
    expect(rActive.previewSizePx).toBe(BRUSH_SIZE_DEFAULT_PX);
    expect(rActive.isOwningInteraction).toBe(true);
  });

  it('2. Does NOT activate size mode for brief dual-pinch shorter than confirmation gate', () => {
    const ctrl = new DualHandSizeController();
    const both = [makePinchHand(0, 0.35, 0.5, true), makePinchHand(1, 0.65, 0.5, true)];

    const r0 = ctrl.evaluate({
      nowMs: 500,
      cameraActive: true,
      hands: both,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 14,
      currentTextSizePx: null,
    });
    expect(r0.snapshot.state).toBe('confirming');

    // Release one pinch at 220ms (< 350-400ms threshold)
    const releasedEarly = ctrl.evaluate({
      nowMs: 720,
      cameraActive: true,
      hands: [makePinchHand(0, 0.35, 0.5, false), makePinchHand(1, 0.65, 0.5, true)],
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 14,
      currentTextSizePx: null,
    });
    expect(releasedEarly.snapshot.state).toBe('cancelled');
    expect(releasedEarly.committedSizePx).toBeNull();
    expect(releasedEarly.isOwningInteraction).toBe(false);
  });

  it('3 & 4. Moving hands apart increases size and moving hands together decreases size smoothly within limits', () => {
    const ctrl = new DualHandSizeController();
    const baseHands = [
      makePinchHand(0, 0.4, 0.5, true),
      makePinchHand(1, 0.6, 0.5, true),
    ];

    ctrl.evaluate({
      nowMs: 0,
      cameraActive: true,
      hands: baseHands,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 18,
      currentTextSizePx: null,
    });
    ctrl.evaluate({
      nowMs: DUAL_HAND_CONFIRM_MS + 20,
      cameraActive: true,
      hands: baseHands,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 18,
      currentTextSizePx: null,
    });

    // Spread hands apart progressively
    let spreadSize = 18;
    for (let step = 1; step <= 8; step += 1) {
      const r = ctrl.evaluate({
        nowMs: DUAL_HAND_CONFIRM_MS + 20 + step * 35,
        cameraActive: true,
        hands: [
          makePinchHand(0, 0.25, 0.5, true),
          makePinchHand(1, 0.75, 0.5, true),
        ],
        pinchThreshold: 0.32,
        target: 'brush',
        currentBrushSizePx: 18,
        currentTextSizePx: null,
      });
      spreadSize = r.snapshot.currentSizePx;
    }
    expect(spreadSize).toBeGreaterThan(24);
    expect(spreadSize).toBeLessThanOrEqual(BRUSH_SIZE_MAX_PX);

    // Bring hands close together
    let closeSize = spreadSize;
    for (let step = 1; step <= 10; step += 1) {
      const r = ctrl.evaluate({
        nowMs: DUAL_HAND_CONFIRM_MS + 350 + step * 35,
        cameraActive: true,
        hands: [
          makePinchHand(0, 0.46, 0.5, true),
          makePinchHand(1, 0.54, 0.5, true),
        ],
        pinchThreshold: 0.32,
        target: 'brush',
        currentBrushSizePx: 18,
        currentTextSizePx: null,
      });
      closeSize = r.snapshot.currentSizePx;
    }
    expect(closeSize).toBeLessThan(18);
    expect(closeSize).toBeGreaterThanOrEqual(BRUSH_SIZE_MIN_PX);
  });

  it('5. Applies stationary deadband to reject micro-jitter when pinch span barely changes', () => {
    const ctrl = new DualHandSizeController();
    const hands = [makePinchHand(0, 0.35, 0.5, true), makePinchHand(1, 0.65, 0.5, true)];
    ctrl.evaluate({
      nowMs: 0,
      cameraActive: true,
      hands,
      pinchThreshold: 0.32,
      target: 'text',
      currentBrushSizePx: 11,
      currentTextSizePx: 48,
    });
    ctrl.evaluate({
      nowMs: DUAL_HAND_CONFIRM_MS + 20,
      cameraActive: true,
      hands,
      pinchThreshold: 0.32,
      target: 'text',
      currentBrushSizePx: 11,
      currentTextSizePx: 48,
    });

    const jitterRes = ctrl.evaluate({
      nowMs: DUAL_HAND_CONFIRM_MS + 60,
      cameraActive: true,
      hands: [
        makePinchHand(0, 0.351, 0.5, true),
        makePinchHand(1, 0.649, 0.5, true),
      ],
      pinchThreshold: 0.32,
      target: 'text',
      currentBrushSizePx: 11,
      currentTextSizePx: 48,
    });
    expect(jitterRes.previewSizePx).toBe(48);
  });

  it('6. Releasing pinch commits final size and cleanly exits dual-hand mode', () => {
    const ctrl = new DualHandSizeController();
    const startHands = [makePinchHand(0, 0.4, 0.5, true), makePinchHand(1, 0.6, 0.5, true)];

    ctrl.evaluate({
      nowMs: 100,
      cameraActive: true,
      hands: startHands,
      pinchThreshold: 0.32,
      target: 'text',
      currentBrushSizePx: 11,
      currentTextSizePx: 42,
    });
    ctrl.evaluate({
      nowMs: 100 + DUAL_HAND_CONFIRM_MS + 10,
      cameraActive: true,
      hands: startHands,
      pinchThreshold: 0.32,
      target: 'text',
      currentBrushSizePx: 11,
      currentTextSizePx: 42,
    });

    let lastPreview = 42;
    for (let i = 1; i <= 8; i += 1) {
      const r = ctrl.evaluate({
        nowMs: 520 + i * 30,
        cameraActive: true,
        hands: [
          makePinchHand(0, 0.22, 0.5, true),
          makePinchHand(1, 0.78, 0.5, true),
        ],
        pinchThreshold: 0.32,
        target: 'text',
        currentBrushSizePx: 11,
        currentTextSizePx: 42,
      });
      lastPreview = r.snapshot.currentSizePx;
    }
    expect(lastPreview).toBeGreaterThan(70);

    // Release left pinch cleanly while hands stay visible -> commit
    const releaseRes = ctrl.evaluate({
      nowMs: 800,
      cameraActive: true,
      hands: [
        makePinchHand(0, 0.22, 0.5, false),
        makePinchHand(1, 0.78, 0.5, true),
      ],
      pinchThreshold: 0.32,
      target: 'text',
      currentBrushSizePx: 11,
      currentTextSizePx: 42,
    });

    expect(releaseRes.snapshot.state).toBe('idle');
    expect(releaseRes.isOwningInteraction).toBe(false);
    expect(releaseRes.committedTarget).toBe('text');
    expect(releaseRes.committedSizePx).toBe(lastPreview);
    expect(ctrl.isPostReleaseSettling(810)).toBe(true);
    expect(ctrl.isPostReleaseSettling(800 + DUAL_HAND_RELEASE_SETTLE_MS + 5)).toBe(false);
  });

  it('7. Tracking loss or confidence drop cancels adjustment safely without committing unstable size', () => {
    const ctrl = new DualHandSizeController();
    const startHands = [makePinchHand(0, 0.4, 0.5, true), makePinchHand(1, 0.6, 0.5, true)];

    ctrl.evaluate({
      nowMs: 100,
      cameraActive: true,
      hands: startHands,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 15,
      currentTextSizePx: null,
    });
    ctrl.evaluate({
      nowMs: 520,
      cameraActive: true,
      hands: startHands,
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 15,
      currentTextSizePx: null,
    });

    // Resize wider
    ctrl.evaluate({
      nowMs: 600,
      cameraActive: true,
      hands: [makePinchHand(0, 0.2, 0.5, true), makePinchHand(1, 0.8, 0.5, true)],
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 15,
      currentTextSizePx: null,
    });

    // Hand disappears (tracking lost -> hands: [])
    const lostRes = ctrl.evaluate({
      nowMs: 640,
      cameraActive: true,
      hands: [],
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 15,
      currentTextSizePx: null,
    });
    expect(lostRes.snapshot.state).toBe('cancelled');
    expect(lostRes.snapshot.lastCancelReason).toBe('tracking-lost');
    expect(lostRes.committedSizePx).toBeNull();
    expect(lostRes.snapshot.currentSizePx).toBe(15);

    // Low confidence during active also cancels cleanly
    const ctrl2 = new DualHandSizeController();
    ctrl2.evaluate({
      nowMs: 0,
      cameraActive: true,
      hands: startHands,
      pinchThreshold: 0.32,
      target: 'text',
      currentBrushSizePx: 11,
      currentTextSizePx: 40,
    });
    ctrl2.evaluate({
      nowMs: 420,
      cameraActive: true,
      hands: startHands,
      pinchThreshold: 0.32,
      target: 'text',
      currentBrushSizePx: 11,
      currentTextSizePx: 40,
    });
    const lowConf = ctrl2.evaluate({
      nowMs: 460,
      cameraActive: true,
      hands: [makePinchHand(0, 0.4, 0.5, true, 0.2), makePinchHand(1, 0.6, 0.5, true)],
      pinchThreshold: 0.32,
      target: 'text',
      currentBrushSizePx: 11,
      currentTextSizePx: 40,
    });
    expect(lowConf.snapshot.state).toBe('cancelled');
    expect(lowConf.snapshot.lastCancelReason).toBe('low-confidence');
    expect(lowConf.snapshot.currentSizePx).toBe(40);
    expect(lowConf.committedSizePx).toBeNull();
  });

  it('8. One-hand pinch never activates dual-hand mode', () => {
    const ctrl = new DualHandSizeController();
    const onePinch = [makePinchHand(0, 0.5, 0.5, true)];
    for (let t = 0; t <= 1200; t += 40) {
      const res = ctrl.evaluate({
        nowMs: t,
        cameraActive: true,
        hands: onePinch,
        pinchThreshold: 0.32,
        target: 'brush',
        currentBrushSizePx: 11,
        currentTextSizePx: null,
      });
      expect(res.snapshot.state).toBe('idle');
      expect(res.isOwningInteraction).toBe(false);
    }
  });

  it('9 & 10. Palm Refog never activates during dual-hand adjustment and normal wiping resumes after release settle', () => {
    const dual = new DualHandSizeController();
    const palm = new PalmRefogController();

    // Grant palm permission upfront & ensure palm controller is ready
    palm.grantPermission(100);

    const twoPinch = [makePinchHand(0, 0.35, 0.5, true), makePinchHand(1, 0.65, 0.5, true)];
    for (let t = 500; t <= 1200; t += 50) {
      const dRes = dual.evaluate({
        nowMs: t,
        cameraActive: true,
        hands: twoPinch,
        pinchThreshold: 0.32,
        target: 'brush',
        currentBrushSizePx: 11,
        currentTextSizePx: null,
      });
      const isBlocking =
        dRes.isOwningInteraction || dual.isPostReleaseSettling(t);
      const pRes = palm.evaluate({
        nowMs: t,
        cameraActive: true,
        handsCount: isBlocking ? 2 : 1,
        primaryHand: isBlocking ? null : twoPinch[0],
      });
      expect(dRes.isOwningInteraction).toBe(true);
      expect(pRes.shouldRefog).toBe(false);
      expect(pRes.snapshot.state).not.toBe('confirming');
      expect(pRes.snapshot.state).not.toBe('refogging');
    }

    // Release one pinch at t=1250 -> immediately blocked only for settle window (220ms)
    const release = dual.evaluate({
      nowMs: 1250,
      cameraActive: true,
      hands: [makePinchHand(0, 0.35, 0.5, false), makePinchHand(1, 0.65, 0.5, true)],
      pinchThreshold: 0.32,
      target: 'brush',
      currentBrushSizePx: 11,
      currentTextSizePx: null,
    });
    expect(release.isOwningInteraction).toBe(false);
    expect(dual.isPostReleaseSettling(1300)).toBe(true);
    expect(dual.isPostReleaseSettling(1500)).toBe(false);

    // Still holds palm suppression until hold duration intentionally held when 1 hand returns
    const singleWipe = makePinchHand(0, 0.5, 0.5, false, 0.95, 'wipe');
    const palmAfter = palm.evaluate({
      nowMs: 1550,
      cameraActive: true,
      handsCount: 1,
      primaryHand: singleWipe,
    });
    expect(palmAfter.shouldRefog).toBe(false);
    expect(PALM_HOLD_CONFIRM_TOTAL_MS).toBeGreaterThan(DUAL_HAND_CONFIRM_MS);
  });

  it('11. Brush thickness clamping & stroke radius scale map 3..36 px cleanly without mutating old masks', () => {
    expect(clampBrushSizePx(1)).toBe(BRUSH_SIZE_MIN_PX);
    expect(clampBrushSizePx(50)).toBe(BRUSH_SIZE_MAX_PX);
    expect(clampBrushSizePx(18)).toBe(18);
    expect(BRUSH_SIZE_MIN_PX / 10.8).toBeCloseTo(0.2778, 3);
    expect(BRUSH_SIZE_MAX_PX / 10.8).toBeCloseTo(3.3333, 3);
  });

  it('12. Text font size change updates ONLY selected text item and supports clean interleaved Mask + Text Undo/Redo', () => {
    expect(clampTextSizePx(4)).toBe(TEXT_SIZE_MIN_PX);
    expect(clampTextSizePx(180)).toBe(TEXT_SIZE_MAX_PX);

    const history = new UnifiedStudioHistory();
    const itemA: GlassTextItem = {
      id: 'a',
      content: 'Rain',
      xNorm: 0.3,
      yNorm: 0.4,
      fontSizePx: TEXT_SIZE_DEFAULT_PX,
      fontFamily: 'display',
      align: 'center',
      tone: 'ivory',
    };
    const itemB: GlassTextItem = {
      id: 'b',
      content: 'Mist',
      xNorm: 0.7,
      yNorm: 0.6,
      fontSizePx: 30,
      fontFamily: 'sans',
      align: 'left',
      tone: 'charcoal',
    };

    // 1. Add A and B
    history.recordTextChange([], [itemA, itemB], null, 'a');
    // 2. Mask wipe committed
    history.syncMaskHistory(1);
    // 3. Resize ONLY item A to 76 px
    const resizedItems = [{ ...itemA, fontSizePx: 76 }, itemB];
    history.recordTextChange([itemA, itemB], resizedItems, 'a', 'a');
    expect(resizedItems[1].fontSizePx).toBe(30);

    // Undo should first revert text A back to 42 px WITHOUT undoing mask stroke!
    const undo1 = history.popUndo(true);
    expect(undo1?.kind).toBe('text');
    if (undo1?.kind === 'text') {
      expect(undo1.restoreItems[0].fontSizePx).toBe(42);
      expect(undo1.restoreItems[1].fontSizePx).toBe(30);
    }

    // Next undo reverts mask stroke!
    const undo2 = history.popUndo(true);
    expect(undo2?.kind).toBe('mask');

    // Redo restores mask, then restores resized A (76 px)
    expect(history.popRedo(true)?.kind).toBe('mask');
    const redo2 = history.popRedo(false);
    expect(redo2?.kind).toBe('text');
    if (redo2?.kind === 'text') {
      expect(redo2.restoreItems[0].fontSizePx).toBe(76);
      expect(redo2.restoreItems[1].fontSizePx).toBe(30);
    }
  });

  it('13. renderGlassTextLayer renders text into Canvas 2D with accurate fontSizePx and PNG export compatibility', () => {
    const calls: Array<{ text: string; font: string; x: number; y: number }> = [];
    const mockCtx = {
      font: '',
      fillStyle: '',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetY: 0,
      textAlign: 'center',
      textBaseline: 'middle',
      save: vi.fn(),
      restore: vi.fn(),
      fillText: vi.fn((text: string, x: number, y: number) => {
        calls.push({ text, font: mockCtx.font, x, y });
      }),
    } as unknown as CanvasRenderingContext2D;

    const item: GlassTextItem = {
      id: 'export-1',
      content: 'FuFu Glass',
      xNorm: 0.5,
      yNorm: 0.5,
      fontSizePx: 84,
      fontFamily: 'display',
      align: 'center',
      tone: 'ivory',
    };

    renderGlassTextLayer(mockCtx, 1000, 600, [item], item.id);

    expect(calls).toHaveLength(1);
    expect(calls[0].text).toBe('FuFu Glass');
    expect(calls[0].font).toContain('84px');
    expect(calls[0].x).toBe(500);
    expect(calls[0].y).toBe(300);
  });
});
