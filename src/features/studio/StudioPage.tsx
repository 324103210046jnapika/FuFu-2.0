import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { STUDIO_TOOLS } from '@/features/creative/modes';
import type { HandSkeletonOverlayHandle } from '@/features/gestures/HandSkeletonOverlay';
import type { GlassEngine, GlassHistoryState } from '@/features/glass/GlassEngine';
import { useBackgroundMedia } from '@/hooks/useBackgroundMedia';
import { useBreathDetection } from '@/hooks/useBreathDetection';
import { useFullscreen } from '@/hooks/useFullscreen';
import { useHandTracking } from '@/hooks/useHandTracking';
import { useStudioState } from '@/hooks/useStudioState';
import {
  CameraPreviewPanel,
  type CameraPreviewPanelHandle,
} from './CameraPreviewPanel';
import { ModeSelector } from './ModeSelector';
import { StudioCanvasStage } from './StudioCanvasStage';
import { StudioGuidanceBar } from './StudioGuidanceBar';
import { StudioInspector } from './StudioInspector';
import { StudioToolbar } from './StudioToolbar';
import { StudioTopBar } from './StudioTopBar';
import { UnifiedStudioHistory } from './textHistory';
import {
  BRUSH_SIZE_DEFAULT_PX,
  clampBrushSizePx,
  clampTextSizePx,
  TEXT_SIZE_DEFAULT_PX,
  type GlassTextItem,
} from './textTypes';
import styles from './StudioPage.module.css';

const StudioOnboardingCard = lazy(() =>
  import('./StudioOnboardingCard').then((mod) => ({
    default: mod.StudioOnboardingCard,
  })),
);

const TrackingDiagnosticsOverlay = lazy(() =>
  import('@/features/gestures/TrackingDiagnosticsOverlay').then((mod) => ({
    default: mod.TrackingDiagnosticsOverlay,
  })),
);

const ONBOARDING_STORAGE_KEY = 'fufu-studio-guide-v1';

interface StudioPageProps {
  onExitStudio: () => void;
}

export function StudioPage({ onExitStudio }: StudioPageProps) {
  const studioRootRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GlassEngine | null>(null);
  const skeletonRef = useRef<HandSkeletonOverlayHandle | null>(null);
  const previewSkeletonRef = useRef<CameraPreviewPanelHandle | null>(null);

  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('debug') === '1';
  });

  const [isGuideOpen, setIsGuideOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) !== 'dismissed';
    } catch {
      return true;
    }
  });

  const handleDismissGuide = useCallback(() => {
    setIsGuideOpen(false);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, 'dismissed');
    } catch {
      // Ignore storage failures in private sessions
    }
  }, []);

  const { isFullscreen, isSupported: isFullscreenSupported, toggleFullscreen } =
    useFullscreen(studioRootRef);

  const {
    activeMode,
    activeTool,
    settings,
    background,
    uploadError,
    isUploadingPhoto,
    isSettingsOpen: isInspectorOpen,
    canvasStatus,
    customPresets,
    activeCustomPresetId,
    setActiveTool,
    setIsSettingsOpen: setIsInspectorOpen,
    updateSetting,
    resetSettings,
    clearCanvas,
    resetCanvas,
    refillFog,
    setRevealPercent,
    selectMode,
    selectPresetBackground,
    removeBackground,
    updateBackgroundLayout,
    setBackgroundFit,
    uploadPhoto,
    uploadVideo,
    toggleVideoPlayback,
    selectLiveCameraBackground,
    saveCustomPreset,
    applyCustomPreset,
    renameCustomPreset,
    deleteCustomPreset,
    importCustomPresetJson,
  } = useStudioState();

  const [historyState, setHistoryState] = useState<GlassHistoryState>({
    canUndo: false,
    canRedo: false,
    undoCount: 0,
    redoCount: 0,
  });
  const maskHistoryRef = useRef<GlassHistoryState>({
    canUndo: false,
    canRedo: false,
    undoCount: 0,
    redoCount: 0,
  });
  const unifiedHistoryRef = useRef<UnifiedStudioHistory>(new UnifiedStudioHistory());

  const [brushSizePx, setBrushSizePx] = useState<number>(BRUSH_SIZE_DEFAULT_PX);
  const [textItems, setTextItems] = useState<GlassTextItem[]>([]);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const textItemsRef = useRef<GlassTextItem[]>([]);
  textItemsRef.current = textItems;
  const selectedTextIdRef = useRef<string | null>(null);
  selectedTextIdRef.current = selectedTextId;

  const editingTextBaselineRef = useRef<GlassTextItem[] | null>(null);
  const dualTextResizeBaselineRef = useRef<{
    id: string;
    items: GlassTextItem[];
  } | null>(null);

  const selectedTextItem = useMemo(
    () => textItems.find((item) => item.id === selectedTextId) ?? null,
    [selectedTextId, textItems],
  );

  const syncCombinedHistory = useCallback(() => {
    const mask = maskHistoryRef.current;
    setHistoryState(
      unifiedHistoryRef.current.getSummary(mask.undoCount, mask.redoCount),
    );
  }, []);

  const handleEngineHistoryChange = useCallback(
    (nextMask: GlassHistoryState) => {
      maskHistoryRef.current = nextMask;
      unifiedHistoryRef.current.syncMaskHistory(nextMask.undoCount);
      syncCombinedHistory();
    },
    [syncCombinedHistory],
  );

  const commitTextTransition = useCallback(
    (
      beforeItems: GlassTextItem[],
      afterItems: GlassTextItem[],
      beforeSelectedId: string | null,
      afterSelectedId: string | null,
    ) => {
      unifiedHistoryRef.current.recordTextChange(
        beforeItems,
        afterItems,
        beforeSelectedId,
        afterSelectedId,
      );
      setTextItems(afterItems);
      setSelectedTextId(afterSelectedId);
      syncCombinedHistory();
    },
    [syncCombinedHistory],
  );

  const handleChangeBrushSizePx = useCallback((sizePx: number) => {
    setBrushSizePx(clampBrushSizePx(sizePx));
  }, []);

  const handleTextSizePreview = useCallback((sizePx: number) => {
    const targetId = selectedTextIdRef.current;
    if (!targetId) return;
    const clamped = clampTextSizePx(sizePx);
    if (!dualTextResizeBaselineRef.current) {
      dualTextResizeBaselineRef.current = {
        id: targetId,
        items: textItemsRef.current.map((item) => ({ ...item })),
      };
    }
    setTextItems((prev) =>
      prev.map((item) =>
        item.id === targetId ? { ...item, fontSizePx: clamped } : item,
      ),
    );
  }, []);

  const handleTextSizeCommit = useCallback(
    (sizePx: number) => {
      const baseline = dualTextResizeBaselineRef.current;
      dualTextResizeBaselineRef.current = null;
      const targetId = baseline?.id ?? selectedTextIdRef.current;
      if (!targetId) return;
      const clamped = clampTextSizePx(sizePx);
      const beforeItems =
        baseline?.items ?? textItemsRef.current.map((item) => ({ ...item }));
      const beforeItem = beforeItems.find((item) => item.id === targetId);
      const afterItems = beforeItems.map((item) =>
        item.id === targetId ? { ...item, fontSizePx: clamped } : item,
      );
      if (!beforeItem || beforeItem.fontSizePx === clamped) {
        setTextItems(afterItems);
        return;
      }
      commitTextTransition(beforeItems, afterItems, targetId, targetId);
    },
    [commitTextTransition],
  );

  const handleAddTextAt = useCallback(
    (normX = 0.5, normY = 0.5) => {
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `text-${Date.now()}-${Math.round(Math.random() * 1e5)}`;
      const nextItem: GlassTextItem = {
        id,
        content: 'Soft mist',
        xNorm: Math.min(0.9, Math.max(0.1, normX)),
        yNorm: Math.min(0.88, Math.max(0.12, normY)),
        fontSizePx: TEXT_SIZE_DEFAULT_PX,
        fontFamily: 'display',
        align: 'center',
        tone: 'ivory',
      };
      const beforeItems = textItemsRef.current;
      const afterItems = [...beforeItems, nextItem];
      setActiveTool('text');
      commitTextTransition(beforeItems, afterItems, selectedTextIdRef.current, id);
    },
    [commitTextTransition, setActiveTool],
  );

  const handlePreviewTextMove = useCallback(
    (id: string, normX: number, normY: number) => {
      setTextItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, xNorm: normX, yNorm: normY } : item,
        ),
      );
    },
    [],
  );

  const handleCommitTextMove = useCallback(
    (id: string, beforeX: number, beforeY: number) => {
      const currentItems = textItemsRef.current;
      const beforeItems = currentItems.map((item) =>
        item.id === id ? { ...item, xNorm: beforeX, yNorm: beforeY } : { ...item },
      );
      const afterItems = currentItems.map((item) => ({ ...item }));
      commitTextTransition(beforeItems, afterItems, id, id);
    },
    [commitTextTransition],
  );

  const handleUpdateTextContent = useCallback(
    (id: string, content: string, commit = false) => {
      if (!editingTextBaselineRef.current) {
        editingTextBaselineRef.current = textItemsRef.current.map((item) => ({
          ...item,
        }));
      }
      const nextItems = textItemsRef.current.map((item) =>
        item.id === id ? { ...item, content } : item,
      );
      setTextItems(nextItems);

      if (commit && editingTextBaselineRef.current) {
        const baseline = editingTextBaselineRef.current;
        editingTextBaselineRef.current = null;
        const oldText = baseline.find((item) => item.id === id)?.content;
        if (oldText !== content) {
          commitTextTransition(baseline, nextItems, id, id);
        }
      }
    },
    [commitTextTransition],
  );

  const handleUpdateTextStyle = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          GlassTextItem,
          'content' | 'fontFamily' | 'align' | 'tone' | 'fontSizePx'
        >
      >,
    ) => {
      const beforeItems = textItemsRef.current;
      const afterItems = beforeItems.map((item) =>
        item.id === id
          ? {
              ...item,
              ...patch,
              fontSizePx:
                patch.fontSizePx !== undefined
                  ? clampTextSizePx(patch.fontSizePx)
                  : item.fontSizePx,
            }
          : item,
      );
      commitTextTransition(beforeItems, afterItems, id, id);
    },
    [commitTextTransition],
  );

  const handleDeleteText = useCallback(
    (id: string) => {
      const beforeItems = textItemsRef.current;
      if (!beforeItems.some((item) => item.id === id)) return;
      const afterItems = beforeItems.filter((item) => item.id !== id);
      commitTextTransition(
        beforeItems,
        afterItems,
        selectedTextIdRef.current,
        selectedTextIdRef.current === id ? null : selectedTextIdRef.current,
      );
    },
    [commitTextTransition],
  );

  const handleSelectText = useCallback(
    (id: string | null) => {
      setSelectedTextId(id);
      if (id !== null) {
        setActiveTool('text');
      }
    },
    [setActiveTool],
  );

  const handleSelectTool = useCallback(
    (toolId: Parameters<typeof setActiveTool>[0]) => {
      setActiveTool(toolId);
      if (toolId !== 'text') {
        setSelectedTextId(null);
      }
    },
    [setActiveTool],
  );

  const [isCompareActive, setIsCompareActive] = useState(false);
  const [compareSplitPercent, setCompareSplitPercent] = useState(50);
  const [exportStatus, setExportStatus] = useState<{
    message: string;
    isError: boolean;
  } | null>(null);
  const exportTimerRef = useRef<number | null>(null);

  const {
    videoRef,
    snapshot: handTracking,
    calibration,
    calibrationNotice,
    grantPalmRefogPermission,
    declinePalmRefogPermission,
    revokePalmRefogPermission,
    cancelPalmRefog,
    startCamera,
    stopCamera,
    toggleCamera,
    updateCalibration,
    calibrateCenter,
    resetCalibration,
  } = useHandTracking({
    activeTool,
    brushSizePx,
    selectedTextSizePx: selectedTextItem
      ? clampTextSizePx(selectedTextItem.fontSizePx)
      : null,
    onBrushSizePreview: handleChangeBrushSizePx,
    onBrushSizeCommit: handleChangeBrushSizePx,
    onTextSizePreview: handleTextSizePreview,
    onTextSizeCommit: handleTextSizeCommit,
    engineRef,
    skeletonRef,
    previewSkeletonRef,
  });

  useEffect(() => {
    const dualState = handTracking.dualHandSize?.state;
    if (dualState === 'idle' || dualState === 'cancelled') {
      dualTextResizeBaselineRef.current = null;
    }
  }, [handTracking.dualHandSize?.state]);

  useEffect(() => {
    return () => {
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
    };
  }, []);

  const handleUndo = useCallback(() => {
    cancelPalmRefog('conflicting-action');
    const step = unifiedHistoryRef.current.popUndo(maskHistoryRef.current.canUndo);
    if (!step) return;
    if (step.kind === 'text') {
      setTextItems(step.restoreItems);
      setSelectedTextId(step.restoreSelectedId);
      syncCombinedHistory();
    } else {
      engineRef.current?.undo();
    }
  }, [cancelPalmRefog, syncCombinedHistory]);

  const handleRedo = useCallback(() => {
    cancelPalmRefog('conflicting-action');
    const step = unifiedHistoryRef.current.popRedo(maskHistoryRef.current.canRedo);
    if (!step) return;
    if (step.kind === 'text') {
      setTextItems(step.restoreItems);
      setSelectedTextId(step.restoreSelectedId);
      syncCombinedHistory();
    } else {
      engineRef.current?.redo();
    }
  }, [cancelPalmRefog, syncCombinedHistory]);

  const handleToggleCompare = useCallback(() => {
    setIsCompareActive((prev) => !prev);
  }, []);

  const handleClearCanvas = useCallback(() => {
    cancelPalmRefog('conflicting-action');
    clearCanvas();
  }, [cancelPalmRefog, clearCanvas]);

  const handleResetCanvas = useCallback(() => {
    cancelPalmRefog('conflicting-action');
    resetCanvas();
  }, [cancelPalmRefog, resetCanvas]);

  const handleRefillFog = useCallback(() => {
    cancelPalmRefog('conflicting-action');
    refillFog();
  }, [cancelPalmRefog, refillFog]);

  const handleSelectMode = useCallback(
    (mode: Parameters<typeof selectMode>[0]) => {
      if (mode === 'clear') {
        cancelPalmRefog('conflicting-action');
      }
      selectMode(mode);
    },
    [cancelPalmRefog, selectMode],
  );

  const handleManualCanvasInteraction = useCallback(() => {
    cancelPalmRefog('conflicting-action');
  }, [cancelPalmRefog]);

  const {
    snapshot: breathTracking,
    settings: breathSettings,
    startMicrophone,
    stopMicrophone,
    toggleMicrophone,
    calibrateBaseline,
    updateBreathSetting,
  } = useBreathDetection(engineRef);

  const { mediaStatus: backgroundMediaStatus, retryCameraBackground } =
    useBackgroundMedia(background, engineRef, handTracking.status === 'active');

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        handleRedo();
        return;
      }

      if (event.altKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        setShowDiagnostics((prev) => !prev);
        return;
      }

      if (event.key === 'Escape') {
        if (isCompareActive) {
          setIsCompareActive(false);
        } else if (selectedTextIdRef.current) {
          setSelectedTextId(null);
        } else {
          setIsInspectorOpen(false);
        }
        return;
      }

      if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        selectedTextIdRef.current
      ) {
        event.preventDefault();
        handleDeleteText(selectedTextIdRef.current);
        return;
      }

      const matchedTool = STUDIO_TOOLS.find((tool) => tool.shortcut === event.key);
      if (matchedTool) {
        handleSelectTool(matchedTool.id);
        return;
      }

      if (event.key.toLowerCase() === 'b') {
        handleToggleCompare();
      } else if (event.key.toLowerCase() === 'c') {
        handleClearCanvas();
      } else if (event.key.toLowerCase() === 'r') {
        handleResetCanvas();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleClearCanvas,
    handleDeleteText,
    handleRedo,
    handleResetCanvas,
    handleSelectTool,
    handleToggleCompare,
    handleUndo,
    isCompareActive,
    setIsInspectorOpen,
  ]);

  const handleToggleCameraFromHeader = () => {
    toggleCamera();
  };

  const handleExportSnapshot = useCallback(() => {
    const result = engineRef.current?.exportCompositionPng();
    if (!result) {
      setExportStatus({ message: 'Studio canvas not initialized.', isError: true });
      return;
    }

    if (!result.ok) {
      setExportStatus({ message: result.error, isError: true });
      return;
    }

    const link = document.createElement('a');
    link.href = result.dataUrl;
    link.download = `fufu-glass-${activeMode}.png`;
    link.click();

    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
    }
    setExportStatus({
      message: `Saved PNG (${result.width} × ${result.height} px)`,
      isError: false,
    });
    exportTimerRef.current = window.setTimeout(() => {
      setExportStatus(null);
      exportTimerRef.current = null;
    }, 3200);
  }, [activeMode]);

  return (
    <div ref={studioRootRef} className={styles.studioShell}>
      <StudioTopBar
        activeMode={activeMode}
        isInspectorOpen={isInspectorOpen}
        isGuideOpen={isGuideOpen}
        isFullscreen={isFullscreen}
        isFullscreenSupported={isFullscreenSupported}
        handTracking={handTracking}
        breathTracking={breathTracking}
        onExitStudio={onExitStudio}
        onSelectMode={handleSelectMode}
        onOpenBackgrounds={() => setIsInspectorOpen(true)}
        onToggleCamera={handleToggleCameraFromHeader}
        onToggleMicrophone={toggleMicrophone}
        onToggleInspector={() => setIsInspectorOpen((prev) => !prev)}
        onToggleGuide={() => setIsGuideOpen((prev) => !prev)}
        onToggleFullscreen={toggleFullscreen}
      />

      <div className={styles.mobileModeRow}>
        <ModeSelector activeMode={activeMode} onSelectMode={handleSelectMode} />
      </div>

      <main className={styles.workspace}>
        <div className={styles.stageColumn}>
          <div className={styles.toolbarSlot}>
            <StudioToolbar
              activeTool={activeTool}
              isCleared={canvasStatus.isCleared}
              canUndo={historyState.canUndo}
              canRedo={historyState.canRedo}
              undoCount={historyState.undoCount}
              redoCount={historyState.redoCount}
              isCompareActive={isCompareActive}
              onSelectTool={handleSelectTool}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onToggleCompare={handleToggleCompare}
              onClearSurface={handleClearCanvas}
              onRefogSurface={handleRefillFog}
              onResetSurface={handleResetCanvas}
            />
          </div>

          <div className={styles.canvasSlot}>
            <StudioCanvasStage
              activeMode={activeMode}
              activeTool={activeTool}
              settings={settings}
              background={background}
              canvasStatus={canvasStatus}
              wipeRadiusScale={brushSizePx / 10.8}
              isCompareActive={isCompareActive}
              compareSplitPercent={compareSplitPercent}
              engineRef={engineRef}
              skeletonRef={skeletonRef}
              isCameraActive={handTracking.status === 'active'}
              textItems={textItems}
              selectedTextId={selectedTextId}
              dualHandSize={handTracking.dualHandSize}
              onSelectText={handleSelectText}
              onAddTextAt={handleAddTextAt}
              onPreviewTextMove={handlePreviewTextMove}
              onCommitTextMove={handleCommitTextMove}
              onUpdateTextContent={handleUpdateTextContent}
              onUpdateTextStyle={handleUpdateTextStyle}
              onDeleteText={handleDeleteText}
              onRevealPercentChange={setRevealPercent}
              onHistoryChange={handleEngineHistoryChange}
              onCompareSplitChange={setCompareSplitPercent}
              onManualInteractionStart={handleManualCanvasInteraction}
            />
          </div>

          {isGuideOpen ? (
            <div className={styles.onboardingSlot}>
              <Suspense fallback={null}>
                <StudioOnboardingCard
                  onDismiss={handleDismissGuide}
                  onOpenBackgrounds={() => {
                    handleDismissGuide();
                    setIsInspectorOpen(true);
                  }}
                  onStartCamera={() => {
                    handleDismissGuide();
                    void startCamera();
                  }}
                />
              </Suspense>
            </div>
          ) : null}

          <div className={styles.cameraPreviewSlot}>
            <CameraPreviewPanel
              ref={previewSkeletonRef}
              videoRef={videoRef}
              handTracking={handTracking}
              mirrorPreview={calibration.mirrorPreview}
              showSkeleton={calibration.showSkeleton}
              onStartCamera={() => {
                void startCamera();
              }}
              onStopCamera={stopCamera}
              onGrantPalmRefogPermission={grantPalmRefogPermission}
              onDeclinePalmRefogPermission={declinePalmRefogPermission}
              onRevokePalmRefogPermission={revokePalmRefogPermission}
            />
          </div>

          {settings.showGuidance ? (
            <div className={styles.guidanceSlot}>
              <StudioGuidanceBar
                activeTool={activeTool}
                revealPercent={canvasStatus.revealPercent}
                isCleared={canvasStatus.isCleared}
                isCompareActive={isCompareActive}
                brushSizePx={brushSizePx}
                isCameraActive={handTracking.status === 'active'}
                penState={handTracking.penState}
                isSingleHandPinchLift={
                  handTracking.detectedHandsCount === 1 &&
                  handTracking.pipelineState === 'pinch'
                }
                palmRefog={handTracking.palmRefog}
                dualHandSize={handTracking.dualHandSize}
                breathTracking={breathTracking}
                onClearSurface={handleClearCanvas}
                onResetSurface={handleResetCanvas}
                onRefillFog={handleRefillFog}
              />
            </div>
          ) : null}
        </div>

        <StudioInspector
          isOpen={isInspectorOpen}
          activeMode={activeMode}
          settings={settings}
          background={background}
          backgroundMediaStatus={backgroundMediaStatus}
          uploadError={uploadError}
          isUploadingPhoto={isUploadingPhoto}
          revealPercent={canvasStatus.revealPercent}
          canUndo={historyState.canUndo}
          canRedo={historyState.canRedo}
          undoCount={historyState.undoCount}
          redoCount={historyState.redoCount}
          brushSizePx={brushSizePx}
          textItems={textItems}
          selectedTextId={selectedTextId}
          isCompareActive={isCompareActive}
          exportStatus={exportStatus}
          customPresets={customPresets}
          activeCustomPresetId={activeCustomPresetId}
          handTracking={handTracking}
          calibration={calibration}
          calibrationNotice={calibrationNotice}
          breathTracking={breathTracking}
          breathSettings={breathSettings}
          onClose={() => setIsInspectorOpen(false)}
          onSelectMode={handleSelectMode}
          onUpdateSetting={updateSetting}
          onChangeBrushSizePx={handleChangeBrushSizePx}
          onAddTextNote={() => handleAddTextAt(0.5, 0.5)}
          onSelectText={handleSelectText}
          onUpdateTextStyle={handleUpdateTextStyle}
          onDeleteText={handleDeleteText}
          onSaveCustomPreset={saveCustomPreset}
          onApplyCustomPreset={applyCustomPreset}
          onRenameCustomPreset={renameCustomPreset}
          onDeleteCustomPreset={deleteCustomPreset}
          onImportCustomPresetJson={importCustomPresetJson}
          onResetSettings={resetSettings}
          onUploadPhoto={(file) => {
            void uploadPhoto(file);
          }}
          onUploadVideo={(file) => {
            void uploadVideo(file);
          }}
          onToggleVideoPlayback={toggleVideoPlayback}
          onSelectLiveCameraBackground={selectLiveCameraBackground}
          onRetryCameraBackground={retryCameraBackground}
          onSelectPresetBackground={selectPresetBackground}
          onRemoveBackground={removeBackground}
          onSetBackgroundFit={setBackgroundFit}
          onUpdateBackgroundLayout={updateBackgroundLayout}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onToggleCompare={handleToggleCompare}
          onClearGlass={handleClearCanvas}
          onResetGlass={handleResetCanvas}
          onRefillFog={handleRefillFog}
          onStartCamera={() => {
            void startCamera();
          }}
          onStopCamera={stopCamera}
          onRevokePalmRefogPermission={revokePalmRefogPermission}
          onUpdateCalibration={updateCalibration}
          onCalibrateCenter={calibrateCenter}
          onResetCalibration={resetCalibration}
          onStartMicrophone={() => {
            void startMicrophone();
          }}
          onStopMicrophone={stopMicrophone}
          onCalibrateBreath={calibrateBaseline}
          onUpdateBreathSetting={updateBreathSetting}
          onExportSnapshot={handleExportSnapshot}
        />
      </main>

      {showDiagnostics ? (
        <Suspense fallback={null}>
          <TrackingDiagnosticsOverlay
            visible={showDiagnostics}
            snapshot={handTracking}
            breathSnapshot={breathTracking}
            engineRef={engineRef}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
