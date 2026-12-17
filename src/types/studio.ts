export type StudioToolId = 'wipe' | 'draw' | 'breathe' | 'inspect' | 'text';

export type CreativeModeId = 'mist' | 'frost' | 'rain' | 'heavy' | 'clear';

export type SensorReadiness = 'unconfigured' | 'standby';

export interface StudioToolDefinition {
  id: StudioToolId;
  label: string;
  shortLabel: string;
  description: string;
  shortcut: string;
  guidanceHint: string;
}

export interface StudioSettings {
  fogOpacity: number;            // 0 to 0.96
  condensationIntensity: number; // 0.2 to 1
  dropletAmountScale: number;    // 0 to 2
  dropletMotionScale: number;    // 0 to 2
  regenerationRate: number;      // 0 to 1
  surfaceGrain: number;          // 0 to 1
  specularIntensity: number;     // 0 to 1
  reducedMotion: boolean;
  showGuidance: boolean;
  showTelemetry: boolean;
}

export interface StudioCanvasStatus {
  isCleared: boolean;
  clearCount: number;
  resetCount: number;
  refillCount: number;
  revealPercent: number;
  revision: number;
  lastActionLabel: string;
}
