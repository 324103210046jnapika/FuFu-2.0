export type GestureProviderState = 'stage2-standby' | 'permission-pending' | 'ready' | 'unavailable';

export type CameraLifecycleStatus =
  | 'idle'
  | 'requesting-permission'
  | 'loading-model'
  | 'active'
  | 'permission-denied'
  | 'unavailable'
  | 'error';

export type DetectedGestureType =
  | 'none'
  | 'wipe'
  | 'pinch'
  | 'palm-hold'
  | 'palm-refog'
  | 'two-hand';

export type TrackingPipelineState =
  | 'idle'
  | 'searching'
  | 'hand-detected'
  | 'wiping'
  | 'pinch'
  | 'palm-arming'
  | 'palm-refog'
  | 'two-hand'
  | 'size-control'
  | 'hand-lost';

export type DualHandSizeState = 'idle' | 'confirming' | 'active' | 'cancelled';

export type SingleHandPenState = 'DRAWING' | 'PEN_LIFTED' | 'TRACKING_LOST';

export type DualHandSizeTarget = 'brush' | 'text';

export type DualHandSizeCancelReason =
  | 'none'
  | 'released'
  | 'tracking-lost'
  | 'one-hand-only'
  | 'low-confidence'
  | 'invalid-geometry';

export interface DualHandSizeSnapshot {
  state: DualHandSizeState;
  target: DualHandSizeTarget;
  statusLabel: string;
  hintLabel: string;
  confirmProgress: number; // 0 .. 1 during 400ms confirmation
  currentSizePx: number;
  baselineSizePx: number;
  minSizePx: number;
  maxSizePx: number;
  unit: 'px';
  pinchPointA: Point2D | null;
  pinchPointB: Point2D | null;
  lastCancelReason: DualHandSizeCancelReason;
}

export type PalmRefogPermissionState = 'unasked' | 'granted' | 'declined';

export type PalmRefogState =
  | 'permission-disabled'
  | 'permission-prompt'
  | 'ready'
  | 'awaiting-release'
  | 'palm-detected'
  | 'confirming'
  | 'refogging'
  | 'cancelled';

export type PalmRefogCancelReason =
  | 'none'
  | 'palm-closed'
  | 'gesture-changed'
  | 'hand-lost'
  | 'permission-disabled'
  | 'permission-declined'
  | 'conflicting-action';

export interface PalmRefogSnapshot {
  permissionState: PalmRefogPermissionState;
  permissionEnabled: boolean;
  state: PalmRefogState;
  statusLabel: string;
  detailLabel: string;
  countdownProgress: number;
  remainingMs: number;
  awaitingPalmRelease: boolean;
  completedRefogCount: number;
  lastCancelReason: PalmRefogCancelReason;
}

export type HandednessLabel = 'Left' | 'Right' | 'Unknown';

export interface HandLandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface GestureFrame {
  timestamp: number;
  detectedHands: number;
  primaryPinchStrength: number;
  palmSpread: number;
  landmarks: HandLandmarkPoint[];
}

export interface TrackedHand {
  index: number;
  handedness: HandednessLabel;
  confidence: number;
  landmarks: HandLandmarkPoint[];
  rawLandmarks: HandLandmarkPoint[];
  indexTip: HandLandmarkPoint;
  rawTip: HandLandmarkPoint;
  palmCenter: HandLandmarkPoint;
  rawPalmCenter: HandLandmarkPoint;
  videoAspect: number;
  gesture: Exclude<DetectedGestureType, 'two-hand'>;
  transitionReason: string;
  pinchDistanceNorm: number;
  isPinching: boolean;
  palmHoldProgress: number;
  isPalmRefogging: boolean;
}

export interface GestureCalibrationSettings {
  mirrorPreview: boolean;
  showSkeleton: boolean;
  showFingertipGuide: boolean;
  smoothing: number;          // 0.2 (very smooth) .. 0.85 (ultra responsive)
  wipeRadiusScale: number;    // 0.75 .. 1.35 fingertip wipe width multiplier
  pinchThreshold: number;     // 0.24 .. 0.48 normalized distance
  sensitivityPadding: number; // 0.04 .. 0.20 margin crop for comfortable corner reach
  centerOffset: { x: number; y: number };
}

export interface TrackingDiagnosticsSnapshot {
  cameraFps: number;
  detectionFps: number;
  inferenceMs: number;
  avgInferenceMs: number;
  updateIntervalMs: number;
  pipelineLatencyMs: number;
  confidence: number;
  droppedCameraFrames: number | null;
  skippedFrames: number;
  processedFrames: number;
  rawTip: Point2D | null;
  filteredTip: Point2D | null;
  rawPalm: Point2D | null;
  filteredPalm: Point2D | null;
  canvasCoords: Point2D | null;
  gestureState: TrackingPipelineState;
  transitionReason: string;
  strokeActive: boolean;
  strokeBreakReason: string;
}

export interface GestureTrackingSnapshot {
  status: CameraLifecycleStatus;
  errorMessage: string | null;
  detectedHandsCount: number;
  primaryGesture: DetectedGestureType;
  pipelineState: TrackingPipelineState;
  primaryConfidence: number;
  isPinching: boolean;
  isPaused: boolean;
  penState?: SingleHandPenState;
  palmHoldProgress: number;
  isPalmRefogging: boolean;
  palmRefog: PalmRefogSnapshot;
  dualHandSize?: DualHandSizeSnapshot;
  hands: TrackedHand[];
  detectionFps: number;
  diagnostics?: TrackingDiagnosticsSnapshot;
}

export interface GestureTrackerAdapter {
  readonly id: string;
  readonly state: GestureProviderState;
  initialize(): Promise<void>;
  dispose(): void;
}
