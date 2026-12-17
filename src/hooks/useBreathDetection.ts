import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { BreathDetector, MicrophoneError } from '@/features/audio/breathDetector';
import type {
  BreathDetectionSettings,
  BreathTrackingSnapshot,
} from '@/features/audio/types';
import type { GlassEngine } from '@/features/glass/GlassEngine';

const DEFAULT_BREATH_SETTINGS: BreathDetectionSettings = {
  sensitivity: 0.65,
  decayMs: 450,
};

const INITIAL_BREATH_SNAPSHOT: BreathTrackingSnapshot = {
  status: 'idle',
  errorMessage: null,
  isCalibrating: false,
  isBreathCandidate: false,
  isBlowing: false,
  condensationActive: false,
  breathIntensity: 0,
  airflowLevel: 0,
  rmsLevel: 0,
  noiseFloorRms: 0.008,
  triggerThreshold: 0.016,
};

declare global {
  interface Window {
    __FUFU_BREATH_DIAGNOSTICS__?: () => BreathTrackingSnapshot;
  }
}

export function useBreathDetection(engineRef: RefObject<GlassEngine | null>) {
  const detectorRef = useRef<BreathDetector | null>(null);
  const rafRef = useRef<number | null>(null);
  const calTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  const [snapshot, setSnapshot] = useState<BreathTrackingSnapshot>(INITIAL_BREATH_SNAPSHOT);
  const [settings, setSettings] = useState<BreathDetectionSettings>(DEFAULT_BREATH_SETTINGS);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const snapshotRef = useRef<BreathTrackingSnapshot>(INITIAL_BREATH_SNAPSHOT);
  snapshotRef.current = snapshot;

  const lastSampleTimeRef = useRef(0);
  const lastUiSyncRef = useRef(0);
  const lastDiscreteRef = useRef('');

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const stopMicrophone = useCallback(() => {
    stopLoop();
    if (calTimerRef.current !== null) {
      window.clearTimeout(calTimerRef.current);
      calTimerRef.current = null;
    }
    detectorRef.current?.stop();
    engineRef.current?.setBreathRefogIntensity(0);

    if (isMountedRef.current) {
      setSnapshot(INITIAL_BREATH_SNAPSHOT);
    }
  }, [engineRef, stopLoop]);

  const startLoop = useCallback(() => {
    stopLoop();
    lastSampleTimeRef.current = performance.now();

    const tick = (now: number) => {
      const detector = detectorRef.current;
      if (!detector || !detector.isActive()) return;

      const dtMs = Math.min(80, Math.max(4, now - lastSampleTimeRef.current));
      lastSampleTimeRef.current = now;

      const sample = detector.sample(
        dtMs,
        settingsRef.current.sensitivity,
        settingsRef.current.decayMs,
      );

      engineRef.current?.setBreathRefogIntensity(sample.breathIntensity);

      const discreteKey = `${sample.isBreathCandidate}:${sample.isBlowing}:${sample.condensationActive}`;
      if (
        discreteKey !== lastDiscreteRef.current ||
        now - lastUiSyncRef.current >= 85
      ) {
        lastDiscreteRef.current = discreteKey;
        lastUiSyncRef.current = now;
        const nextSnap: BreathTrackingSnapshot = {
          status: 'active',
          errorMessage: null,
          isCalibrating: detector.isActive() ? snapshotRef.current.isCalibrating : false,
          isBreathCandidate: sample.isBreathCandidate,
          isBlowing: sample.isBlowing,
          condensationActive: sample.condensationActive,
          breathIntensity: sample.breathIntensity,
          airflowLevel: sample.airflowLevel,
          rmsLevel: sample.rms,
          noiseFloorRms: sample.noiseFloorRms,
          triggerThreshold: sample.triggerThreshold,
        };
        snapshotRef.current = nextSnap;
        setSnapshot(nextSnap);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [engineRef, stopLoop]);

  const calibrateBaseline = useCallback(() => {
    const detector = detectorRef.current;
    if (!detector || !detector.isActive()) return;

    if (calTimerRef.current !== null) {
      window.clearTimeout(calTimerRef.current);
    }

    detector.beginCalibration();
    setSnapshot((prev) => ({ ...prev, isCalibrating: true }));

    calTimerRef.current = window.setTimeout(() => {
      const floor = detector.finishCalibration();
      calTimerRef.current = null;
      if (isMountedRef.current) {
        setSnapshot((prev) => ({
          ...prev,
          isCalibrating: false,
          noiseFloorRms: floor,
        }));
      }
    }, 750);
  }, []);

  const startMicrophone = useCallback(async () => {
    if (!detectorRef.current) {
      detectorRef.current = new BreathDetector();
    }

    setSnapshot({
      ...INITIAL_BREATH_SNAPSHOT,
      status: 'requesting-permission',
    });

    try {
      await detectorRef.current.start();
      if (!isMountedRef.current) {
        detectorRef.current.stop();
        return;
      }

      setSnapshot({
        ...INITIAL_BREATH_SNAPSHOT,
        status: 'active',
        noiseFloorRms: detectorRef.current.getNoiseFloor(),
      });

      startLoop();
      calibrateBaseline();
    } catch (error) {
      detectorRef.current.stop();
      stopLoop();
      if (!isMountedRef.current) return;

      if (error instanceof MicrophoneError) {
        setSnapshot({
          ...INITIAL_BREATH_SNAPSHOT,
          status: error.status,
          errorMessage: error.message,
        });
      } else {
        setSnapshot({
          ...INITIAL_BREATH_SNAPSHOT,
          status: 'error',
          errorMessage: 'Unable to start microphone breath detection.',
        });
      }
    }
  }, [calibrateBaseline, startLoop, stopLoop]);

  const toggleMicrophone = useCallback(() => {
    if (
      snapshot.status === 'active' ||
      snapshot.status === 'requesting-permission'
    ) {
      stopMicrophone();
    } else {
      void startMicrophone();
    }
  }, [snapshot.status, startMicrophone, stopMicrophone]);

  const updateBreathSetting = useCallback(
    <K extends keyof BreathDetectionSettings>(
      key: K,
      value: BreathDetectionSettings[K],
    ) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  useEffect(() => {
    isMountedRef.current = true;
    window.__FUFU_BREATH_DIAGNOSTICS__ = () => snapshotRef.current;
    return () => {
      isMountedRef.current = false;
      delete window.__FUFU_BREATH_DIAGNOSTICS__;
      stopLoop();
      if (calTimerRef.current !== null) {
        window.clearTimeout(calTimerRef.current);
      }
      detectorRef.current?.stop();
    };
  }, [stopLoop]);

  return {
    snapshot,
    settings,
    startMicrophone,
    stopMicrophone,
    toggleMicrophone,
    calibrateBaseline,
    updateBreathSetting,
  };
}
