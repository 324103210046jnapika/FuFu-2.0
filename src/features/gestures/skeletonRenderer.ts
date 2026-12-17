import type {
  DetectedGestureType,
  DualHandSizeSnapshot,
  TrackedHand,
} from './types';

// Canonical 21-landmark MediaPipe hand bone topology (23 connections)
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];

/**
 * Draws all 21 hand landmarks, bone connections, index fingertip highlight, and
 * open-palm hold countdown / spreading mist ring directly over the live camera
 * preview video using 1:1 mirrored camera coordinates.
 * Never used on the main mist glass canvas.
 */
export function renderCameraPreviewSkeleton(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  hands: TrackedHand[],
  primaryGesture: DetectedGestureType,
  showSkeleton = true,
  dualHandSize?: DualHandSizeSnapshot,
): void {
  ctx.clearRect(0, 0, width, height);
  if (hands.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let handIdx = 0; handIdx < hands.length; handIdx += 1) {
    const hand = hands[handIdx];
    const pts = hand.rawLandmarks;
    if (pts.length < 21) continue;

    const isPrimary = handIdx === 0;
    const boneAlpha = isPrimary ? 0.9 : 0.55;

    if (showSkeleton) {
      ctx.strokeStyle = `rgba(18, 16, 14, ${(boneAlpha * 0.45).toFixed(2)})`;
      ctx.lineWidth = isPrimary ? 3 : 2;
      ctx.beginPath();
      for (const [aIdx, bIdx] of HAND_CONNECTIONS) {
        const a = pts[aIdx];
        const b = pts[bIdx];
        ctx.moveTo(a.x * width, a.y * height);
        ctx.lineTo(b.x * width, b.y * height);
      }
      ctx.stroke();

      ctx.strokeStyle = `rgba(250, 245, 236, ${boneAlpha.toFixed(2)})`;
      ctx.lineWidth = isPrimary ? 1.5 : 1.1;
      ctx.stroke();

      for (let i = 0; i < pts.length; i += 1) {
        if (i === 8) continue;
        const pt = pts[i];
        const isTip = i === 4 || i === 12 || i === 16 || i === 20;
        ctx.fillStyle = isTip
          ? 'rgba(255, 252, 245, 0.95)'
          : 'rgba(216, 196, 166, 0.9)';
        ctx.beginPath();
        ctx.arc(pt.x * width, pt.y * height, isTip ? 3 : 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Highlighted index fingertip (#8)
    const tip = pts[8];
    const tx = tip.x * width;
    const ty = tip.y * height;

    if (isPrimary && primaryGesture === 'pinch') {
      const thumb = pts[4];
      ctx.strokeStyle = 'rgba(214, 199, 174, 0.95)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(thumb.x * width, thumb.y * height);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }

    ctx.strokeStyle =
      isPrimary && (primaryGesture === 'wipe' || primaryGesture === 'pinch')
        ? '#e5c69b'
        : 'rgba(255, 252, 245, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(tx, ty, isPrimary ? 7 : 5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fffcf5';
    ctx.beginPath();
    ctx.arc(tx, ty, isPrimary ? 3 : 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Open-palm hold countdown & refog indicator centered over palm in camera preview
    if (isPrimary && (hand.gesture === 'palm-hold' || hand.gesture === 'palm-refog')) {
      const px = hand.rawPalmCenter.x * width;
      const py = hand.rawPalmCenter.y * height;
      const ringRadius = Math.max(16, Math.min(26, Math.min(width, height) * 0.12));

      ctx.strokeStyle = 'rgba(18, 16, 14, 0.45)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(px, py, ringRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(250, 245, 236, 0.28)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(px, py, ringRadius, 0, Math.PI * 2);
      ctx.stroke();

      const startAngle = -Math.PI / 2;
      const sweep = Math.PI * 2 * (hand.gesture === 'palm-refog' ? 1 : hand.palmHoldProgress);
      ctx.strokeStyle = hand.gesture === 'palm-refog' ? '#faf5ec' : '#e5c69b';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(px, py, ringRadius, startAngle, startAngle + sweep);
      ctx.stroke();

      if (hand.gesture === 'palm-refog') {
        ctx.strokeStyle = 'rgba(229, 198, 155, 0.45)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, ringRadius + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  // Subtle two-hand pinch span indicator inside camera preview during Dual-Hand Size Control
  if (
    dualHandSize &&
    (dualHandSize.state === 'confirming' || dualHandSize.state === 'active') &&
    dualHandSize.pinchPointA &&
    dualHandSize.pinchPointB
  ) {
    const h0 = hands[0]?.rawLandmarks;
    const h1 = hands[1]?.rawLandmarks;
    const p1 =
      h0 && h0.length >= 9
        ? { x: ((h0[4].x + h0[8].x) * 0.5) * width, y: ((h0[4].y + h0[8].y) * 0.5) * height }
        : { x: dualHandSize.pinchPointA.x * width, y: dualHandSize.pinchPointA.y * height };
    const p2 =
      h1 && h1.length >= 9
        ? { x: ((h1[4].x + h1[8].x) * 0.5) * width, y: ((h1[4].y + h1[8].y) * 0.5) * height }
        : { x: dualHandSize.pinchPointB.x * width, y: dualHandSize.pinchPointB.y * height };

    ctx.strokeStyle =
      dualHandSize.state === 'active'
        ? 'rgba(229, 198, 155, 0.92)'
        : 'rgba(229, 198, 155, 0.58)';
    ctx.lineWidth = dualHandSize.state === 'active' ? 2 : 1.4;
    if (dualHandSize.state === 'confirming') {
      ctx.setLineDash([4, 4]);
    }
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const pt of [p1, p2]) {
      ctx.fillStyle = '#e5c69b';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Draws ONLY a delicate fingertip / palm origin indicator on the main glass canvas
 * when camera hand tracking is active. Never draws skeleton bones or webcam pixels.
 */
export function renderGlassFingertipIndicator(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  hands: TrackedHand[],
  primaryGesture: DetectedGestureType,
  dualHandSize?: DualHandSizeSnapshot,
): void {
  ctx.clearRect(0, 0, width, height);
  if (hands.length === 0) return;

  const primary = hands[0];
  const tx = primary.indexTip.x * width;
  const ty = primary.indexTip.y * height;
  const px = primary.palmCenter.x * width;
  const py = primary.palmCenter.y * height;

  ctx.save();

  if (
    dualHandSize &&
    (dualHandSize.state === 'confirming' || dualHandSize.state === 'active') &&
    dualHandSize.pinchPointA &&
    dualHandSize.pinchPointB
  ) {
    const p1 = {
      x: dualHandSize.pinchPointA.x * width,
      y: dualHandSize.pinchPointA.y * height,
    };
    const p2 = {
      x: dualHandSize.pinchPointB.x * width,
      y: dualHandSize.pinchPointB.y * height,
    };
    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;

    ctx.strokeStyle =
      dualHandSize.state === 'active'
        ? 'rgba(138, 107, 71, 0.55)'
        : 'rgba(138, 107, 71, 0.34)';
    ctx.lineWidth = 1.4;
    if (dualHandSize.state === 'confirming') {
      ctx.setLineDash([4, 4]);
    }
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const pt of [p1, p2]) {
      ctx.strokeStyle = 'rgba(138, 107, 71, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 253, 249, 0.92)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle live stroke/font thickness ring preview at the midpoint
    if (dualHandSize.state === 'active') {
      const previewRadius =
        dualHandSize.target === 'brush'
          ? Math.max(3, Math.min(36, dualHandSize.currentSizePx))
          : Math.max(8, Math.min(28, dualHandSize.currentSizePx * 0.25));
      ctx.strokeStyle = 'rgba(138, 107, 71, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mx, my, previewRadius, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const startAngle = -Math.PI / 2;
      const sweep = Math.PI * 2 * dualHandSize.confirmProgress;
      ctx.strokeStyle = 'rgba(138, 107, 71, 0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, 14, startAngle, startAngle + sweep);
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  if (primaryGesture === 'palm-hold' || primaryGesture === 'palm-refog') {
    const r = primaryGesture === 'palm-refog' ? 22 : 18;
    ctx.strokeStyle = 'rgba(138, 107, 71, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.stroke();

    const startAngle = -Math.PI / 2;
    const sweep =
      Math.PI * 2 * (primaryGesture === 'palm-refog' ? 1 : primary.palmHoldProgress);
    ctx.strokeStyle =
      primaryGesture === 'palm-refog'
        ? 'rgba(138, 107, 71, 0.88)'
        : 'rgba(138, 107, 71, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, r, startAngle, startAngle + sweep);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 253, 249, 0.78)';
    ctx.beginPath();
    ctx.arc(px, py, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (primaryGesture === 'wipe') {
    ctx.strokeStyle = 'rgba(138, 107, 71, 0.78)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(tx, ty, 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 253, 249, 0.92)';
    ctx.beginPath();
    ctx.arc(tx, ty, 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (primaryGesture === 'pinch') {
    // Pen lifted / reposition indicator: restrained dashed hover ring with no ink center
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(92, 85, 76, 0.78)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(tx, ty, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (primaryGesture === 'two-hand') {
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(92, 85, 76, 0.52)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(tx, ty, 8, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = 'rgba(138, 107, 71, 0.42)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(tx, ty, 6.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}
