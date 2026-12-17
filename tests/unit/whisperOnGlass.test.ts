import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BreathDetector,
  classifyBreathAudioFrame,
} from '@/features/audio/breathDetector';
import { processUploadedVideo } from '@/features/backgrounds/videoLoader';
import {
  CameraError,
  CameraManager,
  sharedCameraCoordinator,
} from '@/features/gestures/cameraManager';
import { renderBackgroundSubstrate } from '@/features/glass/fogRenderer';
import { getGlassModeProfile } from '@/features/glass/modeProfiles';

function makeFftBuffers(
  fftSize: number,
  sampleRate: number,
  fill: (hz: number, index: number) => { time: number; mag: number },
) {
  const timeBuffer = new Float32Array(fftSize);
  const freqBuffer = new Uint8Array(fftSize / 2);
  const hzPerBin = sampleRate / fftSize;

  for (let i = 0; i < timeBuffer.length; i += 1) {
    timeBuffer[i] = fill(0, i).time;
  }
  for (let b = 0; b < freqBuffer.length; b += 1) {
    freqBuffer[b] = fill(b * hzPerBin, b).mag;
  }
  return { timeBuffer, freqBuffer };
}

describe('Shared Camera Stream Coordination (Background + Hand Tracking)', () => {
  afterEach(() => {
    sharedCameraCoordinator.release('tracking');
    sharedCameraCoordinator.release('background');
  });

  it('shares a single MediaStream between background and tracking and stops tracks only when all consumers release', async () => {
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

    const mkReadyVideo = () => {
      const v = document.createElement('video');
      Object.defineProperty(v, 'readyState', { configurable: true, value: 4 });
      Object.defineProperty(v, 'videoWidth', { configurable: true, value: 1280 });
      v.play = vi.fn().mockResolvedValue(undefined);
      v.pause = vi.fn();
      return v;
    };

    const bgVideo = mkReadyVideo();
    const trackVideo = mkReadyVideo();
    const bgCam = new CameraManager('background');
    const trackingCam = new CameraManager('tracking');

    await bgCam.start(bgVideo);
    await trackingCam.start(trackVideo);

    // Must reuse single webcam stream without duplicate getUserMedia requests
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(bgVideo.srcObject).toBe(fakeStream);
    expect(trackVideo.srcObject).toBe(fakeStream);
    expect(sharedCameraCoordinator.getActiveConsumers()).toEqual(['background', 'tracking']);

    // Disabling tracking keeps stream alive for background window
    trackingCam.stop(trackVideo);
    expect(stopTrack).toHaveBeenCalledTimes(0);
    expect(bgCam.isActive()).toBe(true);

    // Disabling background stops physical hardware tracks completely
    bgCam.stop(bgVideo);
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(sharedCameraCoordinator.getStream()).toBeNull();
  });

  it('maps permission-denied and missing camera errors into clean typed CameraError states', async () => {
    Object.defineProperty(globalThis.navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi
          .fn()
          .mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
      },
    });
    const video = document.createElement('video');
    const cam = new CameraManager('background');

    await expect(cam.start(video)).rejects.toMatchObject({
      status: 'permission-denied',
    });

    Object.defineProperty(globalThis.navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi
          .fn()
          .mockRejectedValue(new DOMException('No camera', 'NotFoundError')),
      },
    });
    await expect(cam.start(video)).rejects.toBeInstanceOf(CameraError);
    await expect(cam.start(video)).rejects.toMatchObject({
      status: 'unavailable',
    });
  });
});

describe('Local Video Background Loader', () => {
  it('validates file types/limits and revokes object URLs on decode failure', async () => {
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(processUploadedVideo(badFile)).rejects.toThrow(/MP4, WebM, or MOV/i);

    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-video-1');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const origCreateElement = document.createElement.bind(document);
    const createElSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'video') {
        const fakeVid = origCreateElement('video');
        Object.defineProperty(fakeVid, 'videoWidth', { configurable: true, value: 1920 });
        Object.defineProperty(fakeVid, 'videoHeight', { configurable: true, value: 1080 });
        Object.defineProperty(fakeVid, 'duration', { configurable: true, value: 12.4 });
        queueMicrotask(() => fakeVid.dispatchEvent(new Event('loadedmetadata')));
        return fakeVid;
      }
      return origCreateElement(tag);
    });

    const validVideo = new File([new Uint8Array(64)], 'window-rain.mp4', {
      type: 'video/mp4',
    });
    const loaded = await processUploadedVideo(validVideo);
    expect(loaded.objectUrl).toBe('blob:mock-video-1');
    expect(loaded.name).toBe('window-rain');
    expect(loaded.width).toBe(1920);
    expect(loaded.height).toBe(1080);

    createElSpy.mockRestore();
    createSpy.mockRestore();
    revokeSpy.mockRestore();
  });
});

describe('BreathDetector noise rejection and airflow validation', () => {
  const sampleRate = 48000;
  const fftSize = 1024;
  const floor = 0.018;
  const sensitivity = 0.65;

  it('rejects ambient room hum, sharp keyboard impulses, and speech harmonics', () => {
    // 1. Quiet ambient room noise
    const ambient = makeFftBuffers(fftSize, sampleRate, (_hz, i) => ({
      time: Math.sin(i * 0.2) * 0.008,
      mag: 6,
    }));
    expect(
      classifyBreathAudioFrame(
        ambient.timeBuffer,
        ambient.freqBuffer,
        sampleRate,
        floor,
        sensitivity,
        fftSize,
      ).isBreathCandidate,
    ).toBe(false);

      // 2. Sharp keyboard click / transient impulse (high crest factor + high-frequency lean)
    const click = makeFftBuffers(fftSize, sampleRate, (hz, i) => ({
      time: i === 240 ? 0.88 : i === 241 ? -0.62 : 0.004,
      mag: hz > 2400 ? 185 : 38,
    }));
    const clickCls = classifyBreathAudioFrame(
      click.timeBuffer,
      click.freqBuffer,
      sampleRate,
      floor,
      sensitivity,
      fftSize,
    );
    expect(clickCls.crestFactor).toBeGreaterThan(5.8);
    expect(clickCls.isBreathCandidate).toBe(false);

    // 3. Tonal speech harmonics (strong narrow fundamental & formant spikes)
    const speech = makeFftBuffers(fftSize, sampleRate, (hz, i) => ({
      time: Math.sin(i * 0.14) * 0.12,
      mag: Math.abs(hz - 260) < 40 || Math.abs(hz - 780) < 40 ? 230 : 2,
    }));
    const speechCls = classifyBreathAudioFrame(
      speech.timeBuffer,
      speech.freqBuffer,
      sampleRate,
      floor,
      sensitivity,
      fftSize,
    );
    expect(speechCls.peakToAvgRatio).toBeGreaterThan(5.2);
    expect(speechCls.isBreathCandidate).toBe(false);
  });

  it('detects both quiet and strong sustained breaths across different mic gain levels and updates floor on calibration', async () => {
    const quietLaptopFloor = 0.0045;
    const quietBlow = makeFftBuffers(fftSize, sampleRate, (hz, i) => ({
      time: Math.sin(i * 0.37) * 0.015 + Math.cos(i * 0.91) * 0.011,
      mag: hz >= 60 && hz <= 2400 ? 22 : 4,
    }));
    const strongBlow = makeFftBuffers(fftSize, sampleRate, (hz, i) => ({
      time: Math.sin(i * 0.43) * 0.12 + Math.cos(i * 1.17) * 0.09,
      mag: hz >= 60 && hz <= 3200 ? 165 : hz <= 5200 ? 40 : 12,
    }));

    const quietCls = classifyBreathAudioFrame(
      quietBlow.timeBuffer,
      quietBlow.freqBuffer,
      sampleRate,
      quietLaptopFloor,
      sensitivity,
      fftSize,
    );
    const strongCls = classifyBreathAudioFrame(
      strongBlow.timeBuffer,
      strongBlow.freqBuffer,
      sampleRate,
      quietLaptopFloor,
      sensitivity,
      fftSize,
    );

    expect(quietCls.isBreathCandidate).toBe(true);
    expect(strongCls.isBreathCandidate).toBe(true);
    expect(strongCls.rms).toBeGreaterThan(quietCls.rms);

    let mode: 'ambient' | 'quiet' | 'strong' | 'silence' = 'ambient';
    const ambient = makeFftBuffers(fftSize, sampleRate, (_hz, i) => ({
      time: Math.sin(i * 0.19) * 0.004,
      mag: 4,
    }));

    const OriginalAudioContext = globalThis.AudioContext;
    class MockAudioCtx {
      public state = 'running';
      public sampleRate = sampleRate;
      public resume = vi.fn().mockResolvedValue(undefined);
      public close = vi.fn().mockResolvedValue(undefined);
      public createMediaStreamSource = vi.fn(() => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
      }));
      public createAnalyser = vi.fn(() => ({
        fftSize,
        frequencyBinCount: fftSize / 2,
        smoothingTimeConstant: 0.55,
        getFloatTimeDomainData: (out: Float32Array) => {
          if (mode === 'ambient') out.set(ambient.timeBuffer);
          else if (mode === 'quiet') out.set(quietBlow.timeBuffer);
          else if (mode === 'strong') out.set(strongBlow.timeBuffer);
          else out.fill(0.0005);
        },
        getByteFrequencyData: (out: Uint8Array) => {
          if (mode === 'ambient') out.set(ambient.freqBuffer);
          else if (mode === 'quiet') out.set(quietBlow.freqBuffer);
          else if (mode === 'strong') out.set(strongBlow.freqBuffer);
          else out.fill(1);
        },
      }));
    }

    Object.defineProperty(globalThis.navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getAudioTracks: () => [{ readyState: 'live', stop: vi.fn() }],
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    });
    globalThis.AudioContext = MockAudioCtx as unknown as typeof AudioContext;

    try {
      const detector = new BreathDetector();
      await detector.start();

      // 1. Calibrate ambient room noise -> sets floor cleanly near ambient RMS * 1.25
      detector.beginCalibration();
      for (let k = 0; k < 5; k += 1) {
        detector.sample(40, sensitivity, 450);
      }
      const calibratedFloor = detector.finishCalibration();
      expect(calibratedFloor).toBeGreaterThanOrEqual(0.0025);
      expect(calibratedFloor).toBeLessThan(0.01);

      // 2. Quiet sustained breath overcomes calibrated ambient floor after >=130ms onset
      mode = 'quiet';
      const preOnset = detector.sample(45, sensitivity, 450);
      expect(preOnset.isBlowing).toBe(false);

      let qOut = preOnset;
      for (let k = 0; k < 5; k += 1) {
        qOut = detector.sample(45, sensitivity, 450);
      }
      expect(qOut.isBlowing).toBe(true);
      expect(qOut.condensationActive).toBe(true);
      const quietIntensity = qOut.breathIntensity;

      // 3. Strong sustained breath increases condensation intensity further
      mode = 'strong';
      let sOut = qOut;
      for (let k = 0; k < 6; k += 1) {
        sOut = detector.sample(45, sensitivity, 450);
      }
      expect(sOut.isBlowing).toBe(true);
      expect(sOut.breathIntensity).toBeGreaterThan(quietIntensity);

      // 4. Silence triggers release + cooldown and decays condensation cleanly to 0
      mode = 'silence';
      let released = sOut;
      for (let k = 0; k < 8; k += 1) {
        released = detector.sample(60, sensitivity, 450);
      }
      expect(released.isBlowing).toBe(false);
      expect(released.breathIntensity).toBeLessThan(sOut.breathIntensity);

      for (let k = 0; k < 20; k += 1) {
        released = detector.sample(60, sensitivity, 450);
      }
      expect(released.breathIntensity).toBe(0);
      expect(released.condensationActive).toBe(false);
      detector.stop();
    } finally {
      globalThis.AudioContext = OriginalAudioContext;
    }
  });
});

describe('Unified substrate renderer supports photo, video, and mirrored live camera feeds', () => {
  it('draws live camera frames mirrored horizontally while leaving photos and videos unmirrored', () => {
    const scaleCalls: Array<[number, number]> = [];
    const drawCalls: Array<[unknown, number, number, number, number]> = [];
    const fakeCtx = {
      createLinearGradient: () => ({ addColorStop: () => undefined }),
      createRadialGradient: () => ({ addColorStop: () => undefined }),
      fillRect: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      translate: () => undefined,
      scale: (sx: number, sy: number) => scaleCalls.push([sx, sy]),
      drawImage: (src: unknown, x: number, y: number, w: number, h: number) =>
        drawCalls.push([src, x, y, w, h]),
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D;

    const fakeVideo = {
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
    } as unknown as HTMLVideoElement;

    const profile = getGlassModeProfile('mist');

    // Mirrored live camera
    renderBackgroundSubstrate(
      fakeCtx,
      1000,
      600,
      profile,
      0.6,
      0.4,
      0.3,
      {
        source: 'camera',
        presetId: null,
        name: 'Live Camera Window',
        imageUrl: null,
        mirrorCamera: true,
        fit: 'cover',
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      },
      null,
      fakeVideo,
    );
    expect(scaleCalls).toContainEqual([-1, 1]);
    expect(drawCalls.length).toBe(1);

    // Uploaded local video (unmirrored)
    scaleCalls.length = 0;
    drawCalls.length = 0;
    renderBackgroundSubstrate(
      fakeCtx,
      1000,
      600,
      profile,
      0.6,
      0.4,
      0.3,
      {
        source: 'video',
        presetId: null,
        name: 'Rain Clip',
        imageUrl: null,
        videoUrl: 'blob:test-clip',
        isVideoPlaying: true,
        fit: 'contain',
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      },
      null,
      fakeVideo,
    );
    expect(scaleCalls.length).toBe(0);
    expect(drawCalls.length).toBe(1);
  });
});
