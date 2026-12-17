import type { CreativeModeId, StudioToolDefinition, StudioToolId } from '@/types/studio';

export interface CreativeModeMeta {
  id: CreativeModeId;
  name: string;
  shortName: string;
  subtitle: string;
  temperatureLabel: string;
  description: string;
  defaultFogOpacity: number;
  defaultRegenRate: number;
  defaultGrain: number;
  canvasTint: string;
  frostTint: string;
  specularAlpha: number;
}

export const CREATIVE_MODES: CreativeModeMeta[] = [
  {
    id: 'mist',
    name: 'Morning Mist',
    shortName: 'Mist',
    subtitle: 'Soft light condensation',
    temperatureLabel: '16°C · Soft',
    description: 'Delicate daylight vapor over the glass, revealing photography through gentle trails.',
    defaultFogOpacity: 0.72,
    defaultRegenRate: 0.15,
    defaultGrain: 0.38,
    canvasTint: 'radial-gradient(circle at 50% 42%, rgba(255, 250, 242, 0.8), rgba(226, 218, 206, 0.9) 72%)',
    frostTint: '#efeae0',
    specularAlpha: 0.22,
  },
  {
    id: 'frost',
    name: 'Winter Frost',
    shortName: 'Frost',
    subtitle: 'Dense crystalline veil',
    temperatureLabel: '−2°C · Crisp',
    description: 'Dense cool-ivory frost with crystalline micro-grain and firm condensation cover.',
    defaultFogOpacity: 0.9,
    defaultRegenRate: 0.1,
    defaultGrain: 0.78,
    canvasTint: 'radial-gradient(circle at 46% 38%, rgba(248, 252, 255, 0.8), rgba(212, 222, 232, 0.9) 74%)',
    frostTint: '#dfe8f2',
    specularAlpha: 0.26,
  },
  {
    id: 'rain',
    name: 'Rainy Window',
    shortName: 'Rain',
    subtitle: 'Moisture & water trails',
    temperatureLabel: '11°C · Humid',
    description: 'Humid pane with glistening condensation droplets and downward moisture trickles.',
    defaultFogOpacity: 0.78,
    defaultRegenRate: 0.22,
    defaultGrain: 0.45,
    canvasTint: 'radial-gradient(circle at 55% 48%, rgba(210, 218, 228, 0.85), rgba(168, 178, 190, 0.95) 70%)',
    frostTint: '#c8d1dc',
    specularAlpha: 0.2,
  },
  {
    id: 'heavy',
    name: 'Heavy Fog',
    shortName: 'Heavy',
    subtitle: 'High-coverage mist',
    temperatureLabel: '19°C · Steamed',
    description: 'Thick, richly veiled condensation that deeply obscures the photograph until wiped.',
    defaultFogOpacity: 0.95,
    defaultRegenRate: 0.28,
    defaultGrain: 0.55,
    canvasTint: 'radial-gradient(circle at 50% 45%, rgba(235, 230, 222, 0.85), rgba(196, 189, 178, 0.92) 75%)',
    frostTint: '#ddd6ca',
    specularAlpha: 0.16,
  },
  {
    id: 'clear',
    name: 'Clear Glass',
    shortName: 'Clear',
    subtitle: 'Completely transparent',
    temperatureLabel: '22°C · Clear',
    description: 'Crystal-clear architectural glass showing the full photograph with subtle edge sheen.',
    defaultFogOpacity: 0,
    defaultRegenRate: 0,
    defaultGrain: 0.1,
    canvasTint: 'radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.35), rgba(240, 235, 226, 0.4) 75%)',
    frostTint: '#ffffff',
    specularAlpha: 0.28,
  },
];

export const STUDIO_TOOLS: StudioToolDefinition[] = [
  {
    id: 'wipe',
    label: 'Wipe Fog',
    shortLabel: 'Wipe',
    description: 'Wipe condensation away to reveal the photograph beneath.',
    shortcut: '1',
    guidanceHint: 'Wipe across the glass with mouse, touch, or your index finger to reveal the photograph.',
  },
  {
    id: 'draw',
    label: 'Glass Trace',
    shortLabel: 'Trace',
    description: 'Draw crisp fine trails into the condensed surface.',
    shortcut: '2',
    guidanceHint: 'Trace fine lines with your index finger; pinch thumb and index to lift and reposition.',
  },
  {
    id: 'breathe',
    label: 'Breath Bloom',
    shortLabel: 'Breath',
    description: 'Replenish warm condensation across cleared regions.',
    shortcut: '3',
    guidanceHint: 'Drag across cleared glass—or enable Microphone Breath Detection—to refog the pane.',
  },
  {
    id: 'inspect',
    label: 'Refraction Lens',
    shortLabel: 'Inspect',
    description: 'Examine surface grain, condensation depth, and glass speculars.',
    shortcut: '4',
    guidanceHint: 'Move across the glass to shift studio lighting behind the surface.',
  },
  {
    id: 'text',
    label: 'Glass Text',
    shortLabel: 'Text',
    description: 'Place and refine typographic notes over the condensed glass.',
    shortcut: '5',
    guidanceHint:
      'Click to add or select text, drag to move, or pinch both hands to resize.',
  },
];

export function getCreativeMode(id: CreativeModeId): CreativeModeMeta {
  return CREATIVE_MODES.find((mode) => mode.id === id) ?? CREATIVE_MODES[0];
}

export function getStudioTool(id: StudioToolId): StudioToolDefinition {
  return STUDIO_TOOLS.find((tool) => tool.id === id) ?? STUDIO_TOOLS[0];
}
