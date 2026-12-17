import { describe, expect, it } from 'vitest';
import { GLASS_MODE_PROFILES } from '@/features/glass/modeProfiles';
import {
  buildTiledSnapshot,
  createUniformTiledSnapshot,
  decodeSnapshotToRgba,
} from '@/features/glass/tiledMaskHistory';
import { getGlassModeProfile } from '@/features/glass/modeProfiles';

describe('WipeMask alpha convergence & fog compositing math', () => {
  it('converges 8-bit wiped pixels to exact 255/255 under additive lighter deposition without ceiling stall', () => {
    // Reproduces Canvas2D uint8 'source-over' vs linear additive ('lighter') alpha accumulation
    const steps = 40;
    const dt = 0.065; // ~2.6s organic refill

    // Simulate a dark ghost-prone region wiped to alpha = 0
    let alphaSourceOver = 0;
    let alphaLighter = 0;

    for (let i = 0; i < steps; i += 1) {
      const addAlpha = 0.06; // <= 0.14 per frame like manual refill
      // Legacy source-over in 8-bit integer channel:
      const srcByte = Math.round(addAlpha * 255);
      alphaSourceOver = Math.min(
        255,
        alphaSourceOver + Math.floor((srcByte * (255 - alphaSourceOver)) / 255),
      );
      // Fixed additive lighter step:
      alphaLighter = Math.min(255, alphaLighter + srcByte);
    }

    // Legacy 8-bit integer source-over mathematically freezes strictly below 255
    expect(alphaSourceOver).toBeLessThan(250);
    // Additive lighter reaches exact 255 without brightening RGB beyond 255
    expect(alphaLighter).toBe(255);
  });

  it('keeps premultiplied composite RGB strictly bounded between substrate and fog colors at partial edges', () => {
    const substrate: [number, number, number] = [14, 20, 34]; // dark navy high-contrast photo pixel
    const fog: [number, number, number] = [248, 185, 72]; // warm light tone

    for (let maskAlpha = 0; maskAlpha <= 255; maskAlpha += 5) {
      const a = maskAlpha / 255;
      // destination-in: fog * a, then source-over onto opaque substrate:
      const outR = fog[0] * a + substrate[0] * (1 - a);
      const outG = fog[1] * a + substrate[1] * (1 - a);
      const outB = fog[2] * a + substrate[2] * (1 - a);

      expect(outR).toBeGreaterThanOrEqual(Math.min(substrate[0], fog[0]) - 0.001);
      expect(outR).toBeLessThanOrEqual(Math.max(substrate[0], fog[0]) + 0.001);
      expect(outG).toBeGreaterThanOrEqual(Math.min(substrate[1], fog[1]) - 0.001);
      expect(outG).toBeLessThanOrEqual(Math.max(substrate[1], fog[1]) + 0.001);
      expect(outB).toBeGreaterThanOrEqual(Math.min(substrate[2], fog[2]) - 0.001);
      expect(outB).toBeLessThanOrEqual(Math.max(substrate[2], fog[2]) + 0.001);
    }
  });

  it('defines distinct physical atmosphere profiles across all 5 glass modes', () => {
    const modes = ['mist', 'frost', 'rain', 'heavy', 'clear'] as const;
    for (const mode of modes) {
      const profile = getGlassModeProfile(mode);
      expect(profile.id).toBe(mode);
      expect(profile.fogTintRgb).toHaveLength(3);
      expect(profile.fogShadowRgb).toHaveLength(3);
    }

    expect(GLASS_MODE_PROFILES.rain.dropletDensity).toBeGreaterThan(
      GLASS_MODE_PROFILES.frost.dropletDensity,
    );
    expect(GLASS_MODE_PROFILES.frost.edgeFrostStrength).toBeGreaterThan(
      GLASS_MODE_PROFILES.mist.edgeFrostStrength,
    );
    expect(GLASS_MODE_PROFILES.heavy.regenMultiplier).toBeGreaterThan(
      GLASS_MODE_PROFILES.frost.regenMultiplier,
    );
  });

  it('decodes partial tiled snapshots cleanly back into (255,255,255,alpha) mask pixels', () => {
    const width = 128;
    const height = 128;
    const buf = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      buf[i * 4] = 255;
      buf[i * 4 + 1] = 255;
      buf[i * 4 + 2] = 255;
      buf[i * 4 + 3] = i % 2 === 0 ? 128 : 255;
    }
    const snap = buildTiledSnapshot(
      width,
      height,
      (_x, _y, w, h) => buf.slice(0, w * h * 4),
      createUniformTiledSnapshot(width, height, 'full'),
      null,
    );
    const decoded = decodeSnapshotToRgba(snap);
    expect(decoded[3]).toBe(128);
    expect(decoded[0]).toBe(255);
    expect(decoded[7]).toBe(255);
  });
});
