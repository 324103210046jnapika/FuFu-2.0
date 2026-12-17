import type { CameraLifecycleStatus } from './types';

export type CameraConsumerId = 'tracking' | 'background';

export interface CameraStartResult {
  stream: MediaStream;
}

export class CameraError extends Error {
  public readonly status: Extract<
    CameraLifecycleStatus,
    'permission-denied' | 'unavailable' | 'error'
  >;

  constructor(
    status: Extract<CameraLifecycleStatus, 'permission-denied' | 'unavailable' | 'error'>,
    message: string,
  ) {
    super(message);
    this.status = status;
  }
}

function isLiveVideoStream(stream: MediaStream | null): stream is MediaStream {
  if (!stream) return false;
  return stream.getVideoTracks().some((track) => track.readyState === 'live');
}

function classifyMediaError(error: unknown): CameraError {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return new CameraError(
        'permission-denied',
        'Camera permission was denied. Enable camera access in browser site settings to use live camera features.',
      );
    }
    if (
      error.name === 'NotFoundError' ||
      error.name === 'DevicesNotFoundError' ||
      error.name === 'OverconstrainedError'
    ) {
      return new CameraError(
        'unavailable',
        'No compatible webcam was detected on this device.',
      );
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return new CameraError(
        'error',
        'Camera is busy or locked by another application.',
      );
    }
  }

  return new CameraError(
    'error',
    'Unable to access camera. Check hardware connection and browser permissions.',
  );
}

/**
 * Coordinates a single shared webcam MediaStream between Hand Tracking and
 * Live Camera Glass Background so enabling both never creates competing camera requests.
 */
class SharedCameraCoordinator {
  private stream: MediaStream | null = null;
  private pendingStart: Promise<MediaStream> | null = null;
  private readonly consumers = new Set<CameraConsumerId>();

  public getStream(): MediaStream | null {
    return isLiveVideoStream(this.stream) ? this.stream : null;
  }

  public getActiveConsumers(): CameraConsumerId[] {
    return Array.from(this.consumers);
  }

  public isConsumerActive(consumerId: CameraConsumerId): boolean {
    return this.consumers.has(consumerId) && isLiveVideoStream(this.stream);
  }

  public async acquire(consumerId: CameraConsumerId): Promise<MediaStream> {
    if (isLiveVideoStream(this.stream)) {
      this.consumers.add(consumerId);
      return this.stream;
    }

    if (this.pendingStart) {
      const stream = await this.pendingStart;
      if (isLiveVideoStream(stream)) {
        this.consumers.add(consumerId);
        return stream;
      }
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      throw new CameraError(
        'unavailable',
        'Webcam access is unavailable in this browser or requires HTTPS / localhost.',
      );
    }

    const request = navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 60 },
        },
      })
      .catch((error) => {
        throw classifyMediaError(error);
      });

    this.pendingStart = request;
    try {
      const stream = await request;
      this.stream = stream;
      this.consumers.add(consumerId);
      return stream;
    } finally {
      this.pendingStart = null;
    }
  }

  public release(consumerId: CameraConsumerId): void {
    this.consumers.delete(consumerId);
    if (this.consumers.size === 0 && this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors during cleanup
        }
      }
      this.stream = null;
    }
  }
}

export const sharedCameraCoordinator = new SharedCameraCoordinator();

export class CameraManager {
  private readonly consumerId: CameraConsumerId;
  private stream: MediaStream | null = null;
  private pendingStart: Promise<MediaStream> | null = null;

  constructor(consumerId: CameraConsumerId = 'tracking') {
    this.consumerId = consumerId;
  }

  public getStream(): MediaStream | null {
    return this.stream;
  }

  public isActive(): boolean {
    if (!this.stream || !sharedCameraCoordinator.isConsumerActive(this.consumerId)) {
      return false;
    }
    return isLiveVideoStream(this.stream);
  }

  public async start(videoElement: HTMLVideoElement): Promise<MediaStream> {
    if (this.pendingStart) {
      return this.pendingStart;
    }

    if (this.isActive() && this.stream) {
      await this.attachStreamToVideo(videoElement, this.stream);
      return this.stream;
    }

    this.stop(videoElement);

    const request = this.acquireAndAttach(videoElement);
    this.pendingStart = request;

    try {
      return await request;
    } finally {
      this.pendingStart = null;
    }
  }

  public stop(videoElement?: HTMLVideoElement | null): void {
    this.stream = null;
    sharedCameraCoordinator.release(this.consumerId);

    if (videoElement) {
      try {
        videoElement.pause();
        videoElement.srcObject = null;
      } catch {
        // Ignore cleanup errors on detached video nodes
      }
    }
  }

  private async acquireAndAttach(videoElement: HTMLVideoElement): Promise<MediaStream> {
    const stream = await sharedCameraCoordinator.acquire(this.consumerId);
    this.stream = stream;

    try {
      await this.attachStreamToVideo(videoElement, stream);
      return stream;
    } catch (error) {
      this.stop(videoElement);
      if (error instanceof CameraError) throw error;
      throw new CameraError(
        'error',
        'Camera stream opened, but video playback could not start.',
      );
    }
  }

  private async attachStreamToVideo(
    videoElement: HTMLVideoElement,
    stream: MediaStream,
  ): Promise<void> {
    videoElement.muted = true;
    videoElement.playsInline = true;
    videoElement.autoplay = true;
    videoElement.srcObject = stream;

    if (videoElement.readyState >= 2 && videoElement.videoWidth > 0) {
      await videoElement.play().catch(() => undefined);
      return;
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timeoutId = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new CameraError('error', 'Timed out waiting for camera video frames.'));
      }, 6000);

      const handleReady = () => {
        if (settled) return;
        if (videoElement.videoWidth > 0) {
          settled = true;
          cleanup();
          videoElement
            .play()
            .then(() => resolve())
            .catch(() => resolve());
        }
      };

      const handleError = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new CameraError('error', 'Camera video stream encountered a playback error.'));
      };

      const cleanup = () => {
        window.clearTimeout(timeoutId);
        videoElement.removeEventListener('loadeddata', handleReady);
        videoElement.removeEventListener('canplay', handleReady);
        videoElement.removeEventListener('error', handleError);
      };

      videoElement.addEventListener('loadeddata', handleReady);
      videoElement.addEventListener('canplay', handleReady);
      videoElement.addEventListener('error', handleError);
    });
  }
}
