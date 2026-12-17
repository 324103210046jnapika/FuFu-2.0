import { useEffect, useRef, useState } from 'react';
import type { GlassEngine } from '@/features/glass/GlassEngine';
import styles from './GlassPreviewCard.module.css';

const PREVIEW_SHOWCASE_STROKES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [
    [0.24, 0.64],
    [0.36, 0.54],
    [0.50, 0.45],
    [0.64, 0.37],
    [0.76, 0.28],
  ],
  [
    [0.29, 0.70],
    [0.44, 0.60],
    [0.59, 0.50],
    [0.74, 0.40],
  ],
];

export function GlassPreviewCard() {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GlassEngine | null>(null);
  const [revealPercent, setRevealPercent] = useState(0);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let sweepTimer: number | null = null;
    let instance: GlassEngine | null = null;

    void (async () => {
      const [{ GlassEngine: Engine }, { BACKGROUND_PRESETS }] = await Promise.all([
        import('@/features/glass/GlassEngine'),
        import('@/features/backgrounds/presets'),
      ]);

      if (cancelled || !hostRef.current) return;

      const scene = BACKGROUND_PRESETS[0];
      const cfg = {
        mode: 'mist' as const,
        activeTool: 'wipe' as const,
        fogOpacity: 0.78,
        condensationIntensity: 0.76,
        dropletAmountScale: 1,
        dropletMotionScale: 0.8,
        surfaceGrain: 0.38,
        specularIntensity: 0.72,
        condensationRecoveryRate: 0,
        wipeRadiusScale: 1.38,
        reducedMotion: false,
        background: {
          source: 'preset' as const,
          presetId: scene.id,
          name: scene.name,
          imageUrl: scene.imageUrl,
          fit: 'cover' as const,
          offsetX: 0,
          offsetY: 0,
          scale: 1,
        },
      };

      instance = new Engine(cfg, (pct) => {
        if (!cancelled) setRevealPercent(pct);
      });
      instance.mount(hostRef.current, cfg);
      engineRef.current = instance;
      setIsReady(true);

      // Draw an authentic sweeping glass-clear study so visitors immediately see
      // the sunlit gallery scene revealed beneath Morning Mist
      sweepTimer = window.setTimeout(() => {
        if (cancelled || !instance) return;
        let t = performance.now();
        for (const stroke of PREVIEW_SHOWCASE_STROKES) {
          for (const [nx, ny] of stroke) {
            instance.pushGestureSample(nx, ny, 'wipe', 1, t);
            t += 26;
          }
          instance.endGestureStroke();
          t += 45;
        }
      }, 260);
    })();

    return () => {
      cancelled = true;
      if (sweepTimer !== null) {
        window.clearTimeout(sweepTimer);
      }
      instance?.unmount();
      engineRef.current = null;
    };
  }, []);

  const handleRefogPreview = () => {
    engineRef.current?.triggerManualRefill();
  };

  return (
    <figure
      className={styles.frame}
      aria-label="Interactive Morning Mist condensation preview over Sunlit Atelier"
    >
      <div className={styles.canvasShell}>
        <div
          ref={hostRef}
          className={styles.engineHost}
          aria-label="Drag across this preview pane to wipe condensation"
        />
        {!isReady ? <div className={styles.loadingVeil} aria-hidden="true" /> : null}
      </div>

      <figcaption className={styles.captionBar}>
        <div className={styles.captionLeft}>
          <span className={styles.captionTitle}>Morning Mist · Sunlit Atelier</span>
          <span className={styles.captionMeta}>
            Drag to wipe{revealPercent > 0 ? ` · ${revealPercent}% cleared` : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={handleRefogPreview}
          className={styles.refogBtn}
          title="Replenish mist on preview pane"
        >
          Refog
        </button>
      </figcaption>
    </figure>
  );
}
