import type { CreativeModeId, StudioSettings } from '@/types/studio';

export interface CustomAtmospherePreset {
  id: string;
  name: string;
  baseMode: Exclude<CreativeModeId, 'clear'>;
  fogOpacity: number;
  condensationIntensity: number;
  dropletAmountScale: number;
  dropletMotionScale: number;
  regenerationRate: number;
  surfaceGrain: number;
  specularIntensity: number;
  createdAt: number;
}

const CUSTOM_PRESETS_STORAGE_KEY = 'fufu-custom-atmospheres-v1';
const MAX_CUSTOM_PRESETS = 12;
const VALID_BASE_MODES = new Set<Exclude<CreativeModeId, 'clear'>>([
  'mist',
  'frost',
  'rain',
  'heavy',
]);

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value * 100) / 100));
}

function sanitizePresetName(name: unknown): string {
  if (typeof name !== 'string') return 'Untitled Atmosphere';
  const cleaned = name.replace(/[<>]/g, '').trim().slice(0, 32);
  return cleaned || 'Untitled Atmosphere';
}

export function sanitizePresetCandidate(raw: unknown): CustomAtmospherePreset | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const baseModeRaw = obj.baseMode;
  const baseMode: Exclude<CreativeModeId, 'clear'> =
    typeof baseModeRaw === 'string' &&
    VALID_BASE_MODES.has(baseModeRaw as Exclude<CreativeModeId, 'clear'>)
      ? (baseModeRaw as Exclude<CreativeModeId, 'clear'>)
      : 'mist';

  const id =
    typeof obj.id === 'string' && /^[a-zA-Z0-9_-]{3,48}$/.test(obj.id)
      ? obj.id
      : `custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  return {
    id,
    name: sanitizePresetName(obj.name),
    baseMode,
    fogOpacity: clampNumber(obj.fogOpacity, 0.05, 0.96, 0.72),
    condensationIntensity: clampNumber(obj.condensationIntensity, 0.25, 1, 0.75),
    dropletAmountScale: clampNumber(obj.dropletAmountScale, 0, 2, 1),
    dropletMotionScale: clampNumber(obj.dropletMotionScale, 0, 2, 1),
    regenerationRate: clampNumber(obj.regenerationRate, 0, 1, 0.15),
    surfaceGrain: clampNumber(obj.surfaceGrain, 0, 1, 0.38),
    specularIntensity: clampNumber(obj.specularIntensity, 0, 1, 0.7),
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now(),
  };
}

export function loadCustomAtmospherePresets(): CustomAtmospherePreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: CustomAtmospherePreset[] = [];
    for (const item of parsed) {
      const clean = sanitizePresetCandidate(item);
      if (clean) valid.push(clean);
      if (valid.length >= MAX_CUSTOM_PRESETS) break;
    }
    return valid;
  } catch {
    return [];
  }
}

export function persistCustomAtmospherePresets(
  presets: CustomAtmospherePreset[],
): void {
  if (typeof window === 'undefined') return;
  try {
    const safeList = presets.slice(0, MAX_CUSTOM_PRESETS);
    window.localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(safeList));
  } catch {
    // Ignore quota or private-browsing storage errors
  }
}

export function createCustomPresetFromSettings(
  name: string,
  activeMode: CreativeModeId,
  settings: StudioSettings,
): CustomAtmospherePreset {
  const baseMode: Exclude<CreativeModeId, 'clear'> =
    activeMode === 'clear' ? 'mist' : activeMode;

  return {
    id: `custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: sanitizePresetName(name),
    baseMode,
    fogOpacity: clampNumber(settings.fogOpacity, 0.05, 0.96, 0.72),
    condensationIntensity: clampNumber(settings.condensationIntensity, 0.25, 1, 0.75),
    dropletAmountScale: clampNumber(settings.dropletAmountScale, 0, 2, 1),
    dropletMotionScale: clampNumber(settings.dropletMotionScale, 0, 2, 1),
    regenerationRate: clampNumber(settings.regenerationRate, 0, 1, 0.15),
    surfaceGrain: clampNumber(settings.surfaceGrain, 0, 1, 0.38),
    specularIntensity: clampNumber(settings.specularIntensity, 0, 1, 0.7),
    createdAt: Date.now(),
  };
}

export function serializePresetJson(preset: CustomAtmospherePreset): string {
  const safePayload = {
    format: 'fufu-atmosphere-preset-v1',
    name: preset.name,
    baseMode: preset.baseMode,
    fogOpacity: preset.fogOpacity,
    condensationIntensity: preset.condensationIntensity,
    dropletAmountScale: preset.dropletAmountScale,
    dropletMotionScale: preset.dropletMotionScale,
    regenerationRate: preset.regenerationRate,
    surfaceGrain: preset.surfaceGrain,
    specularIntensity: preset.specularIntensity,
  };
  return JSON.stringify(safePayload, null, 2);
}

export function parsePresetJson(rawJson: string): CustomAtmospherePreset {
  if (rawJson.length > 8192) {
    throw new Error('Preset file exceeds safe size limit (8 KB).');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON format in atmosphere preset.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Preset JSON must be an object.');
  }

  const candidate = sanitizePresetCandidate(parsed);
  if (!candidate) {
    throw new Error('Atmosphere preset fields could not be validated.');
  }
  return candidate;
}
