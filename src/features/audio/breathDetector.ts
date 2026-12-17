import type { MicrophoneLifecycleStatus } from './types';

export class MicrophoneError extends Error {
  public readonly status: Extract<
    MicrophoneLifecycleStatus,
    'permission-denied' | 'unavailable' | 'error'
  >;

  constructor(
    status: Extract<MicrophoneLifecycleStatus, 'permission-denied' | 'unavailable' | 'error'>,
    message: string,
  ) {
    super(message);
    this.status = status;
  }
}

export interface BreathAnalysisSample {
  rms: number;
  triggerThreshold: number;
  noiseFloorRms: number;
  airflowLevel: number;
  breathIntensity: number;
  isBreathCandidate: boolean;
  isBlowing: boolean;
  condensationActive: boolean;
}

export interface BreathFrameClassification {
  rms: number;
  crestFactor: number;
  spectralSpread: number;
  peakToAvgRatio: number;
  triggerThreshold: number;
  airflowLevel: number;
  isBreathCandidate: boolean;
}

/**
 * Analyzes one time+frequency audio buffer against turbulent airflow characteristics
 * while rejecting speech harmonics, short keyboard clicks/impulses, and steady ambient hum.
 * Note: microphone acoustic analysis is only an audio proxy for breath airflow.
 */
export function classifyBreathAudioFrame(
  timeBuffer: Float32Array,
  freqBuffer: Uint8Array,
  sampleRate: number,
  noiseFloorRms: number,
  sensitivity: number,
  fftSize = timeBuffer.length,
): BreathFrameClassification {
  let mean = 0;
  for (let i = 0; i < timeBuffer.length; i += 1) {
    mean += timeBuffer[i];
  }
  mean /= Math.max(1, timeBuffer.length);

  let sumSq = 0;
  let peakAbs = 0;
  for (let i = 0; i < timeBuffer.length; i += 1) {
    const v = timeBuffer[i] - mean;
    const abs = Math.abs(v);
    if (abs > peakAbs) peakAbs = abs;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, timeBuffer.length));
  const crestFactor = rms > 1e-5 ? peakAbs / rms : 10;

  // Broadband turbulent blowing spans sub-bass capsule wind rumble (~60 Hz) through rushing air (~3200 Hz)
  const hzPerBin = sampleRate / Math.max(256, fftSize);
  const minBin = Math.max(1, Math.floor(60 / hzPerBin));
  const maxBin = Math.min(freqBuffer.length - 1, Math.ceil(3200 / hzPerBin));

  let bandSum = 0;
  let bandMax = 0;
  const binCount = Math.max(1, maxBin - minBin + 1);

  for (let b = minBin; b <= maxBin; b += 1) {
    const mag = freqBuffer[b];
    bandSum += mag;
    if (mag > bandMax) bandMax = mag;
  }

  // Adaptive active-bin floor ensures quiet laptop microphones aren't dropped by a hardcoded byte gate
  const activeFloor = Math.max(6, Math.min(20, bandMax * 0.14));
  let nonZeroBins = 0;
  for (let b = minBin; b <= maxBin; b += 1) {
    if (freqBuffer[b] >= activeFloor) {
      nonZeroBins += 1;
    }
  }

  const bandAvg = bandSum / binCount;
  const peakToAvgRatio = bandAvg > 1 ? bandMax / bandAvg : 10;
  const spectralSpread = nonZeroBins / binCount;

  // Check if energy is skewed purely into high-frequency click/static (> 3.2 kHz) while mid-low wind band is weak
  const highMinBin = Math.min(freqBuffer.length - 1, maxBin + 1);
  const highMaxBin = Math.min(freqBuffer.length - 1, Math.ceil(6400 / hzPerBin));
  let highSum = 0;
  const highCount = Math.max(1, highMaxBin - highMinBin + 1);
  for (let b = highMinBin; b <= highMaxBin; b += 1) {
    highSum += freqBuffer[b];
  }
  const highAvg = highSum / highCount;

  // Genuine breath turbulence fills wide bins without narrow vowel/formant harmonics or sharp percussive impulses
  const isBroadbandTurbulence =
    spectralSpread >= 0.28 &&
    peakToAvgRatio <= 5.2 &&
    crestFactor <= 5.8 &&
    bandAvg >= highAvg * 0.72;

  // Adaptive threshold: scales cleanly across both quiet laptop MEMS capsules (~0.005 RMS) and noisy rooms
  const sensFactor = Math.min(1, Math.max(0.1, sensitivity));
  const safeFloor = Math.max(0.0025, noiseFloorRms);
  const relativeGate = safeFloor * (1.55 + (1 - sensFactor) * 1.65);
  const absoluteOffset = safeFloor + (1.08 - sensFactor) * 0.018;
  const triggerThreshold = Math.max(relativeGate, absoluteOffset);

  const meterSpan = Math.max(0.035, triggerThreshold * 3.8);
  const airflowLevel = Math.min(
    1,
    Math.max(0, (rms - safeFloor * 0.55) / meterSpan),
  );

  return {
    rms,
    crestFactor,
    spectralSpread,
    peakToAvgRatio,
    triggerThreshold,
    airflowLevel,
    isBreathCandidate: rms >= triggerThreshold && isBroadbandTurbulence,
  };
}

/**
 * Local in-browser Web Audio breath detector.
 * Distinguishes sustained broadband exhalation airflow from speech harmonics and sharp impulses.
 */
export class BreathDetector {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;

  private timeBuffer: Float32Array<ArrayBuffer> | null = null;
  private freqBuffer: Uint8Array<ArrayBuffer> | null = null;

  private noiseFloorRms = 0.008;
  private sustainedBreathMs = 0;
  private wasBlowing = false;
  private cooldownRemainingMs = 0;
  private currentIntensity = 0;

  private isCalibrating = false;
  private calibrationSamples: number[] = [];

  public isActive(): boolean {
    return Boolean(
      this.stream &&
        this.analyser &&
        this.stream.getAudioTracks().some((t) => t.readyState === 'live'),
    );
  }

  public getNoiseFloor(): number {
    return this.noiseFloorRms;
  }

  public async start(): Promise<void> {
    this.stop();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      throw new MicrophoneError(
        'unavailable',
        'Microphone access is unavailable in this browser or requires HTTPS / localhost.',
      );
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (error) {
      throw this.classifyError(error);
    }

    this.stream = stream;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.55;

      source.connect(analyser);

      this.audioCtx = ctx;
      this.sourceNode = source;
      this.analyser = analyser;
      this.timeBuffer = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      this.freqBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.sustainedBreathMs = 0;
      this.wasBlowing = false;
      this.cooldownRemainingMs = 0;
      this.currentIntensity = 0;
    } catch {
      this.stop();
      throw new MicrophoneError(
        'error',
        'Microphone connected, but Web Audio analysis could not initialize.',
      );
    }
  }

  public beginCalibration(): void {
    this.isCalibrating = true;
    this.calibrationSamples = [];
  }

  public finishCalibration(): number {
    this.isCalibrating = false;
    if (this.calibrationSamples.length > 0) {
      const sorted = [...this.calibrationSamples].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length * 0.5)];
      this.noiseFloorRms = Math.min(0.08, Math.max(0.0025, median * 1.25));
    }
    this.calibrationSamples = [];
    return this.noiseFloorRms;
  }

  public sample(
    dtMs: number,
    sensitivity: number,
    decayMs: number,
  ): BreathAnalysisSample {
    if (!this.analyser || !this.timeBuffer || !this.freqBuffer || !this.audioCtx) {
      return {
        rms: 0,
        triggerThreshold: this.noiseFloorRms,
        noiseFloorRms: this.noiseFloorRms,
        airflowLevel: 0,
        breathIntensity: 0,
        isBreathCandidate: false,
        isBlowing: false,
        condensationActive: false,
      };
    }

    this.analyser.getFloatTimeDomainData(this.timeBuffer);
    this.analyser.getByteFrequencyData(this.freqBuffer);

    const frame = classifyBreathAudioFrame(
      this.timeBuffer,
      this.freqBuffer,
      this.audioCtx.sampleRate || 48000,
      this.noiseFloorRms,
      sensitivity,
      this.analyser.fftSize,
    );

    if (this.isCalibrating) {
      this.calibrationSamples.push(frame.rms);
    }

    if (this.cooldownRemainingMs > 0) {
      this.cooldownRemainingMs = Math.max(0, this.cooldownRemainingMs - dtMs);
    }

    const instantBreathDetected =
      !this.isCalibrating &&
      this.cooldownRemainingMs === 0 &&
      frame.isBreathCandidate;

    if (instantBreathDetected) {
      this.sustainedBreathMs = Math.min(460, this.sustainedBreathMs + dtMs);
    } else {
      this.sustainedBreathMs = Math.max(0, this.sustainedBreathMs - dtMs * 1.45);
    }

    // Asymmetric onset (>=130ms) & release (<70ms) hysteresis + cooldown after stop
    const isBlowing = this.wasBlowing
      ? this.sustainedBreathMs >= 70 && !this.isCalibrating
      : this.sustainedBreathMs >= 130;

    if (this.wasBlowing && !isBlowing) {
      this.cooldownRemainingMs = 160;
    }
    this.wasBlowing = isBlowing;

    if (isBlowing) {
      const span = Math.max(0.025, frame.triggerThreshold * 2.4);
      const excess = Math.min(1, (frame.rms - frame.triggerThreshold) / span + 0.34);
      const targetIntensity = Math.min(1, Math.max(0.32, excess));
      const riseAlpha = Math.min(1, dtMs / 110);
      this.currentIntensity += (targetIntensity - this.currentIntensity) * riseAlpha;
    } else {
      const safeDecay = Math.max(120, decayMs);
      const decayStep = dtMs / safeDecay;
      this.currentIntensity = Math.max(0, this.currentIntensity * (1 - decayStep));
      if (this.currentIntensity < 0.02) {
        this.currentIntensity = 0;
      }
    }

    // Gentle passive room noise tracking only during clear silence
    if (!this.isCalibrating && !isBlowing && !frame.isBreathCandidate && frame.rms > 0.0005) {
      const targetFloor = Math.min(0.08, Math.max(0.0025, frame.rms * 1.15));
      this.noiseFloorRms += (targetFloor - this.noiseFloorRms) * Math.min(0.03, (dtMs / 1000) * 0.12);
    }

    return {
      rms: frame.rms,
      triggerThreshold: frame.triggerThreshold,
      noiseFloorRms: this.noiseFloorRms,
      airflowLevel: frame.airflowLevel,
      breathIntensity: this.currentIntensity,
      isBreathCandidate: frame.isBreathCandidate,
      isBlowing,
      condensationActive: this.currentIntensity > 0.04,
    };
  }

  public stop(): void {
    this.isCalibrating = false;
    this.calibrationSamples = [];
    this.sustainedBreathMs = 0;
    this.wasBlowing = false;
    this.cooldownRemainingMs = 0;
    this.currentIntensity = 0;

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.sourceNode = null;
    }

    this.analyser = null;
    this.timeBuffer = null;
    this.freqBuffer = null;

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      this.stream = null;
    }

    if (this.audioCtx) {
      try {
        void this.audioCtx.close();
      } catch {
        // Ignore close errors
      }
      this.audioCtx = null;
    }
  }

  private classifyError(error: unknown): MicrophoneError {
    if (error instanceof DOMException) {
      if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
        return new MicrophoneError(
          'permission-denied',
          'Microphone permission was denied. You can still use Manual Refog or Breath tool.',
        );
      }
      if (
        error.name === 'NotFoundError' ||
        error.name === 'DevicesNotFoundError' ||
        error.name === 'OverconstrainedError'
      ) {
        return new MicrophoneError(
          'unavailable',
          'No microphone device was detected. Use Manual Refog or the Breath tool instead.',
        );
      }
      if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
        return new MicrophoneError(
          'error',
          'Microphone is currently busy or locked by another application.',
        );
      }
    }

    return new MicrophoneError(
      'error',
      'Unable to access microphone. Check browser permissions or use Manual Refog.',
    );
  }
}
