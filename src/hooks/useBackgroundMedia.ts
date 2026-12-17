import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { BackgroundState } from '@/features/backgrounds/types';
import {
  CameraError,
  CameraManager,
  sharedCameraCoordinator,
} from '@/features/gestures/cameraManager';
import type { CameraLifecycleStatus } from '@/features/gestures/types';
import type { GlassEngine } from '@/features/glass/GlassEngine';

export interface BackgroundMediaStatus {
  cameraStatus: CameraLifecycleStatus;
  cameraError: string | null;
  sharedWithTracking: boolean;
}

/**
 * Coordinates dynamic video and shared live-camera backgrounds underneath the
 * unified GlassEngine without creating duplicate camera streams or memory leaks.
 */
export function useBackgroundMedia(
  background: BackgroundState,
  engineRef: RefObject<GlassEngine | null>,
  isTrackingCameraActive: boolean,
) {
  const mediaVideoRef = useRef<HTMLVideoElement | null>(null);
  const bgCameraManagerRef = useRef<CameraManager | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const loadedVideoSrcRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);

  const [cameraStatus, setCameraStatus] = useState<CameraLifecycleStatus>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const ensureVideoElement = useCallback((): HTMLVideoElement | null => {
    if (typeof document === 'undefined') return null;
    if (!mediaVideoRef.current) {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.loop = true;
      video.preload = 'auto';
      mediaVideoRef.current = video;
    }
    return mediaVideoRef.current;
  }, []);

  const releaseVideoUrlIfReplaced = useCallback((nextUrl: string | null) => {
    const prev = activeObjectUrlRef.current;
    if (prev && prev !== nextUrl) {
      URL.revokeObjectURL(prev);
      activeObjectUrlRef.current = null;
    }
    if (nextUrl && nextUrl.startsWith('blob:')) {
      activeObjectUrlRef.current = nextUrl;
    }
  }, []);

  const retryCameraBackground = useCallback(() => {
    setRetryToken((n) => n + 1);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const videoEl = ensureVideoElement();
    const currentVideoUrl = background.source === 'video' ? (background.videoUrl ?? null) : null;
    releaseVideoUrlIfReplaced(currentVideoUrl);

    if (!videoEl) return;

    let cancelled = false;

    if (background.source === 'video' && currentVideoUrl) {
      bgCameraManagerRef.current?.stop(videoEl);
      setCameraStatus('idle');
      setCameraError(null);

      videoEl.loop = true;
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.srcObject = null;

      if (loadedVideoSrcRef.current !== currentVideoUrl) {
        loadedVideoSrcRef.current = currentVideoUrl;
        videoEl.src = currentVideoUrl;
        videoEl.load();
      }

      engineRef.current?.setMediaVideoElement(videoEl);

      if (background.isVideoPlaying !== false) {
        void videoEl.play().catch(() => undefined);
      } else {
        videoEl.pause();
      }
      return;
    }

    if (background.source === 'camera') {
      loadedVideoSrcRef.current = null;
      if (videoEl.getAttribute('src')) {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      }

      if (!bgCameraManagerRef.current) {
        bgCameraManagerRef.current = new CameraManager('background');
      }

      setCameraStatus('requesting-permission');
      setCameraError(null);

      void bgCameraManagerRef.current
        .start(videoEl)
        .then(() => {
          if (cancelled || !isMountedRef.current) {
            bgCameraManagerRef.current?.stop(videoEl);
            return;
          }
          engineRef.current?.setMediaVideoElement(videoEl);
          setCameraStatus('active');
          setCameraError(null);
        })
        .catch((err) => {
          if (cancelled || !isMountedRef.current) return;
          engineRef.current?.setMediaVideoElement(null);
          if (err instanceof CameraError) {
            setCameraStatus(err.status);
            setCameraError(err.message);
          } else {
            setCameraStatus('error');
            setCameraError('Unable to access live camera for the glass background.');
          }
        });

      return () => {
        cancelled = true;
      };
    }

    // Static photo, preset, or 'none' background -> stop background video/camera cleanly
    loadedVideoSrcRef.current = null;
    bgCameraManagerRef.current?.stop(videoEl);
    if (videoEl.getAttribute('src')) {
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();
    }
    engineRef.current?.setMediaVideoElement(null);
    setCameraStatus('idle');
    setCameraError(null);

    return () => {
      cancelled = true;
    };
  }, [
    background.isVideoPlaying,
    background.source,
    background.videoUrl,
    engineRef,
    ensureVideoElement,
    releaseVideoUrlIfReplaced,
    retryToken,
  ]);

  // Full cleanup when leaving Studio
  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      const videoEl = mediaVideoRef.current;
      bgCameraManagerRef.current?.stop(videoEl);
      if (videoEl) {
        try {
          videoEl.pause();
          videoEl.removeAttribute('src');
          videoEl.srcObject = null;
          videoEl.load();
        } catch {
          // Ignore cleanup errors on unmount
        }
      }
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      engineRef.current?.setMediaVideoElement(null);
    };
  }, [engineRef]);

  const sharedWithTracking =
    background.source === 'camera' &&
    cameraStatus === 'active' &&
    isTrackingCameraActive &&
    sharedCameraCoordinator.getActiveConsumers().includes('tracking');

  return {
    mediaStatus: {
      cameraStatus,
      cameraError,
      sharedWithTracking,
    } satisfies BackgroundMediaStatus,
    retryCameraBackground,
  };
}
