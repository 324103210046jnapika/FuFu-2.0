import { useEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { MoveHorizontal } from 'lucide-react';
import type { GlassEngine } from '@/features/glass/GlassEngine';
import styles from './BeforeAfterOverlay.module.css';

interface BeforeAfterOverlayProps {
  isActive: boolean;
  isDynamicMedia?: boolean;
  splitPercent: number;
  engineRef: RefObject<GlassEngine | null>;
  syncKey: string;
  onSplitChange: (nextPercent: number) => void;
}

export function BeforeAfterOverlay({
  isActive,
  isDynamicMedia = false,
  splitPercent,
  engineRef,
  syncKey,
  onSplitChange,
}: BeforeAfterOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    if (!isActive) return;
    let rafId: number | null = null;
    const drawOriginal = () => {
      const canvas = canvasRef.current;
      const engine = engineRef.current;
      if (canvas && engine) {
        engine.renderOriginalToCanvas(canvas);
      }
      if (isDynamicMedia) {
        rafId = requestAnimationFrame(drawOriginal);
      }
    };

    drawOriginal();
    const timer = !isDynamicMedia ? window.setTimeout(drawOriginal, 180) : null;
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [isActive, isDynamicMedia, engineRef, syncKey]);

  useEffect(() => {
    if (!isActive || !containerRef.current) return;
    const observer = new ResizeObserver(() => {
      if (canvasRef.current && engineRef.current) {
        engineRef.current.renderOriginalToCanvas(canvasRef.current);
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [isActive, engineRef]);

  if (!isActive) return null;

  const updateFromClientX = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    onSplitChange(Math.round(Math.min(95, Math.max(5, pct))));
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    draggingRef.current = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture
    }
    updateFromClientX(event.clientX);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    event.stopPropagation();
    updateFromClientX(event.clientX);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    event.stopPropagation();
    draggingRef.current = false;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      onSplitChange(Math.max(5, splitPercent - 4));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      onSplitChange(Math.min(95, splitPercent + 4));
    }
  };

  return (
    <div
      ref={containerRef}
      className={styles.overlayRoot}
      aria-label="Before and after comparison"
    >
      <div
        className={styles.beforeClip}
        style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
      >
        <canvas ref={canvasRef} className={styles.beforeCanvas} aria-hidden="true" />
        <span className={styles.badgeLeft}>Original</span>
      </div>

      <span className={styles.badgeRight}>Condensed Glass</span>

      <div
        role="slider"
        tabIndex={0}
        aria-label="Comparison split position"
        aria-valuemin={5}
        aria-valuemax={95}
        aria-valuenow={splitPercent}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        className={styles.dividerTrack}
        style={{ left: `${splitPercent}%` }}
      >
        <div className={styles.dividerLine} aria-hidden="true" />
        <div className={styles.dividerKnob} aria-hidden="true">
          <MoveHorizontal size={14} strokeWidth={1.7} />
        </div>
      </div>
    </div>
  );
}
