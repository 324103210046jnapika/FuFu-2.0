export type BackgroundFitMode = 'cover' | 'contain';

export type BackgroundSourceType = 'preset' | 'upload' | 'video' | 'camera' | 'none';

export interface BackgroundPreset {
  id: string;
  name: string;
  subtitle: string;
  thumbnailUrl: string;
  imageUrl: string;
}

export interface BackgroundState {
  source: BackgroundSourceType;
  presetId: string | null;
  name: string;
  imageUrl: string | null;
  videoUrl?: string | null;
  isVideoPlaying?: boolean;
  mirrorCamera?: boolean;
  fit: BackgroundFitMode;
  offsetX: number; // -1 .. 1
  offsetY: number; // -1 .. 1
  scale: number;   // 1 .. 2
}
