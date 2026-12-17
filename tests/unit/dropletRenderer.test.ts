import { describe, expect, it, vi } from 'vitest';
import { DropletSystem } from '@/features/glass/dropletRenderer';
import { getGlassModeProfile } from '@/features/glass/modeProfiles';

describe('DropletSystem physics & mode scaling', () => {
  it('populates micro, medium, and gravity categories scaled by atmosphere mode', () => {
    const mistDrops = new DropletSystem(960, 720, getGlassModeProfile('mist'));
    const rainDrops = new DropletSystem(960, 720, getGlassModeProfile('rain'));

    const mistStats = mistDrops.getStats();
    const rainStats = rainDrops.getStats();

    expect(mistStats.total).toBeGreaterThan(10);
    expect(rainStats.total).toBeGreaterThan(mistStats.total);
    expect(rainStats.gravity).toBeGreaterThan(mistStats.gravity);
  });

  it('executes droplet coalescence merges under dense scaling & motion updates', () => {
    let seed = 42;
    vi.spyOn(Math, 'random').mockImplementation(() => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    });

    const rainDrops = new DropletSystem(280, 200, getGlassModeProfile('rain'));
    rainDrops.setLabScales(2.0, 2.0);
    const scaledTotal = rainDrops.getStats().total;
    expect(scaledTotal).toBeGreaterThan(10);

    // Step simulation long enough for sliding gravity droplets to encounter neighbors and coalesce
    for (let i = 0; i < 240; i += 1) {
      rainDrops.update(0.05, false);
    }

    const statsAfter = rainDrops.getStats();
    expect(statsAfter.mergesExecuted).toBeGreaterThan(0);
  });

  it('displaces rim droplets along wipe strokes and relaxes them during refog', () => {
    const drops = new DropletSystem(800, 600, getGlassModeProfile('mist'));
    const before = drops.getStats().total;

    drops.displaceAlongStroke(200, 200, 420, 260, 11);
    const afterStroke = drops.getStats().total;
    expect(afterStroke).toBeGreaterThanOrEqual(before);

    // Nucleate vapor droplets in palm wave and relax wipe-rim beads across 2.5s
    drops.nucleateInWave(400, 300, 350, 0.25);
    for (let i = 0; i < 40; i += 1) {
      drops.relaxRimAccumulation(0.06);
    }
    expect(drops.getStats().total).toBeGreaterThan(0);
  });

  it('respects reducedMotion flag without throwing or resetting droplet counts', () => {
    const drops = new DropletSystem(800, 600, getGlassModeProfile('rain'));
    const initial = drops.getStats().total;
    drops.update(0.033, true);
    expect(drops.getStats().total).toBe(initial);
  });
});
