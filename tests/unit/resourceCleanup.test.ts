import { describe, expect, it, vi } from 'vitest';
import { BreathDetector } from '@/features/audio/breathDetector';
import { CameraManager } from '@/features/gestures/cameraManager';
import { HandTracker } from '@/features/gestures/handTracker';

describe('Camera, Audio, and Landmarker resource cleanup', () => {
  it('stops all camera MediaStream tracks and clears video srcObject on stop()', async () => {
    const stopTrack = vi.fn();
    const fakeStream = {
      getVideoTracks: () => [{ readyState: 'live', stop: stopTrack }],
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;

    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    Object.defineProperty(globalThis.navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    const video = document.createElement('video');
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    Object.defineProperty(video, 'videoWidth', { configurable: true, value: 640 });
    video.play = vi.fn().mockResolvedValue(undefined);
    video.pause = vi.fn();

    const cam = new CameraManager();
    await cam.start(video);
    vi.mocked(video.pause).mockClear();
    expect(cam.isActive()).toBe(true);
    expect(video.srcObject).toBe(fakeStream);

    cam.stop(video);
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(video.pause).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
    expect(cam.getStream()).toBeNull();
  });

  it('stops microphone MediaStream tracks, disconnects source, and closes AudioContext on stop()', async () => {
    const stopAudioTrack = vi.fn();
    const fakeStream = {
      getAudioTracks: () => [{ readyState: 'live', stop: stopAudioTrack }],
      getTracks: () => [{ stop: stopAudioTrack }],
    } as unknown as MediaStream;

    Object.defineProperty(globalThis.navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue(fakeStream) },
    });

    const disconnect = vi.fn();
    const connect = vi.fn();
    const closeCtx = vi.fn().mockResolvedValue(undefined);
    const OriginalAudioContext = globalThis.AudioContext;

    class MockAudioContext {
      public state = 'running';
      public sampleRate = 48000;
      public resume = vi.fn().mockResolvedValue(undefined);
      public close = closeCtx;
      public createMediaStreamSource = vi.fn(() => ({ connect, disconnect }));
      public createAnalyser = vi.fn(() => ({
        fftSize: 1024,
        frequencyBinCount: 512,
        smoothingTimeConstant: 0.55,
        getFloatTimeDomainData: vi.fn(),
        getByteFrequencyData: vi.fn(),
      }));
    }

    globalThis.AudioContext = MockAudioContext as unknown as typeof AudioContext;

    try {
      const detector = new BreathDetector();
      await detector.start();
      expect(detector.isActive()).toBe(true);

      detector.stop();
      expect(stopAudioTrack).toHaveBeenCalledTimes(1);
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(closeCtx).toHaveBeenCalledTimes(1);
      expect(detector.isActive()).toBe(false);
    } finally {
      globalThis.AudioContext = OriginalAudioContext;
    }
  });

  it('closes MediaPipe landmarker and resets slots cleanly on HandTracker.dispose()', () => {
    const tracker = new HandTracker();
    const closeSpy = vi.fn();
    (tracker as unknown as { landmarker: { close: () => void } }).landmarker = {
      close: closeSpy,
    };

    expect(tracker.isLoaded()).toBe(true);
    tracker.dispose();
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(tracker.isLoaded()).toBe(false);
  });
});
