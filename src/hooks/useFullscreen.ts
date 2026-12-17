import { useCallback, useEffect, useState } from 'react';
import type { RefObject } from 'react';

export function useFullscreen(targetRef: RefObject<HTMLElement | null>) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  const isSupported =
    typeof document !== 'undefined' &&
    Boolean(document.fullscreenEnabled || (document.documentElement && document.documentElement.requestFullscreen));

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (!isSupported) return;

    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (targetRef.current) {
        await targetRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial (e.g. headless/iframe restrictions) without noisy console errors
    }
  }, [isSupported, targetRef]);

  return { isFullscreen, isSupported, toggleFullscreen };
}
