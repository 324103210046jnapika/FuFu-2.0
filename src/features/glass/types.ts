import type { BackgroundState } from '@/features/backgrounds/types';
import type { CreativeModeId, StudioToolId } from '@/types/studio';

export type GlassRenderBackend = 'placeholder' | 'canvas2d' | 'webgl2';

export interface GlassSurfaceConfig {
  mode: CreativeModeId;
  fogOpacity: number;
  condensationIntensity: number;
  dropletAmountScale: number;
  dropletMotionScale: number;
  surfaceGrain: number;
  specularIntensity: number;
  condensationRecoveryRate: number;
  wipeRadiusScale: number;
  reducedMotion: boolean;
  activeTool: StudioToolId;
  background: BackgroundState;
}

export interface GlassPointerSample {
  x: number;
  y: number;
  pressure: number;
  radius: number;
  tool: StudioToolId;
  timestamp: number;
}

export interface GlassModeProfile {
  id: CreativeModeId;
  substrateTop: string;
  substrateBottom: string;
  ambientGlowColor: string;
  ambientSecondaryColor: string;
  fogTintRgb: [number, number, number];
  fogShadowRgb: [number, number, number];
  frostEdgeRgb: [number, number, number];
  specularAlpha: number;
  regenMultiplier: number;
  dropletDensity: number;
  dropletSlideRatio: number;
  dropletSpeedRange: [number, number];
  coalescenceRate: number;
  gravityThresholdRadius: number;
  trailStrength: number;
  edgeFrostStrength: number;
  opticalBlurStrength: number;
}

export interface GlassSimulationEngine {
  readonly backend: GlassRenderBackend;
  mount(container: HTMLElement, config: GlassSurfaceConfig): void;
  updateConfig(config: Partial<GlassSurfaceConfig>): void;
  pushSample(sample: GlassPointerSample): void;
  clearSurface(): void;
  resetCondensation(): void;
  unmount(): void;
}
