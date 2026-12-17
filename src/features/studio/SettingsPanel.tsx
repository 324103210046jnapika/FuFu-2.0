import { Camera, Crosshair, RotateCcw, VideoOff, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { SliderControl } from '@/components/ui/SliderControl';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import type {
  GestureCalibrationSettings,
  GestureProviderState,
  GestureTrackingSnapshot,
} from '@/features/gestures/types';
import { getEngineCapabilities } from '@/services/engineRegistry';
import type { StudioSettings } from '@/types/studio';
import styles from './SettingsPanel.module.css';

interface SettingsPanelProps {
  isOpen: boolean;
  settings: StudioSettings;
  handTracking: GestureTrackingSnapshot;
  calibration: GestureCalibrationSettings;
  calibrationNotice: string | null;
  onClose: () => void;
  onUpdateSetting: <K extends keyof StudioSettings>(
    key: K,
    value: StudioSettings[K],
  ) => void;
  onResetSettings: () => void;
  onToggleCamera: () => void;
  onUpdateCalibration: <K extends keyof GestureCalibrationSettings>(
    key: K,
    value: GestureCalibrationSettings[K],
  ) => void;
  onCalibrateCenter: () => void;
  onResetCalibration: () => void;
}

function mapVisionState(snapshot: GestureTrackingSnapshot): GestureProviderState {
  if (snapshot.status === 'active') return 'ready';
  if (
    snapshot.status === 'requesting-permission' ||
    snapshot.status === 'loading-model'
  ) {
    return 'permission-pending';
  }
  if (snapshot.status === 'unavailable' || snapshot.status === 'permission-denied') {
    return 'unavailable';
  }
  return 'stage2-standby';
}

export function SettingsPanel({
  isOpen,
  settings,
  handTracking,
  calibration,
  calibrationNotice,
  onClose,
  onUpdateSetting,
  onResetSettings,
  onToggleCamera,
  onUpdateCalibration,
  onCalibrateCenter,
  onResetCalibration,
}: SettingsPanelProps) {
  if (!isOpen) return null;

  const capabilities = getEngineCapabilities(mapVisionState(handTracking));
  const isCameraActive =
    handTracking.status === 'active' ||
    handTracking.status === 'requesting-permission' ||
    handTracking.status === 'loading-model';

  return (
    <>
      <div className={styles.backdrop} onClick={onClose} aria-hidden="true" />
      <aside
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-label="Studio Surface Settings"
      >
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <h2 className={styles.title}>Glass Calibration</h2>
            <span className={styles.subtitle}>Stage 3 Surface &amp; Vision Controls</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={styles.closeButton}
            aria-label="Close settings panel"
          >
            <X size={16} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.body}>
          <section className={styles.section} aria-label="Surface parameters">
            <h3 className={styles.sectionTitle}>Surface Calibration</h3>
            <SliderControl
              label="Condensation Density"
              value={settings.fogOpacity}
              min={0.2}
              max={0.95}
              step={0.05}
              displayValue={`${Math.round(settings.fogOpacity * 100)}%`}
              onChange={(val) => onUpdateSetting('fogOpacity', val)}
            />
            <SliderControl
              label="Fog Regeneration"
              value={settings.regenerationRate}
              min={0}
              max={1}
              step={0.05}
              displayValue={
                settings.regenerationRate === 0
                  ? 'Paused'
                  : `${Math.round(settings.regenerationRate * 100)}%`
              }
              onChange={(val) => onUpdateSetting('regenerationRate', val)}
            />
            <SliderControl
              label="Surface Micro-Grain"
              value={settings.surfaceGrain}
              min={0}
              max={1}
              step={0.05}
              displayValue={`${Math.round(settings.surfaceGrain * 100)}%`}
              onChange={(val) => onUpdateSetting('surfaceGrain', val)}
            />
            <SliderControl
              label="Specular Sheen"
              value={settings.specularIntensity}
              min={0}
              max={1}
              step={0.05}
              displayValue={`${Math.round(settings.specularIntensity * 100)}%`}
              onChange={(val) => onUpdateSetting('specularIntensity', val)}
            />
          </section>

          <div className={styles.divider} aria-hidden="true" />

          <section className={styles.section} aria-label="Hand tracking and camera settings">
            <h3 className={styles.sectionTitle}>Hand Tracking &amp; Camera</h3>

            <div className={styles.actionRow}>
              <Button variant="secondary" size="sm" onClick={onToggleCamera}>
                {isCameraActive ? (
                  <>
                    <VideoOff size={14} strokeWidth={1.6} aria-hidden="true" />
                    <span>Disable Camera</span>
                  </>
                ) : (
                  <>
                    <Camera size={14} strokeWidth={1.6} aria-hidden="true" />
                    <span>Enable Camera</span>
                  </>
                )}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={onCalibrateCenter}
                disabled={handTracking.status !== 'active'}
              >
                <Crosshair size={14} strokeWidth={1.6} aria-hidden="true" />
                <span>Calibrate Center</span>
              </Button>
            </div>

            {handTracking.errorMessage ? (
              <p className={styles.statusNote}>{handTracking.errorMessage}</p>
            ) : calibrationNotice ? (
              <p className={styles.statusNote}>{calibrationNotice}</p>
            ) : (
              <p className={styles.statusNote}>
                Processing runs 100% locally in-browser. Index finger wipes, thumb-index
                pinch traces precisely, and an open palm pauses wiping.
              </p>
            )}

            <ToggleSwitch
              label="Show Hand Skeleton"
              description="Render 21-landmark silver overlay on canvas"
              checked={calibration.showSkeleton}
              onChange={(val) => onUpdateCalibration('showSkeleton', val)}
            />
            <ToggleSwitch
              label="Mirror Camera View"
              description="Match natural front-facing movement"
              checked={calibration.mirrorPreview}
              onChange={(val) => onUpdateCalibration('mirrorPreview', val)}
            />
            <SliderControl
              label="Tracking Responsiveness"
              value={calibration.smoothing}
              min={0.2}
              max={0.85}
              step={0.05}
              displayValue={`${Math.round(calibration.smoothing * 100)}%`}
              onChange={(val) => onUpdateCalibration('smoothing', val)}
            />
            <SliderControl
              label="Pinch Sensitivity"
              value={calibration.pinchThreshold}
              min={0.24}
              max={0.48}
              step={0.02}
              displayValue={calibration.pinchThreshold.toFixed(2)}
              onChange={(val) => onUpdateCalibration('pinchThreshold', val)}
            />
            <SliderControl
              label="Reach Margin Crop"
              value={calibration.sensitivityPadding}
              min={0.06}
              max={0.22}
              step={0.02}
              displayValue={`${Math.round(calibration.sensitivityPadding * 100)}%`}
              onChange={(val) => onUpdateCalibration('sensitivityPadding', val)}
            />

            <div className={styles.actionRow}>
              <Button variant="ghost" size="sm" onClick={onResetCalibration}>
                <RotateCcw size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>Reset Calibration</span>
              </Button>
            </div>
          </section>

          <div className={styles.divider} aria-hidden="true" />

          <section className={styles.section} aria-label="Workspace preferences">
            <h3 className={styles.sectionTitle}>Workspace Chrome</h3>
            <ToggleSwitch
              label="Interaction Guidance"
              description="Show contextual bottom guidance bar"
              checked={settings.showGuidance}
              onChange={(val) => onUpdateSetting('showGuidance', val)}
            />
            <ToggleSwitch
              label="Surface Telemetry"
              description="Show mode & layer status readout"
              checked={settings.showTelemetry}
              onChange={(val) => onUpdateSetting('showTelemetry', val)}
            />
            <ToggleSwitch
              label="Calm Motion"
              description="Minimize transitional drift on glass layers"
              checked={settings.reducedMotion}
              onChange={(val) => onUpdateSetting('reducedMotion', val)}
            />
          </section>

          <div className={styles.divider} aria-hidden="true" />

          <section className={styles.section} aria-label="Module readiness">
            <h3 className={styles.sectionTitle}>Module Readiness</h3>
            <div className={styles.readinessBox}>
              <div className={styles.readinessRow}>
                <span>Glass Engine</span>
                <span className={styles.readinessMono}>{capabilities.glassBackend}</span>
              </div>
              <div className={styles.readinessRow}>
                <span>MediaPipe Hands</span>
                <span className={styles.readinessMono}>{handTracking.status}</span>
              </div>
              <div className={styles.readinessRow}>
                <span>Web Audio API</span>
                <span className={styles.readinessMono}>{capabilities.audioState}</span>
              </div>
            </div>
          </section>
        </div>

        <div className={styles.footer}>
          <Button variant="ghost" size="sm" onClick={onResetSettings}>
            <RotateCcw size={14} strokeWidth={1.6} aria-hidden="true" />
            <span>Defaults</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </aside>
    </>
  );
}
