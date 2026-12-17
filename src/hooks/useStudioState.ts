import { useCallback, useRef, useState } from 'react';
import { processUploadedPhoto } from '@/features/backgrounds/imageLoader';
import { BACKGROUND_PRESETS } from '@/features/backgrounds/presets';
import type { BackgroundFitMode, BackgroundState } from '@/features/backgrounds/types';
import { processUploadedVideo } from '@/features/backgrounds/videoLoader';
import {
  createCustomPresetFromSettings,
  loadCustomAtmospherePresets,
  parsePresetJson,
  persistCustomAtmospherePresets,
  type CustomAtmospherePreset,
} from '@/features/creative/customPresets';
import { getCreativeMode } from '@/features/creative/modes';
import type {
  CreativeModeId,
  StudioCanvasStatus,
  StudioSettings,
  StudioToolId,
} from '@/types/studio';

function getInitialReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const DEFAULT_PRESET = BACKGROUND_PRESETS[0];

const DEFAULT_BACKGROUND: BackgroundState = {
  source: 'preset',
  presetId: DEFAULT_PRESET.id,
  name: DEFAULT_PRESET.name,
  imageUrl: DEFAULT_PRESET.imageUrl,
  fit: 'cover',
  offsetX: 0,
  offsetY: 0,
  scale: 1,
};

const DEFAULT_SETTINGS: StudioSettings = {
  fogOpacity: 0.72,
  condensationIntensity: 0.75,
  dropletAmountScale: 1.0,
  dropletMotionScale: 1.0,
  regenerationRate: 0.15,
  surfaceGrain: 0.38,
  specularIntensity: 0.7,
  reducedMotion: getInitialReducedMotion(),
  showGuidance: true,
  showTelemetry: false,
};

export function useStudioState() {
  const [activeMode, setActiveMode] = useState<CreativeModeId>('mist');
  const lastFogModeRef = useRef<Exclude<CreativeModeId, 'clear'>>('mist');
  const [activeTool, setActiveTool] = useState<StudioToolId>('wipe');
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);
  const [background, setBackground] = useState<BackgroundState>(DEFAULT_BACKGROUND);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [customPresets, setCustomPresets] = useState<CustomAtmospherePreset[]>(() =>
    loadCustomAtmospherePresets(),
  );
  const [activeCustomPresetId, setActiveCustomPresetId] = useState<string | null>(null);
  const [canvasStatus, setCanvasStatus] = useState<StudioCanvasStatus>({
    isCleared: false,
    clearCount: 0,
    resetCount: 0,
    refillCount: 0,
    revealPercent: 0,
    revision: 1,
    lastActionLabel: 'Condensation active',
  });

  const updateSetting = useCallback(
    <K extends keyof StudioSettings>(key: K, value: StudioSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const clearCanvas = useCallback(() => {
    setCanvasStatus((prev) => ({
      ...prev,
      isCleared: true,
      clearCount: prev.clearCount + 1,
      revealPercent: 100,
      revision: prev.revision + 1,
      lastActionLabel: 'Glass cleared',
    }));
  }, []);

  const resetCanvas = useCallback(() => {
    if (activeMode === 'clear') {
      const restoreMode = lastFogModeRef.current;
      const meta = getCreativeMode(restoreMode);
      setActiveMode(restoreMode);
      setSettings((prev) => ({
        ...prev,
        fogOpacity: meta.defaultFogOpacity,
        regenerationRate: meta.defaultRegenRate,
        surfaceGrain: meta.defaultGrain,
      }));
    }

    setCanvasStatus((prev) => ({
      ...prev,
      isCleared: false,
      resetCount: prev.resetCount + 1,
      revealPercent: 0,
      revision: prev.revision + 1,
      lastActionLabel: 'Condensation restored',
    }));
  }, [activeMode]);

  const refillFog = useCallback(() => {
    setCanvasStatus((prev) => ({
      ...prev,
      isCleared: false,
      refillCount: prev.refillCount + 1,
      revision: prev.revision + 1,
      lastActionLabel: 'Refilling fog',
    }));
  }, []);

  const setRevealPercent = useCallback((percent: number) => {
    setCanvasStatus((prev) => {
      if (prev.revealPercent === percent) return prev;
      return {
        ...prev,
        revealPercent: percent,
        isCleared: percent >= 99,
      };
    });
  }, []);

  const selectMode = useCallback((mode: CreativeModeId) => {
    if (mode !== 'clear') {
      lastFogModeRef.current = mode;
    }
    const meta = getCreativeMode(mode);
    setActiveMode(mode);
    setActiveCustomPresetId(null);
    setSettings((prev) => ({
      ...prev,
      fogOpacity: meta.defaultFogOpacity,
      condensationIntensity: DEFAULT_SETTINGS.condensationIntensity,
      dropletAmountScale: DEFAULT_SETTINGS.dropletAmountScale,
      dropletMotionScale: DEFAULT_SETTINGS.dropletMotionScale,
      regenerationRate: meta.defaultRegenRate,
      surfaceGrain: meta.defaultGrain,
    }));
    setCanvasStatus((prev) => ({
      ...prev,
      isCleared: mode === 'clear',
      revision: prev.revision + 1,
      lastActionLabel: `Atmosphere: ${meta.name}`,
    }));
  }, []);

  const selectPresetBackground = useCallback((presetId: string) => {
    const preset = BACKGROUND_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setUploadError(null);
    setBackground((prev) => ({
      ...prev,
      source: 'preset',
      presetId: preset.id,
      name: preset.name,
      imageUrl: preset.imageUrl,
      videoUrl: null,
      isVideoPlaying: false,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
    }));
  }, []);

  const removeBackground = useCallback(() => {
    setUploadError(null);
    setBackground((prev) => ({
      ...prev,
      source: 'none',
      presetId: null,
      name: 'Atmospheric Glass Only',
      imageUrl: null,
      videoUrl: null,
      isVideoPlaying: false,
    }));
  }, []);

  const updateBackgroundLayout = useCallback(
    (
      patch: Partial<
        Pick<BackgroundState, 'fit' | 'offsetX' | 'offsetY' | 'scale' | 'mirrorCamera'>
      >,
    ) => {
      setBackground((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  const setBackgroundFit = useCallback((fit: BackgroundFitMode) => {
    setBackground((prev) => ({ ...prev, fit }));
  }, []);

  const uploadPhoto = useCallback(async (file: File) => {
    setUploadError(null);
    setIsUploadingPhoto(true);
    try {
      const loaded = await processUploadedPhoto(file);
      setBackground({
        source: 'upload',
        presetId: null,
        name: loaded.name,
        imageUrl: loaded.dataUrl,
        videoUrl: null,
        isVideoPlaying: false,
        fit: 'cover',
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      });
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : 'Unable to load photograph.',
      );
    } finally {
      setIsUploadingPhoto(false);
    }
  }, []);

  const uploadVideo = useCallback(async (file: File) => {
    setUploadError(null);
    setIsUploadingPhoto(true);
    try {
      const loaded = await processUploadedVideo(file);
      setBackground({
        source: 'video',
        presetId: null,
        name: loaded.name,
        imageUrl: null,
        videoUrl: loaded.objectUrl,
        isVideoPlaying: true,
        fit: 'cover',
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      });
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : 'Unable to load local video.',
      );
    } finally {
      setIsUploadingPhoto(false);
    }
  }, []);

  const toggleVideoPlayback = useCallback(() => {
    setBackground((prev) => {
      if (prev.source !== 'video') return prev;
      return {
        ...prev,
        isVideoPlaying: prev.isVideoPlaying === false,
      };
    });
  }, []);

  const selectLiveCameraBackground = useCallback(() => {
    setUploadError(null);
    setBackground((prev) => ({
      ...prev,
      source: 'camera',
      presetId: null,
      name: 'Live Camera Window',
      imageUrl: null,
      videoUrl: null,
      isVideoPlaying: false,
      mirrorCamera: prev.mirrorCamera ?? true,
      fit: prev.fit || 'cover',
      offsetX: 0,
      offsetY: 0,
      scale: 1,
    }));
  }, []);

  const saveCustomPreset = useCallback(
    (name: string) => {
      const nextPreset = createCustomPresetFromSettings(name, activeMode, settings);
      setCustomPresets((prev) => {
        const updated = [nextPreset, ...prev].slice(0, 12);
        persistCustomAtmospherePresets(updated);
        return updated;
      });
      setActiveCustomPresetId(nextPreset.id);
      return nextPreset;
    },
    [activeMode, settings],
  );

  const applyCustomPreset = useCallback((presetId: string) => {
    setCustomPresets((current) => {
      const found = current.find((p) => p.id === presetId);
      if (!found) return current;
      lastFogModeRef.current = found.baseMode;
      setActiveMode(found.baseMode);
      setActiveCustomPresetId(found.id);
      setSettings((prev) => ({
        ...prev,
        fogOpacity: found.fogOpacity,
        condensationIntensity: found.condensationIntensity,
        dropletAmountScale: found.dropletAmountScale,
        dropletMotionScale: found.dropletMotionScale,
        regenerationRate: found.regenerationRate,
        surfaceGrain: found.surfaceGrain,
        specularIntensity: found.specularIntensity,
      }));
      setCanvasStatus((prev) => ({
        ...prev,
        isCleared: false,
        revision: prev.revision + 1,
        lastActionLabel: `Preset: ${found.name}`,
      }));
      return current;
    });
  }, []);

  const renameCustomPreset = useCallback((presetId: string, nextName: string) => {
    const cleaned = nextName.replace(/[<>]/g, '').trim().slice(0, 32);
    if (!cleaned) return;
    setCustomPresets((prev) => {
      const updated = prev.map((p) => (p.id === presetId ? { ...p, name: cleaned } : p));
      persistCustomAtmospherePresets(updated);
      return updated;
    });
  }, []);

  const deleteCustomPreset = useCallback((presetId: string) => {
    setCustomPresets((prev) => {
      const updated = prev.filter((p) => p.id !== presetId);
      persistCustomAtmospherePresets(updated);
      return updated;
    });
    setActiveCustomPresetId((prev) => (prev === presetId ? null : prev));
  }, []);

  const importCustomPresetJson = useCallback((rawJson: string): CustomAtmospherePreset => {
    const imported = parsePresetJson(rawJson);
    setCustomPresets((prev) => {
      const updated = [imported, ...prev].slice(0, 12);
      persistCustomAtmospherePresets(updated);
      return updated;
    });
    lastFogModeRef.current = imported.baseMode;
    setActiveMode(imported.baseMode);
    setActiveCustomPresetId(imported.id);
    setSettings((prev) => ({
      ...prev,
      fogOpacity: imported.fogOpacity,
      condensationIntensity: imported.condensationIntensity,
      dropletAmountScale: imported.dropletAmountScale,
      dropletMotionScale: imported.dropletMotionScale,
      regenerationRate: imported.regenerationRate,
      surfaceGrain: imported.surfaceGrain,
      specularIntensity: imported.specularIntensity,
    }));
    return imported;
  }, []);

  return {
    activeMode,
    activeTool,
    settings,
    background,
    uploadError,
    isUploadingPhoto,
    isSettingsOpen,
    canvasStatus,
    customPresets,
    activeCustomPresetId,
    setActiveTool,
    setIsSettingsOpen,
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
  };
}
