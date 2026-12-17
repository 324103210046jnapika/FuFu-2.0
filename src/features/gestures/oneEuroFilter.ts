import type { HandLandmarkPoint } from './types';

class LowPassFilter {
  private initialized = false;
  private y = 0;
  private s = 0;

  public filterWithAlpha(value: number, alpha: number): number {
    if (!this.initialized) {
      this.initialized = true;
      this.y = value;
      this.s = value;
      return value;
    }
    this.s = alpha * value + (1 - alpha) * this.s;
    this.y = value;
    return this.s;
  }

  public hasLast(): boolean {
    return this.initialized;
  }

  public lastRaw(): number {
    return this.y;
  }

  public lastFiltered(): number {
    return this.s;
  }

  public reset(): void {
    this.initialized = false;
    this.y = 0;
    this.s = 0;
  }
}

function smoothingFactor(dt: number, cutoffHz: number): number {
  const r = 2 * Math.PI * cutoffHz * dt;
  return r / (r + 1);
}

/**
 * Adaptive One-Euro Filter (Casiez et al.) for low-latency hand tracking:
 * - High stability (low jitter) when finger is stationary or moving slowly.
 * - Minimal phase lag during rapid wiping sweeps.
 */
export class OneEuroPointFilter {
  private readonly xFilter = new LowPassFilter();
  private readonly yFilter = new LowPassFilter();
  private readonly zFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();
  private readonly dyFilter = new LowPassFilter();
  private readonly dzFilter = new LowPassFilter();

  private lastTimestampMs: number | null = null;

  public filter(
    point: HandLandmarkPoint,
    timestampMs: number,
    minCutoffHz: number,
    beta: number,
    dCutoffHz = 2.2,
  ): HandLandmarkPoint {
    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = timestampMs;
      return {
        x: this.xFilter.filterWithAlpha(point.x, 1),
        y: this.yFilter.filterWithAlpha(point.y, 1),
        z: this.zFilter.filterWithAlpha(point.z, 1),
      };
    }

    const dt = Math.min(0.1, Math.max(0.004, (timestampMs - this.lastTimestampMs) / 1000));
    this.lastTimestampMs = timestampMs;

    const dx = this.xFilter.hasLast() ? (point.x - this.xFilter.lastRaw()) / dt : 0;
    const dy = this.yFilter.hasLast() ? (point.y - this.yFilter.lastRaw()) / dt : 0;
    const dz = this.zFilter.hasLast() ? (point.z - this.zFilter.lastRaw()) / dt : 0;

    const dAlpha = smoothingFactor(dt, dCutoffHz);
    const edx = this.dxFilter.filterWithAlpha(dx, dAlpha);
    const edy = this.dyFilter.filterWithAlpha(dy, dAlpha);
    const edz = this.dzFilter.filterWithAlpha(dz, dAlpha);

    const speed = Math.hypot(edx, edy);
    const cutoffXY = minCutoffHz + beta * speed;
    const alphaXY = smoothingFactor(dt, cutoffXY);
    const alphaZ = smoothingFactor(dt, minCutoffHz + beta * Math.abs(edz));

    return {
      x: this.xFilter.filterWithAlpha(point.x, alphaXY),
      y: this.yFilter.filterWithAlpha(point.y, alphaXY),
      z: this.zFilter.filterWithAlpha(point.z, alphaZ),
    };
  }

  public reset(): void {
    this.lastTimestampMs = null;
    this.xFilter.reset();
    this.yFilter.reset();
    this.zFilter.reset();
    this.dxFilter.reset();
    this.dyFilter.reset();
    this.dzFilter.reset();
  }
}
