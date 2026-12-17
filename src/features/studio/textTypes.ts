export type GlassTextFont = 'display' | 'sans';
export type GlassTextAlign = 'left' | 'center' | 'right';
export type GlassTextTone = 'charcoal' | 'ivory';

export interface GlassTextItem {
  id: string;
  content: string;
  xNorm: number;      // 0.08 .. 0.92 canvas-relative horizontal center/anchor
  yNorm: number;      // 0.08 .. 0.92 canvas-relative vertical baseline center
  fontSizePx: number; // 12 .. 120 px
  fontFamily: GlassTextFont;
  align: GlassTextAlign;
  tone: GlassTextTone;
}

export const TEXT_SIZE_MIN_PX = 12;
export const TEXT_SIZE_MAX_PX = 120;
export const TEXT_SIZE_DEFAULT_PX = 42;

export const BRUSH_SIZE_MIN_PX = 3;
export const BRUSH_SIZE_MAX_PX = 36;
export const BRUSH_SIZE_DEFAULT_PX = 11;

export function clampBrushSizePx(px: number): number {
  if (!Number.isFinite(px)) return BRUSH_SIZE_DEFAULT_PX;
  return Math.round(Math.min(BRUSH_SIZE_MAX_PX, Math.max(BRUSH_SIZE_MIN_PX, px)));
}

export function clampTextSizePx(px: number): number {
  if (!Number.isFinite(px)) return TEXT_SIZE_DEFAULT_PX;
  return Math.round(Math.min(TEXT_SIZE_MAX_PX, Math.max(TEXT_SIZE_MIN_PX, px)));
}
