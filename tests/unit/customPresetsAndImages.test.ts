import { beforeEach, describe, expect, it, vi } from 'vitest';
import { processUploadedPhoto } from '@/features/backgrounds/imageLoader';
import {
  createCustomPresetFromSettings,
  loadCustomAtmospherePresets,
  parsePresetJson,
  persistCustomAtmospherePresets,
  sanitizePresetCandidate,
  serializePresetJson,
} from '@/features/creative/customPresets';

describe('Custom Atmosphere Preset validation & isolation', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('clamps numeric bounds, strips unsafe angle brackets, and rejects invalid shapes', () => {
    const clean = sanitizePresetCandidate({
      name: '  <script>Winter Silk</script>  ',
      baseMode: 'invalid-mode',
      fogOpacity: 99,
      condensationIntensity: -5,
      dropletAmountScale: 4.5,
      dropletMotionScale: Number.NaN,
      regenerationRate: -1,
      surfaceGrain: 0.444,
      specularIntensity: 2,
    });

    expect(clean).not.toBeNull();
    expect(clean!.name).not.toContain('<');
    expect(clean!.name).not.toContain('>');
    expect(clean!.baseMode).toBe('mist');
    expect(clean!.fogOpacity).toBe(0.96);
    expect(clean!.condensationIntensity).toBe(0.25);
    expect(clean!.dropletAmountScale).toBe(2);
    expect(clean!.dropletMotionScale).toBe(1);
    expect(clean!.regenerationRate).toBe(0);
    expect(clean!.surfaceGrain).toBe(0.44);
    expect(clean!.specularIntensity).toBe(1);

    expect(sanitizePresetCandidate(['not-an-object'])).toBeNull();
    expect(sanitizePresetCandidate(null)).toBeNull();
  });

  it('enforces 8 KB limit on JSON import and omits photo/camera fields', () => {
    const preset = createCustomPresetFromSettings('Studio Haze', 'frost', {
      fogOpacity: 0.8,
      condensationIntensity: 0.85,
      dropletAmountScale: 1.2,
      dropletMotionScale: 0.7,
      regenerationRate: 0.2,
      surfaceGrain: 0.4,
      specularIntensity: 0.75,
      showGuidance: true,
    });

    const json = serializePresetJson(preset);
    const parsed = parsePresetJson(json);
    expect(parsed.name).toBe('Studio Haze');
    expect(parsed.baseMode).toBe('frost');

    persistCustomAtmospherePresets([parsed]);
    const loaded = loadCustomAtmospherePresets();
    expect(loaded).toHaveLength(1);
    expect(JSON.stringify(loaded)).not.toContain('data:image');

    const huge = `{"name":"huge","pad":"${'a'.repeat(9000)}"}`;
    expect(() => parsePresetJson(huge)).toThrow(/8 KB/i);
    expect(() => parsePresetJson('{bad json')).toThrow(/Invalid JSON/i);
  });
});

describe('Image upload validation & Object URL cleanup', () => {
  it('rejects unsupported MIME types and oversized (>25 MB) files without invoking URL.createObjectURL', async () => {
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');

    const badMimeFile = new File(['hello'], 'test.gif', { type: 'image/gif' });
    await expect(processUploadedPhoto(badMimeFile)).rejects.toThrow(/JPG, PNG, or WebP/i);

    const hugeFile = {
      name: 'huge.png',
      type: 'image/png',
      size: 26 * 1024 * 1024,
    } as File;
    await expect(processUploadedPhoto(hugeFile)).rejects.toThrow(/25 MB/i);

    expect(createSpy).not.toHaveBeenCalled();
  });

  it('always revokes Object URL even when image decoding fails', async () => {
    const createSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:mock-object-url');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const OriginalImage = globalThis.Image;
    class FailingImage {
      public onerror: (() => void) | null = null;
      public set src(_v: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    globalThis.Image = FailingImage as unknown as typeof Image;

    try {
      const validHeaderFile = new File(['bad-bytes'], 'broken.png', { type: 'image/png' });
      await expect(processUploadedPhoto(validHeaderFile)).rejects.toThrow(/Failed to load/i);
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(revokeSpy).toHaveBeenCalledWith('blob:mock-object-url');
    } finally {
      globalThis.Image = OriginalImage;
    }
  });
});
