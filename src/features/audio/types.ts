export type AudioProviderState = 'stage2-standby' | 'permission-pending' | 'ready' | 'unavailable';

export type MicrophoneLifecycleStatus =
  | 'idle'
  | 'requesting-permission'
  | 'active'
  | 'permission-denied'
  | 'unavailable'
  | 'error';

export interface BreathDetectionSettings {
  sensitivity: number; // 0.1 .. 1.0 (higher = easier to trigger)
  decayMs: number;     // 150 .. 1000 ms smooth settle after stopping breath
}

export interface BreathTrackingSnapshot {
  status: MicrophoneLifecycleStatus;
  errorMessage: string | null;
  isCalibrating: boolean;
  isBreathCandidate: boolean;
  isBlowing: boolean;
  condensationActive: boolean;
  breathIntensity: number; // 0 .. 1 smoothed refogging intensity
  airflowLevel: number;    // 0 .. 1 live mic level meter
  rmsLevel: number;        // live zero-mean waveform RMS
  noiseFloorRms: number;   // calibrated ambient room floor RMS
  triggerThreshold: number;
}

export interface AudioEnvelopeFrame {
  timestamp: number;
  rmsAmplitude: number;
  breathLikelihood: number;
  peakFrequencyHz: number;
}

export interface AudioReactiveAdapter {
  readonly id: string;
  readonly state: AudioProviderState;
  initialize(): Promise<void>;
  dispose(): void;
}
