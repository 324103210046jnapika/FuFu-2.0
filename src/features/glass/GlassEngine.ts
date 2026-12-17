import { loadImageElement } from '@/features/backgrounds/imageLoader';
import { DropletSystem } from './dropletRenderer';
import {
  buildFogTexture,
  buildMoistureGrainPattern,
  renderBackgroundSubstrate,
  renderGlassSpecularSheen,
} from './fogRenderer';
import { getGlassModeProfile } from './modeProfiles';
import type {
  GlassPointerSample,
  GlassSimulationEngine,
  GlassSurfaceConfig,
} from './types';
import { WipeMask } from './wipeMask';
import type { WipeMaskPoint } from './wipeMask';

import type { CreativeModeId } from '@/types/studio';
import type { GlassTextItem } from '@/features/studio/textTypes';
import { clampTextSizePx } from '@/features/studio/textTypes';

export interface GlassHistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
}

export interface GlassRuntimeDiagnostics {
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  avgRenderMs: number;
  p95RenderMs: number;
  width: number;
  height: number;
  dpr: number;
  mode: CreativeModeId;
  revealPercent: number;
  dropletsTotal: number;
  dropletMerges: number;
  undoDepth: number;
  redoDepth: number;
  historyMemoryKb: number;
  legacyHistoryMemoryKb: number;
  droppedFrames: number;
}

export type GlassExportResult =
  | { ok: true; dataUrl: string; width: number; height: number }
  | { ok: false; error: string };

interface SplineStrokeTracker {
  tool: GlassPointerSample['tool'];
  isCoarsePointer: boolean;
  prevRaw: WipeMaskPoint;
  prevDir: { x: number; y: number } | null;
  prevTimeMs: number;
}

export class GlassEngine implements GlassSimulationEngine {
  public readonly backend = 'canvas2d' as const;

  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;

  private substrateCanvas: HTMLCanvasElement | null = null;
  private fogTextureCanvas: HTMLCanvasElement | null = null;
  private grainTileCanvas: HTMLCanvasElement | null = null;
  private grainPattern: CanvasPattern | null = null;
  private compositeCanvas: HTMLCanvasElement | null = null;
  private compositeCtx: CanvasRenderingContext2D | null = null;

  private backgroundImage: HTMLImageElement | null = null;
  private loadedBackgroundUrl: string | null = null;
  private mediaVideo: HTMLVideoElement | null = null;

  private wipeMask: WipeMask | null = null;
  private droplets: DropletSystem | null = null;

  private config: GlassSurfaceConfig;
  private width = 1;
  private height = 1;
  private dpr = 1;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private resizeObserver: ResizeObserver | null = null;

  private activePointerId: number | null = null;
  private pointerSpline: SplineStrokeTracker | null = null;
  private gestureSpline: SplineStrokeTracker | null = null;
  private lastGestureRaw: WipeMaskPoint | null = null;

  private lightFocus = { x: 0.38, y: 0.32 };
  private targetLightFocus = { x: 0.38, y: 0.32 };
  private isSubstrateDirty = true;
  private isFogTextureDirty = true;

  private isClearedHold = false;
  private manualRefillTimer = 0;
  private readonly manualRefillDuration = 2.6;
  private manualRefillPhase = 0;
  private breathIntensity = 0;
  private breathPlumeRadius = 0;
  private breathPhase = 0;
  private wasBreathing = false;
  private palmRefogActive = false;
  private palmRefogElapsed = 0;
  private palmOriginNorm = { x: 0.5, y: 0.5 };
  private palmSpreadRadius = 0;
  private palmSpreadPhase = 0;
  private textItems: GlassTextItem[] = [];
  private selectedTextId: string | null = null;

  private renderMsSamples: number[] = [];
  private frameDtSamples: number[] = [];
  private fpsSamples: number[] = [];
  private droppedFramesCount = 0;

  private onRevealPercentChange?: (percent: number) => void;
  private onHistoryChange?: (state: GlassHistoryState) => void;
  private lastRevealReportAt = 0;
  private lastReportedReveal = -1;
  private lastReportedCanUndo = false;
  private lastReportedCanRedo = false;
  private lastReportedUndoCount = 0;
  private lastReportedRedoCount = 0;

  constructor(
    initialConfig: GlassSurfaceConfig,
    onRevealPercentChange?: (percent: number) => void,
    onHistoryChange?: (state: GlassHistoryState) => void,
  ) {
    this.config = { ...initialConfig };
    this.onRevealPercentChange = onRevealPercentChange;
    this.onHistoryChange = onHistoryChange;
  }

  public setHistoryListener(onHistoryChange?: (state: GlassHistoryState) => void): void {
    this.onHistoryChange = onHistoryChange;
    this.notifyHistory(true);
  }

  public mount(container: HTMLElement, config: GlassSurfaceConfig): void {
    this.unmount();

    this.container = container;
    this.config = { ...config };

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-label', 'Interactive condensed glass surface');

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }

    this.canvas = canvas;
    this.ctx = ctx;

    this.compositeCanvas = document.createElement('canvas');
    this.compositeCtx = this.compositeCanvas.getContext('2d');

    container.appendChild(canvas);

    this.measureAndResize(false);
    void this.syncBackgroundImage(this.config.background.imageUrl);

    this.resizeObserver = new ResizeObserver(() => {
      this.measureAndResize(true);
    });
    this.resizeObserver.observe(container);

    this.bindPointerEvents(canvas);
    this.notifyHistory(true);
    this.startLoop();
  }

  public updateConfig(nextConfig: Partial<GlassSurfaceConfig>): void {
    const modeChanged =
      nextConfig.mode !== undefined && nextConfig.mode !== this.config.mode;
    const grainChanged =
      nextConfig.surfaceGrain !== undefined &&
      Math.abs(nextConfig.surfaceGrain - this.config.surfaceGrain) > 0.01;
    const fogChanged =
      nextConfig.fogOpacity !== undefined &&
      Math.abs(nextConfig.fogOpacity - this.config.fogOpacity) > 0.02;
    const intensityChanged =
      nextConfig.condensationIntensity !== undefined &&
      Math.abs(nextConfig.condensationIntensity - this.config.condensationIntensity) > 0.02;
    const specularChanged =
      nextConfig.specularIntensity !== undefined &&
      Math.abs(nextConfig.specularIntensity - this.config.specularIntensity) > 0.01;
    const dropletLabChanged =
      (nextConfig.dropletAmountScale !== undefined &&
        Math.abs(nextConfig.dropletAmountScale - this.config.dropletAmountScale) > 0.02) ||
      (nextConfig.dropletMotionScale !== undefined &&
        Math.abs(nextConfig.dropletMotionScale - this.config.dropletMotionScale) > 0.02);

    const prevBg = this.config.background;
    const nextBg = nextConfig.background;
    const backgroundChanged =
      nextBg !== undefined &&
      (nextBg.source !== prevBg.source ||
        nextBg.imageUrl !== prevBg.imageUrl ||
        nextBg.videoUrl !== prevBg.videoUrl ||
        nextBg.mirrorCamera !== prevBg.mirrorCamera ||
        nextBg.fit !== prevBg.fit ||
        nextBg.offsetX !== prevBg.offsetX ||
        nextBg.offsetY !== prevBg.offsetY ||
        nextBg.scale !== prevBg.scale);

    this.config = { ...this.config, ...nextConfig };

    if (modeChanged || specularChanged || backgroundChanged) {
      this.isSubstrateDirty = true;
    }

    if (backgroundChanged && this.config.background.imageUrl !== this.loadedBackgroundUrl) {
      void this.syncBackgroundImage(this.config.background.imageUrl);
    }

    if (modeChanged || grainChanged || fogChanged || intensityChanged) {
      this.isFogTextureDirty = true;
    }

    if (this.droplets) {
      if (modeChanged) {
        this.droplets.setProfile(getGlassModeProfile(this.config.mode));
      }
      if (dropletLabChanged || modeChanged) {
        this.droplets.setLabScales(
          this.config.dropletAmountScale,
          this.config.dropletMotionScale,
        );
      }
    }

    if (modeChanged && this.config.mode === 'clear') {
      this.clearSurface();
    } else if (modeChanged && nextConfig.mode !== 'clear' && this.isClearedHold) {
      this.resetCondensation();
    }
  }

  public setWipeRadiusScale(scale: number): void {
    this.config.wipeRadiusScale = Math.min(3.4, Math.max(0.25, scale));
  }

  public setTextItems(items: GlassTextItem[], selectedTextId: string | null = null): void {
    this.textItems = items.map((item) => ({ ...item }));
    this.selectedTextId = selectedTextId;
  }

  public getTextItemsSnapshot(): GlassTextItem[] {
    return this.textItems.map((item) => ({ ...item }));
  }

  public getSelectedTextId(): string | null {
    return this.selectedTextId;
  }

  public pushSample(sample: GlassPointerSample): void {
    if (!this.wipeMask) return;
    if (sample.tool === 'breathe') {
      this.isClearedHold = false;
    }
    const current: WipeMaskPoint = {
      x: sample.x,
      y: sample.y,
      pressure: sample.pressure,
    };
    const now = performance.now();
    this.gestureSpline = this.advanceSplineStroke(
      this.gestureSpline,
      current,
      sample.tool,
      false,
      now,
    );
    this.lastGestureRaw = current;
  }

  public pushGestureSample(
    normalizedX: number,
    normalizedY: number,
    tool: GlassPointerSample['tool'],
    pressure = 1,
    sampleTimestampMs = performance.now(),
  ): { x: number; y: number; applied: boolean } {
    const x = Math.min(this.width, Math.max(0, normalizedX * this.width));
    const y = Math.min(this.height, Math.max(0, normalizedY * this.height));

    if (!this.wipeMask) {
      return { x, y, applied: false };
    }

    if (tool === 'breathe') {
      this.isClearedHold = false;
    }

    const current: WipeMaskPoint = { x, y, pressure };
    const now = sampleTimestampMs;

    if (this.lastGestureRaw) {
      const dist = Math.hypot(
        current.x - this.lastGestureRaw.x,
        current.y - this.lastGestureRaw.y,
      );
      if (dist < 0.75) {
        return { x, y, applied: false };
      }

      // Guard against accidental across-canvas jumps if a stroke break was missed
      const maxContinuousStep = Math.max(this.width, this.height) * 0.48;
      if (dist > maxContinuousStep) {
        this.gestureSpline = this.finishSplineStroke(this.gestureSpline);
        this.gestureSpline = this.advanceSplineStroke(null, current, tool, false, now);
      } else {
        this.gestureSpline = this.advanceSplineStroke(
          this.gestureSpline,
          current,
          tool,
          false,
          now,
        );
      }
    } else {
      this.gestureSpline = this.advanceSplineStroke(null, current, tool, false, now);
    }

    this.lastGestureRaw = current;
    return { x, y, applied: true };
  }

  public endGestureStroke(): void {
    this.gestureSpline = this.finishSplineStroke(this.gestureSpline);
    this.lastGestureRaw = null;
    if (this.wipeMask?.commitHistoryIfDirty()) {
      this.notifyHistory();
    }
  }

  public undo(): boolean {
    if (!this.wipeMask) return false;
    this.pointerSpline = null;
    this.gestureSpline = null;
    this.lastGestureRaw = null;
    this.palmRefogActive = false;
    this.manualRefillTimer = 0;

    const changed = this.wipeMask.undo();
    if (changed) {
      const reveal =
        this.config.mode === 'clear' ? 100 : this.wipeMask.computeRevealPercent();
      this.isClearedHold = reveal >= 99;
      this.reportRevealNow(reveal);
      this.notifyHistory();
    }
    return changed;
  }

  public redo(): boolean {
    if (!this.wipeMask) return false;
    this.pointerSpline = null;
    this.gestureSpline = null;
    this.lastGestureRaw = null;
    this.palmRefogActive = false;
    this.manualRefillTimer = 0;

    const changed = this.wipeMask.redo();
    if (changed) {
      const reveal =
        this.config.mode === 'clear' ? 100 : this.wipeMask.computeRevealPercent();
      this.isClearedHold = reveal >= 99;
      this.reportRevealNow(reveal);
      this.notifyHistory();
    }
    return changed;
  }

  public getHistoryState(): GlassHistoryState {
    const meta = this.wipeMask?.getHistoryMeta();
    return {
      canUndo: meta?.canUndo ?? false,
      canRedo: meta?.canRedo ?? false,
      undoCount: meta?.undoCount ?? 0,
      redoCount: meta?.redoCount ?? 0,
    };
  }

  public clearSurface(): void {
    this.isClearedHold = true;
    this.manualRefillTimer = 0;
    this.palmRefogActive = false;
    this.pointerSpline = null;
    this.gestureSpline = null;
    this.lastGestureRaw = null;
    this.wipeMask?.clear(true);
    this.reportRevealNow(100);
    this.notifyHistory();
  }

  public resetCondensation(): void {
    this.isClearedHold = false;
    this.manualRefillTimer = 0;
    this.palmRefogActive = false;
    this.pointerSpline = null;
    this.gestureSpline = null;
    this.lastGestureRaw = null;
    this.wipeMask?.reset(true);
    this.droplets?.reset();
    this.reportRevealNow(0);
    this.notifyHistory();
  }

  public triggerManualRefill(): void {
    this.isClearedHold = false;
    this.manualRefillTimer = this.manualRefillDuration;
    this.manualRefillPhase = Math.random() * Math.PI * 2;
  }

  public setMediaVideoElement(video: HTMLVideoElement | null): void {
    this.mediaVideo = video;
    this.isSubstrateDirty = true;
  }

  public setBreathRefogIntensity(intensity: number): void {
    const clamped = Math.min(1, Math.max(0, intensity));
    if (clamped > 0.05) {
      this.isClearedHold = false;
    }
    this.breathIntensity = clamped;
  }

  public setPalmRefogState(active: boolean, normX = 0.5, normY = 0.5): void {
    if (!active) {
      const wasActive = this.palmRefogActive;
      this.palmRefogActive = false;
      this.palmRefogElapsed = 0;
      if (wasActive && this.wipeMask?.commitHistoryIfDirty()) {
        this.notifyHistory();
      }
      return;
    }

    const clampedX = Math.min(1, Math.max(0, normX));
    const clampedY = Math.min(1, Math.max(0, normY));

    if (!this.palmRefogActive) {
      this.gestureSpline = null;
      this.lastGestureRaw = null;
      this.palmRefogActive = true;
      this.palmRefogElapsed = 0;
      this.palmOriginNorm = { x: clampedX, y: clampedY };
      this.palmSpreadRadius = Math.max(
        95,
        Math.min(this.width, this.height) * 0.18,
      );
    } else {
      this.palmOriginNorm.x += (clampedX - this.palmOriginNorm.x) * 0.35;
      this.palmOriginNorm.y += (clampedY - this.palmOriginNorm.y) * 0.35;
    }

    this.isClearedHold = false;
  }

  public getRuntimeDiagnostics(): GlassRuntimeDiagnostics {
    const avgRenderMs =
      this.renderMsSamples.length > 0
        ? Math.round(
            (this.renderMsSamples.reduce((a, b) => a + b, 0) /
              this.renderMsSamples.length) *
              100,
          ) / 100
        : 0;
    const sortedRender = [...this.renderMsSamples].sort((a, b) => a - b);
    const p95Idx = Math.min(
      sortedRender.length - 1,
      Math.max(0, Math.ceil(sortedRender.length * 0.95) - 1),
    );
    const p95RenderMs =
      sortedRender.length > 0 ? Math.round(sortedRender[p95Idx] * 100) / 100 : 0;
    const avgFrameMs =
      this.frameDtSamples.length > 0
        ? Math.round(
            (this.frameDtSamples.reduce((a, b) => a + b, 0) /
              this.frameDtSamples.length) *
              100,
          ) / 100
        : 0;
    const sortedFrame = [...this.frameDtSamples].sort((a, b) => a - b);
    const p95FrameIdx = Math.min(
      sortedFrame.length - 1,
      Math.max(0, Math.ceil(sortedFrame.length * 0.95) - 1),
    );
    const p95FrameMs =
      sortedFrame.length > 0 ? Math.round(sortedFrame[p95FrameIdx] * 100) / 100 : 0;
    const fps =
      this.fpsSamples.length > 0
        ? Math.round(
            this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length,
          )
        : 0;
    const drops = this.droplets?.getStats() ?? {
      total: 0,
      mergesExecuted: 0,
    };
    const hist = this.wipeMask?.getHistoryMeta() ?? {
      undoCount: 0,
      redoCount: 0,
    };
    const mem = this.wipeMask?.getMemoryStats();

    return {
      fps,
      avgFrameMs,
      p95FrameMs,
      avgRenderMs,
      p95RenderMs,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
      mode: this.config.mode,
      revealPercent:
        this.config.mode === 'clear'
          ? 100
          : (this.wipeMask?.computeRevealPercent() ?? 0),
      dropletsTotal: drops.total,
      dropletMerges: drops.mergesExecuted,
      undoDepth: hist.undoCount,
      redoDepth: hist.redoCount,
      historyMemoryKb: mem ? Math.round(mem.estimatedTotalBytes / 102.4) / 10 : 0,
      legacyHistoryMemoryKb: mem ? Math.round(mem.legacyRgbaBytes / 102.4) / 10 : 0,
      droppedFrames: this.droppedFramesCount,
    };
  }

  public renderOriginalToCanvas(targetCanvas: HTMLCanvasElement): boolean {
    if (!this.substrateCanvas || !this.width || !this.height) return false;
    const tW = Math.max(1, Math.round(this.width * this.dpr));
    const tH = Math.max(1, Math.round(this.height * this.dpr));
    if (targetCanvas.width !== tW || targetCanvas.height !== tH) {
      targetCanvas.width = tW;
      targetCanvas.height = tH;
    }
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return false;

    const hasDynamicMedia =
      (this.config.background.source === 'video' ||
        this.config.background.source === 'camera') &&
      this.mediaVideo !== null &&
      this.mediaVideo.readyState >= 2;

    if (this.isSubstrateDirty || hasDynamicMedia) {
      const subCtx = this.substrateCanvas.getContext('2d');
      if (subCtx) {
        subCtx.save();
        subCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        renderBackgroundSubstrate(
          subCtx,
          this.width,
          this.height,
          getGlassModeProfile(this.config.mode),
          this.config.specularIntensity,
          this.lightFocus.x,
          this.lightFocus.y,
          this.config.background,
          this.backgroundImage,
          this.mediaVideo,
        );
        subCtx.restore();
      }
      this.isSubstrateDirty = false;
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, tW, tH);
    ctx.drawImage(this.substrateCanvas, 0, 0, tW, tH);
    ctx.restore();
    return true;
  }

  public exportCompositionPng(): GlassExportResult {
    if (!this.canvas || this.width < 2 || this.height < 2) {
      return { ok: false, error: 'Canvas is not ready for export.' };
    }
    try {
      // Flush any pending substrate/fog texture updates synchronously before capture
      this.renderFrame(performance.now(), 0);
      const dataUrl = this.canvas.toDataURL('image/png');
      if (!dataUrl || !dataUrl.startsWith('data:image/png')) {
        return { ok: false, error: 'Failed to generate PNG output.' };
      }
      return {
        ok: true,
        dataUrl,
        width: this.canvas.width,
        height: this.canvas.height,
      };
    } catch {
      return {
        ok: false,
        error: 'Export blocked or image source prevented PNG capture.',
      };
    }
  }

  public exportPngDataUrl(): string | null {
    const res = this.exportCompositionPng();
    return res.ok ? res.dataUrl : null;
  }

  public unmount(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.canvas) {
      this.unbindPointerEvents(this.canvas);
      this.canvas.remove();
      this.canvas = null;
    }

    this.ctx = null;
    this.container = null;
    this.substrateCanvas = null;
    this.fogTextureCanvas = null;
    this.grainTileCanvas = null;
    this.grainPattern = null;
    this.compositeCanvas = null;
    this.compositeCtx = null;
    this.backgroundImage = null;
    this.loadedBackgroundUrl = null;
    this.mediaVideo = null;
    this.wipeMask = null;
    this.droplets = null;
    this.activePointerId = null;
    this.pointerSpline = null;
    this.gestureSpline = null;
    this.lastGestureRaw = null;
  }

  private advanceSplineStroke(
    spline: SplineStrokeTracker | null,
    current: WipeMaskPoint,
    tool: GlassPointerSample['tool'],
    isCoarsePointer: boolean,
    nowMs: number,
  ): SplineStrokeTracker | null {
    if (!this.wipeMask) return null;

    if (tool === 'inspect' || tool === 'text') {
      return spline;
    }

    if (tool === 'wipe' || tool === 'draw') {
      this.palmRefogActive = false;
    }

    const scale = this.config.wipeRadiusScale || 1;

    if (!spline || spline.tool !== tool) {
      this.wipeMask.applyStroke(current, current, tool, isCoarsePointer, scale, 0);
      if (tool === 'wipe' || tool === 'draw') {
        const radius = this.wipeMask.getStrokeRadius(
          tool,
          current.pressure,
          isCoarsePointer,
          scale,
          0,
        );
        this.droplets?.displaceAlongStroke(
          current.x,
          current.y,
          current.x,
          current.y,
          radius,
        );
      }
      return {
        tool,
        isCoarsePointer,
        prevRaw: current,
        prevDir: null,
        prevTimeMs: nowMs,
      };
    }

    if (!Number.isFinite(current.x) || !Number.isFinite(current.y)) {
      return spline;
    }

    const dx = current.x - spline.prevRaw.x;
    const dy = current.y - spline.prevRaw.y;
    const segDist = Math.hypot(dx, dy);
    if (segDist < 0.35) {
      return spline;
    }

    const dtSec = Math.max(0.004, (nowMs - spline.prevTimeMs) / 1000);
    const speedPxPerSec = segDist / dtSec;
    const ux = dx / segDist;
    const uy = dy / segDist;
    const dot = spline.prevDir
      ? spline.prevDir.x * ux + spline.prevDir.y * uy
      : -1;

    // Sharp corner / zigzag reversal (dot < 0.45) or tiny span: stroke directly to vertex
    // with 0 px corner blunting. Smooth curves: C1 cubic Hermite with bounded handle length
    // so letters & rapid reversals never bulge or lag behind the fingertip.
    if (!spline.prevDir || dot < 0.45 || segDist < 3) {
      this.wipeMask.applyStroke(
        spline.prevRaw,
        current,
        tool,
        isCoarsePointer,
        scale,
        speedPxPerSec,
      );
    } else {
      const tx = spline.prevDir.x * 0.42 + ux * 0.58;
      const ty = spline.prevDir.y * 0.42 + uy * 0.58;
      const tMag = Math.hypot(tx, ty) || 1;
      const h = Math.min(segDist * 0.24, 24);
      const cp1 = {
        x: spline.prevRaw.x + (tx / tMag) * h,
        y: spline.prevRaw.y + (ty / tMag) * h,
      };
      const cp2 = {
        x: current.x - ux * h,
        y: current.y - uy * h,
      };
      this.wipeMask.applyCubicStroke(
        spline.prevRaw,
        cp1,
        cp2,
        current,
        tool,
        isCoarsePointer,
        scale,
        speedPxPerSec,
      );
    }

    if (tool === 'wipe' || tool === 'draw') {
      const radius = this.wipeMask.getStrokeRadius(
        tool,
        current.pressure,
        isCoarsePointer,
        scale,
        speedPxPerSec,
      );
      this.droplets?.displaceAlongStroke(
        spline.prevRaw.x,
        spline.prevRaw.y,
        current.x,
        current.y,
        radius,
      );
    }

    return {
      tool,
      isCoarsePointer,
      prevRaw: current,
      prevDir: { x: ux, y: uy },
      prevTimeMs: nowMs,
    };
  }

  private finishSplineStroke(_spline: SplineStrokeTracker | null): null {
    // Every segment draws strictly to the latest sample with zero trailing backlog
    return null;
  }

  private async syncBackgroundImage(url: string | null): Promise<void> {
    this.loadedBackgroundUrl = url;
    if (!url || this.config.background.source === 'none') {
      this.backgroundImage = null;
      this.isSubstrateDirty = true;
      return;
    }

    try {
      const img = await loadImageElement(url);
      if (this.loadedBackgroundUrl !== url) return;
      this.backgroundImage = img;
      this.isSubstrateDirty = true;
    } catch {
      if (this.loadedBackgroundUrl !== url) return;
      this.backgroundImage = null;
      this.isSubstrateDirty = true;
    }
  }

  private measureAndResize(preserveMask: boolean): void {
    if (!this.container || !this.canvas || !this.ctx || !this.compositeCanvas) return;

    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (
      width === this.width &&
      height === this.height &&
      dpr === this.dpr &&
      this.wipeMask
    ) {
      return;
    }

    this.width = width;
    this.height = height;
    this.dpr = dpr;

    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);

    this.compositeCanvas.width = Math.round(width * dpr);
    this.compositeCanvas.height = Math.round(height * dpr);

    if (!this.substrateCanvas) {
      this.substrateCanvas = document.createElement('canvas');
    }
    this.substrateCanvas.width = Math.round(width * dpr);
    this.substrateCanvas.height = Math.round(height * dpr);

    if (!this.wipeMask) {
      this.wipeMask = new WipeMask(width, height);
    } else {
      this.wipeMask.resize(width, height, preserveMask);
    }

    const profile = getGlassModeProfile(this.config.mode);
    if (!this.droplets) {
      this.droplets = new DropletSystem(width, height, profile);
      this.droplets.setLabScales(
        this.config.dropletAmountScale,
        this.config.dropletMotionScale,
      );
    } else {
      this.droplets.resize(width, height, false);
    }

    this.isSubstrateDirty = true;
    this.isFogTextureDirty = true;
  }

  private bindPointerEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointercancel', this.handlePointerUp);
  }

  private unbindPointerEvents(canvas: HTMLCanvasElement): void {
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('pointercancel', this.handlePointerUp);
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (!this.canvas || !this.wipeMask) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    this.activePointerId = event.pointerId;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events where pointerId cannot be captured
    }

    const point = this.toLocalPoint(event);

    if (this.config.activeTool === 'inspect') {
      this.updateInspectLight(point.x, point.y);
      return;
    }

    if (this.config.activeTool === 'text') {
      return;
    }

    if (this.config.activeTool === 'breathe') {
      this.isClearedHold = false;
    }

    this.pointerSpline = this.advanceSplineStroke(
      null,
      point,
      this.config.activeTool,
      event.pointerType !== 'mouse',
      performance.now(),
    );
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (!this.canvas || !this.wipeMask) return;

    const point = this.toLocalPoint(event);

    if (this.config.activeTool === 'inspect') {
      this.updateInspectLight(point.x, point.y);
      return;
    }

    if (this.config.activeTool === 'text') {
      return;
    }

    if (this.activePointerId !== event.pointerId) return;

    const coalesced = event.getCoalescedEvents?.() ?? [event];
    const now = performance.now();
    const isCoarse = event.pointerType !== 'mouse';

    for (let i = 0; i < coalesced.length; i += 1) {
      const next = this.toLocalPoint(coalesced[i]);
      this.pointerSpline = this.advanceSplineStroke(
        this.pointerSpline,
        next,
        this.config.activeTool,
        isCoarse,
        now + i * 0.5,
      );
    }
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (this.activePointerId !== event.pointerId) return;
    this.activePointerId = null;
    this.pointerSpline = this.finishSplineStroke(this.pointerSpline);

    if (this.wipeMask?.commitHistoryIfDirty()) {
      this.notifyHistory();
    }

    if (this.canvas) {
      try {
        if (this.canvas.hasPointerCapture(event.pointerId)) {
          this.canvas.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore if pointer capture already released
      }
    }
  };

  private toLocalPoint(event: PointerEvent): WipeMaskPoint {
    const rect = this.canvas?.getBoundingClientRect();
    if (!rect) {
      return { x: event.clientX, y: event.clientY, pressure: event.pressure || 1 };
    }
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      pressure: event.pressure > 0 ? event.pressure : 1,
    };
  }

  private updateInspectLight(x: number, y: number): void {
    this.targetLightFocus = {
      x: Math.min(0.85, Math.max(0.15, x / this.width)),
      y: Math.min(0.85, Math.max(0.15, y / this.height)),
    };
    this.isSubstrateDirty = true;
  }

  private startLoop(): void {
    this.lastFrameTime = performance.now();
    const tick = (now: number) => {
      const rawDtMs = now - this.lastFrameTime;
      const dt = Math.min(0.05, Math.max(0, rawDtMs / 1000));
      this.lastFrameTime = now;
      if (rawDtMs > 4 && rawDtMs < 250) {
        this.fpsSamples.push(1000 / rawDtMs);
        if (this.fpsSamples.length > 24) this.fpsSamples.shift();
        this.frameDtSamples.push(rawDtMs);
        if (this.frameDtSamples.length > 24) this.frameDtSamples.shift();
        if (rawDtMs > 34) {
          this.droppedFramesCount += 1;
        }
      }
      const rStart = performance.now();
      this.renderFrame(now, dt);
      const rMs = performance.now() - rStart;
      this.renderMsSamples.push(rMs);
      if (this.renderMsSamples.length > 24) this.renderMsSamples.shift();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private reportRevealNow(percent: number): void {
    if (!this.onRevealPercentChange) return;
    if (percent !== this.lastReportedReveal) {
      this.lastReportedReveal = percent;
      this.onRevealPercentChange(percent);
    }
  }

  private notifyHistory(force = false): void {
    if (!this.onHistoryChange) return;
    const state = this.getHistoryState();
    if (
      force ||
      state.canUndo !== this.lastReportedCanUndo ||
      state.canRedo !== this.lastReportedCanRedo ||
      state.undoCount !== this.lastReportedUndoCount ||
      state.redoCount !== this.lastReportedRedoCount
    ) {
      this.lastReportedCanUndo = state.canUndo;
      this.lastReportedCanRedo = state.canRedo;
      this.lastReportedUndoCount = state.undoCount;
      this.lastReportedRedoCount = state.redoCount;
      this.onHistoryChange(state);
    }
  }

  private renderFrame(nowMs: number, dtSeconds: number): void {
    if (
      !this.ctx ||
      !this.wipeMask ||
      !this.droplets ||
      !this.compositeCtx ||
      !this.compositeCanvas
    ) {
      return;
    }

    const profile = getGlassModeProfile(this.config.mode);

    if (
      Math.abs(this.lightFocus.x - this.targetLightFocus.x) > 0.001 ||
      Math.abs(this.lightFocus.y - this.targetLightFocus.y) > 0.001
    ) {
      const lerp = this.config.reducedMotion ? 1 : Math.min(1, dtSeconds * 8);
      this.lightFocus.x += (this.targetLightFocus.x - this.lightFocus.x) * lerp;
      this.lightFocus.y += (this.targetLightFocus.y - this.lightFocus.y) * lerp;
      this.isSubstrateDirty = true;
    }

    // 1. Combined condensation recovery (additive 'lighter' steps guarantee 255/255 zero-ghost convergence)
    let totalRegenRate = 0;
    if (!this.isClearedHold && this.config.mode !== 'clear') {
      totalRegenRate +=
        this.config.condensationRecoveryRate * 0.045 * profile.regenMultiplier;
    }

    if (totalRegenRate > 0) {
      this.wipeMask.regenerate(dtSeconds, totalRegenRate);
    }

    if (this.breathIntensity > 0.04 && this.config.mode !== 'clear') {
      const minDim = Math.max(120, Math.min(this.width, this.height));
      const maxBreathReach = Math.hypot(this.width, this.height) * 0.62;
      if (!this.wasBreathing) {
        this.breathPlumeRadius = Math.max(minDim * 0.24, this.breathPlumeRadius * 0.82);
        this.wasBreathing = true;
      }
      this.breathPlumeRadius = Math.min(
        maxBreathReach,
        this.breathPlumeRadius + dtSeconds * (95 + this.breathIntensity * 165),
      );
      this.breathPhase += dtSeconds * (0.75 + this.breathIntensity * 0.65);

      const bx = this.width * 0.5;
      const by = this.height * 0.52;
      this.wipeMask.applyBreathCondensation(
        bx,
        by,
        this.breathPlumeRadius,
        this.breathIntensity,
        dtSeconds,
        this.breathPhase,
      );
      this.droplets.boostFromBreath(this.breathIntensity, dtSeconds);
      this.droplets.nucleateInWave(
        bx,
        by,
        this.breathPlumeRadius,
        dtSeconds * (0.4 + this.breathIntensity * 0.75),
      );
    } else {
      if (this.wasBreathing) {
        this.wasBreathing = false;
        if (this.wipeMask.commitHistoryIfDirty()) {
          this.notifyHistory();
        }
      }
      this.breathPlumeRadius = Math.max(0, this.breathPlumeRadius - dtSeconds * 36);
    }

    if (this.manualRefillTimer > 0 && this.config.mode !== 'clear') {
      this.manualRefillTimer = Math.max(0, this.manualRefillTimer - dtSeconds);
      this.manualRefillPhase += dtSeconds * 0.85;
      const progress01 = Math.min(
        1,
        1 - this.manualRefillTimer / this.manualRefillDuration,
      );
      this.wipeMask.applyOrganicRefill(
        dtSeconds,
        progress01,
        this.manualRefillPhase,
      );
      this.droplets.relaxRimAccumulation(dtSeconds);
      if (this.manualRefillTimer === 0 && this.wipeMask.commitHistoryIfDirty()) {
        this.notifyHistory();
      }
    }

    if (this.palmRefogActive && this.config.mode !== 'clear') {
      this.palmRefogElapsed += dtSeconds;
      const progress01 = Math.min(1, this.palmRefogElapsed / 2.0);
      const maxSpread = Math.hypot(this.width, this.height) * 1.1;
      this.palmSpreadRadius = Math.min(
        maxSpread,
        this.palmSpreadRadius + dtSeconds * Math.max(240, maxSpread * 0.72),
      );
      this.palmSpreadPhase += dtSeconds * 0.95;

      const ox = this.palmOriginNorm.x * this.width;
      const oy = this.palmOriginNorm.y * this.height;
      this.wipeMask.applySpreadingFog(
        ox,
        oy,
        this.palmSpreadRadius,
        dtSeconds,
        1.85,
        this.palmSpreadPhase,
        progress01,
      );
      this.droplets.nucleateInWave(ox, oy, this.palmSpreadRadius, dtSeconds);
      this.droplets.relaxRimAccumulation(dtSeconds * 0.75);
    }

    this.droplets.update(dtSeconds, this.config.reducedMotion);

    // 2. Layer 1: Background substrate (static photo cached; live video/camera updated per frame)
    const hasDynamicMedia =
      (this.config.background.source === 'video' ||
        this.config.background.source === 'camera') &&
      this.mediaVideo !== null &&
      this.mediaVideo.readyState >= 2;

    if ((this.isSubstrateDirty || hasDynamicMedia) && this.substrateCanvas) {
      const subCtx = this.substrateCanvas.getContext('2d');
      if (subCtx) {
        subCtx.save();
        subCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        renderBackgroundSubstrate(
          subCtx,
          this.width,
          this.height,
          profile,
          this.config.specularIntensity,
          this.lightFocus.x,
          this.lightFocus.y,
          this.config.background,
          this.backgroundImage,
          this.mediaVideo,
        );
        subCtx.restore();
      }
      this.isSubstrateDirty = false;
    }

    if (this.isFogTextureDirty) {
      this.fogTextureCanvas = buildFogTexture(
        this.width,
        this.height,
        profile,
        this.config.surfaceGrain,
        this.config.fogOpacity,
        this.config.condensationIntensity,
      );
      this.grainTileCanvas = buildMoistureGrainPattern(this.config.surfaceGrain);
      this.grainPattern = this.compositeCtx.createPattern(
        this.grainTileCanvas,
        'repeat',
      );
      this.isFogTextureDirty = false;
    }

    // 3. Layer 2-4: 100% Opaque condensation layer + grain masked cleanly by WipeMask
    const compCtx = this.compositeCtx;
    const isClearMode = this.config.mode === 'clear' || this.config.fogOpacity <= 0.01;
    const physW = this.compositeCanvas.width;
    const physH = this.compositeCanvas.height;

    if (!isClearMode) {
      compCtx.save();
      compCtx.setTransform(1, 0, 0, 1, 0, 0);
      compCtx.globalCompositeOperation = 'copy';
      if (this.fogTextureCanvas) {
        compCtx.drawImage(this.fogTextureCanvas, 0, 0, physW, physH);
      } else {
        compCtx.fillStyle = '#ece6dc';
        compCtx.fillRect(0, 0, physW, physH);
      }

      if (this.grainPattern && this.config.surfaceGrain > 0.02) {
        compCtx.globalCompositeOperation = 'source-atop';
        compCtx.globalAlpha = 0.25 + this.config.surfaceGrain * 0.45;
        compCtx.fillStyle = this.grainPattern;
        compCtx.fillRect(0, 0, physW, physH);
        compCtx.globalAlpha = 1;
      }

      compCtx.globalCompositeOperation = 'destination-in';
      compCtx.drawImage(this.wipeMask.canvas, 0, 0, physW, physH);
      compCtx.restore();
    }

    // 4. Composite final frame onto main display canvas
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    if (this.substrateCanvas) {
      ctx.drawImage(this.substrateCanvas, 0, 0);
    }

    if (!isClearMode) {
      ctx.drawImage(this.compositeCanvas, 0, 0);
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Layer 5: Live surface-tension droplets, glass text layer & architectural specular sheen
    this.droplets.render(ctx, this.config.fogOpacity, this.config.specularIntensity);
    renderGlassTextLayer(
      ctx,
      this.width,
      this.height,
      this.textItems,
      this.selectedTextId,
    );
    renderGlassSpecularSheen(
      ctx,
      this.width,
      this.height,
      profile,
      this.config.specularIntensity,
    );

    ctx.restore();

    if (this.onRevealPercentChange && nowMs - this.lastRevealReportAt >= 240) {
      this.lastRevealReportAt = nowMs;
      const reveal = isClearMode ? 100 : this.wipeMask.computeRevealPercent();
      this.reportRevealNow(reveal);
    }
  }
}

export function renderGlassTextLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  items: GlassTextItem[],
  _selectedTextId: string | null = null,
): void {
  if (items.length === 0 || width < 2 || height < 2) return;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const trimmed = item.content.replace(/\s+$/g, '');
    if (!trimmed) continue;

    const fontSize = clampTextSizePx(item.fontSizePx);
    const x = Math.min(0.96, Math.max(0.04, item.xNorm)) * width;
    const y = Math.min(0.96, Math.max(0.04, item.yNorm)) * height;
    const lines = trimmed.split('\n');
    const lineHeight = fontSize * 1.24;
    const totalHeight = lines.length * lineHeight;

    ctx.save();
    ctx.font =
      item.fontFamily === 'display'
        ? `500 ${fontSize}px "Playfair Display", Georgia, serif`
        : `500 ${fontSize}px "DM Sans", system-ui, -apple-system, sans-serif`;
    ctx.textAlign = item.align;
    ctx.textBaseline = 'middle';

    if (item.tone === 'charcoal') {
      ctx.fillStyle = 'rgba(28, 25, 22, 0.9)';
      ctx.shadowColor = 'rgba(252, 249, 244, 0.42)';
      ctx.shadowBlur = Math.max(2, fontSize * 0.14);
      ctx.shadowOffsetY = 1;
    } else {
      ctx.fillStyle = 'rgba(252, 249, 243, 0.94)';
      ctx.shadowColor = 'rgba(20, 18, 15, 0.48)';
      ctx.shadowBlur = Math.max(3, fontSize * 0.24);
      ctx.shadowOffsetY = 1.5;
    }

    const startY = y - (totalHeight - lineHeight) * 0.5;
    for (let li = 0; li < lines.length; li += 1) {
      ctx.fillText(lines[li], x, startY + li * lineHeight);
    }
    ctx.restore();
  }
}
