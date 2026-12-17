import type { StudioToolId } from '@/types/studio';
import {
  buildTiledSnapshot,
  classifyUniformSnapshot,
  createUniformTiledSnapshot,
  decodeSnapshotToRgba,
  TiledMaskHistory,
  type MaskDirtyRect,
  type MaskMemoryStats,
  type TiledMaskSnapshot,
} from './tiledMaskHistory';

export interface WipeMaskPoint {
  x: number;
  y: number;
  pressure: number;
}

function hash2D(ix: number, iy: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Generates a tileable multi-octave organic vapor cloud noise canvas for
 * natural mist diffusion during palm and manual refogging.
 */
function buildVaporNoiseTile(size = 192): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(size, size);
  const data = img.data;

  const samplePeriodicNoise = (x: number, y: number, period: number, seed: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = smoothstep(x - ix);
    const fy = smoothstep(y - iy);
    const x0 = ((ix % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y0 = ((iy % period) + period) % period;
    const y1 = (y0 + 1) % period;

    const a = hash2D(x0, y0, seed);
    const b = hash2D(x1, y0, seed);
    const c = hash2D(x0, y1, seed);
    const d = hash2D(x1, y1, seed);
    return a + (b - a) * fx + (c + (d - c) * fx - (a + (b - a) * fx)) * fy;
  };

  for (let y = 0; y < size; y += 1) {
    const ny = y / size;
    for (let x = 0; x < size; x += 1) {
      const nx = x / size;
      const n1 = samplePeriodicNoise(nx * 4, ny * 4, 4, 11.3);
      const n2 = samplePeriodicNoise(nx * 8, ny * 8, 8, 27.9);
      const n3 = samplePeriodicNoise(nx * 16, ny * 16, 16, 43.7);
      const cloud = n1 * 0.56 + n2 * 0.29 + n3 * 0.15;

      const alpha = Math.min(255, Math.max(54, Math.round((0.22 + cloud * 0.78) * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

export class WipeMask {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly probeCanvas: HTMLCanvasElement;
  private readonly probeCtx: CanvasRenderingContext2D | null;
  private readonly stagingCanvas: HTMLCanvasElement;
  private readonly stagingCtx: CanvasRenderingContext2D | null;
  private readonly vaporNoiseTile: HTMLCanvasElement;
  private readonly refogBufferCanvas: HTMLCanvasElement;
  private readonly refogBufferCtx: CanvasRenderingContext2D | null;
  private vaporPattern: CanvasPattern | null = null;

  private width = 1;
  private height = 1;
  private regenAccumulator = 0;
  private palmRegenAccumulator = 0;
  private manualRegenAccumulator = 0;
  private breathRegenAccumulator = 0;
  private strokeSeed = 0;

  private readonly history = new TiledMaskHistory();
  private dirtySinceLastCommit = false;
  private dirtyAll = true;
  private dirtyBounds: MaskDirtyRect | null = null;

  constructor(width: number, height: number) {
    this.canvas = document.createElement('canvas');
    const context = this.canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D context for WipeMask.');
    }
    this.ctx = context;

    this.probeCanvas = document.createElement('canvas');
    this.probeCanvas.width = 24;
    this.probeCanvas.height = 16;
    this.probeCtx = this.probeCanvas.getContext('2d', { willReadFrequently: true });

    this.stagingCanvas = document.createElement('canvas');
    this.stagingCanvas.width = 64;
    this.stagingCanvas.height = 64;
    this.stagingCtx = this.stagingCanvas.getContext('2d', { willReadFrequently: true });

    this.vaporNoiseTile = buildVaporNoiseTile(192);
    this.refogBufferCanvas = document.createElement('canvas');
    this.refogBufferCanvas.width = 240;
    this.refogBufferCanvas.height = 180;
    this.refogBufferCtx = this.refogBufferCanvas.getContext('2d');
    if (this.refogBufferCtx) {
      this.vaporPattern = this.refogBufferCtx.createPattern(this.vaporNoiseTile, 'repeat');
    }

    this.resize(width, height, false);
    this.reset(false);
    this.resetHistory();
  }

  public getWidth(): number {
    return this.width;
  }

  public getHeight(): number {
    return this.height;
  }

  public getMemoryStats(): MaskMemoryStats {
    return this.history.getMemoryStats(this.width, this.height);
  }

  public getHistoryMeta(): {
    canUndo: boolean;
    canRedo: boolean;
    undoCount: number;
    redoCount: number;
  } {
    return this.history.getMeta();
  }

  public canUndo(): boolean {
    return this.history.canUndo();
  }

  public canRedo(): boolean {
    return this.history.canRedo();
  }

  public resetHistory(): void {
    const snap = buildTiledSnapshot(
      this.width,
      this.height,
      this.readCanvasRegion,
      null,
      null,
    );
    this.history.reset(snap);
    this.dirtySinceLastCommit = false;
    this.dirtyAll = false;
    this.dirtyBounds = null;
  }

  public markDirty(): void {
    this.dirtySinceLastCommit = true;
    this.dirtyAll = true;
  }

  public commitHistoryIfDirty(): boolean {
    if (!this.dirtySinceLastCommit) return false;
    this.dirtySinceLastCommit = false;

    const dirtyRect = this.dirtyAll ? null : this.dirtyBounds;
    this.history.push(
      this.width,
      this.height,
      this.readCanvasRegion,
      dirtyRect,
    );
    this.dirtyAll = false;
    this.dirtyBounds = null;
    return true;
  }

  public undo(): boolean {
    const target = this.history.undo();
    if (!target) return false;
    this.restoreSnapshot(target);
    this.dirtySinceLastCommit = false;
    this.dirtyAll = false;
    this.dirtyBounds = null;
    return true;
  }

  public redo(): boolean {
    const target = this.history.redo();
    if (!target) return false;
    this.restoreSnapshot(target);
    this.dirtySinceLastCommit = false;
    this.dirtyAll = false;
    this.dirtyBounds = null;
    return true;
  }

  private expandDirtyBounds(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): void {
    if (this.dirtyAll) return;
    if (!this.dirtyBounds) {
      this.dirtyBounds = { minX, minY, maxX, maxY };
      return;
    }
    this.dirtyBounds.minX = Math.min(this.dirtyBounds.minX, minX);
    this.dirtyBounds.minY = Math.min(this.dirtyBounds.minY, minY);
    this.dirtyBounds.maxX = Math.max(this.dirtyBounds.maxX, maxX);
    this.dirtyBounds.maxY = Math.max(this.dirtyBounds.maxY, maxY);
  }

  private readCanvasRegion = (
    x: number,
    y: number,
    w: number,
    h: number,
  ): Uint8ClampedArray => {
    const ctx = this.stagingCtx;
    if (!ctx) return new Uint8ClampedArray(w * h * 4);
    if (this.stagingCanvas.width !== w || this.stagingCanvas.height !== h) {
      this.stagingCanvas.width = w;
      this.stagingCanvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.canvas, x, y, w, h, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };

  private restoreSnapshot(snap: TiledMaskSnapshot): void {
    const uniform = classifyUniformSnapshot(snap);
    if (uniform === 'empty') {
      this.ctx.clearRect(0, 0, this.width, this.height);
    } else if (uniform === 'full') {
      this.ctx.save();
      this.ctx.globalCompositeOperation = 'copy';
      this.ctx.fillStyle = 'rgba(255, 255, 255, 1)';
      this.ctx.fillRect(0, 0, this.width, this.height);
      this.ctx.restore();
    } else if (snap.width === this.width && snap.height === this.height) {
      const rgba = decodeSnapshotToRgba(snap);
      const imageData = new ImageData(
        new Uint8ClampedArray(rgba),
        snap.width,
        snap.height,
      );
      this.ctx.putImageData(imageData, 0, 0);
    } else if (this.stagingCtx) {
      const rgba = decodeSnapshotToRgba(snap);
      if (
        this.stagingCanvas.width !== snap.width ||
        this.stagingCanvas.height !== snap.height
      ) {
        this.stagingCanvas.width = snap.width;
        this.stagingCanvas.height = snap.height;
      }
      const imageData = new ImageData(
        new Uint8ClampedArray(rgba),
        snap.width,
        snap.height,
      );
      this.stagingCtx.putImageData(imageData, 0, 0);
      this.ctx.save();
      this.ctx.globalCompositeOperation = 'copy';
      this.ctx.drawImage(this.stagingCanvas, 0, 0, this.width, this.height);
      this.ctx.restore();
    }

    this.regenAccumulator = 0;
    this.palmRegenAccumulator = 0;
    this.manualRegenAccumulator = 0;
    this.breathRegenAccumulator = 0;
  }

  /**
   * Resizes the wipe mask while preserving existing cleared trails and wiped areas.
   */
  public resize(width: number, height: number, preserveState = true): void {
    const nextWidth = Math.max(1, Math.round(width));
    const nextHeight = Math.max(1, Math.round(height));

    if (
      nextWidth === this.width &&
      nextHeight === this.height &&
      this.canvas.width === nextWidth
    ) {
      return;
    }

    let preserved = false;
    if (preserveState && this.width > 1 && this.height > 1 && this.stagingCtx) {
      this.stagingCanvas.width = this.width;
      this.stagingCanvas.height = this.height;
      this.stagingCtx.globalCompositeOperation = 'copy';
      this.stagingCtx.drawImage(this.canvas, 0, 0);
      preserved = true;
    }

    this.width = nextWidth;
    this.height = nextHeight;
    this.canvas.width = nextWidth;
    this.canvas.height = nextHeight;

    const aspect = nextWidth / Math.max(1, nextHeight);
    this.refogBufferCanvas.width = Math.max(
      160,
      Math.min(280, Math.round(210 * Math.sqrt(aspect))),
    );
    this.refogBufferCanvas.height = Math.max(
      120,
      Math.round(this.refogBufferCanvas.width / Math.max(0.3, aspect)),
    );

    if (preserved) {
      this.ctx.save();
      this.ctx.globalCompositeOperation = 'copy';
      this.ctx.drawImage(this.stagingCanvas, 0, 0, nextWidth, nextHeight);
      this.ctx.restore();
      this.dirtyAll = true;
      this.dirtyBounds = null;
    }
  }

  /**
   * Removes all fog from the current glass surface so 100% of the photo is revealed.
   */
  public clear(recordHistory = true): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.regenAccumulator = 0;
    this.palmRegenAccumulator = 0;
    this.manualRegenAccumulator = 0;
    this.dirtyAll = false;
    this.dirtyBounds = null;
    if (recordHistory) {
      this.history.pushPrebuilt(
        createUniformTiledSnapshot(this.width, this.height, 'empty'),
      );
      this.dirtySinceLastCommit = false;
    }
  }

  /**
   * Restores full condensation coverage across the entire surface (alpha = 255 everywhere).
   */
  public reset(recordHistory = true): void {
    this.ctx.save();
    this.ctx.globalCompositeOperation = 'copy';
    this.ctx.fillStyle = 'rgba(255, 255, 255, 1)';
    this.ctx.fillRect(0, 0, this.width, this.height);
    this.ctx.restore();
    this.regenAccumulator = 0;
    this.palmRegenAccumulator = 0;
    this.manualRegenAccumulator = 0;
    this.dirtyAll = false;
    this.dirtyBounds = null;
    if (recordHistory) {
      this.history.pushPrebuilt(
        createUniformTiledSnapshot(this.width, this.height, 'full'),
      );
      this.dirtySinceLastCommit = false;
    }
  }

  /**
   * Samples a coarse 24x16 grid to compute how much of the glass has been cleared (0..100%).
   */
  public computeRevealPercent(): number {
    if (!this.probeCtx) return 0;
    this.probeCtx.clearRect(0, 0, 24, 16);
    this.probeCtx.drawImage(this.canvas, 0, 0, 24, 16);
    const data = this.probeCtx.getImageData(0, 0, 24, 16).data;
    let alphaSum = 0;
    const totalPixels = 24 * 16;
    for (let i = 3; i < data.length; i += 4) {
      alphaSum += data[i];
    }
    const avgCoverage = alphaSum / (totalPixels * 255);
    return Math.round(Math.min(100, Math.max(0, (1 - avgCoverage) * 100)));
  }

  /**
   * Applies a continuous straight-segment fingertip stroke between two points.
   */
  public applyStroke(
    from: WipeMaskPoint,
    to: WipeMaskPoint,
    tool: StudioToolId,
    isCoarsePointer: boolean,
    radiusScale = 1,
    speedPxPerSec = 0,
  ): void {
    if (tool === 'inspect') return;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    const angle = distance > 0.25 ? Math.atan2(dy, dx) : 0;

    const baseRadius = this.getBaseRadius(
      tool,
      to.pressure,
      isCoarsePointer,
      radiusScale,
      speedPxPerSec,
    );
    const stepSize = Math.max(0.75, baseRadius * 0.12);
    const steps = Math.max(1, Math.ceil(distance / stepSize));

    this.ctx.save();
    this.ctx.globalCompositeOperation =
      tool === 'breathe' ? 'lighter' : 'destination-out';

    for (let i = 0; i <= steps; i += 1) {
      const t = steps === 0 ? 1 : i / steps;
      const px = from.x + dx * t;
      const py = from.y + dy * t;
      const pressure = from.pressure + (to.pressure - from.pressure) * t;
      const radius = this.getBaseRadius(
        tool,
        pressure,
        isCoarsePointer,
        radiusScale,
        speedPxPerSec,
      );

      this.stampDab(px, py, radius, angle, tool);
    }

    const pad = Math.ceil(baseRadius * 1.3) + 6;
    this.expandDirtyBounds(
      Math.min(from.x, to.x) - pad,
      Math.min(from.y, to.y) - pad,
      Math.max(from.x, to.x) + pad,
      Math.max(from.y, to.y) + pad,
    );

    this.ctx.restore();
    this.dirtySinceLastCommit = true;
  }

  /**
   * C1-continuous quadratic Bezier midpoint interpolation between three control points,
   * eliminating polyline angles and segmented stamps during fast curved finger movement.
   */
  public applyQuadraticStroke(
    start: WipeMaskPoint,
    control: WipeMaskPoint,
    end: WipeMaskPoint,
    tool: StudioToolId,
    isCoarsePointer: boolean,
    radiusScale = 1,
    speedPxPerSec = 0,
  ): void {
    if (tool === 'inspect') return;

    const approxLen =
      Math.hypot(control.x - start.x, control.y - start.y) +
      Math.hypot(end.x - control.x, end.y - control.y);
    const baseRadius = this.getBaseRadius(
      tool,
      end.pressure,
      isCoarsePointer,
      radiusScale,
      speedPxPerSec,
    );
    const stepSize = Math.max(0.85, baseRadius * 0.14);
    const steps = Math.max(1, Math.ceil(approxLen / stepSize));

    this.ctx.save();
    this.ctx.globalCompositeOperation =
      tool === 'breathe' ? 'lighter' : 'destination-out';

    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const inv = 1 - t;
      const px = inv * inv * start.x + 2 * inv * t * control.x + t * t * end.x;
      const py = inv * inv * start.y + 2 * inv * t * control.y + t * t * end.y;
      const tx = 2 * inv * (control.x - start.x) + 2 * t * (end.x - control.x);
      const ty = 2 * inv * (control.y - start.y) + 2 * t * (end.y - control.y);
      const angle = Math.hypot(tx, ty) > 0.1 ? Math.atan2(ty, tx) : 0;

      const pressure = start.pressure + (end.pressure - start.pressure) * t;
      const radius = this.getBaseRadius(
        tool,
        pressure,
        isCoarsePointer,
        radiusScale,
        speedPxPerSec,
      );
      this.stampDab(px, py, radius, angle, tool);
    }

    const pad = Math.ceil(baseRadius * 1.3) + 6;
    this.expandDirtyBounds(
      Math.min(start.x, control.x, end.x) - pad,
      Math.min(start.y, control.y, end.y) - pad,
      Math.max(start.x, control.x, end.x) + pad,
      Math.max(start.y, control.y, end.y) + pad,
    );

    this.ctx.restore();
    this.dirtySinceLastCommit = true;
  }

  /**
   * Direct-to-endpoint cubic Hermite/Bezier interpolation from previous sample to
   * current fingertip, eliminating midpoint trailing lag while preserving smooth curves.
   */
  public applyCubicStroke(
    start: WipeMaskPoint,
    cp1: { x: number; y: number },
    cp2: { x: number; y: number },
    end: WipeMaskPoint,
    tool: StudioToolId,
    isCoarsePointer: boolean,
    radiusScale = 1,
    speedPxPerSec = 0,
  ): void {
    if (tool === 'inspect') return;

    const polyLen =
      Math.hypot(cp1.x - start.x, cp1.y - start.y) +
      Math.hypot(cp2.x - cp1.x, cp2.y - cp1.y) +
      Math.hypot(end.x - cp2.x, end.y - cp2.y);
    const baseRadius = this.getBaseRadius(
      tool,
      end.pressure,
      isCoarsePointer,
      radiusScale,
      speedPxPerSec,
    );
    const stepSize = Math.max(0.75, baseRadius * 0.12);
    const steps = Math.max(1, Math.ceil(polyLen / stepSize));

    this.ctx.save();
    this.ctx.globalCompositeOperation =
      tool === 'breathe' ? 'lighter' : 'destination-out';

    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const inv = 1 - t;
      const inv2 = inv * inv;
      const t2 = t * t;

      const px =
        inv2 * inv * start.x +
        3 * inv2 * t * cp1.x +
        3 * inv * t2 * cp2.x +
        t2 * t * end.x;
      const py =
        inv2 * inv * start.y +
        3 * inv2 * t * cp1.y +
        3 * inv * t2 * cp2.y +
        t2 * t * end.y;

      const tx =
        3 * inv2 * (cp1.x - start.x) +
        6 * inv * t * (cp2.x - cp1.x) +
        3 * t2 * (end.x - cp2.x);
      const ty =
        3 * inv2 * (cp1.y - start.y) +
        6 * inv * t * (cp2.y - cp1.y) +
        3 * t2 * (end.y - cp2.y);
      const angle = Math.hypot(tx, ty) > 0.1 ? Math.atan2(ty, tx) : 0;

      const pressure = start.pressure + (end.pressure - start.pressure) * t;
      const radius = this.getBaseRadius(
        tool,
        pressure,
        isCoarsePointer,
        radiusScale,
        speedPxPerSec,
      );
      this.stampDab(px, py, radius, angle, tool);
    }

    const pad = Math.ceil(baseRadius * 1.3) + 6;
    this.expandDirtyBounds(
      Math.min(start.x, cp1.x, cp2.x, end.x) - pad,
      Math.min(start.y, cp1.y, cp2.y, end.y) - pad,
      Math.max(start.x, cp1.x, cp2.x, end.x) + pad,
      Math.max(start.y, cp1.y, cp2.y, end.y) + pad,
    );

    this.ctx.restore();
    this.dirtySinceLastCommit = true;
  }

  /**
   * Additive ('lighter') passive condensation regeneration.
   * Unlike 'source-over' (which stalls below alpha = 255 in 8-bit Skia buffers and
   * freezes ghost silhouettes at ~243/255), linear additive steps converge strictly to 255/255.
   */
  public regenerate(dtSeconds: number, ratePerSecond: number): void {
    if (ratePerSecond <= 0.0001 || dtSeconds <= 0) return;

    this.regenAccumulator += ratePerSecond * dtSeconds;
    const quantum = 0.025; // ~6.4 / 255 byte step: clean increments, zero 8-bit stall
    if (this.regenAccumulator < quantum) return;

    const applyAlpha = Math.min(
      0.16,
      Math.floor(this.regenAccumulator / quantum) * quantum,
    );
    this.regenAccumulator -= applyAlpha;

    this.ctx.save();
    this.ctx.globalCompositeOperation = 'lighter';
    this.ctx.fillStyle = `rgba(255, 255, 255, ${applyAlpha.toFixed(4)})`;
    this.ctx.fillRect(0, 0, this.width, this.height);
    this.ctx.restore();
    this.dirtyAll = true;
  }

  /**
   * Organic vapor regeneration used by manual "Refog Glass".
   * Bills multi-scale FBM vapor clouds early and ramps smoothly to uniform 255/255 opacity
   * with zero remaining wipe-trail ghosts.
   */
  public applyOrganicRefill(
    dtSeconds: number,
    progress01: number,
    phase: number,
  ): void {
    if (dtSeconds <= 0) return;

    this.manualRegenAccumulator += dtSeconds;
    const stepDt = 0.04;
    if (this.manualRegenAccumulator < stepDt && progress01 < 0.99) return;

    const elapsedStep = Math.min(0.14, this.manualRegenAccumulator);
    this.manualRegenAccumulator = 0;

    // Total additive deposit over 2.4s reaches >1.8 so even 0-alpha strokes clamp to 255/255
    const addAlpha = Math.min(0.2, Math.max(0.04, elapsedStep * 0.85));
    const bufCtx = this.refogBufferCtx;
    const bufW = this.refogBufferCanvas.width;
    const bufH = this.refogBufferCanvas.height;

    if (bufCtx && this.vaporPattern) {
      bufCtx.save();
      bufCtx.setTransform(1, 0, 0, 1, 0, 0);
      bufCtx.clearRect(0, 0, bufW, bufH);

      bufCtx.globalCompositeOperation = 'source-over';
      bufCtx.translate((phase * 22) % 192, (phase * 17) % 192);
      bufCtx.fillStyle = this.vaporPattern;
      bufCtx.fillRect(-192, -192, bufW + 384, bufH + 384);

      const floorAlpha = Math.min(1, Math.max(0, (progress01 - 0.25) / 0.45));
      if (floorAlpha > 0.01) {
        bufCtx.setTransform(1, 0, 0, 1, 0, 0);
        bufCtx.fillStyle = `rgba(255, 255, 255, ${floorAlpha.toFixed(3)})`;
        bufCtx.fillRect(0, 0, bufW, bufH);
      }
      bufCtx.restore();

      this.ctx.save();
      this.ctx.globalCompositeOperation = 'lighter';
      this.ctx.globalAlpha = addAlpha;
      this.ctx.drawImage(this.refogBufferCanvas, 0, 0, this.width, this.height);
      this.ctx.restore();
      this.dirtyAll = true;
      this.dirtySinceLastCommit = true;
      return;
    }

    this.regenerate(elapsedStep, 1.0);
    this.dirtyAll = true;
    this.dirtySinceLastCommit = true;
  }

  /**
   * Organic vapor diffusion refogging anchored at the mapped palm position.
   * Uses 'lighter' compositing with an expanding radial FBM vapor field whose floor lifts
   * smoothly so every pixel inside the wave reaches exact 255/255 with zero ghost outlines.
   */
  public applySpreadingFog(
    originX: number,
    originY: number,
    spreadRadius: number,
    dtSeconds: number,
    ratePerSecond: number,
    phase: number,
    progress01 = 0.5,
  ): void {
    if (ratePerSecond <= 0.0001 || dtSeconds <= 0 || spreadRadius <= 1) return;

    this.palmRegenAccumulator += ratePerSecond * dtSeconds;
    const quantum = 0.04;
    if (this.palmRegenAccumulator < quantum) return;

    const applyAlpha = Math.min(
      0.22,
      Math.floor(this.palmRegenAccumulator / quantum) * quantum,
    );
    this.palmRegenAccumulator -= applyAlpha;

    const bufCtx = this.refogBufferCtx;
    const bufW = this.refogBufferCanvas.width;
    const bufH = this.refogBufferCanvas.height;

    if (bufCtx && this.vaporPattern) {
      const sx = bufW / Math.max(1, this.width);
      const sy = bufH / Math.max(1, this.height);
      const ox = originX * sx;
      const oy = originY * sy;
      const rScaled = spreadRadius * ((sx + sy) * 0.5) * 1.45;

      bufCtx.save();
      bufCtx.setTransform(1, 0, 0, 1, 0, 0);
      bufCtx.clearRect(0, 0, bufW, bufH);

      // 1. Multi-scale organic vapor texture + progressive trough fill so wisps fill completely
      bufCtx.globalCompositeOperation = 'source-over';
      bufCtx.translate((phase * 26) % 192, (phase * 18) % 192);
      bufCtx.fillStyle = this.vaporPattern;
      bufCtx.fillRect(-192, -192, bufW + 384, bufH + 384);

      const floorAlpha = Math.min(1, Math.max(0, (progress01 - 0.25) / 0.45));
      if (floorAlpha > 0.01) {
        bufCtx.setTransform(1, 0, 0, 1, 0, 0);
        bufCtx.fillStyle = `rgba(255, 255, 255, ${floorAlpha.toFixed(3)})`;
        bufCtx.fillRect(0, 0, bufW, bufH);
      }

      // 2. Mask cleanly by expanding palm-origin radial front
      bufCtx.setTransform(1, 0, 0, 1, 0, 0);
      bufCtx.globalCompositeOperation = 'destination-in';
      const grad = bufCtx.createRadialGradient(ox, oy, 0, ox, oy, Math.max(16, rScaled));
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.92)');
      grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.54)');
      grad.addColorStop(0.92, 'rgba(255, 255, 255, 0.16)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      bufCtx.fillStyle = grad;
      bufCtx.fillRect(0, 0, bufW, bufH);
      bufCtx.restore();

      this.ctx.save();
      this.ctx.globalCompositeOperation = 'lighter';
      this.ctx.globalAlpha = applyAlpha;
      this.ctx.drawImage(this.refogBufferCanvas, 0, 0, this.width, this.height);
      this.ctx.restore();

      const reach = Math.ceil(spreadRadius * 1.55) + 8;
      this.expandDirtyBounds(
        originX - reach,
        originY - reach,
        originX + reach,
        originY + reach,
      );
      this.dirtySinceLastCommit = true;
      return;
    }

    this.regenerate(dtSeconds, ratePerSecond);
    this.dirtyAll = true;
    this.dirtySinceLastCommit = true;
  }

  /**
   * Localized organic breath-plume condensation onto the same WipeMask canvas.
   * Uses the shared offscreen FBM vapor noise buffer with a soft multi-stop diffused radial skirt
   * and linear 'lighter' compositing so several gentle breaths naturally build cloud thickness
   * without leaving a hard circular edge or altering the untouched glass abruptly.
   */
  public applyBreathCondensation(
    originX: number,
    originY: number,
    spreadRadius: number,
    intensity: number,
    dtSeconds: number,
    phase: number,
  ): void {
    const clampedIntensity = Math.min(1, Math.max(0, intensity));
    if (clampedIntensity <= 0.02 || dtSeconds <= 0 || spreadRadius <= 8) return;

    this.breathRegenAccumulator += clampedIntensity * dtSeconds * 1.5;
    const quantum = 0.028;
    if (this.breathRegenAccumulator < quantum) return;

    const applyAlpha = Math.min(
      0.22,
      Math.floor(this.breathRegenAccumulator / quantum) * quantum,
    );
    this.breathRegenAccumulator -= applyAlpha;

    const bufCtx = this.refogBufferCtx;
    const bufW = this.refogBufferCanvas.width;
    const bufH = this.refogBufferCanvas.height;

    if (bufCtx && this.vaporPattern) {
      const sx = bufW / Math.max(1, this.width);
      const sy = bufH / Math.max(1, this.height);
      const ox = originX * sx;
      const oy = originY * sy;
      const rScaled = spreadRadius * ((sx + sy) * 0.5) * 1.35;

      bufCtx.save();
      bufCtx.setTransform(1, 0, 0, 1, 0, 0);
      bufCtx.clearRect(0, 0, bufW, bufH);

      bufCtx.globalCompositeOperation = 'source-over';
      bufCtx.translate((phase * 19) % 192, (phase * 13) % 192);
      bufCtx.fillStyle = this.vaporPattern;
      bufCtx.fillRect(-192, -192, bufW + 384, bufH + 384);

      const coreLift = Math.min(0.95, 0.28 + clampedIntensity * 0.65);
      bufCtx.setTransform(1, 0, 0, 1, 0, 0);
      bufCtx.fillStyle = `rgba(255, 255, 255, ${coreLift.toFixed(3)})`;
      bufCtx.fillRect(0, 0, bufW, bufH);

      // Soft organic multi-stop diffusion so breath never reads as a hard circle
      bufCtx.globalCompositeOperation = 'destination-in';
      const grad = bufCtx.createRadialGradient(ox, oy, 0, ox, oy, Math.max(20, rScaled));
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.86)');
      grad.addColorStop(0.54, 'rgba(255, 255, 255, 0.52)');
      grad.addColorStop(0.76, 'rgba(255, 255, 255, 0.18)');
      grad.addColorStop(0.92, 'rgba(255, 255, 255, 0.04)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      bufCtx.fillStyle = grad;
      bufCtx.fillRect(0, 0, bufW, bufH);
      bufCtx.restore();

      this.ctx.save();
      this.ctx.globalCompositeOperation = 'lighter';
      this.ctx.globalAlpha = applyAlpha;
      this.ctx.drawImage(this.refogBufferCanvas, 0, 0, this.width, this.height);
      this.ctx.restore();

      const reach = Math.ceil(spreadRadius * 1.4) + 12;
      this.expandDirtyBounds(
        originX - reach,
        originY - reach,
        originX + reach,
        originY + reach,
      );
      this.dirtySinceLastCommit = true;
      return;
    }

    this.regenerate(dtSeconds, clampedIntensity * 0.65);
    this.dirtyAll = true;
    this.dirtySinceLastCommit = true;
  }

  public getStrokeRadius(
    tool: StudioToolId,
    pressure: number,
    isCoarsePointer: boolean,
    radiusScale = 1,
    speedPxPerSec = 0,
  ): number {
    return this.getBaseRadius(tool, pressure, isCoarsePointer, radiusScale, speedPxPerSec);
  }

  private getBaseRadius(
    tool: StudioToolId,
    pressure: number,
    isCoarsePointer: boolean,
    radiusScale = 1,
    speedPxPerSec = 0,
  ): number {
    const normalizedPressure = Math.min(1.1, Math.max(0.84, pressure || 1));
    const pointerScale = isCoarsePointer ? 1.14 : 1;
    // Allow 3–36 px handwriting contact range (10.8 px = 1.0 default)
    const clampedUserScale = Math.min(3.4, Math.max(0.25, radiusScale));
    const speedFactor = Math.max(
      0.84,
      Math.min(1.04, 1.04 - Math.min(1, speedPxPerSec / 1400) * 0.2),
    );

    if (tool === 'draw') {
      return 4.9 * normalizedPressure * pointerScale * clampedUserScale * speedFactor;
    }
    if (tool === 'breathe') {
      return 44 * normalizedPressure * pointerScale;
    }
    // Realistic human fingertip contact pad
    return 10.8 * normalizedPressure * pointerScale * clampedUserScale * speedFactor;
  }

  private stampDab(
    x: number,
    y: number,
    radius: number,
    angle: number,
    tool: StudioToolId,
  ): void {
    this.strokeSeed = (this.strokeSeed + 1) % 2048;

    if (tool === 'breathe') {
      const grad = this.ctx.createRadialGradient(x, y, 0, x, y, radius);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
      grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.03)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      this.ctx.fillStyle = grad;
      this.ctx.beginPath();
      this.ctx.arc(x, y, radius, 0, Math.PI * 2);
      this.ctx.fill();
      return;
    }

    if (tool === 'draw') {
      const grad = this.ctx.createRadialGradient(x, y, 0, x, y, radius);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.88)');
      grad.addColorStop(0.46, 'rgba(255, 255, 255, 0.54)');
      grad.addColorStop(0.82, 'rgba(255, 255, 255, 0.14)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      this.ctx.fillStyle = grad;
      this.ctx.beginPath();
      this.ctx.arc(x, y, radius, 0, Math.PI * 2);
      this.ctx.fill();
      return;
    }

    // Subtle organic fingertip meniscus contour: asymmetric pad + fine border irregularity
    const wobble = 1 + Math.sin(this.strokeSeed * 0.73) * 0.035;
    const lateralShift = Math.sin(this.strokeSeed * 1.17) * radius * 0.06;

    this.ctx.save();
    this.ctx.translate(x, y);
    this.ctx.rotate(angle);
    this.ctx.translate(0, lateralShift);
    this.ctx.scale(1.12 * wobble, 0.89 * (2 - wobble));

    const padGrad = this.ctx.createRadialGradient(0, 0, radius * 0.08, 0, 0, radius);
    padGrad.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
    padGrad.addColorStop(0.42, 'rgba(255, 255, 255, 0.52)');
    padGrad.addColorStop(0.7, 'rgba(255, 255, 255, 0.16)');
    padGrad.addColorStop(0.89, 'rgba(255, 255, 255, 0.03)');
    padGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

    this.ctx.fillStyle = padGrad;
    this.ctx.beginPath();
    this.ctx.arc(0, 0, radius, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();
  }
}
