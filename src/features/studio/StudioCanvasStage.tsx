import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { BackgroundState } from '@/features/backgrounds/types';
import { HandSkeletonOverlay } from '@/features/gestures/HandSkeletonOverlay';
import type { HandSkeletonOverlayHandle } from '@/features/gestures/HandSkeletonOverlay';
import type { DualHandSizeSnapshot } from '@/features/gestures/types';
import { GlassEngine, type GlassHistoryState } from '@/features/glass/GlassEngine';
import type {
  CreativeModeId,
  StudioCanvasStatus,
  StudioSettings,
  StudioToolId,
} from '@/types/studio';
import { cn } from '@/utils/cn';
import { BeforeAfterOverlay } from './BeforeAfterOverlay';
import { GlassTextOverlay } from './GlassTextOverlay';
import { SizeControlBadge } from './SizeControlBadge';
import type { GlassTextItem } from './textTypes';
import styles from './StudioCanvasStage.module.css';

interface StudioCanvasStageProps {
  activeMode: CreativeModeId;
  activeTool: StudioToolId;
  settings: StudioSettings;
  background: BackgroundState;
  canvasStatus: StudioCanvasStatus;
  wipeRadiusScale: number;
  isCompareActive: boolean;
  compareSplitPercent: number;
  engineRef: RefObject<GlassEngine | null>;
  skeletonRef: RefObject<HandSkeletonOverlayHandle | null>;
  isCameraActive: boolean;
  textItems: GlassTextItem[];
  selectedTextId: string | null;
  dualHandSize?: DualHandSizeSnapshot;
  onSelectText: (id: string | null) => void;
  onAddTextAt: (normX: number, normY: number) => void;
  onPreviewTextMove: (id: string, normX: number, normY: number) => void;
  onCommitTextMove: (id: string, beforeX: number, beforeY: number) => void;
  onUpdateTextContent: (id: string, content: string, commit?: boolean) => void;
  onUpdateTextStyle: (
    id: string,
    patch: Partial<
      Pick<GlassTextItem, 'fontFamily' | 'align' | 'tone' | 'fontSizePx'>
    >,
  ) => void;
  onDeleteText: (id: string) => void;
  onRevealPercentChange: (percent: number) => void;
  onHistoryChange: (history: GlassHistoryState) => void;
  onCompareSplitChange: (percent: number) => void;
  onManualInteractionStart?: () => void;
}

const TOOL_CURSOR_CLASS: Record<StudioToolId, string> = {
  wipe: styles.cursorWipe,
  draw: styles.cursorDraw,
  breathe: styles.cursorBreathe,
  inspect: styles.cursorInspect,
  text: styles.cursorText,
};

export function StudioCanvasStage({
  activeMode,
  activeTool,
  settings,
  background,
  canvasStatus,
  wipeRadiusScale,
  isCompareActive,
  compareSplitPercent,
  engineRef,
  skeletonRef,
  isCameraActive,
  textItems,
  selectedTextId,
  dualHandSize,
  onSelectText,
  onAddTextAt,
  onPreviewTextMove,
  onCommitTextMove,
  onUpdateTextContent,
  onUpdateTextStyle,
  onDeleteText,
  onRevealPercentChange,
  onHistoryChange,
  onCompareSplitChange,
  onManualInteractionStart,
}: StudioCanvasStageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const lastClearCountRef = useRef(canvasStatus.clearCount);
  const lastResetCountRef = useRef(canvasStatus.resetCount);
  const lastRefillCountRef = useRef(canvasStatus.refillCount);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const initialConfig = {
      mode: activeMode,
      fogOpacity: settings.fogOpacity,
      condensationIntensity: settings.condensationIntensity,
      dropletAmountScale: settings.dropletAmountScale,
      dropletMotionScale: settings.dropletMotionScale,
      surfaceGrain: settings.surfaceGrain,
      specularIntensity: settings.specularIntensity,
      condensationRecoveryRate: settings.regenerationRate,
      wipeRadiusScale,
      reducedMotion: settings.reducedMotion,
      activeTool,
      background,
    };

    const engine = new GlassEngine(
      initialConfig,
      onRevealPercentChange,
      onHistoryChange,
    );

    engine.mount(host, initialConfig);

    engineRef.current = engine;

    return () => {
      engine.unmount();
      engineRef.current = null;
    };
    // Mount engine once for the lifetime of the studio stage; updates flow via updateConfig
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.updateConfig({
      mode: activeMode,
      activeTool,
      fogOpacity: settings.fogOpacity,
      condensationIntensity: settings.condensationIntensity,
      dropletAmountScale: settings.dropletAmountScale,
      dropletMotionScale: settings.dropletMotionScale,
      surfaceGrain: settings.surfaceGrain,
      specularIntensity: settings.specularIntensity,
      condensationRecoveryRate: settings.regenerationRate,
      wipeRadiusScale,
      reducedMotion: settings.reducedMotion,
      background,
    });
  }, [
    activeMode,
    activeTool,
    background,
    engineRef,
    settings.condensationIntensity,
    settings.dropletAmountScale,
    settings.dropletMotionScale,
    settings.fogOpacity,
    settings.surfaceGrain,
    settings.specularIntensity,
    settings.regenerationRate,
    settings.reducedMotion,
    wipeRadiusScale,
  ]);

  useEffect(() => {
    engineRef.current?.setTextItems(textItems, selectedTextId);
  }, [engineRef, selectedTextId, textItems]);

  useEffect(() => {
    if (canvasStatus.clearCount > lastClearCountRef.current) {
      lastClearCountRef.current = canvasStatus.clearCount;
      engineRef.current?.clearSurface();
    }
  }, [canvasStatus.clearCount, engineRef]);

  useEffect(() => {
    if (canvasStatus.resetCount > lastResetCountRef.current) {
      lastResetCountRef.current = canvasStatus.resetCount;
      engineRef.current?.resetCondensation();
    }
  }, [canvasStatus.resetCount, engineRef]);

  useEffect(() => {
    if (canvasStatus.refillCount > lastRefillCountRef.current) {
      lastRefillCountRef.current = canvasStatus.refillCount;
      engineRef.current?.triggerManualRefill();
    }
  }, [canvasStatus.refillCount, engineRef]);

  return (
    <div className={styles.stageFrame}>
      <section
        className={styles.stage}
        aria-label="Interactive photo-reveal condensed glass canvas"
      >
        <div
          ref={hostRef}
          onPointerDown={() => {
            if (activeTool !== 'inspect') {
              onManualInteractionStart?.();
            }
          }}
          className={cn(styles.canvasHost, TOOL_CURSOR_CLASS[activeTool])}
        />

        <HandSkeletonOverlay
          ref={skeletonRef}
          isCameraActive={isCameraActive}
        />

        <GlassTextOverlay
          activeTool={activeTool}
          items={textItems}
          selectedTextId={selectedTextId}
          onSelectText={onSelectText}
          onAddTextAt={onAddTextAt}
          onPreviewTextMove={onPreviewTextMove}
          onCommitTextMove={onCommitTextMove}
          onUpdateTextContent={onUpdateTextContent}
          onUpdateTextStyle={onUpdateTextStyle}
          onDeleteText={onDeleteText}
        />

        <SizeControlBadge dualHandSize={dualHandSize} />

        <BeforeAfterOverlay
          isActive={isCompareActive}
          isDynamicMedia={background.source === 'video' || background.source === 'camera'}
          splitPercent={compareSplitPercent}
          engineRef={engineRef}
          syncKey={`${activeMode}:${background.source}:${background.imageUrl ?? ''}:${background.videoUrl ?? ''}:${Boolean(background.mirrorCamera)}:${background.fit}:${background.scale}:${background.offsetX}:${background.offsetY}`}
          onSplitChange={onCompareSplitChange}
        />

        {activeTool === 'inspect' ? (
          <div className={styles.inspectGrid} aria-hidden="true" />
        ) : null}
      </section>
    </div>
  );
}
