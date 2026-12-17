import {
  ArrowLeft,
  Camera,
  HelpCircle,
  Image as ImageIcon,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  SlidersHorizontal,
  VideoOff,
} from 'lucide-react';
import { FuFuMark } from '@/assets/icons/FuFuMark';
import type { BreathTrackingSnapshot } from '@/features/audio/types';
import type { GestureTrackingSnapshot } from '@/features/gestures/types';
import type { CreativeModeId } from '@/types/studio';
import { cn } from '@/utils/cn';
import { ModeSelector } from './ModeSelector';
import styles from './StudioTopBar.module.css';

interface StudioTopBarProps {
  activeMode: CreativeModeId;
  isInspectorOpen: boolean;
  isGuideOpen: boolean;
  isFullscreen: boolean;
  isFullscreenSupported: boolean;
  handTracking: GestureTrackingSnapshot;
  breathTracking?: BreathTrackingSnapshot;
  onExitStudio: () => void;
  onSelectMode: (mode: CreativeModeId) => void;
  onOpenBackgrounds: () => void;
  onToggleCamera: () => void;
  onToggleMicrophone?: () => void;
  onToggleInspector: () => void;
  onToggleGuide: () => void;
  onToggleFullscreen: () => void;
}

function getCameraLabel(snapshot: GestureTrackingSnapshot): {
  text: string;
  dot: 'idle' | 'live' | 'error';
  active: boolean;
  aria: string;
} {
  switch (snapshot.status) {
    case 'requesting-permission':
      return {
        text: 'Cam · Allow',
        dot: 'idle',
        active: true,
        aria: 'Awaiting camera permission — click to cancel',
      };
    case 'loading-model':
      return {
        text: 'Cam · Loading',
        dot: 'idle',
        active: true,
        aria: 'Loading MediaPipe model — click to cancel',
      };
    case 'active':
      return {
        text: snapshot.detectedHandsCount > 0 ? 'Cam · Live' : 'Cam · Ready',
        dot: 'live',
        active: true,
        aria: 'Disable camera',
      };
    case 'permission-denied':
      return {
        text: 'Cam · Denied',
        dot: 'error',
        active: false,
        aria: 'Camera permission denied — click to retry',
      };
    case 'unavailable':
      return {
        text: 'Cam · Off',
        dot: 'error',
        active: false,
        aria: 'Camera unavailable — click to retry',
      };
    case 'error':
      return {
        text: 'Cam · Issue',
        dot: 'error',
        active: false,
        aria: 'Camera error — click to retry',
      };
    case 'idle':
    default:
      return {
        text: 'Camera',
        dot: 'idle',
        active: false,
        aria: 'Enable camera and hand tracking',
      };
  }
}

export function StudioTopBar({
  activeMode,
  isInspectorOpen,
  isGuideOpen,
  isFullscreen,
  isFullscreenSupported,
  handTracking,
  breathTracking,
  onExitStudio,
  onSelectMode,
  onOpenBackgrounds,
  onToggleCamera,
  onToggleMicrophone,
  onToggleInspector,
  onToggleGuide,
  onToggleFullscreen,
}: StudioTopBarProps) {
  const cam = getCameraLabel(handTracking);
  const micActive = breathTracking?.status === 'active';
  const micPending = breathTracking?.status === 'requesting-permission';
  const micError =
    breathTracking?.status === 'permission-denied' ||
    breathTracking?.status === 'unavailable' ||
    breathTracking?.status === 'error';
  const micLabel = breathTracking?.isBlowing
    ? 'Blowing'
    : micActive
      ? 'Mic · On'
      : micPending
        ? 'Mic · Allow'
        : micError
          ? 'Mic · Off'
          : 'Breath';
  const micAria = micActive
    ? 'Disable microphone breath detection'
    : 'Enable microphone breath detection';

  return (
    <header className={styles.topbar}>
      <div className={styles.leftGroup}>
        <button
          type="button"
          onClick={onExitStudio}
          className={styles.backButton}
          aria-label="Return to landing page"
          title="Return to landing page"
        >
          <ArrowLeft size={14} strokeWidth={1.6} aria-hidden="true" />
          <FuFuMark size={17} />
          <span className={styles.wordmark}>
            <span className={styles.brandName}>FuFu</span>
            <span className={styles.brandVersion}>2.0</span>
          </span>
        </button>
      </div>

      <div className={styles.centerGroup}>
        <ModeSelector activeMode={activeMode} onSelectMode={onSelectMode} />
      </div>

      <div className={styles.rightGroup}>
        <button
          type="button"
          onClick={onOpenBackgrounds}
          aria-label="Choose or upload background photo, video, or live camera"
          title="Background photo, video, or live camera"
          className={styles.controlBtn}
        >
          <ImageIcon size={14} strokeWidth={1.5} aria-hidden="true" />
          <span className={styles.controlLabel}>Media</span>
        </button>

        <button
          type="button"
          onClick={onToggleCamera}
          aria-pressed={cam.active}
          aria-label={cam.aria}
          title={cam.aria}
          className={cn(styles.controlBtn, cam.active && styles.controlBtnActive)}
        >
          <span
            className={cn(
              styles.statusDot,
              cam.dot === 'live' && styles.statusDotLive,
              cam.dot === 'error' && styles.statusDotError,
            )}
            aria-hidden="true"
          />
          {cam.active ? (
            <VideoOff size={14} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Camera size={14} strokeWidth={1.5} aria-hidden="true" />
          )}
          <span className={styles.controlLabel}>{cam.text}</span>
        </button>

        {onToggleMicrophone ? (
          <button
            type="button"
            onClick={onToggleMicrophone}
            aria-pressed={micActive || micPending}
            aria-label={micAria}
            title={micAria}
            className={cn(
              styles.controlBtn,
              (micActive || micPending) && styles.controlBtnActive,
            )}
          >
            <span
              className={cn(
                styles.statusDot,
                micActive &&
                  (breathTracking?.isBlowing
                    ? styles.statusDotBreath
                    : styles.statusDotLive),
                micError && styles.statusDotError,
              )}
              aria-hidden="true"
            />
            {micActive || micPending ? (
              <MicOff size={14} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Mic size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span className={styles.controlLabel}>{micLabel}</span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={onToggleInspector}
          aria-expanded={isInspectorOpen}
          aria-label={isInspectorOpen ? 'Close studio inspector' : 'Open studio inspector'}
          title={isInspectorOpen ? 'Close inspector' : 'Open studio inspector'}
          className={cn(
            styles.controlBtn,
            isInspectorOpen && styles.controlBtnActive,
          )}
        >
          <SlidersHorizontal size={14} strokeWidth={1.5} aria-hidden="true" />
          <span className={styles.controlLabel}>Studio</span>
        </button>

        <button
          type="button"
          onClick={onToggleGuide}
          aria-pressed={isGuideOpen}
          aria-label={isGuideOpen ? 'Close studio guide' : 'Open studio guide'}
          title={isGuideOpen ? 'Close quick guide' : 'Interaction guide'}
          className={cn(
            styles.iconOnlyBtn,
            isGuideOpen && styles.iconOnlyBtnActive,
          )}
        >
          <HelpCircle size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>

        {isFullscreenSupported ? (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className={cn(
              styles.iconOnlyBtn,
              isFullscreen && styles.iconOnlyBtnActive,
            )}
          >
            {isFullscreen ? (
              <Minimize2 size={14} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Maximize2 size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>
    </header>
  );
}
