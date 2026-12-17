import type { GlassModeProfile } from './types';

export type DropletCategory = 'micro' | 'medium' | 'gravity';

interface TrailSample {
  x: number;
  y: number;
}

interface Droplet {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  category: DropletCategory;
  speedY: number;
  wobblePhase: number;
  wobbleFreq: number;
  pauseTimer: number;
  mergeFlash: number;
  trail: TrailSample[];
  trailTick: number;
}

export interface DropletStats {
  total: number;
  micro: number;
  medium: number;
  gravity: number;
  mergesExecuted: number;
}

const MAX_DROPLETS = 160;
const MAX_TRAIL_POINTS = 14;

export class DropletSystem {
  private droplets: Droplet[] = [];
  private width = 1;
  private height = 1;
  private profile: GlassModeProfile;
  private amountScale = 1;
  private motionScale = 1;
  private coalesceTimer = 0;
  private mergesExecuted = 0;

  constructor(width: number, height: number, profile: GlassModeProfile) {
    this.profile = profile;
    this.resize(width, height, true);
  }

  public getStats(): DropletStats {
    let micro = 0;
    let medium = 0;
    let gravity = 0;
    for (const d of this.droplets) {
      if (d.category === 'micro') micro += 1;
      else if (d.category === 'medium') medium += 1;
      else gravity += 1;
    }
    return {
      total: this.droplets.length,
      micro,
      medium,
      gravity,
      mergesExecuted: this.mergesExecuted,
    };
  }

  public setProfile(profile: GlassModeProfile): void {
    const prevDensity = this.profile.dropletDensity;
    this.profile = profile;
    if (Math.abs(prevDensity - profile.dropletDensity) > 0.15) {
      this.populate();
      return;
    }

    const [minS, maxS] = profile.dropletSpeedRange;
    for (const drop of this.droplets) {
      if (drop.category === 'gravity') {
        drop.speedY = minS + Math.random() * (maxS - minS);
      } else {
        drop.speedY = 0;
        drop.trail.length = 0;
      }
    }
  }

  public setLabScales(amountScale: number, motionScale: number): void {
    const clampedAmount = Math.min(2, Math.max(0, amountScale));
    const clampedMotion = Math.min(2, Math.max(0, motionScale));
    const amountChanged = Math.abs(clampedAmount - this.amountScale) >= 0.08;
    this.amountScale = clampedAmount;
    this.motionScale = clampedMotion;

    if (amountChanged) {
      this.rebalanceCount();
    }
  }

  public resize(width: number, height: number, repopulate = false): void {
    const prevW = this.width;
    const prevH = this.height;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);

    if (repopulate || this.droplets.length === 0) {
      this.populate();
      return;
    }

    const sx = this.width / prevW;
    const sy = this.height / prevH;
    for (const drop of this.droplets) {
      drop.x *= sx;
      drop.y *= sy;
      for (const pt of drop.trail) {
        pt.x *= sx;
        pt.y *= sy;
      }
    }
  }

  public reset(): void {
    this.mergesExecuted = 0;
    this.coalesceTimer = 0;
    this.populate();
  }

  /**
   * Displaces water droplets cleanly away from a wiping fingertip stroke:
   * inner beads either dissolve or accumulate gently along the damp wipe rim.
   */
  public displaceAlongStroke(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    radius: number,
  ): void {
    if (this.droplets.length === 0 || radius <= 1) return;

    const midX = (fromX + toX) * 0.5;
    const midY = (fromY + toY) * 0.5;
    const reach = radius * 1.35;
    const reachSq = reach * reach;
    const clearCore = radius * 0.62;

    for (let i = 0; i < this.droplets.length; i += 1) {
      const drop = this.droplets[i];
      const dx = drop.x - midX;
      const dy = drop.y - midY;
      const dSq = dx * dx + dy * dy;
      if (dSq > reachSq) continue;

      const d = Math.sqrt(dSq);
      if (d < clearCore) {
        if (i % 4 === 0) {
          // Rim accumulation bead along damp meniscus border
          const angle = Math.atan2(dy || 0.25, dx || 0.25);
          const rimDist = radius * (0.86 + Math.random() * 0.34);
          drop.x = Math.min(this.width - 4, Math.max(4, midX + Math.cos(angle) * rimDist));
          drop.y = Math.min(this.height - 4, Math.max(4, midY + Math.sin(angle) * rimDist));
          drop.radius = Math.min(3.8, drop.radius + 0.14);
          drop.alpha = Math.min(0.68, drop.alpha + 0.08);
          drop.trail.length = 0;
        } else {
          drop.alpha = Math.max(0.04, drop.alpha * 0.18);
          drop.trail.length = 0;
        }
      } else {
        const nx = dx / Math.max(1, d);
        const ny = dy / Math.max(1, d);
        drop.x = Math.min(this.width - 4, Math.max(4, drop.x + nx * 1.8));
        drop.y = Math.min(this.height - 4, Math.max(4, drop.y + ny * 1.8));
        drop.alpha = Math.min(0.66, drop.alpha + 0.04);
      }
    }
  }

  /**
   * Nucleates micro/medium moisture beads softly inside the palm's spreading fog wave.
   */
  public nucleateInWave(
    originX: number,
    originY: number,
    spreadRadius: number,
    dtSeconds: number,
  ): void {
    if (this.droplets.length === 0 || dtSeconds <= 0) return;

    const rSq = spreadRadius * spreadRadius;
    const growth = dtSeconds * 0.4;

    for (let i = 0; i < this.droplets.length; i += 1) {
      const drop = this.droplets[i];
      const dx = drop.x - originX;
      const dy = drop.y - originY;
      if (dx * dx + dy * dy > rSq) continue;

      drop.alpha = Math.min(0.66, drop.alpha + growth * 0.72);
      drop.radius = Math.min(3.8, drop.radius + growth * 0.28);

      if (
        drop.category === 'medium' &&
        drop.radius >= this.profile.gravityThresholdRadius &&
        Math.random() < 0.05
      ) {
        this.promoteToGravity(drop);
      }
    }
  }

  public boostFromBreath(intensity: number, dtSeconds: number): void {
    if (intensity <= 0.05 || this.droplets.length === 0) return;
    const boost = intensity * dtSeconds * 0.5;
    for (let i = 0; i < this.droplets.length; i += 2) {
      const drop = this.droplets[i];
      drop.alpha = Math.min(0.7, drop.alpha + boost);
      drop.radius = Math.min(4.0, drop.radius + boost * 0.5);
    }
  }

  /**
   * Gently relaxes displaced wipe-rim beads back toward balanced natural distribution
   * during full refogging so droplet density never traces old wipe stroke boundaries.
   */
  public relaxRimAccumulation(dtSeconds: number): void {
    if (this.droplets.length === 0 || dtSeconds <= 0) return;
    const rate = Math.min(1, dtSeconds * 1.4);
    for (let i = 0; i < this.droplets.length; i += 1) {
      const drop = this.droplets[i];
      const baseAlpha =
        drop.category === 'gravity' ? 0.44 : drop.category === 'medium' ? 0.3 : 0.2;
      drop.alpha += (baseAlpha - drop.alpha) * rate;
    }
  }

  public update(dtSeconds: number, reducedMotion: boolean): void {
    if (reducedMotion || dtSeconds <= 0 || this.motionScale <= 0.02) return;

    const mScale = this.motionScale;

    for (const drop of this.droplets) {
      if (drop.mergeFlash > 0) {
        drop.mergeFlash = Math.max(0, drop.mergeFlash - dtSeconds * 3.4);
      }

      if (drop.category !== 'gravity') continue;

      if (drop.pauseTimer > 0) {
        drop.pauseTimer -= dtSeconds;
        continue;
      }

      drop.wobblePhase += dtSeconds * drop.wobbleFreq * (0.6 + mScale * 0.4);
      drop.x += Math.sin(drop.wobblePhase) * 2.4 * dtSeconds * mScale;
      const massSpeedBoost = Math.pow(drop.radius / 2.9, 1.35);
      drop.y += drop.speedY * massSpeedBoost * dtSeconds * mScale;

      drop.trailTick += dtSeconds;
      if (drop.trailTick >= 0.065) {
        drop.trailTick = 0;
        drop.trail.push({ x: drop.x, y: drop.y });
        if (drop.trail.length > MAX_TRAIL_POINTS) {
          drop.trail.shift();
        }
      }

      if (Math.random() < 0.009) {
        drop.pauseTimer = 0.35 + Math.random() * 1.35;
      }

      if (drop.y > this.height + 12) {
        drop.y = -6 - Math.random() * 22;
        drop.x = Math.random() * this.width;
        drop.trail.length = 0;
        drop.pauseTimer = 0.5 + Math.random() * 2.1;
      }
    }

    // Throttled proximity coalescence (~12 Hz) scaled cleanly by dropletMotionScale
    this.coalesceTimer += dtSeconds * mScale;
    if (this.coalesceTimer >= 0.08 && this.profile.coalescenceRate > 0.05) {
      this.coalesceTimer = 0;
      this.resolveCoalescence();
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    fogOpacity: number,
    specularIntensity: number,
  ): void {
    if (this.droplets.length === 0) return;

    const visibilityBoost = 0.44 + fogOpacity * 0.38 + specularIntensity * 0.24;
    ctx.save();

    // Tapered optical wet trails behind descending gravity beads
    if (this.profile.trailStrength > 0.05) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const drop of this.droplets) {
        if (drop.category !== 'gravity' || drop.trail.length < 2) continue;

        const n = drop.trail.length;
        for (let t = 0; t < n; t += 1) {
          const p0 = drop.trail[t];
          const p1 = t === n - 1 ? { x: drop.x, y: drop.y } : drop.trail[t + 1];
          const frac = (t + 1) / n;
          ctx.strokeStyle = `rgba(255, 253, 248, ${(0.22 * frac * this.profile.trailStrength).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.45, drop.radius * (0.22 + frac * 0.46));
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
    }

    for (const drop of this.droplets) {
      const r = drop.radius;
      const a = Math.min(0.7, drop.alpha * visibilityBoost);
      if (a <= 0.02) continue;

      if (drop.category === 'micro') {
        ctx.fillStyle = `rgba(74, 66, 56, ${(a * 0.22).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(drop.x, drop.y + r * 0.12, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(255, 254, 250, ${(a * 0.72).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(
          drop.x - r * 0.25,
          drop.y - r * 0.25,
          Math.max(0.45, r * 0.35),
          0,
          Math.PI * 2,
        );
        ctx.fill();
        continue;
      }

      // Surface-tension teardrop meniscus silhouette for medium & gravity droplets
      const rx = r * 0.94;
      const topH = r * (drop.category === 'gravity' ? 1.24 : 0.98);
      const botH = r * (drop.category === 'gravity' ? 1.12 : 1.0);

      ctx.beginPath();
      ctx.moveTo(drop.x, drop.y - topH);
      ctx.bezierCurveTo(
        drop.x + rx * 0.72,
        drop.y - topH * 0.42,
        drop.x + rx * 1.08,
        drop.y + botH * 0.35,
        drop.x,
        drop.y + botH,
      );
      ctx.bezierCurveTo(
        drop.x - rx * 1.08,
        drop.y + botH * 0.35,
        drop.x - rx * 0.72,
        drop.y - topH * 0.42,
        drop.x,
        drop.y - topH,
      );
      ctx.closePath();

      // Subtle translucent lens body + contact shadow edge
      ctx.fillStyle = `rgba(68, 60, 50, ${(a * 0.3).toFixed(3)})`;
      ctx.fill();

      // Bottom caustic refraction rim
      ctx.strokeStyle = `rgba(255, 253, 248, ${(a * 0.82).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.7, r * 0.22);
      ctx.beginPath();
      ctx.arc(drop.x, drop.y + r * 0.08, r * 0.8, 0.18 * Math.PI, 0.82 * Math.PI);
      ctx.stroke();

      // Upper specular glint
      ctx.fillStyle = `rgba(255, 255, 255, ${(a * 0.92).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(
        drop.x - r * 0.28,
        drop.y - r * 0.32,
        Math.max(0.55, r * 0.24),
        0,
        Math.PI * 2,
      );
      ctx.fill();

      if (drop.mergeFlash > 0.02) {
        ctx.strokeStyle = `rgba(255, 253, 248, ${(drop.mergeFlash * 0.35).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(drop.x, drop.y, r + (1 - drop.mergeFlash) * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private resolveCoalescence(): void {
    const n = this.droplets.length;
    if (n < 2) return;

    for (let i = 0; i < n; i += 1) {
      const a = this.droplets[i];
      if (a.category === 'micro') continue;

      for (let j = 0; j < n; j += 1) {
        if (i === j) continue;
        const b = this.droplets[j];
        const mergeRange = (a.radius + b.radius) * 1.18;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (dx * dx + dy * dy > mergeRange * mergeRange) continue;

        const aArea = a.radius * a.radius;
        const bArea = b.radius * b.radius;
        const totalArea = aArea + bArea;

        a.x = (a.x * aArea + b.x * bArea) / totalArea;
        a.y = (a.y * aArea + b.y * bArea) / totalArea;
        a.radius = Math.min(4.5, Math.sqrt(totalArea) * 0.95);
        a.alpha = Math.min(0.72, Math.max(a.alpha, b.alpha) + 0.05);
        a.mergeFlash = 0.85;

        if (a.radius >= this.profile.gravityThresholdRadius && a.category !== 'gravity') {
          this.promoteToGravity(a);
        }

        b.x = Math.random() * this.width;
        b.y = Math.random() * this.height;
        b.category = 'micro';
        b.radius = 0.65 + Math.random() * 0.6;
        b.alpha = 0.14 + Math.random() * 0.16;
        b.speedY = 0;
        b.mergeFlash = 0;
        b.trail.length = 0;

        this.mergesExecuted += 1;
        break;
      }
    }
  }

  private promoteToGravity(drop: Droplet): void {
    const [minS, maxS] = this.profile.dropletSpeedRange;
    drop.category = 'gravity';
    drop.speedY = minS + Math.random() * (maxS - minS);
    drop.pauseTimer = 0;
    drop.trail.length = 0;
  }

  private targetCount(): number {
    if (this.amountScale <= 0.02 || this.profile.dropletDensity <= 0.02) return 0;
    const area = this.width * this.height;
    const baseCount = Math.round(
      (area / 16000) * this.profile.dropletDensity * this.amountScale,
    );
    return Math.max(12, Math.min(MAX_DROPLETS, baseCount));
  }

  private rebalanceCount(): void {
    const target = this.targetCount();
    if (target === 0) {
      this.droplets = [];
      return;
    }
    if (this.droplets.length === 0) {
      this.populate();
      return;
    }
    if (this.droplets.length > target) {
      this.droplets.length = target;
    } else {
      const needed = target - this.droplets.length;
      for (let k = 0; k < needed; k += 1) {
        this.droplets.push(this.createSingleDroplet(k / Math.max(1, needed)));
      }
    }
  }

  private createSingleDroplet(u: number): Droplet {
    const [minS, maxS] = this.profile.dropletSpeedRange;
    const gravityShare = Math.min(0.35, this.profile.dropletSlideRatio);
    let category: DropletCategory;
    if (u < gravityShare) {
      category = 'gravity';
    } else if (u < gravityShare + 0.34) {
      category = 'medium';
    } else {
      category = 'micro';
    }

    const radius =
      category === 'gravity'
        ? 2.55 + Math.random() * 1.45
        : category === 'medium'
          ? 1.45 + Math.random() * 0.95
          : 0.65 + Math.random() * 0.68;

    return {
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      radius,
      alpha:
        category === 'gravity'
          ? 0.38 + Math.random() * 0.24
          : category === 'medium'
            ? 0.24 + Math.random() * 0.2
            : 0.14 + Math.random() * 0.16,
      category,
      speedY: category === 'gravity' ? minS + Math.random() * (maxS - minS) : 0,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleFreq: 1.4 + Math.random() * 1.8,
      pauseTimer: category === 'gravity' ? Math.random() * 1.8 : 0,
      mergeFlash: 0,
      trail: [],
      trailTick: 0,
    };
  }

  private populate(): void {
    const count = this.targetCount();
    this.droplets = Array.from({ length: count }, (_, idx) =>
      this.createSingleDroplet((idx + 0.5) / Math.max(1, count)),
    );
  }
}
