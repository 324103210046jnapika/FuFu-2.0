import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { renderGlassFingertipIndicator } from './skeletonRenderer';
import type {
  DetectedGestureType,
  DualHandSizeSnapshot,
  TrackedHand,
} from './types';
import styles from './HandSkeletonOverlay.module.css';

export interface HandSkeletonOverlayHandle {
  draw(
    hands: TrackedHand[],
    primaryGesture: DetectedGestureType,
    showGuide?: boolean,
    dualHandSize?: DualHandSizeSnapshot,
  ): void;
  clear(): void;
}

interface HandSkeletonOverlayProps {
  isCameraActive: boolean;
}

/**
 * Renders ONLY a subtle fingertip indicator on the main glass surface during
 * active hand tracking. Hand skeletons never appear on the main glass canvas.
 */
export const HandSkeletonOverlay = forwardRef<
  HandSkeletonOverlayHandle,
  HandSkeletonOverlayProps
>(function HandSkeletonOverlay({ isCameraActive }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef({ width: 1, height: 1, dpr: 1 });
  const isCameraActiveRef = useRef(isCameraActive);
  isCameraActiveRef.current = isCameraActive;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      sizeRef.current = { width, height, dpr };
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };

    syncSize();
    const observer = new ResizeObserver(syncSize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isCameraActive) {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  }, [isCameraActive]);

  useImperativeHandle(
    ref,
    () => ({
      draw(
        hands: TrackedHand[],
        primaryGesture: DetectedGestureType,
        showGuide = true,
        dualHandSize?: DualHandSizeSnapshot,
      ) {
        const canvas = canvasRef.current;
        if (!canvas || !isCameraActiveRef.current) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const { width, height, dpr } = sizeRef.current;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (!showGuide) {
          ctx.clearRect(0, 0, width, height);
        } else {
          renderGlassFingertipIndicator(
            ctx,
            width,
            height,
            hands,
            primaryGesture,
            dualHandSize,
          );
        }
        ctx.restore();
      },
      clear() {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (canvas && ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      },
    }),
    [],
  );

  return (
    <canvas
      ref={canvasRef}
      className={styles.overlay}
      aria-hidden="true"
    />
  );
});
