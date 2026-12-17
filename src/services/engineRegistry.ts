import type { AudioProviderState } from '@/features/audio/types';
import type { GestureProviderState } from '@/features/gestures/types';
import type { GlassRenderBackend } from '@/features/glass/types';

export interface EngineCapabilitiesSnapshot {
  glassBackend: GlassRenderBackend;
  gestureState: GestureProviderState;
  audioState: AudioProviderState;
  stageLabel: string;
}

/**
 * Central registry describing active studio capabilities:
 * Canvas 2D Photo Reveal Engine, MediaPipe Hand Landmarker, and Web Audio Breath Detector.
 */
export function getEngineCapabilities(
  gestureState: GestureProviderState = 'ready',
  audioState: AudioProviderState = 'ready',
): EngineCapabilitiesSnapshot {
  return {
    glassBackend: 'canvas2d',
    gestureState,
    audioState,
    stageLabel: 'FuFu 2.0 · Photo Reveal & Breath Studio',
  };
}
